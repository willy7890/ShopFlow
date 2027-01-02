import { useEffect, useState } from 'react'
import { useRouter, type Href } from 'expo-router'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSQLiteContext } from 'expo-sqlite'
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
  const [notificationVisible, setNotificationVisible] = useState(false)
  const [notificationText, setNotificationText] = useState('')
  const database = useSQLiteContext()
  const sw = language === 'sw'

  useEffect(() => {
    let active = true
    void getLicenseStatus().then((next) => {
      if (!active) return
      setStatus(next)
      if (next.daysLeft !== null && [14, 7, 3, 1].includes(next.daysLeft)) {
        const key = `license-expiry:${next.licenseId ?? 'local'}:${next.daysLeft}`
        const message = sw
          ? `Leseni yako ya ShopFlow inaisha baada ya siku ${next.daysLeft}. Tafadhali kagua taarifa za leseni.`
          : `Your ShopFlow license expires in ${next.daysLeft} day${next.daysLeft === 1 ? '' : 's'}. Please review your license information.`
        setNotificationText(message)
        void database.runAsync(
          `INSERT OR IGNORE INTO notification_history
           (id, category, reminder_key, title, message, critical, created_at)
           VALUES (?, 'LICENSE_EXPIRY', ?, 'License expiry reminder', ?, 0, ?)`,
          key,
          key,
          message,
          new Date().toISOString(),
        ).then((result) => {
          if (result.changes > 0 && active) setNotificationVisible(true)
        }).catch(() => {})
      }
    })
    return () => {
      active = false
    }
  }, [database, sw])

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
    <>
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
      <Modal
        visible={notificationVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setNotificationVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{sw ? 'Ukumbusho wa Leseni' : 'License Reminder'}</Text>
            <Text style={styles.modalMessage}>{notificationText}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setNotificationVisible(false)}
              style={styles.modalButton}
            >
              <Text style={styles.modalButtonText}>{sw ? 'Nimeelewa' : 'Dismiss'}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
  },
  modalTitle: { color: '#20252b', fontSize: 18, fontWeight: '800', marginBottom: 8 },
  modalMessage: { color: '#515a64', fontSize: 14, lineHeight: 21, marginBottom: 16 },
  modalButton: { alignSelf: 'flex-end', backgroundColor: ORANGE, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10 },
  modalButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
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
