import { useEffect, useState } from 'react'
import { useRouter, type Href } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import {
  getLicenseStatus,
  type LicenseStatus,
} from '@/src/security/deviceLicense'
import { useI18n } from '@/src/i18n/I18nProvider'

const ORANGE = '#FF6A00'
const ORANGE_SOFT = '#FFF1E6'

export function LicenseBanner() {
  const { language } = useI18n()
  const router = useRouter()
  const [status, setStatus] = useState<LicenseStatus | null>(null)
  const sw = language === 'sw'

  useEffect(() => {
    let active = true
    void getLicenseStatus().then((next) => {
      if (active) setStatus(next)
    })
    return () => {
      active = false
    }
  }, [])

  if (!status || status.tier === 'FULL' || !status.tier) {
    return null
  }

  const days = status.daysLeft ?? 0
  const nextLabel =
    status.tier === 'P1'
      ? sw
        ? 'Lipia P2 (20,000)'
        : 'Pay P2 (20,000)'
      : sw
        ? 'Kamilisha P3 (20,000)'
        : 'Pay P3 (20,000)'

  const headline = sw
    ? `Mpango ${status.tier}: zimebaki siku ${days}`
    : `Plan ${status.tier}: ${days} day(s) left`

  return (
    <View style={styles.banner}>
      <View style={styles.textWrap}>
        <Text style={styles.title}>{headline}</Text>
        <Text style={styles.sub}>
          {sw
            ? 'Lipia mapema ili usisimame kuuza.'
            : 'Renew early to keep selling uninterrupted.'}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/activation' as Href)}
        style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
      >
        <Text style={styles.btnText}>{nextLabel}</Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: ORANGE_SOFT,
    borderWidth: 1,
    borderColor: ORANGE,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: ORANGE,
    fontSize: 13,
    fontWeight: '800',
  },
  sub: {
    color: '#374151',
    fontSize: 11,
    fontWeight: '600',
  },
  btn: {
    backgroundColor: ORANGE,
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  btnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.82,
  },
})
