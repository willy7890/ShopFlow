import { useEffect, useState, type PropsWithChildren } from 'react'
import { Text, View } from 'react-native'
import { useSQLiteContext } from 'expo-sqlite'
import { ThemeContext, themeColors, type ThemeContextValue } from './colors'
import { useI18n } from '../i18n/I18nProvider'
import { markStartup, measureStartup } from '../utils/startupPerformance'

export function ThemeProvider({ children }: PropsWithChildren) {
  const database = useSQLiteContext()
  const { t } = useI18n()
  const [mode, setMode] = useState<ThemeContextValue['mode']>('light')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void measureStartup('theme-setting-read', () => database.getFirstAsync<{ setting_value: string }>(
      `SELECT setting_value FROM app_settings WHERE setting_key = 'theme'`,
    )).then((setting) => {
      if (active) {
        setMode(setting?.setting_value === 'dark' ? 'dark' : 'light')
        markStartup('theme-settings-ready')
      }
    }).catch((reason: unknown) => {
      if (active) {
        setError(reason instanceof Error ? reason.message : 'Could not load appearance settings.')
      }
    })
    return () => { active = false }
  }, [database])

  if (error) {
    return (
      <View style={{ backgroundColor: themeColors.light.background, flex: 1, justifyContent: 'center', padding: 24 }}>
        <Text style={{ color: themeColors.light.danger }}>{t('common.error')} {error}</Text>
      </View>
    )
  }
  const toggleMode = async () => {
    const nextMode = mode === 'dark' ? 'light' : 'dark'
    await database.runAsync(
      `INSERT INTO app_settings (setting_key, setting_value) VALUES ('theme', ?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`,
      nextMode,
    )
    setMode(nextMode)
  }

  return (
    <ThemeContext.Provider value={{ mode, colors: themeColors[mode], setMode, toggleMode }}>
      {children}
    </ThemeContext.Provider>
  )
}
