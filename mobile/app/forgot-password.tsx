import { useState } from 'react'
import { useRouter, type Href } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'

import { Card, Screen } from '@/src/components/NativeUi'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useTheme, type ThemeColors } from '@/src/theme/colors'
import {
  getPasswordRecoveryStatus,
  requestPasswordRecovery,
} from '@/src/services/api'

const ORANGE = '#FF6A00'

export default function ForgotPasswordScreen() {
  const { colors } = useTheme()
  const { language } = useI18n()
  const database = useSQLiteContext()
  const router = useRouter()
  const sw = language === 'sw'
  const [accountId, setAccountId] = useState('')
  const [identity, setIdentity] = useState('')
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const styles = makeStyles(colors)

  const submit = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await requestPasswordRecovery(database, { accountId, identity, reason })
      setReference(result.reference)
      setMessage(result.message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const checkStatus = async () => {
    if (busy || !reference.trim()) return
    setBusy(true)
    setError('')
    try {
      const result = await getPasswordRecoveryStatus(database, reference)
      setMessage(`${result.status}: ${result.message}`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const field = (
    label: string,
    value: string,
    onChangeText: (value: string) => void,
    multiline = false,
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        editable={!busy}
        autoCapitalize="none"
        autoCorrect={false}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={[styles.input, multiline && styles.multiline]}
      />
    </View>
  )

  return (
    <Screen>
      <Text style={styles.title}>
        {sw ? 'Umesahau akaunti ya ShopFlow?' : 'Forgot your ShopFlow account?'}
      </Text>
      <Text style={styles.note}>
        {sw
          ? 'Hii ni kwa akaunti ya ShopFlow mtandaoni pekee, si nenosiri la akaunti ya duka inayotumika kwenye kifaa hiki. Ombi linahitaji intaneti. Shughuli za duka zinaendelea kufanya kazi nje ya mtandao.'
          : 'This is only for your online ShopFlow account, not the local shop login used on this device. Recovery requires internet. Shop operations remain available offline.'}
      </Text>
      <Card>
        {field(sw ? 'Kitambulisho cha Akaunti ya ShopFlow' : 'ShopFlow Account ID', accountId, setAccountId)}
        {field(sw ? 'Barua pepe iliyosajiliwa au simu' : 'Registered email or phone', identity, setIdentity)}
        <Text style={styles.hint}>
          {sw
            ? 'Namba ya simu hutumika kuthibitisha utambulisho tu; kiungo hutumwa kwa barua pepe iliyothibitishwa.'
            : 'A phone number is used for identity checking only; the reset link is sent to the verified email.'}
        </Text>
        {field(sw ? 'Sababu ya ombi' : 'Reason for request', reason, setReason, true)}
        <Pressable
          accessibilityRole="button"
          disabled={busy || !accountId.trim() || !identity.trim() || reason.trim().length < 10}
          onPress={() => void submit()}
          style={({ pressed }) => [styles.button, (pressed || busy) && styles.pressed]}
        >
          <Text style={styles.buttonText}>
            {busy
              ? (sw ? 'Tafadhali subiri…' : 'Please wait…')
              : (sw ? 'Tuma ombi la urejeshaji' : 'Submit recovery request')}
          </Text>
        </Pressable>
        {message ? <Text accessibilityRole="text" style={styles.message}>{message}</Text> : null}
        {reference ? field(sw ? 'Namba ya kufuatilia ombi' : 'Request reference', reference, setReference) : null}
        {reference ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void checkStatus()}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryText}>{sw ? 'Angalia hali' : 'Check status'}</Text>
          </Pressable>
        ) : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      </Card>
      <Pressable accessibilityRole="button" onPress={() => router.replace('/login' as Href)} style={styles.back}>
        <Text style={styles.secondaryText}>{sw ? 'Rudi kwenye kuingia' : 'Back to local login'}</Text>
      </Pressable>
    </Screen>
  )
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    title: { color: colors.text, fontSize: 25, fontWeight: '800', marginBottom: 8 },
    note: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 16 },
    field: { gap: 6, marginBottom: 12 },
    label: { color: colors.text, fontSize: 14, fontWeight: '600' },
    input: {
      minHeight: 46,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 15,
    },
    multiline: { minHeight: 90 },
    hint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: -6, marginBottom: 12 },
    button: { backgroundColor: ORANGE, borderRadius: 999, padding: 14, alignItems: 'center', marginTop: 4 },
    buttonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
    secondaryButton: { alignItems: 'center', padding: 12 },
    secondaryText: { color: ORANGE, fontSize: 13, fontWeight: '700' },
    message: { color: colors.text, fontSize: 13, lineHeight: 19, marginVertical: 10 },
    error: { color: colors.danger, fontSize: 13, marginTop: 8 },
    back: { alignItems: 'center', padding: 14 },
    pressed: { opacity: 0.75 },
  })
}
