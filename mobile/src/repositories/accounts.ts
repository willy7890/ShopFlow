import type { SQLiteDatabase } from 'expo-sqlite'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import { withDatabaseTransaction } from '../database/transactions.ts'
import { accountInput } from '../domain/validation.ts'
import { formatTzs } from '../domain/money.ts'
import { writeCashbookEntry } from './cashbook.ts'
import type { Workspace } from './workspace.ts'
import { assertActiveWorkspace, assertAnyPermission } from './workspace.ts'

export type CustomerType = 'regular' | 'wholesale' | 'retail' | 'credit'

export interface CustomerAccount {
  id: string
  name: string
  phone: string
  altPhone: string
  email: string
  address: string
  customerType: CustomerType
  notes: string
  isActive: number
  createdAt: string
  balanceMinor: number
  totalPurchasesMinor: number
  totalPaidMinor: number
  refundDueMinor: number
}

export interface SupplierAccount {
  id: string
  name: string
  phone: string
  isActive: number
  createdAt: string
  balanceMinor: number
}

export interface AccountLedgerEntry {
  id: string
  entryType: 'debt' | 'payment' | 'bill'
  amountMinor: number
  note: string
  reference?: string
  createdAt: string
}

export interface ChangeRefund {
  id: string
  saleId: string
  customerId: string | null
  customerName: string
  saleTotalMinor: number
  amountReceivedMinor: number
  changeDueMinor: number
  changeReturnedMinor: number
  outstandingRefundMinor: number
  status: 'returned' | 'partially_returned' | 'pending'
  createdAt: string
  updatedAt: string
}

export interface CustomerStatementData {
  customer: CustomerAccount
  periodStart: string
  periodEnd: string
  openingBalanceMinor: number
  closingBalanceMinor: number
  totalDebitsMinor: number
  totalCreditsMinor: number
  entries: Array<{
    id: string
    date: string
    reference: string
    description: string
    debitMinor: number
    creditMinor: number
    runningBalanceMinor: number
  }>
}

export async function listCustomers(
  database: SQLiteDatabase,
  workspace: Workspace,
  includeArchived = false,
): Promise<CustomerAccount[]> {
  await assertActiveWorkspace(database, workspace)
  await assertAnyPermission(database, workspace, ['sell', 'manage_customers'])
  return database.getAllAsync<CustomerAccount>(
    `SELECT
       c.id,
       c.name,
       COALESCE(c.phone, '') AS phone,
       COALESCE(c.alt_phone, '') AS altPhone,
       COALESCE(c.email, '') AS email,
       COALESCE(c.address, '') AS address,
       COALESCE(c.customer_type, 'regular') AS customerType,
       COALESCE(c.notes, '') AS notes,
       c.is_active AS isActive,
       c.created_at AS createdAt,
       COALESCE(SUM(CASE
         WHEN cl.entry_type = 'debt' THEN cl.amount_minor
         ELSE -cl.amount_minor
       END), 0) AS balanceMinor,
       COALESCE(SUM(CASE WHEN cl.entry_type = 'debt' THEN cl.amount_minor ELSE 0 END), 0) AS totalPurchasesMinor,
       COALESCE(SUM(CASE WHEN cl.entry_type = 'payment' THEN cl.amount_minor ELSE 0 END), 0) AS totalPaidMinor,
       COALESCE((
         SELECT SUM(cr.change_due_minor - cr.change_returned_minor)
         FROM change_refunds cr
         WHERE cr.customer_id = c.id AND cr.business_id = ? AND cr.store_id = ? AND cr.status != 'returned'
       ), 0) AS refundDueMinor
     FROM customers c
     LEFT JOIN customer_ledger cl ON cl.customer_id = c.id
       AND cl.business_id = ? AND cl.store_id = ?
     WHERE c.business_id = ? AND (? = 1 OR c.is_active = 1)
     GROUP BY c.id
     ORDER BY c.name COLLATE NOCASE`,
    workspace.businessId,
    workspace.storeId,
    workspace.businessId,
    workspace.storeId,
    workspace.businessId,
    includeArchived ? 1 : 0,
  )
}

export async function createCustomer(
  database: SQLiteDatabase,
  workspace: Workspace,
  input: {
    name: string
    phone?: string
    altPhone?: string
    email?: string
    address?: string
    customerType?: CustomerType
    notes?: string
  },
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['sell', 'manage_customers'])
  const parsed = accountInput.safeParse({ name: input.name, phone: input.phone })
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Customer details are invalid.')
  const id = createId()
  const now = new Date().toISOString()
  await withDatabaseTransaction(database, async (transaction) => {
    await transaction.runAsync(
      `INSERT INTO customers
         (id, business_id, name, phone, alt_phone, email, address, customer_type, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      workspace.businessId,
      parsed.data.name,
      parsed.data.phone ?? '',
      input.altPhone?.trim() ?? '',
      input.email?.trim() ?? '',
      input.address?.trim() ?? '',
      input.customerType ?? 'regular',
      input.notes?.trim() ?? '',
      now,
    )
    await addOutbox(transaction, workspace, id, 'customer', {
      id,
      name: parsed.data.name,
      phone: parsed.data.phone ?? '',
      altPhone: input.altPhone?.trim() ?? '',
      email: input.email?.trim() ?? '',
      address: input.address?.trim() ?? '',
      customerType: input.customerType ?? 'regular',
      notes: input.notes?.trim() ?? '',
      createdAt: now,
    }, now)
  })
}

export async function updateCustomer(
  database: SQLiteDatabase,
  workspace: Workspace,
  customerId: string,
  input: {
    name: string
    phone?: string
    altPhone?: string
    email?: string
    address?: string
    customerType?: CustomerType
    notes?: string
  },
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['sell', 'manage_customers'])
  const parsed = accountInput.safeParse({ name: input.name, phone: input.phone })
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Customer details are invalid.')
  const now = new Date().toISOString()
  await withDatabaseTransaction(database, async (transaction) => {
    const result = await transaction.runAsync(
      `UPDATE customers
       SET name = ?, phone = ?, alt_phone = ?, email = ?, address = ?, customer_type = ?, notes = ?
       WHERE id = ? AND business_id = ? AND is_active = 1`,
      parsed.data.name,
      parsed.data.phone ?? '',
      input.altPhone?.trim() ?? '',
      input.email?.trim() ?? '',
      input.address?.trim() ?? '',
      input.customerType ?? 'regular',
      input.notes?.trim() ?? '',
      customerId,
      workspace.businessId,
    )
    if (result.changes !== 1) throw new Error('The active customer is not available in this business.')
    await writeAccountUpdate(transaction, workspace, customerId, 'customer_update', {
      id: customerId,
      name: parsed.data.name,
      phone: parsed.data.phone ?? '',
      altPhone: input.altPhone?.trim() ?? '',
      email: input.email?.trim() ?? '',
      address: input.address?.trim() ?? '',
      customerType: input.customerType ?? 'regular',
      notes: input.notes?.trim() ?? '',
      isActive: true,
      createdAt: now,
    }, createId, now)
  })
}

export async function setCustomerArchived(
  database: SQLiteDatabase,
  workspace: Workspace,
  customerId: string,
  archived: boolean,
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['sell', 'manage_customers'])
  const now = new Date().toISOString()
  await withDatabaseTransaction(database, async (transaction) => {
    const result = await transaction.runAsync(
      'UPDATE customers SET is_active = ? WHERE id = ? AND business_id = ?',
      archived ? 0 : 1,
      customerId,
      workspace.businessId,
    )
    if (result.changes !== 1) throw new Error('The customer is not available in this business.')
    await writeAccountUpdate(transaction, workspace, customerId, 'customer_update', {
      id: customerId,
      isActive: !archived,
      createdAt: now,
    }, createId, now)
  })
}

export async function listCustomerLedgerEntries(
  database: SQLiteDatabase,
  workspace: Workspace,
  customerId: string,
): Promise<AccountLedgerEntry[]> {
  await assertActiveWorkspace(database, workspace)
  await assertAnyPermission(database, workspace, ['sell', 'manage_customers'])
  const customer = await database.getFirstAsync<{ id: string }>(
    'SELECT id FROM customers WHERE id = ? AND business_id = ?',
    customerId,
    workspace.businessId,
  )
  if (!customer) throw new Error('The selected customer is not available in this business.')
  return database.getAllAsync<AccountLedgerEntry>(
    `SELECT id, entry_type AS entryType, amount_minor AS amountMinor, note, created_at AS createdAt
     FROM customer_ledger
     WHERE business_id = ? AND store_id = ? AND customer_id = ?
     ORDER BY created_at DESC, id DESC`,
    workspace.businessId,
    workspace.storeId,
    customerId,
  )
}

export async function recordCustomerPayment(
  database: SQLiteDatabase,
  workspace: Workspace,
  customerId: string,
  amountMinor: number,
  note: string,
  paymentMethod: 'cash' | 'mobile_money' | 'bank' | 'other',
  mnoProvider: string | undefined,
  reference: string,
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['sell', 'manage_customers'])
  validateAmount(amountMinor)
  const entryId = createId()
  const outboxId = createId()
  const now = new Date().toISOString()
  const cleanNote = validateNote(note)
  const formattedRef = reference.trim() ? ` [Ref: ${reference.trim()}]` : ''
  const fullNote = `${cleanNote}${mnoProvider ? ` (${mnoProvider})` : ''}${formattedRef}`.trim()

  await withDatabaseTransaction(database, async (transaction) => {
    const customer = await transaction.getFirstAsync<{ id: string }>(
      'SELECT id FROM customers WHERE id = ? AND business_id = ? AND is_active = 1',
      customerId,
      workspace.businessId,
    )
    if (!customer) throw new Error('The selected customer is not available in this business.')
    const balance = await transaction.getFirstAsync<{ balanceMinor: number }>(
      `SELECT COALESCE(SUM(CASE
         WHEN entry_type = 'debt' THEN amount_minor ELSE -amount_minor
       END), 0) AS balanceMinor
       FROM customer_ledger
       WHERE business_id = ? AND store_id = ? AND customer_id = ?`,
      workspace.businessId,
      workspace.storeId,
      customerId,
    )
    if (!balance || amountMinor > balance.balanceMinor) {
      throw new Error('Customer payment cannot exceed the outstanding debt balance.')
    }
    await transaction.runAsync(
      `INSERT INTO customer_ledger
         (id, business_id, store_id, customer_id, entry_type, amount_minor, note, actor_id, created_at)
       VALUES (?, ?, ?, ?, 'payment', ?, ?, ?, ?)`,
      entryId,
      workspace.businessId,
      workspace.storeId,
      customerId,
      amountMinor,
      fullNote,
      workspace.userId,
      now,
    )
    await writeOutbox(transaction, workspace, outboxId, entryId, 'customer_ledger', {
      customerId,
      entryType: 'payment',
      amountMinor,
      note: fullNote,
      paymentMethod,
      mnoProvider,
      reference,
      createdAt: now,
    }, now)
    await writeCashbookEntry(transaction, workspace, {
      entryType: 'income',
      source: 'customer_collection',
      category: 'Customer collection',
      amountMinor,
      note: fullNote,
      referenceId: entryId,
      createdAt: now,
    }, createId)
  })
}

/**
 * Registers an opening/manual customer debt (money the customer owes the
 * business) without a POS sale. Exactly one of `customerId` (existing active
 * customer) or `newCustomer` must be supplied. The customer row (when new),
 * the single `debt` ledger entry and the sync outbox rows are written in one
 * transaction, so a failure cannot leave a customer with no debt or a debt
 * with no customer — and no cashbook entry is created, because no cash was
 * received. Balances are derived from the ledger, so existing customer
 * financial-history/statement views pick the entry up with no duplication.
 */
export async function recordCustomerDebt(
  database: SQLiteDatabase,
  workspace: Workspace,
  input: {
    customerId?: string
    newCustomer?: { name: string; phone?: string }
    amountMinor: number
    note: string
    reference?: string
  },
  createId: () => string,
): Promise<{ customerId: string; entryId: string }> {
  await assertAnyPermission(database, workspace, ['sell', 'manage_customers'])
  validateAmount(input.amountMinor)
  const cleanNote = validateNote(input.note)
  if (!cleanNote) throw new Error('Enter the debt details (reason for the credit).')
  const reference = input.reference?.trim() ?? ''
  if (reference.length > 120) throw new Error('Reference must be at most 120 characters.')
  const fullNote = `${cleanNote}${reference ? ` [Ref: ${reference}]` : ''}`.trim()

  const hasExisting = Boolean(input.customerId?.trim())
  const hasNew = Boolean(input.newCustomer)
  if (hasExisting === hasNew) {
    throw new Error('Select an existing customer or register a new customer.')
  }
  let parsedNewCustomer: ReturnType<typeof accountInput.safeParse> | null = null
  if (hasNew) {
    parsedNewCustomer = accountInput.safeParse({
      name: input.newCustomer!.name,
      phone: input.newCustomer!.phone,
    })
    if (!parsedNewCustomer.success) {
      throw new Error(parsedNewCustomer.error.issues[0]?.message ?? 'Customer details are invalid.')
    }
  }

  const entryId = createId()
  const outboxId = createId()
  const now = new Date().toISOString()
  let customerId = input.customerId?.trim() ?? ''

  await withDatabaseTransaction(database, async (transaction) => {
    if (parsedNewCustomer?.success) {
      customerId = createId()
      await transaction.runAsync(
        `INSERT INTO customers
           (id, business_id, name, phone, alt_phone, email, address, customer_type, notes, created_at)
         VALUES (?, ?, ?, ?, '', '', '', 'credit', '', ?)`,
        customerId,
        workspace.businessId,
        parsedNewCustomer.data.name,
        parsedNewCustomer.data.phone ?? '',
        now,
      )
      await addOutbox(transaction, workspace, customerId, 'customer', {
        id: customerId,
        name: parsedNewCustomer.data.name,
        phone: parsedNewCustomer.data.phone ?? '',
        altPhone: '',
        email: '',
        address: '',
        customerType: 'credit',
        notes: '',
        createdAt: now,
      }, now)
    } else {
      const customer = await transaction.getFirstAsync<{ id: string }>(
        'SELECT id FROM customers WHERE id = ? AND business_id = ? AND is_active = 1',
        customerId,
        workspace.businessId,
      )
      if (!customer) throw new Error('The selected customer is not available in this business.')
    }
    await transaction.runAsync(
      `INSERT INTO customer_ledger
         (id, business_id, store_id, customer_id, entry_type, amount_minor, note, actor_id, created_at)
       VALUES (?, ?, ?, ?, 'debt', ?, ?, ?, ?)`,
      entryId,
      workspace.businessId,
      workspace.storeId,
      customerId,
      input.amountMinor,
      fullNote,
      workspace.userId,
      now,
    )
    await writeOutbox(transaction, workspace, outboxId, entryId, 'customer_ledger', {
      customerId,
      entryType: 'debt',
      amountMinor: input.amountMinor,
      note: fullNote,
      reference,
      createdAt: now,
    }, now)
  })
  return { customerId, entryId }
}

// SUPPLIER FUNCTIONS
export async function listSuppliers(
  database: SQLiteDatabase,
  workspace: Workspace,
  includeArchived = false,
): Promise<SupplierAccount[]> {
  await assertActiveWorkspace(database, workspace)
  await assertAnyPermission(database, workspace, ['manage_inventory', 'manage_suppliers'])
  return database.getAllAsync<SupplierAccount>(
    `SELECT suppliers.id, suppliers.name, suppliers.phone, suppliers.is_active AS isActive,
       suppliers.created_at AS createdAt,
       COALESCE(SUM(CASE
         WHEN supplier_ledger.entry_type = 'bill' THEN supplier_ledger.amount_minor
         ELSE -supplier_ledger.amount_minor
       END), 0) AS balanceMinor
     FROM suppliers
     LEFT JOIN supplier_ledger ON supplier_ledger.supplier_id = suppliers.id
       AND supplier_ledger.business_id = ? AND supplier_ledger.store_id = ?
     WHERE suppliers.business_id = ? AND (? = 1 OR suppliers.is_active = 1)
     GROUP BY suppliers.id
     ORDER BY suppliers.name COLLATE NOCASE`,
    workspace.businessId,
    workspace.storeId,
    workspace.businessId,
    includeArchived ? 1 : 0,
  )
}

export async function createSupplier(
  database: SQLiteDatabase,
  workspace: Workspace,
  input: { name: string; phone?: string },
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['manage_inventory', 'manage_suppliers'])
  const parsed = accountInput.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Supplier details are invalid.')
  const id = createId()
  const now = new Date().toISOString()
  await withDatabaseTransaction(database, async (transaction) => {
    await transaction.runAsync(
      'INSERT INTO suppliers (id, business_id, name, phone, created_at) VALUES (?, ?, ?, ?, ?)',
      id,
      workspace.businessId,
      parsed.data.name,
      parsed.data.phone ?? '',
      now,
    )
    await addOutbox(transaction, workspace, id, 'supplier', {
      id,
      name: parsed.data.name,
      phone: parsed.data.phone ?? '',
      createdAt: now,
    }, now)
  })
}

export async function updateSupplier(
  database: SQLiteDatabase,
  workspace: Workspace,
  supplierId: string,
  input: { name: string; phone?: string },
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['manage_inventory', 'manage_suppliers'])
  const parsed = accountInput.safeParse(input)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Supplier details are invalid.')
  const now = new Date().toISOString()
  await withDatabaseTransaction(database, async (transaction) => {
    const result = await transaction.runAsync(
      `UPDATE suppliers SET name = ?, phone = ?
       WHERE id = ? AND business_id = ? AND is_active = 1`,
      parsed.data.name,
      parsed.data.phone ?? '',
      supplierId,
      workspace.businessId,
    )
    if (result.changes !== 1) throw new Error('The active supplier is not available in this business.')
    await writeAccountUpdate(transaction, workspace, supplierId, 'supplier_update', {
      id: supplierId,
      name: parsed.data.name,
      phone: parsed.data.phone ?? '',
      isActive: true,
      createdAt: now,
    }, createId, now)
  })
}

export async function setSupplierArchived(
  database: SQLiteDatabase,
  workspace: Workspace,
  supplierId: string,
  archived: boolean,
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['manage_inventory', 'manage_suppliers'])
  const now = new Date().toISOString()
  await withDatabaseTransaction(database, async (transaction) => {
    const result = await transaction.runAsync(
      'UPDATE suppliers SET is_active = ? WHERE id = ? AND business_id = ?',
      archived ? 0 : 1,
      supplierId,
      workspace.businessId,
    )
    if (result.changes !== 1) throw new Error('The supplier is not available in this business.')
    await writeAccountUpdate(transaction, workspace, supplierId, 'supplier_update', {
      id: supplierId,
      isActive: !archived,
      createdAt: now,
    }, createId, now)
  })
}

export async function listSupplierLedgerEntries(
  database: SQLiteDatabase,
  workspace: Workspace,
  supplierId: string,
): Promise<AccountLedgerEntry[]> {
  await assertActiveWorkspace(database, workspace)
  await assertAnyPermission(database, workspace, ['manage_inventory', 'manage_suppliers'])
  await assertSupplierExists(database, workspace.businessId, supplierId)
  return database.getAllAsync<AccountLedgerEntry>(
    `SELECT id, entry_type AS entryType, amount_minor AS amountMinor, note, created_at AS createdAt
     FROM supplier_ledger
     WHERE business_id = ? AND store_id = ? AND supplier_id = ?
     ORDER BY created_at DESC, id DESC`,
    workspace.businessId,
    workspace.storeId,
    supplierId,
  )
}

export async function recordSupplierBill(
  database: SQLiteDatabase,
  workspace: Workspace,
  supplierId: string,
  amountMinor: number,
  note: string,
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['manage_inventory', 'manage_suppliers'])
  validateAmount(amountMinor)
  const entryId = createId()
  const outboxId = createId()
  const now = new Date().toISOString()
  const cleanNote = validateNote(note)
  await withDatabaseTransaction(database, async (transaction) => {
    await assertSupplierExists(transaction, workspace.businessId, supplierId, true)
    await transaction.runAsync(
      `INSERT INTO supplier_ledger
         (id, business_id, store_id, supplier_id, entry_type, amount_minor, note, actor_id, created_at)
       VALUES (?, ?, ?, ?, 'bill', ?, ?, ?, ?)`,
      entryId,
      workspace.businessId,
      workspace.storeId,
      supplierId,
      amountMinor,
      cleanNote,
      workspace.userId,
      now,
    )
    await writeOutbox(transaction, workspace, outboxId, entryId, 'supplier_ledger', {
      supplierId,
      entryType: 'bill',
      amountMinor,
      note: cleanNote,
      createdAt: now,
    }, now)
  })
}

export async function recordSupplierPayment(
  database: SQLiteDatabase,
  workspace: Workspace,
  supplierId: string,
  amountMinor: number,
  note: string,
  paymentMethod: 'cash' | 'mobile_money' | 'bank' | 'other',
  reference: string,
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['manage_inventory', 'manage_suppliers'])
  validateAmount(amountMinor)
  const entryId = createId()
  const outboxId = createId()
  const now = new Date().toISOString()
  const cleanNote = validateNote(note)
  const fullNote = `${cleanNote}${reference.trim() ? ` [Ref: ${reference.trim()}]` : ''}`.trim()
  await withDatabaseTransaction(database, async (transaction) => {
    await assertSupplierExists(transaction, workspace.businessId, supplierId, true)
    const balance = await transaction.getFirstAsync<{ balanceMinor: number }>(
      `SELECT COALESCE(SUM(CASE
         WHEN entry_type = 'bill' THEN amount_minor ELSE -amount_minor
       END), 0) AS balanceMinor
       FROM supplier_ledger
       WHERE business_id = ? AND store_id = ? AND supplier_id = ?`,
      workspace.businessId,
      workspace.storeId,
      supplierId,
    )
    if (!balance || amountMinor > balance.balanceMinor) {
      throw new Error('Supplier payment cannot exceed the outstanding balance.')
    }
    await transaction.runAsync(
      `INSERT INTO supplier_ledger
         (id, business_id, store_id, supplier_id, entry_type, amount_minor, note, actor_id, created_at)
       VALUES (?, ?, ?, ?, 'payment', ?, ?, ?, ?)`,
      entryId,
      workspace.businessId,
      workspace.storeId,
      supplierId,
      amountMinor,
      fullNote,
      workspace.userId,
      now,
    )
    await writeOutbox(transaction, workspace, outboxId, entryId, 'supplier_ledger', {
      supplierId,
      entryType: 'payment',
      amountMinor,
      note: fullNote,
      paymentMethod,
      reference,
      createdAt: now,
    }, now)
    await writeCashbookEntry(transaction, workspace, {
      entryType: 'expense',
      source: 'supplier_payment',
      category: 'Supplier payment',
      amountMinor,
      note: fullNote,
      referenceId: entryId,
      createdAt: now,
    }, createId)
  })
}

// CHANGE & REFUNDS FUNCTIONS
export async function listChangeRefunds(
  database: SQLiteDatabase,
  workspace: Workspace,
  statusFilter?: 'all' | 'pending' | 'partially_returned' | 'returned',
): Promise<ChangeRefund[]> {
  await assertActiveWorkspace(database, workspace)
  return database.getAllAsync<ChangeRefund>(
    `SELECT
       cr.id,
       cr.sale_id AS saleId,
       cr.customer_id AS customerId,
       COALESCE(c.name, 'Walk-in Customer') AS customerName,
       cr.sale_total_minor AS saleTotalMinor,
       cr.amount_received_minor AS amountReceivedMinor,
       cr.change_due_minor AS changeDueMinor,
       cr.change_returned_minor AS changeReturnedMinor,
       (cr.change_due_minor - cr.change_returned_minor) AS outstandingRefundMinor,
       cr.status,
       cr.created_at AS createdAt,
       cr.updated_at AS updatedAt
     FROM change_refunds cr
     LEFT JOIN customers c ON c.id = cr.customer_id
     WHERE cr.business_id = ? AND cr.store_id = ?
       AND (? IS NULL OR ? = 'all' OR cr.status = ?)
     ORDER BY cr.created_at DESC`,
    workspace.businessId,
    workspace.storeId,
    statusFilter ?? null,
    statusFilter ?? null,
    statusFilter ?? null,
  )
}

export async function recordChangeReturnPayment(
  database: SQLiteDatabase,
  workspace: Workspace,
  refundId: string,
  amountMinor: number,
  paymentMethod: 'cash' | 'mobile_money' | 'bank' | 'other',
  mnoProvider: string | undefined,
  reference: string,
  createId: () => string,
): Promise<void> {
  await assertAnyPermission(database, workspace, ['sell', 'manage_customers', 'manage_finance'])
  validateAmount(amountMinor)
  const now = new Date().toISOString()
  const paymentId = createId()

  await withDatabaseTransaction(database, async (transaction) => {
    const refund = await transaction.getFirstAsync<ChangeRefund>(
      `SELECT id, sale_id AS saleId, change_due_minor AS changeDueMinor, change_returned_minor AS changeReturnedMinor
       FROM change_refunds
       WHERE id = ? AND business_id = ? AND store_id = ?`,
      refundId,
      workspace.businessId,
      workspace.storeId,
    )
    if (!refund) throw new Error('The refund record was not found.')
    const remaining = refund.changeDueMinor - refund.changeReturnedMinor
    if (amountMinor > remaining) {
      throw new Error('Return amount cannot exceed the remaining outstanding change refund balance.')
    }

    const nextReturned = refund.changeReturnedMinor + amountMinor
    const nextStatus = nextReturned >= refund.changeDueMinor ? 'returned' : 'partially_returned'

    await transaction.runAsync(
      `UPDATE change_refunds
       SET change_returned_minor = ?, status = ?, updated_at = ?
       WHERE id = ?`,
      nextReturned,
      nextStatus,
      now,
      refundId,
    )

    await transaction.runAsync(
      `INSERT INTO change_refund_payments
         (id, business_id, store_id, refund_id, amount_minor, payment_method, mno_provider, reference, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      paymentId,
      workspace.businessId,
      workspace.storeId,
      refundId,
      amountMinor,
      paymentMethod,
      mnoProvider ?? null,
      reference.trim(),
      workspace.userId,
      now,
    )

    const note = `Change refund returned (${paymentMethod}${mnoProvider ? `-${mnoProvider}` : ''}) [Sale: ${refund.saleId}]`
    await writeCashbookEntry(transaction, workspace, {
      entryType: 'expense',
      source: 'manual',
      category: 'Customer Change Refund',
      amountMinor,
      note,
      referenceId: paymentId,
      createdAt: now,
    }, createId)
  })
}

// CUSTOMER STATEMENT GENERATION & EXPORT
export async function generateCustomerStatementData(
  database: SQLiteDatabase,
  workspace: Workspace,
  customerId: string,
  startDateIso?: string,
  endDateIso?: string,
): Promise<CustomerStatementData> {
  await assertActiveWorkspace(database, workspace)
  const customer = await database.getFirstAsync<CustomerAccount>(
    `SELECT id, name, COALESCE(phone, '') AS phone, COALESCE(alt_phone, '') AS altPhone,
            COALESCE(email, '') AS email, COALESCE(address, '') AS address,
            COALESCE(customer_type, 'regular') AS customerType, COALESCE(notes, '') AS notes,
            is_active AS isActive, created_at AS createdAt, 0 AS balanceMinor,
            0 AS totalPurchasesMinor, 0 AS totalPaidMinor, 0 AS refundDueMinor
     FROM customers WHERE id = ? AND business_id = ?`,
    customerId,
    workspace.businessId,
  )
  if (!customer) throw new Error('Customer not found.')

  const start = startDateIso ?? '1970-01-01'
  const end = endDateIso ?? '2099-12-31'

  const openingRow = await database.getFirstAsync<{ openingMinor: number }>(
    `SELECT COALESCE(SUM(CASE WHEN entry_type = 'debt' THEN amount_minor ELSE -amount_minor END), 0) AS openingMinor
     FROM customer_ledger
     WHERE business_id = ? AND store_id = ? AND customer_id = ? AND created_at < ?`,
    workspace.businessId,
    workspace.storeId,
    customerId,
    start,
  )
  const openingBalanceMinor = openingRow?.openingMinor ?? 0

  const rawEntries = await database.getAllAsync<{
    id: string
    entry_type: 'debt' | 'payment'
    amount_minor: number
    note: string
    created_at: string
  }>(
    `SELECT id, entry_type, amount_minor, note, created_at
     FROM customer_ledger
     WHERE business_id = ? AND store_id = ? AND customer_id = ?
       AND created_at >= ? AND created_at <= ?
     ORDER BY created_at ASC, id ASC`,
    workspace.businessId,
    workspace.storeId,
    customerId,
    start,
    end,
  )

  let running = openingBalanceMinor
  let totalDebits = 0
  let totalCredits = 0

  const entries = rawEntries.map((row) => {
    const isDebt = row.entry_type === 'debt'
    const debit = isDebt ? row.amount_minor : 0
    const credit = !isDebt ? row.amount_minor : 0
    running += debit - credit
    totalDebits += debit
    totalCredits += credit

    return {
      id: row.id,
      date: new Date(row.created_at).toLocaleDateString(),
      reference: row.id.slice(0, 8).toUpperCase(),
      description: row.note || (isDebt ? 'Credit Sale / Debt' : 'Customer Payment'),
      debitMinor: debit,
      creditMinor: credit,
      runningBalanceMinor: running,
    }
  })

  return {
    customer,
    periodStart: start === '1970-01-01' ? 'All Time' : start,
    periodEnd: end === '2099-12-31' ? 'Present' : end,
    openingBalanceMinor,
    closingBalanceMinor: running,
    totalDebitsMinor: totalDebits,
    totalCreditsMinor: totalCredits,
    entries,
  }
}

export async function exportCustomerStatementPdf(
  data: CustomerStatementData,
  businessName: string,
  language: 'sw' | 'en' = 'sw',
): Promise<void> {
  const sw = language === 'sw'
  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <title>${sw ? 'Taarifa ya Akaunti ya Mteja' : 'Customer Account Statement'}</title>
        <style>
          body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #17191C; padding: 20px; }
          .header { display: flex; justify-content: space-between; border-bottom: 2px solid #FF6A00; padding-bottom: 12px; margin-bottom: 20px; }
          .title { font-size: 20px; font-weight: bold; color: #FF6A00; }
          .meta { font-size: 12px; color: #667085; }
          .section { margin-bottom: 20px; }
          .grid { display: flex; gap: 20px; margin-bottom: 15px; }
          .card { flex: 1; background: #FFF5EC; padding: 12px; border-radius: 8px; border: 1px solid #F9D7BB; }
          .card-title { font-size: 11px; color: #8E4B19; font-weight: bold; text-transform: uppercase; }
          .card-val { font-size: 16px; font-weight: bold; color: #17191C; margin-top: 4px; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th { background: #F6F7F9; text-align: left; padding: 8px; font-size: 11px; color: #667085; border-bottom: 1px solid #E4E7EC; }
          td { padding: 8px; font-size: 12px; border-bottom: 1px solid #E4E7EC; }
          .number { text-align: right; }
          .footer { margin-top: 30px; font-size: 11px; color: #667085; text-align: center; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="title">${businessName}</div>
            <div class="meta">${sw ? 'TAARIFA YA AKAUNTI YA MTEJA' : 'CUSTOMER STATEMENT OF ACCOUNT'}</div>
          </div>
          <div style="text-align: right;">
            <div class="meta">${sw ? 'Tarehe:' : 'Date:'} ${new Date().toLocaleDateString()}</div>
            <div class="meta">${sw ? 'Kipindi:' : 'Period:'} ${data.periodStart} - ${data.periodEnd}</div>
          </div>
        </div>

        <div class="section">
          <strong>${sw ? 'Taarifa za Mteja:' : 'Customer Information:'}</strong><br>
          ${data.customer.name}<br>
          ${sw ? 'Simu:' : 'Phone:'} ${data.customer.phone || 'N/A'}<br>
          ${data.customer.email ? `Email: ${data.customer.email}<br>` : ''}
          ${data.customer.address ? `${sw ? 'Anwani:' : 'Address:'} ${data.customer.address}` : ''}
        </div>

        <div class="grid">
          <div class="card">
            <div class="card-title">${sw ? 'Salio la Mwanzo' : 'Opening Balance'}</div>
            <div class="card-val">${formatTzs(data.openingBalanceMinor, language)}</div>
          </div>
          <div class="card">
            <div class="card-title">${sw ? 'Jumla ya Madeni' : 'Total Debits'}</div>
            <div class="card-val">${formatTzs(data.totalDebitsMinor, language)}</div>
          </div>
          <div class="card">
            <div class="card-title">${sw ? 'Jumla ya Malipo' : 'Total Credits'}</div>
            <div class="card-val">${formatTzs(data.totalCreditsMinor, language)}</div>
          </div>
          <div class="card">
            <div class="card-title">${sw ? 'Salio la Mwisho' : 'Closing Balance'}</div>
            <div class="card-val">${formatTzs(data.closingBalanceMinor, language)}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>${sw ? 'Tarehe' : 'Date'}</th>
              <th>${sw ? 'Kumbukumbu' : 'Ref'}</th>
              <th>${sw ? 'Maelezo' : 'Description'}</th>
              <th class="number">${sw ? 'Deni (Debit)' : 'Debit'}</th>
              <th class="number">${sw ? 'Malipo (Credit)' : 'Credit'}</th>
              <th class="number">${sw ? 'Salio' : 'Balance'}</th>
            </tr>
          </thead>
          <tbody>
            ${data.entries.map((e) => `
              <tr>
                <td>${e.date}</td>
                <td>${e.reference}</td>
                <td>${e.description}</td>
                <td class="number">${e.debitMinor > 0 ? formatTzs(e.debitMinor, language) : '-'}</td>
                <td class="number">${e.creditMinor > 0 ? formatTzs(e.creditMinor, language) : '-'}</td>
                <td class="number">${formatTzs(e.runningBalanceMinor, language)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="footer">
          ShopFlow Offline-First Business System • ${sw ? 'Taarifa Hii ni Halali' : 'Official Statement'}
        </div>
      </body>
    </html>
  `

  const { uri } = await Print.printToFileAsync({ html })
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Customer Statement PDF' })
}

// HELPER ASSERTIONS
async function assertSupplierExists(
  database: SQLiteDatabase,
  businessId: string,
  supplierId: string,
  requireActive = false,
): Promise<void> {
  const supplier = await database.getFirstAsync<{ id: string }>(
    `SELECT id FROM suppliers WHERE id = ? AND business_id = ?
     ${requireActive ? 'AND is_active = 1' : ''}`,
    supplierId,
    businessId,
  )
  if (!supplier) throw new Error('The selected supplier is not available in this business.')
}

function validateAmount(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Enter a positive whole TZS amount.')
  }
}

function validateNote(note: string): string {
  const cleanNote = note.trim()
  if (cleanNote.length > 240) throw new Error('Note must be at most 240 characters.')
  return cleanNote
}

async function addOutbox(
  transaction: SQLiteDatabase,
  workspace: Workspace,
  entityId: string,
  entityType: string,
  payload: object,
  createdAt: string,
): Promise<void> {
  await writeOutbox(transaction, workspace, entityId, entityId, entityType, payload, createdAt)
}

async function writeAccountUpdate(
  transaction: SQLiteDatabase,
  workspace: Workspace,
  entityId: string,
  entityType: 'customer_update' | 'supplier_update',
  payload: object,
  createId: () => string,
  createdAt: string,
): Promise<void> {
  const clientId = createId()
  await transaction.runAsync(
    `INSERT INTO outbox
       (id, client_id, business_id, entity_type, entity_id, operation, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, 'update', ?, ?)`,
    clientId,
    clientId,
    workspace.businessId,
    entityType,
    entityId,
    JSON.stringify({
      clientId,
      businessId: workspace.businessId,
      storeId: workspace.storeId,
      actorId: workspace.userId,
      ...payload,
    }),
    createdAt,
  )
}

async function writeOutbox(
  transaction: SQLiteDatabase,
  workspace: Workspace,
  outboxId: string,
  entityId: string,
  entityType: string,
  payload: object,
  createdAt: string,
): Promise<void> {
  await transaction.runAsync(
    `INSERT INTO outbox
       (id, client_id, business_id, entity_type, entity_id, operation, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, 'create', ?, ?)`,
    outboxId,
    outboxId,
    workspace.businessId,
    entityType,
    entityId,
    JSON.stringify({
      clientId: outboxId,
      businessId: workspace.businessId,
      storeId: workspace.storeId,
      actorId: workspace.userId,
      ...payload,
    }),
    createdAt,
  )
}
