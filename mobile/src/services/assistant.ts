import type { SQLiteDatabase } from 'expo-sqlite'
import { formatTzs } from '../domain/money.ts'
import type { Language } from '../i18n/translations.ts'
import { assertActiveWorkspace, type Workspace } from '../repositories/workspace.ts'
import { classifyAssistantIntent, type AssistantIntent } from './assistantIntents.ts'

type Intent = AssistantIntent

const answerCache = new Map<string, { at: number; answer: string }>()
const CACHE_MS = 30_000

function localDate(offsetDays = 0): string {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function monthPrefix(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

async function hasPermission(database: SQLiteDatabase, workspace: Workspace, permissions: string[]): Promise<boolean> {
  if (workspace.role === 'owner') return true
  const placeholders = permissions.map(() => '?').join(', ')
  const row = await database.getFirstAsync<{ allowed: number }>(
    `SELECT 1 AS allowed FROM user_store_permissions
     WHERE business_id = ? AND store_id = ? AND user_id = ?
       AND permission IN (${placeholders}) LIMIT 1`,
    workspace.businessId,
    workspace.storeId,
    workspace.userId,
    ...permissions,
  )
  return Boolean(row)
}

async function localFactsAnswer(
  database: SQLiteDatabase,
  workspace: Workspace,
  intent: Intent,
  language: Language,
): Promise<string> {
  const sw = language === 'sw'
  const money = (amount: number) => formatTzs(amount, language)

  if (intent === 'today_sales') {
    if (!await hasPermission(database, workspace, ['sell', 'view_reports'])) return denied(sw)
    const row = await database.getFirstAsync<{ total: number; count: number }>(
      `SELECT COALESCE(SUM(total_minor), 0) AS total, COUNT(*) AS count
       FROM sales WHERE business_id = ? AND store_id = ? AND date(created_at) = ?`,
      workspace.businessId, workspace.storeId, localDate(),
    )
    return sw
      ? `Leo (${localDate()}), mauzo yako ni ${row?.count ?? 0} yenye jumla ya ${money(Number(row?.total ?? 0))}.`
      : `Today (${localDate()}), you have ${row?.count ?? 0} recorded sales totaling ${money(Number(row?.total ?? 0))}.`
  }

  if (intent === 'week_sales' || intent === 'month_sales' || intent === 'total_sales') {
    if (!await hasPermission(database, workspace, ['sell', 'view_reports'])) return denied(sw)
    const month = monthPrefix()
    let query = `SELECT COALESCE(SUM(total_minor), 0) AS total, COUNT(*) AS count FROM sales
                 WHERE business_id = ? AND store_id = ?`
    const params: Array<string | number> = [workspace.businessId, workspace.storeId]
    let label = sw ? 'Jumla ya mauzo yote' : 'Total recorded sales'
    if (intent === 'week_sales') {
      query += ` AND created_at >= ?`
      params.push(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
      label = sw ? 'Mauzo ya siku 7 zilizopita' : 'Sales in the last 7 days'
    } else if (intent === 'month_sales') {
      query += ` AND substr(created_at, 1, 7) = ?`
      params.push(month)
      label = `${sw ? 'Mauzo ya mwezi' : 'Sales for'} ${month}`
    }
    const row = await database.getFirstAsync<{ total: number; count: number }>(query, ...params)
    return `${label}: ${money(Number(row?.total ?? 0))} (${row?.count ?? 0} ${sw ? 'mauzo' : 'sales'}).`
  }

  if (intent === 'recent_sales') {
    if (!await hasPermission(database, workspace, ['sell', 'view_reports'])) return denied(sw)
    const rows = await database.getAllAsync<{ saleNumber: string; totalMinor: number; createdAt: string; customerName: string | null }>(
      `SELECT sale_number AS saleNumber, total_minor AS totalMinor, created_at AS createdAt,
              customer_name_snapshot AS customerName
       FROM sales WHERE business_id = ? AND store_id = ?
       ORDER BY created_at DESC LIMIT 5`,
      workspace.businessId, workspace.storeId,
    )
    if (!rows.length) return sw ? 'Hakuna mauzo ya hivi karibuni.' : 'No recent sales are recorded.'
    const list = rows.map((row) => `${row.saleNumber}: ${money(Number(row.totalMinor))} (${row.createdAt.slice(0, 10)}${row.customerName ? `, ${row.customerName}` : ''})`).join('; ')
    return sw ? `Mauzo 5 ya hivi karibuni: ${list}.` : `5 most recent sales: ${list}.`
  }

  if (intent === 'top_selling') {
    if (!await hasPermission(database, workspace, ['sell', 'view_reports'])) return denied(sw)
    const rows = await database.getAllAsync<{ name: string; quantity: number; revenue: number }>(
      `SELECT si.product_name_snapshot AS name,
              SUM(si.quantity) AS quantity,
              SUM(si.line_total_minor) AS revenue
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE s.business_id = ? AND s.store_id = ? AND s.created_at >= ?
       GROUP BY si.product_name_snapshot
       ORDER BY quantity DESC, revenue DESC LIMIT 5`,
      workspace.businessId, workspace.storeId,
      new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    )
    if (!rows.length) return sw ? 'Hakuna mauzo ya siku 30 zilizopita.' : 'No sales have been recorded in the last 30 days.'
    const list = rows.map((row, index) => `${index + 1}. ${row.name}: ${Number(row.quantity)} units, ${money(Number(row.revenue))}`).join('; ')
    return sw ? `Bidhaa zinazoongoza katika siku 30: ${list}.` : `Top-selling products in the last 30 days: ${list}.`
  }

  if (intent === 'low_stock' || intent === 'out_of_stock' || intent === 'stock_summary') {
    if (!await hasPermission(database, workspace, ['manage_inventory', 'view_reports'])) return denied(sw)
    const rows = await database.getAllAsync<{ name: string; sku: string; available: number; threshold: number }>(
      `SELECT p.name, pv.sku, COALESCE(ib.quantity, 0) AS available, pv.low_stock_threshold AS threshold
       FROM products p JOIN product_variants pv ON pv.product_id = p.id
       LEFT JOIN inventory_balances ib ON ib.variant_id = pv.id AND ib.store_id = ?
       WHERE p.business_id = ? AND p.is_active = 1 AND pv.is_active = 1
         AND pv.track_stock = 1
       ORDER BY available ASC, p.name COLLATE NOCASE LIMIT 10`,
      workspace.storeId, workspace.businessId,
    )
    const filtered = intent === 'out_of_stock'
      ? rows.filter((row) => Number(row.available) === 0)
      : intent === 'low_stock'
        ? rows.filter((row) => Number(row.available) <= Number(row.threshold))
        : rows
    if (!filtered.length) {
      return intent === 'out_of_stock'
        ? (sw ? 'Hakuna bidhaa zenye stoo sifuri.' : 'No tracked products are out of stock.')
        : (sw ? 'Hakuna bidhaa zilizo chini ya kiwango cha tahadhari.' : 'No tracked products are at or below their low-stock threshold.')
    }
    const list = filtered.map((row) => `${row.name} (${row.available}/${row.threshold})`).join(', ')
    return sw ? `Hali ya stoo: ${list}.` : `Stock status: ${list}.`
  }

  if (intent === 'stock_movement') {
    if (!await hasPermission(database, workspace, ['manage_inventory', 'view_reports'])) return denied(sw)
    const rows = await database.getAllAsync<{ name: string; movementType: string; delta: number; createdAt: string }>(
      `SELECT p.name, sm.movement_type AS movementType, sm.quantity_delta AS delta, sm.created_at AS createdAt
       FROM stock_movements sm
       JOIN product_variants pv ON pv.id = sm.variant_id
       JOIN products p ON p.id = pv.product_id
       WHERE sm.business_id = ? AND sm.store_id = ?
       ORDER BY sm.created_at DESC LIMIT 8`,
      workspace.businessId, workspace.storeId,
    )
    if (!rows.length) return sw ? 'Hakuna harakati za stoo zilizohifadhiwa.' : 'No stock movements are recorded.'
    const list = rows.map((row) => `${row.name}: ${row.delta > 0 ? '+' : ''}${row.delta} ${row.movementType} (${row.createdAt.slice(0, 10)})`).join('; ')
    return sw ? `Harakati 8 za hivi karibuni: ${list}.` : `8 most recent stock movements: ${list}.`
  }

  if (intent === 'unsold') {
    if (!await hasPermission(database, workspace, ['sell', 'manage_inventory', 'view_reports'])) return denied(sw)
    const rows = await database.getAllAsync<{ name: string }>(
      `SELECT p.name FROM products p
       JOIN product_variants pv ON pv.product_id = p.id
       WHERE p.business_id = ? AND p.is_active = 1 AND pv.is_active = 1
         AND NOT EXISTS (
           SELECT 1 FROM sale_items si JOIN sales s ON s.id = si.sale_id
           WHERE si.variant_id = pv.id AND s.business_id = ? AND s.store_id = ?
             AND s.created_at >= ?
         )
       ORDER BY p.name COLLATE NOCASE LIMIT 10`,
      workspace.businessId, workspace.businessId, workspace.storeId,
      new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    )
    if (!rows.length) return sw ? 'Bidhaa zote zilizoandikishwa zimeuzwa angalau mara moja katika siku 30.' : 'Every active product has been sold at least once in the last 30 days.'
    return sw
      ? `Bidhaa ambazo hazijauzwa katika siku 30: ${rows.map((row) => row.name).join(', ')}.`
      : `Products with no recorded sales in the last 30 days: ${rows.map((row) => row.name).join(', ')}.`
  }

  if (intent === 'expenses_today' || intent === 'expenses_month' || intent === 'expense_categories') {
    if (!await hasPermission(database, workspace, ['manage_finance', 'view_reports'])) return denied(sw)
    if (intent === 'expense_categories') {
      const rows = await database.getAllAsync<{ category: string; amount: number }>(
        `SELECT category, SUM(amount_minor) AS amount
         FROM cashbook_entries WHERE business_id = ? AND store_id = ? AND entry_type = 'expense'
         GROUP BY category ORDER BY amount DESC LIMIT 10`,
        workspace.businessId, workspace.storeId,
      )
      if (!rows.length) return sw ? 'Hakuna matumizi yaliyohifadhiwa.' : 'No recorded expenses are available.'
      return sw
        ? `Aina za matumizi: ${rows.map((row) => `${row.category} ${money(Number(row.amount))}`).join(', ')}.`
        : `Expense categories: ${rows.map((row) => `${row.category} ${money(Number(row.amount))}`).join(', ')}.`
    }
    let query = `SELECT COALESCE(SUM(amount_minor), 0) AS amount
                 FROM cashbook_entries
                 WHERE business_id = ? AND store_id = ? AND entry_type = 'expense'`
    const params: Array<string> = [workspace.businessId, workspace.storeId]
    if (intent === 'expenses_today') {
      query += ` AND date(created_at) = ?`
      params.push(localDate())
      const row = await database.getFirstAsync<{ amount: number }>(query, ...params)
      return sw
        ? `Matumizi yako ya leo (${localDate()}) ni ${money(Number(row?.amount ?? 0))}.`
        : `Your recorded expenses today (${localDate()}) are ${money(Number(row?.amount ?? 0))}.`
    }
    query += ` AND substr(created_at, 1, 7) = ?`
    params.push(monthPrefix())
    const row = await database.getFirstAsync<{ amount: number }>(query, ...params)
    return sw
      ? `Matumizi ya mwezi huu (${monthPrefix()}) ni ${money(Number(row?.amount ?? 0))}.`
      : `Recorded expenses for this month (${monthPrefix()}) are ${money(Number(row?.amount ?? 0))}.`
  }

  if (intent === 'customer_debt') {
    if (!await hasPermission(database, workspace, ['view_reports', 'manage_customers'])) return denied(sw)
    const rows = await database.getAllAsync<{ name: string; balance: number }>(
      `SELECT c.name,
              COALESCE(SUM(CASE WHEN cl.entry_type = 'debt' THEN cl.amount_minor
                                ELSE -cl.amount_minor END), 0) AS balance
       FROM customers c
       LEFT JOIN customer_ledger cl ON cl.customer_id = c.id
         AND cl.business_id = ? AND cl.store_id = ?
       WHERE c.business_id = ? AND c.is_active = 1
       GROUP BY c.id HAVING balance > 0
       ORDER BY balance DESC LIMIT 10`,
      workspace.businessId, workspace.storeId, workspace.businessId,
    )
    if (!rows.length) return sw ? 'Hakuna madeni ya wateja yaliyoonekana.' : 'No outstanding customer balances are recorded.'
    return sw
      ? `Wateja wenye madeni: ${rows.map((row) => `${row.name} ${money(Number(row.balance))}`).join(', ')}.`
      : `Customers with outstanding balances: ${rows.map((row) => `${row.name} ${money(Number(row.balance))}`).join(', ')}.`
  }

  if (intent === 'customer_history') {
    if (!await hasPermission(database, workspace, ['sell', 'manage_customers', 'view_reports'])) return denied(sw)
    const rows = await database.getAllAsync<{ name: string; total: number; count: number }>(
      `SELECT COALESCE(s.customer_name_snapshot, c.name, 'Walk-in customer') AS name,
              SUM(s.total_minor) AS total, COUNT(*) AS count
       FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.business_id = ? AND s.store_id = ? AND s.customer_id IS NOT NULL
       GROUP BY s.customer_id ORDER BY total DESC LIMIT 10`,
      workspace.businessId, workspace.storeId,
    )
    if (!rows.length) return sw ? 'Hakuna historia ya ununuzi wa mteja aliyesajiliwa.' : 'No purchase history is recorded for registered customers.'
    return sw
      ? `Muhtasari wa ununuzi wa wateja: ${rows.map((row) => `${row.name}: ${row.count} mauzo, ${money(Number(row.total))}`).join('; ')}.`
      : `Customer purchase summaries: ${rows.map((row) => `${row.name}: ${row.count} sales, ${money(Number(row.total))}`).join('; ')}.`
  }

  if (intent === 'profit') {
    if (!await hasPermission(database, workspace, ['view_reports', 'manage_finance'])) return denied(sw)
    const salesAndCost = await database.getFirstAsync<{ revenue: number; cost: number }>(
      `SELECT COALESCE(SUM(si.line_total_minor), 0) AS revenue,
              COALESCE(SUM(si.quantity * pv.cost_price_minor), 0) AS cost
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       JOIN product_variants pv ON pv.id = si.variant_id
       WHERE s.business_id = ? AND s.store_id = ?`,
      workspace.businessId, workspace.storeId,
    )
    const revenue = Number(salesAndCost?.revenue ?? 0)
    const cost = Number(salesAndCost?.cost ?? 0)
    const gross = revenue - cost
    return sw
      ? `Faida ya jumla iliyokadiriwa ni ${money(gross)}: mauzo yaliyorekodiwa ${money(revenue)} minus gharama ya bidhaa zilizouzwa ${money(cost)}. Hii si faida halisi baada ya matumizi mengine.`
      : `Estimated gross profit is ${money(gross)}: recorded sales ${money(revenue)} minus estimated cost of goods sold ${money(cost)}. This is not net profit after other expenses.`
  }

  if (intent === 'summary') {
    if (!await hasPermission(database, workspace, ['sell', 'view_reports', 'manage_finance'])) return denied(sw)
    const [today, salesMonth, expensesMonth, debt, lowStock] = await Promise.all([
      database.getFirstAsync<{ total: number; count: number }>(
        `SELECT COALESCE(SUM(total_minor), 0) AS total, COUNT(*) AS count
         FROM sales WHERE business_id = ? AND store_id = ? AND date(created_at) = ?`,
        workspace.businessId, workspace.storeId, localDate(),
      ),
      database.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(total_minor), 0) AS total FROM sales
         WHERE business_id = ? AND store_id = ? AND substr(created_at, 1, 7) = ?`,
        workspace.businessId, workspace.storeId, monthPrefix(),
      ),
      database.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount_minor), 0) AS total FROM cashbook_entries
         WHERE business_id = ? AND store_id = ? AND entry_type = 'expense'
           AND substr(created_at, 1, 7) = ?`,
        workspace.businessId, workspace.storeId, monthPrefix(),
      ),
      database.getFirstAsync<{ total: number }>(
        `SELECT COALESCE(SUM(CASE WHEN entry_type = 'debt' THEN amount_minor ELSE -amount_minor END), 0) AS total
         FROM customer_ledger WHERE business_id = ? AND store_id = ?`,
        workspace.businessId, workspace.storeId,
      ),
      database.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count
         FROM products p JOIN product_variants pv ON pv.product_id = p.id
         LEFT JOIN inventory_balances ib ON ib.variant_id = pv.id AND ib.store_id = ?
         WHERE p.business_id = ? AND p.is_active = 1 AND pv.is_active = 1
           AND pv.track_stock = 1
           AND COALESCE(ib.quantity, 0) <= pv.low_stock_threshold`,
        workspace.storeId, workspace.businessId,
      ),
    ])
    return sw
      ? `Muhtasari wa leo/kipindi: mauzo leo ${money(Number(today?.total ?? 0))} (${today?.count ?? 0}); mauzo ya mwezi huu ${money(Number(salesMonth?.total ?? 0))}; matumizi ya mwezi huu ${money(Number(expensesMonth?.total ?? 0))}; madeni ya wateja ${money(Number(debt?.total ?? 0))}; bidhaa chini ya kikomo cha stoo ${lowStock?.count ?? 0}.`
      : `Business summary: sales today ${money(Number(today?.total ?? 0))} (${today?.count ?? 0} sales); sales this month ${money(Number(salesMonth?.total ?? 0))}; expenses this month ${money(Number(expensesMonth?.total ?? 0))}; customer debt ${money(Number(debt?.total ?? 0))}; low-stock products ${lowStock?.count ?? 0}.`
  }

  return sw
    ? 'Ninaweza kukusaidia kwa mauzo ya leo/wiki/mwezi, mauzo ya hivi karibuni, bidhaa zinazoongoza, stoo, matumizi, madeni, faida iliyokadiriwa na muhtasari wa biashara.'
    : 'I can help with today, weekly or monthly sales, recent sales, top-selling products, stock alerts, expenses, customer debt, estimated gross profit, and a business summary.'
}

function denied(sw: boolean): string {
  return sw
    ? 'Huna ruhusa ya kuona taarifa hii ya duka.'
    : 'You do not have permission to view this business information.'
}

async function askLocalLoopbackModel(
  database: SQLiteDatabase,
  deterministicAnswer: string,
  question: string,
  language: Language,
): Promise<string> {
  const row = await database.getFirstAsync<{ settingValue: string }>(
    `SELECT setting_value AS settingValue FROM app_settings
     WHERE setting_key = 'offline_ai_endpoint' LIMIT 1`,
  )
  const endpoint = (row?.settingValue || 'http://127.0.0.1:11434').replace(/\/+$/, '')
  let url: URL
  try {
    url = new URL(`${endpoint}/api/generate`)
  } catch {
    return deterministicAnswer
  }
  if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) return deterministicAnswer

  const modelRow = await database.getFirstAsync<{ settingValue: string }>(
    `SELECT setting_value AS settingValue FROM app_settings
     WHERE setting_key = 'offline_ai_model' LIMIT 1`,
  )
  const model = modelRow?.settingValue || 'qwen2.5:1.5b'
  const prompt =
    `You are ShopFlow's offline assistant. Rephrase the verified answer only. ` +
    `Do not add, remove, or change numbers, dates, names, or currency. ` +
    `Answer in ${language === 'sw' ? 'Swahili' : 'English'}.\n` +
    `Question: ${question.slice(0, 300)}\nVerified answer: ${deterministicAnswer}`

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 4000)
  try {
    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt,
        stream: false,
        options: { temperature: 0.1, num_ctx: 512, num_predict: 180 },
      }),
      signal: controller.signal,
    })
    if (!response.ok) return deterministicAnswer
    const data = await response.json() as { response?: string }
    const text = data.response?.trim()
    return text && text.length <= 1200 ? text : deterministicAnswer
  } catch {
    return deterministicAnswer
  } finally {
    clearTimeout(timeout)
  }
}

export async function getOfflineAiStatus(database: SQLiteDatabase): Promise<{
  available: boolean
  model: string
  endpoint: string
}> {
  const [modelRow, endpointRow] = await Promise.all([
    database.getFirstAsync<{ settingValue: string }>(
      `SELECT setting_value AS settingValue FROM app_settings WHERE setting_key = 'offline_ai_model' LIMIT 1`,
    ),
    database.getFirstAsync<{ settingValue: string }>(
      `SELECT setting_value AS settingValue FROM app_settings WHERE setting_key = 'offline_ai_endpoint' LIMIT 1`,
    ),
  ])
  const model = modelRow?.settingValue || 'qwen2.5:1.5b'
  const endpoint = endpointRow?.settingValue || 'http://127.0.0.1:11434'
  try {
    const url = new URL(endpoint)
    if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) {
      return { available: false, model, endpoint }
    }
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 1500)
    try {
      const response = await fetch(`${endpoint.replace(/\/+$/, '')}/api/tags`, { signal: controller.signal })
      if (!response.ok) return { available: false, model, endpoint }
      const data = await response.json() as { models?: Array<{ name?: string }> }
      return {
        available: Boolean(data.models?.some((item) => item.name === model)),
        model,
        endpoint,
      }
    } finally {
      clearTimeout(timeout)
    }
  } catch {
    return { available: false, model, endpoint }
  }
}

export async function answerBusinessQuestion(
  database: SQLiteDatabase,
  workspace: Workspace,
  question: string,
  language: Language,
): Promise<string> {
  await assertActiveWorkspace(database, workspace)
  const prompt = question.trim().slice(0, 300)
  if (!prompt) return language === 'sw' ? 'Andika swali kuhusu biashara yako.' : 'Enter a business question.'

  const cacheKey = `${workspace.businessId}:${workspace.storeId}:${workspace.userId}:${language}:${prompt.toLocaleLowerCase()}`
  const cached = answerCache.get(cacheKey)
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.answer

  const deterministicAnswer = await localFactsAnswer(database, workspace, classifyAssistantIntent(prompt), language)
  const status = await getOfflineAiStatus(database)
  const answer = status.available
    ? await askLocalLoopbackModel(database, deterministicAnswer, prompt, language)
    : deterministicAnswer
  answerCache.set(cacheKey, { at: Date.now(), answer })
  return answer
}

export async function saveAssistantConversation(
  database: SQLiteDatabase,
  workspace: Workspace,
  question: string,
  answer: string,
): Promise<void> {
  await assertActiveWorkspace(database, workspace)
  const now = new Date().toISOString()
  await database.runAsync(
    `INSERT INTO assistant_conversations
     (id, business_id, store_id, user_id, role, question, answer, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    `assistant:${now}:${Math.random().toString(36).slice(2)}`,
    workspace.businessId,
    workspace.storeId,
    workspace.userId,
    workspace.role,
    question.slice(0, 300),
    answer.slice(0, 1200),
    now,
  )
  await database.runAsync(
    `DELETE FROM assistant_conversations
     WHERE id IN (
       SELECT id FROM assistant_conversations
       WHERE business_id = ? AND store_id = ? AND user_id = ?
       ORDER BY created_at DESC LIMIT -1 OFFSET 50
     )`,
    workspace.businessId,
    workspace.storeId,
    workspace.userId,
  )
}

export async function loadAssistantConversation(
  database: SQLiteDatabase,
  workspace: Workspace,
): Promise<Array<{ id: string; question: string; answer: string }>> {
  await assertActiveWorkspace(database, workspace)
  return database.getAllAsync<{ id: string; question: string; answer: string }>(
    `SELECT id, question, answer FROM assistant_conversations
     WHERE business_id = ? AND store_id = ? AND user_id = ?
     ORDER BY created_at ASC LIMIT 50`,
    workspace.businessId,
    workspace.storeId,
    workspace.userId,
  )
}

export async function clearAssistantConversation(
  database: SQLiteDatabase,
  workspace: Workspace,
): Promise<void> {
  await assertActiveWorkspace(database, workspace)
  await database.runAsync(
    `DELETE FROM assistant_conversations
     WHERE business_id = ? AND store_id = ? AND user_id = ?`,
    workspace.businessId,
    workspace.storeId,
    workspace.userId,
  )
  answerCache.clear()
}
