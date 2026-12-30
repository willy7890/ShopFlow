import type { SQLiteDatabase } from 'expo-sqlite'
import { withDatabaseTransaction } from '../database/transactions.ts'
import { multiplyMoney } from '../domain/money.ts'
import { purchaseInput, type PurchaseInput } from '../domain/purchases.ts'
import type { Workspace } from './workspace.ts'
import { assertActiveWorkspace, assertAnyPermission, assertPermission } from './workspace.ts'

interface PurchaseProduct {
  variantId: string
  productName: string
  variantName: string
  sku: string
  trackStock: number
}

export interface PurchaseResult {
  purchaseId: string
  purchaseNumber: string
  totalMinor: number
}

export interface PurchaseHistoryEntry {
  purchaseId: string
  purchaseNumber: string
  supplierName: string
  supplierReference: string
  totalMinor: number
  itemCount: number
  createdAt: string
}

export async function createPurchase(
  database: SQLiteDatabase,
  workspace: Workspace,
  input: PurchaseInput,
  createId: () => string,
): Promise<PurchaseResult> {
  await assertPermission(database, workspace, 'manage_inventory')
  await assertAnyPermission(database, workspace, ['manage_suppliers', 'manage_finance'])
  const parsed = purchaseInput.safeParse(input)
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'Purchase details are invalid.')
  }

  const purchaseId = createId()
  const purchaseNumber = `P-${purchaseId.slice(0, 8).toUpperCase()}`
  const itemIds = parsed.data.items.map(() => createId())
  const payableId = createId()
  const now = new Date().toISOString()
  let totalMinor = 0

  await withDatabaseTransaction(database, async (transaction) => {
    await assertActiveWorkspace(transaction, workspace)
    const supplier = await transaction.getFirstAsync<{ id: string }>(
      `SELECT id FROM suppliers
       WHERE id = ? AND business_id = ? AND is_active = 1`,
      parsed.data.supplierId,
      workspace.businessId,
    )
    if (!supplier) throw new Error('The active supplier is not available in this business.')

    if (parsed.data.supplierReference) {
      const duplicate = await transaction.getFirstAsync<{ id: string }>(
        `SELECT id FROM purchases
         WHERE business_id = ? AND store_id = ? AND supplier_id = ? AND supplier_reference = ?`,
        workspace.businessId,
        workspace.storeId,
        parsed.data.supplierId,
        parsed.data.supplierReference,
      )
      if (duplicate) throw new Error('This supplier reference has already been recorded for this store.')
    }

    const products: PurchaseProduct[] = []
    for (const item of parsed.data.items) {
      const product = await transaction.getFirstAsync<PurchaseProduct>(
        `SELECT product_variants.id AS variantId,
           products.name AS productName,
           product_variants.label AS variantName,
           product_variants.sku,
           product_variants.track_stock AS trackStock
         FROM product_variants
         JOIN products ON products.id = product_variants.product_id
         WHERE product_variants.id = ?
           AND product_variants.business_id = ?
           AND product_variants.is_active = 1
           AND products.is_active = 1`,
        item.variantId,
        workspace.businessId,
      )
      if (!product) throw new Error('A product in this purchase is no longer available.')
      if (!product.trackStock) {
        throw new Error(`${product.productName} is not configured for stock tracking.`)
      }
      totalMinor += multiplyMoney(item.unitCostMinor, item.quantity)
      if (!Number.isSafeInteger(totalMinor)) {
        throw new Error('Purchase total is too large to represent safely.')
      }
      products.push(product)
    }

    await transaction.runAsync(
      `INSERT INTO purchases
         (id, business_id, store_id, supplier_id, purchase_number, supplier_reference,
          total_minor, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      purchaseId,
      workspace.businessId,
      workspace.storeId,
      parsed.data.supplierId,
      purchaseNumber,
      parsed.data.supplierReference,
      totalMinor,
      workspace.userId,
      now,
    )

    for (const [index, item] of parsed.data.items.entries()) {
      const product = products[index]
      const itemId = itemIds[index]
      if (!product || !itemId) throw new Error('Purchase item lookup failed.')

      const lineTotalMinor = multiplyMoney(item.unitCostMinor, item.quantity)
      await transaction.runAsync(
        `INSERT INTO purchase_items
           (id, purchase_id, variant_id, product_name_snapshot, variant_name_snapshot,
            sku_snapshot, quantity, unit_cost_minor, line_total_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        itemId,
        purchaseId,
        product.variantId,
        product.productName,
        product.variantName,
        product.sku,
        item.quantity,
        item.unitCostMinor,
        lineTotalMinor,
      )

      await transaction.runAsync(
        `INSERT OR IGNORE INTO inventory_balances
           (id, business_id, store_id, variant_id, quantity, updated_at)
         VALUES (?, ?, ?, ?, 0, ?)`,
        createId(),
        workspace.businessId,
        workspace.storeId,
        product.variantId,
        now,
      )
      const balance = await transaction.getFirstAsync<{ quantity: number }>(
        `SELECT quantity FROM inventory_balances
         WHERE business_id = ? AND store_id = ? AND variant_id = ?`,
        workspace.businessId,
        workspace.storeId,
        product.variantId,
      )
      if (!balance || !Number.isSafeInteger(balance.quantity + item.quantity)) {
        throw new Error(`${product.productName}: resulting stock is too large to represent safely.`)
      }

      const update = await transaction.runAsync(
        `UPDATE inventory_balances SET quantity = quantity + ?, updated_at = ?
         WHERE business_id = ? AND store_id = ? AND variant_id = ? AND quantity = ?`,
        item.quantity,
        now,
        workspace.businessId,
        workspace.storeId,
        product.variantId,
        balance.quantity,
      )
      if (update.changes !== 1) {
        throw new Error(`${product.productName}: stock changed. Review the purchase and try again.`)
      }

      await transaction.runAsync(
        `INSERT INTO stock_movements
           (id, business_id, store_id, variant_id, movement_type, quantity_delta, unit_cost_minor,
            reference_type, reference_id, actor_id, created_at)
         VALUES (?, ?, ?, ?, 'purchase', ?, ?, 'purchase', ?, ?, ?)`,
        createId(),
        workspace.businessId,
        workspace.storeId,
        product.variantId,
        item.quantity,
        item.unitCostMinor,
        purchaseId,
        workspace.userId,
        now,
      )
    }

    if (totalMinor > 0) {
      const note = `Purchase ${purchaseNumber}${parsed.data.supplierReference
        ? ` [Supplier ref: ${parsed.data.supplierReference}]`
        : ''}`
      await transaction.runAsync(
        `INSERT INTO supplier_ledger
           (id, business_id, store_id, supplier_id, entry_type, amount_minor, note,
            actor_id, created_at, purchase_id)
         VALUES (?, ?, ?, ?, 'bill', ?, ?, ?, ?, ?)`,
        payableId,
        workspace.businessId,
        workspace.storeId,
        parsed.data.supplierId,
        totalMinor,
        note,
        workspace.userId,
        now,
        purchaseId,
      )
    }
  })

  return { purchaseId, purchaseNumber, totalMinor }
}

export async function listPurchases(
  database: SQLiteDatabase,
  workspace: Workspace,
  limit = 100,
): Promise<PurchaseHistoryEntry[]> {
  await assertActiveWorkspace(database, workspace)
  await assertAnyPermission(database, workspace, ['manage_inventory', 'manage_suppliers', 'manage_finance'])
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error('Purchase history limit must be between 1 and 500.')
  }
  return database.getAllAsync<PurchaseHistoryEntry>(
    `SELECT purchases.id AS purchaseId,
       purchases.purchase_number AS purchaseNumber,
       suppliers.name AS supplierName,
       purchases.supplier_reference AS supplierReference,
       purchases.total_minor AS totalMinor,
       COUNT(purchase_items.id) AS itemCount,
       purchases.created_at AS createdAt
     FROM purchases
     JOIN suppliers ON suppliers.id = purchases.supplier_id
     JOIN purchase_items ON purchase_items.purchase_id = purchases.id
     WHERE purchases.business_id = ? AND purchases.store_id = ?
     GROUP BY purchases.id
     ORDER BY purchases.created_at DESC, purchases.rowid DESC
     LIMIT ?`,
    workspace.businessId,
    workspace.storeId,
    limit,
  )
}
