import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import { LoadingState, Screen } from '@/src/components/NativeUi'
import { ShopFlowLoader } from '@/src/components/ShopFlowLoader'
import { getActiveWorkspace, restoreLocalWorkspace } from '@/src/repositories/workspace'
import { isResumeRoute } from '@/src/domain/resumeRoute'
import { hasOnlineSession } from '@/src/services/api'
import { useI18n } from '@/src/i18n/I18nProvider'
import { markStartup, measureStartup } from '@/src/utils/startupPerformance'

export default function EntryScreen() {
  const database = useSQLiteContext()
  const router = useRouter()
  const { t, error: localizeError } = useI18n()
  const localization = useRef({ t, localizeError })
  localization.current = { t, localizeError }
  const [message, setMessage] = useState('Preparing your local shop...')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    markStartup('entry-screen-mounted')
    let active = true
    const openApp = async () => {
      try {
        if (await measureStartup('session-token-check', hasOnlineSession)) {
          if (active) router.replace({ pathname: '/businesses', params: { startup: '1' } })
          return
        }
        await measureStartup('local-workspace-restore', () => restoreLocalWorkspace(database))
        const workspace = await measureStartup('active-workspace-read', () => getActiveWorkspace(database))
        if (!active) return
        if (workspace) {
          const savedRoute = await measureStartup('resume-route-read', () => database.getFirstAsync<{ setting_value: string }>(
            "SELECT setting_value FROM app_settings WHERE setting_key = 'last_tab_route'",
          ))
          router.replace(
            isResumeRoute(savedRoute?.setting_value) ? savedRoute.setting_value : '/(tabs)',
          )
          return
        }
        router.replace('/welcome')
      } catch (reason) {
        if (active) {
          setMessage(localization.current.localizeError(reason, 'dashboard.stockError'))
          setFailed(true)
        }
      }
    }
    void measureStartup('entry-route-resolution', openApp).then(() => markStartup('entry-route-ready'))
    return () => {
      active = false
    }
  }, [database, router])

  if (failed) {
    return (
      <Screen>
        <LoadingState label={message} />
      </Screen>
    )
  }

  return (
    <ShopFlowLoader
      labelSw="Inaandaa duka lako..."
      labelEn="Preparing your shop..."
    />
  )
}
