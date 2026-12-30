import { useEffect } from 'react'
import { AppState } from 'react-native'
import { usePathname, useRouter, type Href } from 'expo-router'
import { isDeviceApproved } from '@/src/security/deviceLicense'

export function LicenseGuard() {
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    let active = true

    const verify = async () => {
      // Unlocked routes stay reachable before activation: the entry screen
      // routes offline users to /welcome, from where they can reach /setup
      // and /activation. Everything else requires an approved device.
      if (
        pathname === '/' ||
        pathname === '/welcome' ||
        pathname === '/setup' ||
        pathname === '/login' ||
        pathname === '/activation'
      ) return
      const ok = await isDeviceApproved()
      if (active && !ok) {
        router.replace('/activation' as Href)
      }
    }

    void verify()

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void verify()
      }
    })

    return () => {
      active = false
      subscription.remove()
    }
  }, [pathname, router])

  return null
}
