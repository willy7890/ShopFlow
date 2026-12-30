import type { SQLiteDatabase } from 'expo-sqlite'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import { withDatabaseTransaction } from '../database/transactions.ts'
import { formatTzs } from '../domain/money.ts'
import type { Workspace } from './workspace.ts'
import { assertActiveWorkspace, assertAnyPermission, assertPermission } from './workspace.ts'

export type CashbookEntryType = 'income' | 'expense'
export type CashbookSource = 'manual' | 'sale' | 'customer_collection' | 'supplier_payment'
export type PaymentAccountCategory = 'cash' | 'mobile_money' | 'bank' | 'other'

export interface CashbookEntry {
  id: string
  entryType: CashbookEntryType
  source: CashbookSource
  category: string
  amountMinor: number
  note: string
  paymentMethod: PaymentAccountCategory
  mnoProvider?: string | null
  transferTargetAccount?: string | null
  transferPairId?: string | null
  createdAt: string
}

export interface AccountBalance {
  category: PaymentAccountCategory
  incomeMinor: number
  expenseMinor: number
  balanceMinor: number
}

export interface LocalReport {
  days: number
  salesTotalMinor: number
  salesCount: number
  incomeMinor: number
  expenseMinor: number
  netCashMinor: number
  customerDebtMinor: number
  supplierPayableMinor: number
  topProducts: Array<{ name: string; quantity: number; totalMinor: number }>
}

export interface CashbookTotals {
  incomeMinor: number
  expenseMinor: number
}

export interface CashbookEntryFilter {
  days?: 7 | 30 | 90
  search?: string
  entryType?: 'all' | 'income' | 'expense'
  paymentMethod?: 'all' | PaymentAccountCategory
}

export interface OpeningBalance {
  entryType: CashbookEntryType
  amountMinor: number
  createdAt: string
}

export async function getOpeningBalance(
  database: SQLiteDatabase,
  workspace: Workspace,
): Promise<OpeningBalance | null> {
  await assertActiveWorkspace(database, workspace)
  await assertCashbookPermission(database, workspace)
  return database.getFirstAsync<OpeningBalance>(
    `SELECT entry_type AS entryType, amount_minor AS amountMinor, created_at AS createdAt
     FROM cashbook_entries
     WHERE business_id = ? AND store_id = ? AND reference_id = 'opening-balance'
     LIMIT 1`,
    workspace.businessId,
    workspace.storeId,
  )
}

export async function recordOpeningBalance(
  database: SQLiteDatabase,
  workspace: Workspace,
  input: { entryType: CashbookEntryType; amountMinor: number; note: string; paymentMethod?: PaymentAccountCategory },
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['manage_settings', 'manage_finance'])
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('Opening balance must be a positive whole TZS amount.')
  }
  const note = input.note.trim()
  if (note.length > 240) throw new Error('Note must be at most 240 characters.')
  await withDatabaseTransaction(database, async (transaction) => {
    const existing = await transaction.getFirstAsync<{ id: string }>(
      `SELECT id FROM cashbook_entries
       WHERE business_id = ? AND store_id = ? AND reference_id = 'opening-balance'`,
      workspace.businessId,
      workspace.storeId,
    )
    if (existing) throw new Error('The opening balance has already been set for this store.')
    await writeCashbookEntry(transaction, workspace, {
      entryType: input.entryType,
      source: 'manual',
      category: 'Opening balance',
      amountMinor: input.amountMinor,
      note,
      paymentMethod: input.paymentMethod ?? 'cash',
      referenceId: 'opening-balance',
      createdAt: new Date().toISOString(),
    }, createId)
  })
}

export async function recordAccountTransfer(
  database: SQLiteDatabase,
  workspace: Workspace,
  input: {
    fromAccount: PaymentAccountCategory
    toAccount: PaymentAccountCategory
    fromMnoProvider?: string
    toMnoProvider?: string
    amountMinor: number
    note: string
  },
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['manage_finance', 'sell', 'manage_inventory'])
  if (input.fromAccount === input.toAccount && input.fromMnoProvider === input.toMnoProvider) {
    throw new Error('Transfer source and target accounts must be different.')
  }
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('Enter a positive whole TZS amount for transfer.')
  }
  const cleanNote = input.note.trim()
  if (cleanNote.length > 240) throw new Error('Note must be at most 240 characters.')

  const pairId = createId()
  const now = new Date().toISOString()

  await withDatabaseTransaction(database, async (transaction) => {
    // 1. Transfer Out (Expense for source account)
    await writeCashbookEntry(transaction, workspace, {
      entryType: 'expense',
      source: 'manual',
      category: 'Internal Account Transfer Out',
      amountMinor: input.amountMinor,
      note: `Transfer to ${input.toAccount.toUpperCase()}${input.toMnoProvider ? ` (${input.toMnoProvider})` : ''}: ${cleanNote}`.trim(),
      paymentMethod: input.fromAccount,
      mnoProvider: input.fromMnoProvider,
      transferTargetAccount: input.toAccount,
      transferPairId: pairId,
      createdAt: now,
    }, createId)

    // 2. Transfer In (Income for target account)
    await writeCashbookEntry(transaction, workspace, {
      entryType: 'income',
      source: 'manual',
      category: 'Internal Account Transfer In',
      amountMinor: input.amountMinor,
      note: `Transfer from ${input.fromAccount.toUpperCase()}${input.fromMnoProvider ? ` (${input.fromMnoProvider})` : ''}: ${cleanNote}`.trim(),
      paymentMethod: input.toAccount,
      mnoProvider: input.toMnoProvider,
      transferTargetAccount: input.fromAccount,
      transferPairId: pairId,
      createdAt: now,
    }, createId)
  })
}

export async function getPerAccountBalances(
  database: SQLiteDatabase,
  workspace: Workspace,
): Promise<Record<PaymentAccountCategory, number>> {
  await assertActiveWorkspace(database, workspace)
  await assertCashbookPermission(database, workspace)

  const rows = await database.getAllAsync<{
    payment_method: PaymentAccountCategory
    balance: number
  }>(
    `SELECT
       COALESCE(payment_method, 'cash') AS payment_method,
       COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount_minor ELSE -amount_minor END), 0) AS balance
     FROM cashbook_entries
     WHERE business_id = ? AND store_id = ?
     GROUP BY payment_method`,
    workspace.businessId,
    workspace.storeId,
  )

  const result: Record<PaymentAccountCategory, number> = {
    cash: 0,
    mobile_money: 0,
    bank: 0,
    other: 0,
  }

  for (const row of rows) {
    if (row.payment_method in result) {
      result[row.payment_method] = Number(row.balance)
    }
  }

  return result
}

export async function reconcileCashbook(
  database: SQLiteDatabase,
  workspace: Workspace,
  countedBalanceMinor: number,
  note: string,
  createId: () => string,
): Promise<number> {
  await assertAnyPermission(database, workspace, ['manage_settings', 'manage_finance'])
  if (!Number.isSafeInteger(countedBalanceMinor) || countedBalanceMinor < 0) {
    throw new Error('Counted cash must be a non-negative whole TZS amount.')
  }
  const cleanNote = note.trim()
  if (cleanNote.length < 2 || cleanNote.length > 240) {
    throw new Error('Enter a reconciliation note of 2 to 240 characters.')
  }
  let difference = 0
  await withDatabaseTransaction(database, async (transaction) => {
    const totals = await transaction.getFirstAsync<CashbookTotals>(
      `SELECT
         COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount_minor ELSE 0 END), 0) AS incomeMinor,
         COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount_minor ELSE 0 END), 0) AS expenseMinor
       FROM cashbook_entries
       WHERE business_id = ? AND store_id = ?`,
      workspace.businessId,
      workspace.storeId,
    )
    difference = countedBalanceMinor - (
      Number(totals?.incomeMinor ?? 0) - Number(totals?.expenseMinor ?? 0)
    )
    if (difference === 0) return
    await writeCashbookEntry(transaction, workspace, {
      entryType: difference > 0 ? 'income' : 'expense',
      source: 'manual',
      category: 'Reconciliation adjustment',
      amountMinor: Math.abs(difference),
      note: cleanNote,
      paymentMethod: 'cash',
      referenceId: `reconciliation-${createId()}`,
      createdAt: new Date().toISOString(),
    }, createId)
  })
  return difference
}

export async function getCashbookTotals(
  database: SQLiteDatabase,
  workspace: Workspace,
): Promise<CashbookTotals> {
  await assertActiveWorkspace(database, workspace)
  await assertCashbookPermission(database, workspace)
  const totals = await database.getFirstAsync<CashbookTotals>(
    `SELECT
       COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount_minor ELSE 0 END), 0) AS incomeMinor,
       COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount_minor ELSE 0 END), 0) AS expenseMinor
     FROM cashbook_entries
     WHERE business_id = ? AND store_id = ?`,
    workspace.businessId,
    workspace.storeId,
  )
  return totals ?? { incomeMinor: 0, expenseMinor: 0 }
}

export async function listCashbookEntries(
  database: SQLiteDatabase,
  workspace: Workspace,
  filter: CashbookEntryFilter = {},
): Promise<CashbookEntry[]> {
  await assertActiveWorkspace(database, workspace)
  await assertCashbookPermission(database, workspace)
  const clauses = ['business_id = ?', 'store_id = ?']
  const values: (string | number)[] = [workspace.businessId, workspace.storeId]
  if (filter.days) {
    clauses.push('created_at >= ?')
    values.push(new Date(Date.now() - filter.days * 24 * 60 * 60 * 1000).toISOString())
  }
  if (filter.entryType && filter.entryType !== 'all') {
    clauses.push('entry_type = ?')
    values.push(filter.entryType)
  }
  if (filter.paymentMethod && filter.paymentMethod !== 'all') {
    clauses.push('COALESCE(payment_method, "cash") = ?')
    values.push(filter.paymentMethod)
  }
  const search = filter.search?.trim()
  if (search) {
    clauses.push('(category LIKE ? COLLATE NOCASE OR note LIKE ? COLLATE NOCASE)')
    values.push(`%${search}%`, `%${search}%`)
  }
  return database.getAllAsync<CashbookEntry>(
    `SELECT
       id,
       entry_type AS entryType,
       source,
       category,
       amount_minor AS amountMinor,
       note,
       COALESCE(payment_method, 'cash') AS paymentMethod,
       mno_provider AS mnoProvider,
       transfer_target_account AS transferTargetAccount,
       transfer_pair_id AS transferPairId,
       created_at AS createdAt
     FROM cashbook_entries
     WHERE ${clauses.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT 250`,
    ...values,
  )
}

export async function exportCashbookPdf(
  entries: CashbookEntry[],
  businessName: string,
  totals: { incomeMinor: number; expenseMinor: number; balanceMinor: number },
  language: 'sw' | 'en' = 'sw',
): Promise<void> {
  const sw = language === 'sw'
  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>${sw ? 'Ripoti ya Daftari la Fedha (Cashbook)' : 'Cashbook Financial Report'}</title>
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #17191C; padding: 20px; }
          .header { display: flex; justify-content: space-between; border-bottom: 2px solid #FF6A00; padding-bottom: 12px; margin-bottom: 20px; }
          .title { font-size: 20px; font-weight: bold; color: #FF6A00; }
          .meta { font-size: 12px; color: #667085; }
          .grid { display: flex; gap: 15px; margin-bottom: 20px; }
          .card { flex: 1; background: #FFF5EC; padding: 12px; border-radius: 8px; border: 1px solid #F9D7BB; }
          .card-title { font-size: 11px; color: #8E4B19; font-weight: bold; text-transform: uppercase; }
          .card-val { font-size: 16px; font-weight: bold; color: #17191C; margin-top: 4px; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th { background: #F6F7F9; text-align: left; padding: 8px; font-size: 11px; color: #667085; border-bottom: 1px solid #E4E7EC; }
          td { padding: 8px; font-size: 12px; border-bottom: 1px solid #E4E7EC; }
          .income { color: #067647; font-weight: bold; }
          .expense { color: #B42318; font-weight: bold; }
          .number { text-align: right; }
          .footer { margin-top: 30px; font-size: 11px; color: #667085; text-align: center; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="title">${businessName}</div>
            <div class="meta">${sw ? 'RIPOTI YA DAFTARI LA FEDHA (CASHBOOK)' : 'CASHBOOK FINANCIAL STATEMENT'}</div>
          </div>
          <div style="text-align: right;">
            <div class="meta">${sw ? 'Tarehe:' : 'Date:'} ${new Date().toLocaleDateString()}</div>
          </div>
        </div>

        <div class="grid">
          <div class="card">
            <div class="card-title">${sw ? 'Jumla ya Mapato (Money In)' : 'Total Money In'}</div>
            <div class="card-val" style="color: #067647;">${formatTzs(totals.incomeMinor, language)}</div>
          </div>
          <div class="card">
            <div class="card-title">${sw ? 'Jumla ya Matumizi (Money Out)' : 'Total Money Out'}</div>
            <div class="card-val" style="color: #B42318;">${formatTzs(totals.expenseMinor, language)}</div>
          </div>
          <div class="card">
            <div class="card-title">${sw ? 'Salio la Kasia (Net Cash)' : 'Net Closing Cash'}</div>
            <div class="card-val">${formatTzs(totals.balanceMinor, language)}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>${sw ? 'Tarehe' : 'Date'}</th>
              <th>${sw ? 'Aina' : 'Type'}</th>
              <th>${sw ? 'Akaunti' : 'Account'}</th>
              <th>${sw ? 'Kipengele' : 'Category'}</th>
              <th>${sw ? 'Maelezo' : 'Note'}</th>
              <th class="number">${sw ? 'Kiasi' : 'Amount'}</th>
            </tr>
          </thead>
          <tbody>
            ${entries.map((e) => `
              <tr>
                <td>${new Date(e.createdAt).toLocaleString()}</td>
                <td class="${e.entryType === 'income' ? 'income' : 'expense'}">${e.entryType.toUpperCase()}</td>
                <td>${e.paymentMethod.toUpperCase()}${e.mnoProvider ? ` (${e.mnoProvider})` : ''}</td>
                <td>${e.category}</td>
                <td>${e.note || '-'}</td>
                <td class="number ${e.entryType === 'income' ? 'income' : 'expense'}">
                  ${e.entryType === 'income' ? '+' : '-'}${formatTzs(e.amountMinor, language)}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="footer">
          ShopFlow Offline-First Business Management • ${sw ? 'Ripoti Halali' : 'Official Financial Statement'}
        </div>
      </body>
    </html>
  `

  const { uri } = await Print.printToFileAsync({ html })
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Cashbook Report PDF' })
}

export function cashbookEntriesToCsv(entries: CashbookEntry[]): string {
  const fields: Array<keyof CashbookEntry> = ['createdAt', 'entryType', 'paymentMethod', 'source', 'category', 'amountMinor', 'note']
  const quote = (value: string | number) => {
    const text = String(value)
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  return [
    fields.join(','),
    ...entries.map((entry) => fields.map((field) => quote(entry[field] ?? '')).join(',')),
  ].join('\r\n')
}

async function assertCashbookPermission(
  database: SQLiteDatabase,
  workspace: Workspace,
): Promise<void> {
  if (workspace.role === 'owner') return
  const allowed = await database.getFirstAsync<{ allowed: number }>(
    `SELECT 1 AS allowed
     FROM user_store_permissions
     WHERE business_id = ? AND store_id = ? AND user_id = ?
       AND permission IN ('sell', 'manage_inventory', 'view_reports', 'manage_settings', 'manage_finance')
     LIMIT 1`,
    workspace.businessId,
    workspace.storeId,
    workspace.userId,
  )
  if (!allowed) {
    throw new Error('You do not have permission to view cashbook entries in the selected store.')
  }
}

export async function createManualCashbookEntry(
  database: SQLiteDatabase,
  workspace: Workspace,
  input: {
    entryType: CashbookEntryType
    category: string
    amountMinor: number
    note: string
    paymentMethod?: PaymentAccountCategory
    mnoProvider?: string
  },
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, [
    'manage_finance',
    input.entryType === 'income' ? 'sell' : 'manage_inventory',
  ])
  const category = input.category.trim()
  const note = input.note.trim()
  if (!['income', 'expense'].includes(input.entryType)) throw new Error('Choose income or expense.')
  if (category.length < 2 || category.length > 60) throw new Error('Category must be 2 to 60 characters.')
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('Enter a positive whole TZS amount.')
  }
  if (note.length > 240) throw new Error('Note must be at most 240 characters.')

  await withDatabaseTransaction(database, async (transaction) => {
    await writeCashbookEntry(transaction, workspace, {
      entryType: input.entryType,
      source: 'manual',
      category,
      amountMinor: input.amountMinor,
      note,
      paymentMethod: input.paymentMethod ?? 'cash',
      mnoProvider: input.mnoProvider,
      referenceId: null,
      createdAt: new Date().toISOString(),
    }, createId)
  })
}

export async function writeCashbookEntry(
  transaction: SQLiteDatabase,
  workspace: Workspace,
  input: {
    entryType: CashbookEntryType
    source: CashbookSource
    category: string
    amountMinor: number
    note?: string
    paymentMethod?: PaymentAccountCategory
    mnoProvider?: string
    transferTargetAccount?: PaymentAccountCategory
    transferPairId?: string
    referenceId?: string | null
    createdAt: string
  },
  createId: () => string,
): Promise<void> {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error('Cashbook entries require a positive whole TZS amount.')
  }
  const entryId = createId()
  const outboxId = createId()
  const note = input.note ?? ''
  const method = input.paymentMethod ?? 'cash'

  await transaction.runAsync(
    `INSERT INTO cashbook_entries
       (id, business_id, store_id, entry_type, source, category, amount_minor, note,
        payment_method, mno_provider, transfer_target_account, transfer_pair_id, reference_id, actor_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    entryId,
    workspace.businessId,
    workspace.storeId,
    input.entryType,
    input.source,
    input.category,
    input.amountMinor,
    note,
    method,
    input.mnoProvider ?? null,
    input.transferTargetAccount ?? null,
    input.transferPairId ?? null,
    input.referenceId ?? null,
    workspace.userId,
    input.createdAt,
  )
  const payload = JSON.stringify({
    clientId: outboxId,
    businessId: workspace.businessId,
    storeId: workspace.storeId,
    actorId: workspace.userId,
    entryId,
    ...input,
    paymentMethod: method,
    note,
  })
  await transaction.runAsync(
    `INSERT INTO outbox
       (id, client_id, business_id, entity_type, entity_id, operation, payload_json, created_at)
     VALUES (?, ?, ?, 'cashbook_entry', ?, 'create', ?, ?)`,
    outboxId,
    outboxId,
    workspace.businessId,
    entryId,
    payload,
    input.createdAt,
  )
}

export async function getLocalReport(
  database: SQLiteDatabase,
  workspace: Workspace,
  days: 7 | 30 | 90 = 30,
): Promise<LocalReport> {
  await assertPermission(database, workspace, 'view_reports')
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
  const [sales, cashbook, debts, payables, topProducts] = await Promise.all([
    database.getFirstAsync<{ total: number; count: number }>(
      `SELECT COALESCE(SUM(total_minor), 0) AS total, COUNT(*) AS count
       FROM sales
       WHERE business_id = ? AND store_id = ? AND created_at >= ?`,
      workspace.businessId,
      workspace.storeId,
      since,
    ),
    database.getFirstAsync<{ income: number; expense: number }>(
      `SELECT COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount_minor ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount_minor ELSE 0 END), 0) AS expense
       FROM cashbook_entries
       WHERE business_id = ? AND store_id = ? AND created_at >= ?`,
      workspace.businessId,
      workspace.storeId,
      since,
    ),
    database.getFirstAsync<{ balance: number }>(
      `SELECT COALESCE(SUM(CASE WHEN entry_type = 'debt' THEN amount_minor ELSE -amount_minor END), 0) AS balance
       FROM customer_ledger WHERE business_id = ? AND store_id = ?`,
      workspace.businessId,
      workspace.storeId,
    ),
    database.getFirstAsync<{ balance: number }>(
      `SELECT COALESCE(SUM(CASE WHEN entry_type = 'bill' THEN amount_minor ELSE -amount_minor END), 0) AS balance
       FROM supplier_ledger WHERE business_id = ? AND store_id = ?`,
      workspace.businessId,
      workspace.storeId,
    ),
    database.getAllAsync<{ name: string; quantity: number; totalMinor: number }>(
      `SELECT product_name_snapshot AS name, SUM(quantity) AS quantity,
         SUM(line_total_minor) AS totalMinor
       FROM sale_items
       JOIN sales ON sales.id = sale_items.sale_id
       WHERE sales.business_id = ? AND sales.store_id = ? AND sales.created_at >= ?
       GROUP BY product_name_snapshot
       ORDER BY quantity DESC, totalMinor DESC
       LIMIT 5`,
      workspace.businessId,
      workspace.storeId,
      since,
    ),
  ])
  const incomeMinor = Number(cashbook?.income ?? 0)
  const expenseMinor = Number(cashbook?.expense ?? 0)
  return {
    days,
    salesTotalMinor: Number(sales?.total ?? 0),
    salesCount: Number(sales?.count ?? 0),
    incomeMinor,
    expenseMinor,
    netCashMinor: incomeMinor - expenseMinor,
    customerDebtMinor: Number(debts?.balance ?? 0),
    supplierPayableMinor: Number(payables?.balance ?? 0),
    topProducts: topProducts.map((item) => ({
      name: item.name,
      quantity: Number(item.quantity),
      totalMinor: Number(item.totalMinor),
    })),
  }
}
