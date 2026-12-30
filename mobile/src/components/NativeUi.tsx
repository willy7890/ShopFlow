import { useState, type PropsWithChildren, type ReactNode } from 'react'
import { useSegments } from 'expo-router'
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { FlagLanguageToggle } from '@/src/components/FlagLanguageToggle'
import { ShopFlowLoader } from '@/src/components/ShopFlowLoader'
import { useTheme, type ThemeColors } from '@/src/theme/colors'
import { useI18n } from '@/src/i18n/I18nProvider'
import { ChevronDown, Eye, EyeOff, Globe } from 'lucide-react-native'
import { passwordVisibilityState, togglePasswordVisibility } from '@/src/domain/passwordVisibility'

export function Screen({
  children,
  keyboardAware = false,
  compact = false,
  header,
}: PropsWithChildren<{ keyboardAware?: boolean; compact?: boolean; header?: ReactNode }>) {
  const { colors } = useTheme()
  const segments = useSegments()
  const inTabLayout = segments[0] === '(tabs)'
  const styles = createStyles(colors)
  const scrollView = (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.content,
        compact && styles.compactContent,
        header != null && styles.contentWithHeader,
      ]}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  )
  const content = keyboardAware ? (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1 }}
    >
      {scrollView}
    </KeyboardAvoidingView>
  ) : scrollView

  return (
    <SafeAreaView style={styles.safeArea} edges={inTabLayout ? [] : ['top', 'left', 'right']}>
      {header ? <View style={styles.headerWrapper}>{header}</View> : null}
      {content}
    </SafeAreaView>
  )
}

export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  const { colors } = useTheme()
  const styles = createStyles(colors)
  return (
    <View style={styles.titleBlock}>
      <Text style={styles.pageTitle}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  )
}

export function Card({ children, style }: PropsWithChildren<{ style?: object }>) {
  const { colors } = useTheme()
  const styles = createStyles(colors)
  return <View style={[styles.card, style]}>{children}</View>
}

export function Field({
  label,
  error,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  const { colors } = useTheme()
  const styles = createStyles(colors)
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[styles.input, props.style]}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  )
}

export function PasswordField({
  label,
  value,
  onChangeText,
  autoCapitalize = 'none',
  error,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  const { colors } = useTheme()
  const { t } = useI18n()
  const styles = createStyles(colors)
  const [visible, setVisible] = useState(false)
  const visibility = passwordVisibilityState(visible)
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.passwordInput}>
        <TextInput
          {...props}
          accessibilityLabel={label}
          autoCapitalize={autoCapitalize}
          onChangeText={onChangeText}
          placeholderTextColor={colors.muted}
          secureTextEntry={visibility.secureTextEntry}
          style={styles.passwordTextInput}
          value={value}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(visibility.accessibilityLabel)}
          accessibilityState={{ selected: visible }}
          onPress={() => setVisible(togglePasswordVisibility)}
          style={styles.passwordVisibility}
          hitSlop={8}
        >
          {visible ? (
            <EyeOff size={20} color={colors.muted} strokeWidth={2} />
          ) : (
            <Eye size={20} color={colors.muted} strokeWidth={2} />
          )}
        </Pressable>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  )
}

export function Button({
  label,
  onPress,
  disabled = false,
  secondary = false,
  icon,
  trailing,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
  secondary?: boolean
  icon?: ReactNode
  trailing?: ReactNode
}) {
  const { colors } = useTheme()
  const styles = createStyles(colors)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondaryButton,
        disabled && styles.disabledButton,
        pressed && !disabled && styles.pressedButton,
      ]}
    >
      {icon}
      <Text style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{label}</Text>
      {trailing}
    </Pressable>
  )
}

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return <ShopFlowLoader labelSw={label} labelEn={label} />
}

export function LanguageSelector() {
  const { colors } = useTheme()
  const { language, setLanguage, t } = useI18n()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const styles = createStyles(colors)
  const isSw = language === 'sw'

  const select = async (option: 'en' | 'sw') => {
    setError(null)
    setOpen(false)
    try {
      await setLanguage(option)
    } catch {
      setError(t('common.languageSaveError'))
    }
  }

  return (
    <View style={{ position: 'relative', zIndex: 100 }}>
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen((prev) => !prev)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 11,
          paddingVertical: 7,
          borderRadius: 999,
          backgroundColor: colors.surface,
          borderWidth: 1.5,
          borderColor: colors.border,
        }}
      >
        <Globe size={16} color={colors.accent} strokeWidth={2} />
        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
          {isSw ? 'Kiswahili' : 'English'}
        </Text>
        <ChevronDown size={14} color={colors.accent} strokeWidth={2} />
      </Pressable>

      {open && (
        <View
          style={{
            position: 'absolute',
            top: 44,
            right: 0,
            backgroundColor: colors.surface,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            shadowColor: '#000',
            shadowOpacity: 0.15,
            shadowRadius: 6,
            elevation: 6,
            overflow: 'hidden',
            minWidth: 140,
            zIndex: 101,
          }}
        >
          <Pressable
            onPress={() => void select('sw')}
            style={{ paddingVertical: 10, paddingHorizontal: 14, backgroundColor: isSw ? colors.accentSurface : 'transparent' }}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: isSw ? colors.accent : colors.text }}>Kiswahili</Text>
          </Pressable>
          <Pressable
            onPress={() => void select('en')}
            style={{ paddingVertical: 10, paddingHorizontal: 14, backgroundColor: !isSw ? colors.accentSurface : 'transparent' }}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: !isSw ? colors.accent : colors.text }}>English</Text>
          </Pressable>
        </View>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    safeArea: { flex: 1, backgroundColor: colors.background },
    scroll: { flex: 1, backgroundColor: colors.background },
    headerWrapper: {
      paddingHorizontal: 20,
      paddingTop: Platform.OS === 'android' ? 6 : 4,
      paddingBottom: 4,
      zIndex: 10,
    },
    content: { padding: 20, paddingTop: 64, paddingBottom: 36, gap: 16 },
    contentWithHeader: { paddingTop: 12 },
    compactContent: { paddingTop: 16, paddingBottom: 24 },
    titleBlock: { gap: 5, marginBottom: 2 },
    pageTitle: { color: colors.text, fontSize: 27, fontWeight: '700' },
    subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20 },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 16,
      borderWidth: 1,
      gap: 12,
      padding: 16,
    },
    field: { gap: 7 },
    label: { color: colors.text, fontSize: 14, fontWeight: '600' },
    input: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 11,
      borderWidth: 1,
      color: colors.text,
      fontSize: 16,
      minHeight: 48,
      paddingHorizontal: 13,
    },
    passwordInput: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 11,
      borderWidth: 1,
      flexDirection: 'row',
      minHeight: 50,
    },
    passwordTextInput: {
      color: colors.text,
      flex: 1,
      fontSize: 16,
      minHeight: 48,
      paddingHorizontal: 13,
    },
    passwordVisibility: { alignItems: 'center', justifyContent: 'center', minHeight: 48, paddingHorizontal: 14 },
    error: { color: colors.danger, fontSize: 13 },
    button: {
      alignItems: 'center',
      backgroundColor: colors.accent,
      borderRadius: 12,
      flexDirection: 'row',
      gap: 8,
      justifyContent: 'center',
      minHeight: 50,
      paddingHorizontal: 16,
    },
    secondaryButton: { backgroundColor: colors.surfaceMuted, borderColor: colors.border, borderWidth: 1 },
    disabledButton: { opacity: 0.5 },
    pressedButton: { backgroundColor: colors.accentPressed },
    buttonText: { color: '#17191C', fontSize: 16, fontWeight: '700' },
    secondaryButtonText: { color: colors.text },
  })
}
