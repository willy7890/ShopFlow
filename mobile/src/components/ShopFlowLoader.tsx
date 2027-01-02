import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Image,
  Modal,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useTheme } from '@/src/theme/colors'

const ORANGE = '#FF6A00'

/**
 * Tight-cropped ShopFlow mark for in-app display (no white padding, so it
 * fills its frame edge-to-edge). The padded, centred icon.png /
 * splash-icon.png masters are used only by app.json for the launcher
 * icon and native splash screen.
 */
export const SHOPFLOW_LOGO = require('../../assets/images/logo-mark.png')

interface LoaderContextType {
  showLoader: (labelSw?: string, labelEn?: string) => void
  hideLoader: () => void
  isLoading: boolean
}

const LoaderContext = createContext<LoaderContextType | undefined>(undefined)

export function LoaderProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false)
  const [labelSw, setLabelSw] = useState<string | undefined>()
  const [labelEn, setLabelEn] = useState<string | undefined>()

  const showLoader = useCallback((sw?: string, en?: string) => {
    setLabelSw(sw)
    setLabelEn(en)
    setVisible(true)
  }, [])

  const hideLoader = useCallback(() => {
    setVisible(false)
  }, [])
  const contextValue = useMemo(
    () => ({ showLoader, hideLoader, isLoading: visible }),
    [hideLoader, showLoader, visible],
  )

  return (
    <LoaderContext.Provider value={contextValue}>
      {children}
      <ShopFlowLoader
        overlay
        visible={visible}
        labelSw={labelSw}
        labelEn={labelEn}
      />
    </LoaderContext.Provider>
  )
}

export function useLoader() {
  const context = useContext(LoaderContext)
  if (!context) {
    return {
      showLoader: () => {},
      hideLoader: () => {},
      isLoading: false,
    }
  }
  return context
}

export function ShopFlowLoader({
  visible = true,
  overlay = false,
  labelSw,
  labelEn,
}: {
  visible?: boolean
  overlay?: boolean
  labelSw?: string
  labelEn?: string
}) {
  const { colors } = useTheme()
  const { language } = useI18n()
  const sw = language === 'sw'

  if (!visible) return null

  const message = sw
    ? labelSw ?? 'Inaandaa ShopFlow...'
    : labelEn ?? 'Preparing ShopFlow...'

  const content = (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.logoRing}>
        <Image
          source={SHOPFLOW_LOGO}
          resizeMode="cover"
          style={styles.logo}
        />
      </View>

      <Text style={[styles.brand, { color: colors.text }]}>
        Shop<Text style={styles.accent}>Flow</Text>
      </Text>

      <ActivityIndicator size="small" color={ORANGE} />

      <Text style={[styles.label, { color: colors.muted }]}>
        {message}
      </Text>
    </View>
  )

  if (overlay) {
    return (
      <Modal visible animationType="fade" statusBarTranslucent>
        <View style={[styles.overlayBackdrop, { backgroundColor: colors.background }]}>{content}</View>
      </Modal>
    )
  }

  return (
    <View style={[styles.fullWrap, { backgroundColor: colors.background }]}>
      {content}
    </View>
  )
}

const styles = StyleSheet.create({
  fullWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  overlayBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 268,
    borderRadius: 24,
    borderWidth: 1,
    paddingVertical: 24,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 12,
  },
  logoRing: {
    width: 66,
    height: 66,
  },
  logo: {
    width: '100%',
    height: '100%',
    borderRadius: 18,
  },
  brand: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  accent: {
    color: ORANGE,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
})
