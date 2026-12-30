import { getApiBaseUrl } from '@/src/services/api'
import { activateDevice, getDeviceCode, type LicenseTier } from '@/src/security/deviceLicense'

export type AutoClaimResult =
  | { state: 'unlocked'; tier: LicenseTier }
  | { state: 'pending' }
  | { state: 'conflict'; message: string }
  | { state: 'offline' }

export async function claimPaidLicenseOnline(txRef: string): Promise<AutoClaimResult> {
  const cleanRef = txRef.replace(/\s+/g, '').trim().toUpperCase()
  if (!cleanRef) return { state: 'pending' }

  try {
    const baseUrl = (await getApiBaseUrl()).replace(/\/+$/, '')
    const deviceCode = await getDeviceCode()
    const response = await fetch(`${baseUrl}/api/v1/licenses/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tx_ref: cleanRef, device_code: deviceCode }),
    })

    if (response.status === 409) {
      const err = (await response.json().catch(() => null)) as { detail?: string } | null
      return {
        state: 'conflict',
        message: err?.detail ?? 'Muamala huu tayari umetumika kwenye kifaa kingine.',
      }
    }

    if (!response.ok) return { state: 'offline' }

    const data = (await response.json()) as {
      paid?: boolean
      activation_key?: string | null
    }
    if (!data.paid || !data.activation_key) {
      return { state: 'pending' }
    }

    const tier = await activateDevice(data.activation_key)
    return tier ? { state: 'unlocked', tier } : { state: 'pending' }
  } catch {
    return { state: 'offline' }
  }
}
