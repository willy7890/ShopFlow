import type { SQLiteDatabase } from 'expo-sqlite'
import type { LicenseStatus } from '@/src/security/deviceLicense'

export type PaymentStatus = 'PENDING' | 'PAID' | 'OVERDUE' | 'FAILED'

export async function saveLicenseRecord(
  database: SQLiteDatabase,
  status: LicenseStatus,
  activationKey: string,
  businessName: string,
  deviceCode: string,
): Promise<void> {
  if (!status.licenseId) throw new Error('The signed license does not contain a license identifier.')
  const now = new Date().toISOString()
  await database.runAsync(
    `INSERT INTO license_records
      (id, license_id, owner_name, license_type, status, activation_key, activation_date,
       expiry_date, device_code, max_devices, issued_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(license_id) DO UPDATE SET
       owner_name = excluded.owner_name,
       license_type = excluded.license_type,
       status = excluded.status,
       activation_key = excluded.activation_key,
       activation_date = excluded.activation_date,
       expiry_date = excluded.expiry_date,
       device_code = excluded.device_code,
       updated_at = excluded.updated_at`,
    status.licenseId,
    status.licenseId,
    businessName || status.ownerName || 'ShopFlow Business',
    status.licenseType ?? (status.tier === 'FULL' ? 'FULL' : 'INSTALLMENT'),
    status.status,
    activationKey,
    now,
    status.expiresAtMs ? new Date(status.expiresAtMs).toISOString() : null,
    deviceCode,
    now,
    now,
  )
  await database.runAsync(
    `INSERT OR IGNORE INTO license_activations (id, license_id, device_code, activated_at)
     VALUES (?, ?, ?, ?)`,
    `${status.licenseId}:${deviceCode}`,
    status.licenseId,
    deviceCode,
    now,
  )
}

export async function getLicenseRecord(database: SQLiteDatabase) {
  return database.getFirstAsync<{
    licenseId: string
    ownerName: string
    licenseType: 'FULL' | 'INSTALLMENT'
    status: string
    activationDate: string | null
    expiryDate: string | null
  }>(`SELECT license_id AS licenseId, owner_name AS ownerName, license_type AS licenseType,
             status, activation_date AS activationDate, expiry_date AS expiryDate
      FROM license_records ORDER BY updated_at DESC LIMIT 1`)
}

export async function addPendingPayment(
  database: SQLiteDatabase,
  licenseId: string | null,
  installmentNumber: number,
  expectedAmountMinor: number,
  transactionReference: string,
): Promise<void> {
  const reference = transactionReference.trim().replace(/\s+/g, '').toUpperCase()
  if (!reference || reference.length > 160) throw new Error('Enter a valid payment transaction reference.')
  const existing = await database.getFirstAsync<{
    licenseId: string | null
    installmentNumber: number
    expectedAmountMinor: number
  }>(
    `SELECT license_id AS licenseId, installment_number AS installmentNumber,
            expected_amount_minor AS expectedAmountMinor
     FROM payment_records WHERE UPPER(transaction_reference) = ?`,
    reference,
  )
  if (existing) {
    // A retry (e.g. testing again, or tapping send twice) with the exact same
    // reference, plan and amount is the same payment already recorded — treat
    // it as success instead of warning. The same reference reused for a
    // different payment is still rejected so one transaction cannot be
    // counted twice.
    const samePayment = existing.licenseId === licenseId
      && existing.installmentNumber === installmentNumber
      && existing.expectedAmountMinor === expectedAmountMinor
    if (samePayment) return
    throw new Error('This transaction reference has already been recorded for a different payment.')
  }
  const now = new Date().toISOString()
  await database.runAsync(
    `INSERT INTO payment_records
      (id, license_id, installment_number, expected_amount_minor, paid_amount_minor,
       status, payment_date, transaction_reference, outstanding_minor,
       verification_source, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, 'PENDING', NULL, ?, ?, 'TRUSTED_PROVIDER_PENDING', ?, ?)`,
    `payment:${now}:${Math.random().toString(36).slice(2)}`,
    licenseId,
    installmentNumber,
    expectedAmountMinor,
    reference,
    expectedAmountMinor,
    now,
    now,
  )
}

export async function listPaymentRecords(database: SQLiteDatabase) {
  return database.getAllAsync<{
    id: string
    installmentNumber: number
    expectedAmountMinor: number
    paidAmountMinor: number
    status: PaymentStatus
    paymentDate: string | null
    transactionReference: string | null
    outstandingMinor: number
  }>(`SELECT id, installment_number AS installmentNumber,
             expected_amount_minor AS expectedAmountMinor,
             paid_amount_minor AS paidAmountMinor, status,
             payment_date AS paymentDate, transaction_reference AS transactionReference,
             outstanding_minor AS outstandingMinor
      FROM payment_records ORDER BY installment_number, created_at`)
}

export async function saveUserDashboardLayout(
  database: SQLiteDatabase,
  userId: string,
  layout: unknown,
): Promise<void> {
  const now = new Date().toISOString()
  await database.runAsync(
    `INSERT INTO user_dashboard_preferences (user_id, layout_json, updated_at)
     VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET
       layout_json = excluded.layout_json, updated_at = excluded.updated_at`,
    userId,
    JSON.stringify(layout),
    now,
  )
}

export async function getUserDashboardLayout(database: SQLiteDatabase, userId: string): Promise<unknown | null> {
  const row = await database.getFirstAsync<{ layoutJson: string }>(
    'SELECT layout_json AS layoutJson FROM user_dashboard_preferences WHERE user_id = ?',
    userId,
  )
  if (!row) return null
  try { return JSON.parse(row.layoutJson) } catch { return null }
}

export async function saveUserNavigationLayout(
  database: SQLiteDatabase,
  userId: string,
  layout: unknown,
): Promise<void> {
  const now = new Date().toISOString()
  await database.runAsync(
    `INSERT INTO user_navigation_preferences (user_id, layout_json, updated_at)
     VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET
       layout_json = excluded.layout_json, updated_at = excluded.updated_at`,
    userId,
    JSON.stringify(layout),
    now,
  )
}

export async function getUserNavigationLayout(database: SQLiteDatabase, userId: string): Promise<unknown | null> {
  const row = await database.getFirstAsync<{ layoutJson: string }>(
    'SELECT layout_json AS layoutJson FROM user_navigation_preferences WHERE user_id = ?',
    userId,
  )
  if (!row) return null
  try { return JSON.parse(row.layoutJson) } catch { return null }
}
