import * as Application from 'expo-application'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { ed25519 } from '@noble/curves/ed25519.js'

export type LicenseTier = 'P1' | 'P2' | 'FULL'
export type LicenseStatusName =
  | 'NOT_ACTIVATED' | 'ACTIVE' | 'PENDING_PAYMENT'
  | 'PAYMENT_OVERDUE' | 'EXPIRED' | 'REVOKED' | 'SUSPENDED'

export interface LicenseStatus {
  approved: boolean
  tier: LicenseTier | null
  expiresAtMs: number | null
  daysLeft: number | null
  clockTampered: boolean
  status: LicenseStatusName
  licenseId: string | null
  ownerName: string | null
  licenseType: 'FULL' | 'INSTALLMENT' | null
}

type SignedLicensePayload = {
  license_id: string
  owner_name: string
  license_type: 'FULL' | 'INSTALLMENT'
  tier: LicenseTier
  device_code: string
  payment_reference?: string
  issued_at: string
  expires_at: string | null
  max_devices: number
  status: LicenseStatusName
}

type StoredLicense = {
  tier: LicenseTier
  key: string
  payload: SignedLicensePayload
  lastSeenMs: number
  lastSeenWallMs: number
}

const DEVICE_ID_KEY = 'shopflow_unique_device_id_v1'
const LICENSE_STATE_KEY = 'shopflow_license_state_v3'
const DAY_MS = 24 * 60 * 60 * 1000

// Public verification key only. The Ed25519 private issuer key is deliberately outside this application.
const PUBLIC_KEY_BASE64 = 'vmWTINdDhWcc5mUuDz1t234rJyjJgzHdjWsrtsypBtM='

let deviceCodePromise: Promise<string> | null = null

function base64ToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const binary = atob(padded)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function bytesToBase64(value: Uint8Array): string {
  let binary = ''
  for (const byte of value) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function cleanValue(value: string): string {
  return value.trim().replace(/\s+/g, '')
}

function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}

export function getDeviceCode(): Promise<string> {
  deviceCodePromise ??= loadDeviceCode().catch((reason: unknown) => {
    deviceCodePromise = null
    throw reason
  })
  return deviceCodePromise
}

// Stable per-device seed from the OS itself: Android ID survives reinstalls
// of the app (it is scoped to device + user + signing key), and the iOS
// vendor identifier survives until every app from the vendor is removed.
// Deriving the device code from it keeps the same code on the same physical
// device after the app data / SecureStore is cleared, so an activation key
// issued for this device can be entered again instead of expiring with the
// old randomly generated device code.
async function stablePlatformDeviceSeed(): Promise<string | null> {
  try {
    const androidId = Application.getAndroidId()
    if (androidId) return `android:${androidId}`
  } catch {
    // Not Android, or expo-application is unavailable in this runtime.
  }
  try {
    const vendorId = await Application.getIosIdForVendorAsync()
    if (vendorId) return `ios:${vendorId}`
  } catch {
    // Not iOS, or expo-application is unavailable in this runtime.
  }
  return null
}

async function loadDeviceCode(): Promise<string> {
  // An already stored seed wins so installs activated before the stable
  // platform seed existed keep their existing device code (and key).
  let rawId = await SecureStore.getItemAsync(DEVICE_ID_KEY)
  if (!rawId) {
    rawId = (await stablePlatformDeviceSeed()) ?? Crypto.randomUUID()
    // Persistence is best-effort: the platform seed yields the same code
    // even when the write fails, and a random seed still works this launch.
    await SecureStore.setItemAsync(DEVICE_ID_KEY, rawId).catch(() => undefined)
  }
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawId)
  return `SF-${hash.slice(0, 4)}-${hash.slice(4, 8)}-${hash.slice(8, 12)}`.toUpperCase()
}

function verifySignedLicense(inputKey: string): SignedLicensePayload | null {
  const key = cleanValue(inputKey)
  if (!key.startsWith('SF1.')) return null
  const parts = key.split('.')
  if (parts.length !== 3) return null

  try {
    const payloadBytes = base64ToBytes(parts[1])
    const signature = base64ToBytes(parts[2])
    const publicKey = base64ToBytes(PUBLIC_KEY_BASE64)
    if (signature.length !== 64 || publicKey.length !== 32) return null
    if (!ed25519.verify(signature, payloadBytes, publicKey)) return null
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as SignedLicensePayload
    if (
      !payload.license_id
      || !payload.owner_name
      || !payload.device_code
      || (payload.payment_reference !== undefined && typeof payload.payment_reference !== 'string')
      || !['P1', 'P2', 'FULL'].includes(payload.tier)
      || !['FULL', 'INSTALLMENT'].includes(payload.license_type)
      || !Number.isInteger(payload.max_devices)
      || payload.max_devices < 1
    ) return null
    return payload
  } catch {
    return null
  }
}

async function readState(): Promise<StoredLicense | null> {
  const raw = await SecureStore.getItemAsync(LICENSE_STATE_KEY)
  if (!raw) return null
  try {
    const state = JSON.parse(raw) as StoredLicense
    if (!state.key || !state.payload) return null
    if (verifySignedLicense(state.key)?.license_id !== state.payload.license_id) return null
    return state
  } catch {
    return null
  }
}

export async function getLicenseStatus(): Promise<LicenseStatus> {
  const state = await readState()
  if (!state) {
    return {
      approved: false, tier: null, expiresAtMs: null, daysLeft: null,
      clockTampered: false, status: 'NOT_ACTIVATED',
      licenseId: null, ownerName: null, licenseType: null,
    }
  }

  const deviceCode = await getDeviceCode()
  if (state.payload.device_code !== deviceCode) {
    return {
      approved: false, tier: state.tier, expiresAtMs: null, daysLeft: 0,
      clockTampered: false, status: 'SUSPENDED',
      licenseId: state.payload.license_id, ownerName: state.payload.owner_name,
      licenseType: state.payload.license_type,
    }
  }

  if (['REVOKED', 'SUSPENDED'].includes(state.payload.status)) {
    return {
      approved: false, tier: state.tier, expiresAtMs: null, daysLeft: 0,
      clockTampered: false, status: state.payload.status,
      licenseId: state.payload.license_id, ownerName: state.payload.owner_name,
      licenseType: state.payload.license_type,
    }
  }

  const now = Date.now()
  if (state.lastSeenMs > now + 5 * 60 * 1000 || state.lastSeenWallMs > now + 5 * 60 * 1000) {
    return {
      approved: false, tier: state.tier, expiresAtMs: null, daysLeft: 0,
      clockTampered: true, status: 'SUSPENDED',
      licenseId: state.payload.license_id, ownerName: state.payload.owner_name,
      licenseType: state.payload.license_type,
    }
  }

  await SecureStore.setItemAsync(LICENSE_STATE_KEY, JSON.stringify({
    ...state,
    lastSeenMs: Math.max(state.lastSeenMs, now),
    lastSeenWallMs: now,
  }))

  const expiresAtMs = state.payload.expires_at ? Date.parse(state.payload.expires_at) : null
  if (expiresAtMs !== null && (!Number.isFinite(expiresAtMs) || expiresAtMs <= now)) {
    return {
      approved: false, tier: state.tier, expiresAtMs,
      daysLeft: 0, clockTampered: false, status: 'EXPIRED',
      licenseId: state.payload.license_id, ownerName: state.payload.owner_name,
      licenseType: state.payload.license_type,
    }
  }

  const daysLeft = expiresAtMs === null ? null : Math.max(0, Math.ceil((expiresAtMs - now) / DAY_MS))
  if (expiresAtMs !== null) {
    if (daysLeft === 0) {
      return {
        approved: false, tier: state.tier, expiresAtMs, daysLeft,
        clockTampered: false, status: 'EXPIRED',
        licenseId: state.payload.license_id, ownerName: state.payload.owner_name,
        licenseType: state.payload.license_type,
      }
    }
  }

  return {
    approved: true,
    tier: state.tier,
    expiresAtMs,
    daysLeft,
    clockTampered: false,
    status: state.payload.status === 'PENDING_PAYMENT' ? 'PENDING_PAYMENT' : 'ACTIVE',
    licenseId: state.payload.license_id,
    ownerName: state.payload.owner_name,
    licenseType: state.payload.license_type,
  }
}

export async function isDeviceApproved(): Promise<boolean> {
  return (await getLicenseStatus()).approved
}

export async function activateDevice(inputKey: string): Promise<LicenseTier | null> {
  const cleaned = cleanValue(inputKey)
  const payload = verifySignedLicense(cleaned)
  if (!payload) return null

  if (payload.status === 'REVOKED' || payload.status === 'SUSPENDED') return null

  const deviceCode = await getDeviceCode()
  if (payload.device_code !== deviceCode) return null
  if (payload.max_devices !== 1) return null

  if (payload.expires_at) {
    const expiresAt = Date.parse(payload.expires_at)
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null
  }

  // Re-entering the same key on this device is always allowed (idempotent),
  // so a reinstall never burns the code. A different key may replace the
  // stored one when the stored license has ended or the new key was issued
  // later (installment renewal); an older key must not downgrade an active
  // newer license.
  const prev = await readState()
  if (prev && prev.payload.license_id !== payload.license_id) {
    const prevExpiresAt = prev.payload.expires_at ? Date.parse(prev.payload.expires_at) : Number.NaN
    const prevEnded = prev.payload.status === 'REVOKED'
      || prev.payload.status === 'SUSPENDED'
      || (Number.isFinite(prevExpiresAt) && prevExpiresAt <= Date.now())
    const issuedAt = Date.parse(payload.issued_at)
    const prevIssuedAt = Date.parse(prev.payload.issued_at)
    const supersedes = Number.isNaN(issuedAt) || Number.isNaN(prevIssuedAt) || issuedAt >= prevIssuedAt
    if (!prevEnded && !supersedes) return null
  }

  const now = Date.now()
  const state: StoredLicense = {
    tier: payload.tier,
    key: cleaned,
    payload,
    lastSeenMs: now,
    lastSeenWallMs: now,
  }
  await SecureStore.setItemAsync(LICENSE_STATE_KEY, JSON.stringify(state))
  return payload.tier
}

export async function revokeDeviceLicense(): Promise<void> {
  await SecureStore.deleteItemAsync(LICENSE_STATE_KEY)
}

export function encodeLicensePayload(payload: SignedLicensePayload, signature: Uint8Array): string {
  const payloadBytes = textBytes(JSON.stringify(payload))
  return `SF1.${bytesToBase64(payloadBytes)}.${bytesToBase64(signature)}`
}
