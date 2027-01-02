
import { useState } from 'react'
import { useLocalSearchParams, useRouter, type Href } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'

import { ArrowLeft, Eye, EyeOff } from 'lucide-react-native'

import { AppIcon } from '@/src/components/AppIcon'

import { FlagLanguageToggle } from '@/src/components/FlagLanguageToggle'
import { Card, Screen } from '@/src/components/NativeUi'
import { SHOPFLOW_LOGO, ShopFlowLoader } from '@/src/components/ShopFlowLoader'
import { SunMoonToggle } from '@/src/components/SunMoonToggle'
import { authenticateUser } from '@/src/repositories/workspace'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useTheme, type ThemeColors } from '@/src/theme/colors'

const ORANGE = '#FF6A00'
const ORANGE_SOFT = '#FFF1E6'

const COPY = {
  sw: {
    back: 'Rudi',
    badge: 'Akaunti ya Duka',
    titlePrefix: 'Karibu Tena',
    subtitle:
      'Ingiza namba ya simu au jina la mtumiaji na nenosiri lako ili uendelee kusimamia duka.',
    usernameLabel: 'Namba ya Simu / Jina la Mtumiaji',
    usernamePlaceholder: 'Mfano: 0712 345 678',
    passwordLabel: 'Nenosiri',
    passwordPlaceholder: 'Ingiza nenosiri lako',
    showPassword: 'Onyesha nenosiri',
    hidePassword: 'Ficha nenosiri',
    loginBtn: 'Ingia Kwenye ShopFlow',
    loggingIn: 'Inaingia...',
    recoveryBtn: 'Umesahau akaunti ya ShopFlow mtandaoni?',
    setupBtn: 'Huna Duka Bado? Anzisha Duka Lako',
    missingFields:
      'Tafadhali jaza namba ya simu (au jina la mtumiaji) na nenosiri.',
    invalidLogin:
      'Namba ya simu au nenosiri si sahihi. Jaribu tena.',
  },
  en: {
    back: 'Back',
    badge: 'Shop Account',
    titlePrefix: 'Welcome Back to',
    subtitle:
      'Enter your phone number or username and password to continue managing your shop.',
    usernameLabel: 'Phone Number / Username',
    usernamePlaceholder: 'Example: 0712 345 678',
    passwordLabel: 'Password',
    passwordPlaceholder: 'Enter your password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    loginBtn: 'Login to ShopFlow',
    loggingIn: 'Signing in...',
    recoveryBtn: 'Forgot your online ShopFlow account?',
    setupBtn: 'New Here? Set Up Your Shop',
    missingFields:
      'Please enter your phone number (or username) and password.',
    invalidLogin:
      'Incorrect phone number or password. Please try again.',
  },
} as const

export default function LoginScreen() {
  const { colors, mode, toggleMode } = useTheme()

  const {
    language,
    setLanguage,
    error: localizeError,
  } = useI18n()

  const database = useSQLiteContext()
  const router = useRouter()

  const { notice } = useLocalSearchParams<{
    notice?: string
  }>()

  const styles = createStyles(colors)
  const copy = language === 'sw' ? COPY.sw : COPY.en

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const clearError = () => {
    if (error) {
      setError(null)
    }
  }

  const handleLogin = async () => {
    if (saving) return

    const cleanUsername = username.trim()

    if (!cleanUsername || !password) {
      setError(copy.missingFields)
      return
    }

    setSaving(true)
    setError(null)

    try {
      await authenticateUser(
        database,
        cleanUsername,
        password,
      )

      router.replace('/(tabs)' as Href)
    } catch (reason) {
      console.error('Login failed:', reason)
      const msg = reason instanceof Error ? reason.message : String(reason)

      if (msg.includes('Set up a business') || msg.includes('anzisha duka')) {
        setError(
          language === 'sw'
            ? 'Hujasajili duka bado. Bonyeza "Huna Duka Bado? Anzisha Duka Lako" hapo chini.'
            : 'No shop set up yet. Tap "New Here? Set Up Your Shop" below.',
        )
      } else {
        setError(
          localizeError(
            reason instanceof Error
              ? reason
              : new Error(String(reason)),
            'auth.signInError',
          ),
        )
      }
    } finally {
      setSaving(false)
    }
  }

  const topHeader = (
    <View style={styles.topBar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy.back}
        disabled={saving}
        onPress={() => router.replace('/welcome')}
        style={({ pressed }) => [
          styles.topBrand,
          pressed && styles.pressed,
        ]}
      >
        <Image
          source={SHOPFLOW_LOGO}
          resizeMode="cover"
          style={styles.topLogo}
        />
        <Text style={styles.topBrandName}>
          ShopFlow
        </Text>
      </Pressable>

      <View style={styles.topControls}>
        <FlagLanguageToggle
          language={language === 'sw' ? 'sw' : 'en'}
          onChange={setLanguage}
        />

        <SunMoonToggle
          isDark={mode === 'dark'}
          onToggle={toggleMode}
        />
      </View>
    </View>
  )

  return (
    <Screen header={topHeader}>
      <ShopFlowLoader
        overlay
        visible={saving}
        labelSw="Inaingia kwenye ShopFlow..."
        labelEn="Signing in to ShopFlow..."
      />

      <View style={styles.header}>
        <View style={styles.subTopRow}>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => router.replace('/welcome')}
            style={({ pressed }) => [
              styles.backBtn,
              pressed && styles.pressed,
            ]}
          >
            <ArrowLeft size={14} color={ORANGE} strokeWidth={2} />
            <Text style={styles.backText}>
              {copy.back}
            </Text>
          </Pressable>

          <View style={styles.pill}>
            <Text style={styles.pillText}>
              {copy.badge}
            </Text>
          </View>
        </View>

        <Text style={styles.title}>
          {copy.titlePrefix}{' '}
          <Text style={styles.accent}>
            ShopFlow
          </Text>
        </Text>

        <Text style={styles.subtitle}>
          {copy.subtitle}
        </Text>
      </View>

      {notice ? (
        <Text style={styles.notice}>
          {notice}
        </Text>
      ) : null}

      <Card>
        <View style={styles.fieldWrap}>
          <Text style={styles.label}>
            {copy.usernameLabel}
          </Text>

          <TextInput
            value={username}
            onChangeText={(value) => {
              setUsername(value)
              clearError()
            }}
            placeholder={copy.usernamePlaceholder}
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            editable={!saving}
            returnKeyType="next"
            style={styles.input}
          />
        </View>

        <View style={styles.fieldWrap}>
          <Text style={styles.label}>
            {copy.passwordLabel}
          </Text>

          <View style={styles.passwordRow}>
            <TextInput
              value={password}
              onChangeText={(value) => {
                setPassword(value)
                clearError()
              }}
              placeholder={copy.passwordPlaceholder}
              placeholderTextColor={colors.muted}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="password"
              editable={!saving}
              returnKeyType="done"
              onSubmitEditing={() => {
                void handleLogin()
              }}
              style={styles.passwordInput}
            />

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                showPassword
                  ? copy.hidePassword
                  : copy.showPassword
              }
              disabled={saving}
              hitSlop={10}
              onPress={() =>
                setShowPassword((previous) => !previous)
              }
              style={styles.eyeBtn}
            >
              <AppIcon icon={showPassword ? EyeOff : Eye} size={20} color={colors.muted} />
            </Pressable>
          </View>
        </View>

        {error ? (
          <Text
            accessibilityRole="alert"
            style={styles.error}
          >
            {error}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={() => {
            void handleLogin()
          }}
          style={({ pressed }) => [
            styles.primaryBtn,
            (pressed || saving) && styles.pressed,
          ]}
        >
          <Text style={styles.primaryBtnText}>
            {saving
              ? copy.loggingIn
              : copy.loginBtn}
          </Text>
        </Pressable>
      </Card>

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/forgot-password' as Href)}
        style={({ pressed }) => [styles.recoveryLink, pressed && styles.pressed]}
      >
        <Text style={styles.recoveryLinkText}>{copy.recoveryBtn}</Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        disabled={saving}
        onPress={() => router.push('/setup')}
        style={({ pressed }) => [
          styles.outlineBtn,
          pressed && styles.pressed,
        ]}
      >
        <Text style={styles.outlineBtnText}>
          {copy.setupBtn}
        </Text>
      </Pressable>
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 6,
      minHeight: 44,
    },

    topBrand: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },

    logoBtn: {
      borderRadius: 11,
      overflow: 'hidden',
    },

    topLogo: {
      width: 38,
      height: 38,
      borderRadius: 11,
    },

    topBrandName: {
      color: colors.text,
      fontSize: 20,
      fontWeight: '800',
      letterSpacing: -0.4,
    },

    topControls: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },

    header: {
      gap: 8,
      marginTop: 6,
      marginBottom: 14,
    },

    subTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },

    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 5,
      paddingHorizontal: 11,
      borderRadius: 999,
      backgroundColor: ORANGE_SOFT,
    },

    backText: {
      color: ORANGE,
      fontSize: 12,
      fontWeight: '700',
    },

    pill: {
      alignSelf: 'flex-start',
      backgroundColor: ORANGE_SOFT,
      paddingHorizontal: 11,
      paddingVertical: 5,
      borderRadius: 999,
    },

    pillText: {
      color: ORANGE,
      fontSize: 12,
      fontWeight: '700',
    },

    title: {
      color: colors.text,
      fontSize: 26,
      fontWeight: '800',
    },

    accent: {
      color: ORANGE,
    },

    subtitle: {
      color: colors.muted,
      fontSize: 13,
      lineHeight: 19,
    },

    notice: {
      color: ORANGE,
      backgroundColor: ORANGE_SOFT,
      padding: 10,
      borderRadius: 10,
      fontSize: 12,
      fontWeight: '600',
      marginBottom: 10,
    },

    fieldWrap: {
      gap: 6,
    },

    label: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },

    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 12,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 15,
    },

    passwordRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      backgroundColor: colors.surface,
    },

    passwordInput: {
      flex: 1,
      color: colors.text,
      fontSize: 15,
      paddingVertical: 12,
    },

    eyeBtn: {
      paddingLeft: 8,
      paddingVertical: 6,
    },

    error: {
      color: colors.danger,
      fontSize: 13,
      fontWeight: '600',
    },

    primaryBtn: {
      backgroundColor: ORANGE,
      borderRadius: 999,
      paddingVertical: 15,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 6,
    },

    primaryBtnText: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '700',
    },

    outlineBtn: {
      borderRadius: 999,
      paddingVertical: 14,
      alignItems: 'center',
      borderWidth: 1.5,
      borderColor: ORANGE,
      backgroundColor: colors.surface,
      marginTop: 14,
    },

    outlineBtnText: {
      color: ORANGE,
      fontSize: 14,
      fontWeight: '700',
    },

    recoveryLink: {
      alignItems: 'center',
      paddingVertical: 12,
    },

    recoveryLinkText: {
      color: ORANGE,
      fontSize: 13,
      fontWeight: '700',
    },

    pressed: {
      opacity: 0.8,
    },
  })
}
