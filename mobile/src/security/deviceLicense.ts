import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'

export type LicenseTier = 'P1' | 'P2' | 'FULL'

export interface LicenseStatus {
  approved: boolean
  tier: LicenseTier | null
  expiresAtMs: number | null
  daysLeft: number | null
  clockTampered: boolean
}

export const LICENSE_SECRET = 'SHOPFLOW_MBEYA_SIRI_YAKO_NDEFU_2026'
const DEVICE_ID_KEY = 'shopflow_unique_device_id_v1'
const LICENSE_STATE_KEY = 'shopflow_license_state_v2'
const DAY_MS = 24 * 60 * 60 * 1000

interface StoredLicense {
  tier: LicenseTier
  key: string
  startedAtMs: number
  lastSeenMs: number
}

function cleanValue(value: string): string {
  return value.replace(/\s+/g, '').trim().toUpperCase()
}

let deviceCodePromise: Promise<string> | null = null

export function getDeviceCode(): Promise<string> {
  // The device ID is minted once and persisted in SecureStore, so within a
  // session every caller (activation screen, license status checks) shares
  // one in-flight load instead of repeating SecureStore reads and digests.
  // Sharing the promise also removes a first-run race where concurrent
  // callers could each mint a different UUID.
  deviceCodePromise ??= loadDeviceCode().catch((reason: unknown) => {
    deviceCodePromise = null
    throw reason
  })
  return deviceCodePromise
}

async function loadDeviceCode(): Promise<string> {
  let rawId = await SecureStore.getItemAsync(DEVICE_ID_KEY)
  if (!rawId) {
    rawId = Crypto.randomUUID()
    await SecureStore.setItemAsync(DEVICE_ID_KEY, rawId)
  }
  const hash = (
    await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawId)
  ).toUpperCase()
  return `SF-${hash.slice(0, 4)}-${hash.slice(4, 8)}-${hash.slice(8, 12)}`
}

export async function generateExpectedKey(
  deviceCode: string,
  tier: LicenseTier
): Promise<string> {
  const normalized = cleanValue(deviceCode)
  const digest = (
    await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      `${LICENSE_SECRET}:${normalized}:${tier}:${LICENSE_SECRET}`
    )
  ).toUpperCase()
  return `${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}`
}

async function readState(): Promise<StoredLicense | null> {
  const raw = await SecureStore.getItemAsync(LICENSE_STATE_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as StoredLicense
  } catch {
    return null
  }
}

export async function getLicenseStatus(): Promise<LicenseStatus> {
  const state = await readState()
  if (!state) {
    return { approved: false, tier: null, expiresAtMs: null, daysLeft: null, clockTampered: false }
  }

  const deviceCode = await getDeviceCode()
  const expected = await generateExpectedKey(deviceCode, state.tier)
  if (cleanValue(state.key) !== expected) {
    return { approved: false, tier: null, expiresAtMs: null, daysLeft: null, clockTampered: false }
  }

  if (state.tier === 'FULL') {
    return { approved: true, tier: 'FULL', expiresAtMs: null, daysLeft: null, clockTampered: false }
  }

  const now = Date.now()
  if (now + 5 * 60 * 1000 < state.lastSeenMs) {
    return { approved: false, tier: state.tier, expiresAtMs: null, daysLeft: 0, clockTampered: true }
  }

  const totalDays = state.tier === 'P1' ? 10 : 20
  const expiresAtMs = state.startedAtMs + totalDays * DAY_MS
  const updatedLastSeen = Math.max(state.lastSeenMs, now)
  await SecureStore.setItemAsync(
    LICENSE_STATE_KEY,
    JSON.stringify({ ...state, lastSeenMs: updatedLastSeen })
  )

  const remainingMs = expiresAtMs - now
  const daysLeft = Math.max(0, Math.ceil(remainingMs / DAY_MS))
  return {
    approved: remainingMs > 0,
    tier: state.tier,
    expiresAtMs,
    daysLeft,
    clockTampered: false,
  }
}

export async function isDeviceApproved(): Promise<boolean> {
  const status = await getLicenseStatus()
  return status.approved
}

export async function activateDevice(inputKey: string): Promise<LicenseTier | null> {
  const cleaned = cleanValue(inputKey)
  const deviceCode = await getDeviceCode()
  const tiers: LicenseTier[] = ['FULL', 'P2', 'P1']

  for (const tier of tiers) {
    const expected = await generateExpectedKey(deviceCode, tier)
    if (cleaned === expected) {
      const prev = await readState()
      const now = Date.now()
      const startedAtMs =
        tier === 'P2' && prev?.startedAtMs ? Math.min(prev.startedAtMs, now) : now
      const next: StoredLicense = {
        tier,
        key: cleaned,
        startedAtMs,
        lastSeenMs: now,
      }
      await SecureStore.setItemAsync(LICENSE_STATE_KEY, JSON.stringify(next))
      return tier
    }
  }
  return null
}

