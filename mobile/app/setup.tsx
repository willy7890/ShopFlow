
import { useState } from 'react'
import * as Crypto from 'expo-crypto'
import { useRouter } from 'expo-router'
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
import { Card, Field, Screen } from '@/src/components/NativeUi'
import { ShopFlowLoader } from '@/src/components/ShopFlowLoader'
import { SunMoonToggle } from '@/src/components/SunMoonToggle'
import { workspaceInput } from '@/src/domain/validation'
import { createWorkspace } from '@/src/repositories/workspace'
import { useTheme, type ThemeColors } from '@/src/theme/colors'
import { useI18n } from '@/src/i18n/I18nProvider'

const ORANGE = '#FF6A00'
const ORANGE_SOFT = '#FFF1E6'

const COPY = {
  sw: {
    back: 'Rudi',
    badge: 'Hatua ya Kwanza',
    titlePrefix: 'Anzisha',
    subtitle:
      'Weka taarifa za mmiliki na duka lako la kwanza ili uanze kuuza.',
    sectionTitle: 'Taarifa za Biashara Yako',
    confirmPassword: 'Thibitisha Nenosiri',
    showPassword: 'Onyesha nenosiri',
    hidePassword: 'Ficha nenosiri',
    confirmRequired: 'Tafadhali thibitisha nenosiri lako.',
    passwordMismatch:
      'Manenosiri hayafanani. Hakikisha umeandika sawa.',
    submitBtn: 'Sajili Duka na Endelea',
    submitting: 'Inasajili...',
    note:
      'Nenosiri hili linahifadhiwa kwenye simu hii pekee ili kulinda mauzo na stoo yako.',
    loginBtn: 'Tayari Una Akaunti? Ingia Hapa',
    saveFailed: 'Imeshindikana kuhifadhi taarifa. Tafadhali jaribu tena.',
  },
  en: {
    back: 'Back',
    badge: 'First Step',
    titlePrefix: 'Set up',
    subtitle:
      'Enter owner details and your first store to start selling.',
    sectionTitle: 'Your Business Details',
    confirmPassword: 'Confirm Password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    confirmRequired: 'Please confirm your password.',
    passwordMismatch:
      'Passwords do not match. Please enter the same password.',
    submitBtn: 'Create Shop & Continue',
    submitting: 'Saving...',
    note:
      'This password is stored on this device only to protect your sales and stock.',
    loginBtn: 'Already Have an Account? Login',
    saveFailed: 'Could not save your details. Please try again.',
  },
} as const

function EyePasswordField({
  label,
  value,
  onChangeText,
  showLabel,
  hideLabel,
  colors,
  styles,
}: {
  label: string
  value: string
  onChangeText: (value: string) => void
  showLabel: string
  hideLabel: string
  colors: ThemeColors
  styles: ReturnType<typeof createStyles>
}) {
  const [visible, setVisible] = useState(false)

  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>

      <View style={styles.passwordRow}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          style={styles.passwordInput}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            visible ? hideLabel : showLabel
          }
          hitSlop={10}
          onPress={() => setVisible((previous) => !previous)}
          style={styles.eyeBtn}
        >
          <AppIcon icon={visible ? EyeOff : Eye} size={20} color={colors.muted} />
        </Pressable>
      </View>
    </View>
  )
}

export default function SetupScreen() {
  const { colors, mode, toggleMode } = useTheme()
  const {
    language,
    setLanguage,
    t,
    error: localizeError,
  } = useI18n()

  const database = useSQLiteContext()
  const router = useRouter()

  const styles = createStyles(colors)
  const copy = language === 'sw' ? COPY.sw : COPY.en

  const [ownerName, setOwnerName] = useState('')
  const [ownerPhone, setOwnerPhone] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [storeName, setStoreName] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const clearError = () => {
    if (error) setError(null)
  }

  const save = async () => {
    if (saving) return

    const parsed = workspaceInput.safeParse({
      ownerName: ownerName.trim(),
      ownerPhone: ownerPhone.trim(),
      ownerPassword,
      businessName: businessName.trim(),
      storeName: storeName.trim(),
    })

    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message

      setError(
        message
          ? localizeError(
              new Error(message),
              'setup.checkDetails',
            )
          : t('setup.checkDetails'),
      )
      return
    }

    if (!confirmPassword) {
      setError(copy.confirmRequired)
      return
    }

    if (ownerPassword !== confirmPassword) {
      setError(copy.passwordMismatch)
      return
    }

    setError(null)
    setSaving(true)

    try {
      await createWorkspace(
        database,
        parsed.data,
        () => Crypto.randomUUID(),
      )

      router.replace('/activation')
    } catch (reason) {
      console.error('Workspace creation failed:', reason)
      setError(copy.saveFailed)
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
        onPress={() => router.back()}
        style={({ pressed }) => [
          styles.topBrand,
          pressed && styles.pressed,
        ]}
      >
        <Image
          source={require('../assets/images/icon.png')}
          resizeMode="cover"
          style={styles.topLogo}
        />
        <Text style={styles.topBrandName}>ShopFlow</Text>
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
        labelSw="Inasajili duka lako..."
        labelEn="Setting up your shop..."
      />

      <View style={styles.header}>
        <View style={styles.subTopRow}>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => router.back()}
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
          <Text style={styles.titleAccent}>ShopFlow</Text>
        </Text>

        <Text style={styles.subtitle}>
          {copy.subtitle}
        </Text>
      </View>

      <Card>
        <Text style={styles.sectionTitle}>
          {copy.sectionTitle}
        </Text>

        <Field
          label={t('auth.ownerName')}
          value={ownerName}
          onChangeText={(value) => {
            setOwnerName(value)
            clearError()
          }}
          autoCapitalize="words"
        />

        <Field
          label={t('auth.ownerPhone')}
          value={ownerPhone}
          onChangeText={(value) => {
            setOwnerPhone(value)
            clearError()
          }}
          placeholder={t('setup.phonePlaceholder')}
          keyboardType="phone-pad"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="tel"
        />

        <Text style={styles.hint}>
          {t('setup.phoneSignIn')}
        </Text>

        <EyePasswordField
          label={t('setup.passwordHint')}
          value={ownerPassword}
          onChangeText={(value) => {
            setOwnerPassword(value)
            clearError()
          }}
          showLabel={copy.showPassword}
          hideLabel={copy.hidePassword}
          colors={colors}
          styles={styles}
        />

        <EyePasswordField
          label={copy.confirmPassword}
          value={confirmPassword}
          onChangeText={(value) => {
            setConfirmPassword(value)
            clearError()
          }}
          showLabel={copy.showPassword}
          hideLabel={copy.hidePassword}
          colors={colors}
          styles={styles}
        />

        <Field
          label={t('auth.businessName')}
          value={businessName}
          onChangeText={(value) => {
            setBusinessName(value)
            clearError()
          }}
          autoCapitalize="words"
        />

        <Field
          label={t('setup.firstStore')}
          value={storeName}
          onChangeText={(value) => {
            setStoreName(value)
            clearError()
          }}
          placeholder={t('setup.defaultStore')}
          autoCapitalize="words"
        />

        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}

        <Pressable
          accessibilityRole="button"
          disabled={saving}
          onPress={save}
          style={({ pressed }) => [
            styles.primaryBtn,
            (pressed || saving) && styles.pressed,
          ]}
        >
          <Text style={styles.primaryBtnText}>
            {saving ? copy.submitting : copy.submitBtn}
          </Text>
        </Pressable>
      </Card>

      <Text style={styles.note}>
        {copy.note}
      </Text>

      <Pressable
        accessibilityRole="button"
        disabled={saving}
        onPress={() => router.replace('/login')}
        style={({ pressed }) => [
          styles.outlineBtn,
          pressed && styles.pressed,
        ]}
      >
        <Text style={styles.outlineBtnText}>
          {copy.loginBtn}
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

    header: {
      gap: 8,
      marginTop: 6,
      marginBottom: 14,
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
      fontSize: 28,
      fontWeight: '800',
    },

    titleAccent: {
      color: ORANGE,
    },

    subtitle: {
      color: colors.muted,
      fontSize: 14,
      lineHeight: 20,
    },

    sectionTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      marginBottom: 4,
    },

    fieldWrap: {
      gap: 6,
    },

    fieldLabel: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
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

    hint: {
      color: colors.muted,
      fontSize: 12,
      lineHeight: 17,
      marginTop: -4,
      marginBottom: 4,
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
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },

    outlineBtnText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },

    note: {
      color: colors.muted,
      fontSize: 13,
      lineHeight: 20,
      paddingHorizontal: 2,
    },

    pressed: {
      opacity: 0.8,
    },
  })
}
