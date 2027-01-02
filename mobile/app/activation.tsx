import { useEffect, useState } from 'react'
import { useSQLiteContext } from 'expo-sqlite'
import { useRouter } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import {
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'

import { Card, Screen } from '@/src/components/NativeUi'
import { SHOPFLOW_LOGO, ShopFlowLoader, useLoader } from '@/src/components/ShopFlowLoader'
import ActivationKeyScreen from '@/src/screens/ActivationKeyScreen'
import {
  activateDevice,
  getDeviceCode,
  getLicenseStatus,
  type LicenseStatus,
  type LicenseTier,
} from '@/src/security/deviceLicense'
import { claimPaidLicenseOnline } from '@/src/security/onlineLicense'
import {
  clearPendingWorkspaceSetup,
  getPendingWorkspaceSetup,
  type PendingWorkspaceSetup,
} from '@/src/repositories/pendingWorkspaceSetup'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useTheme, type ThemeColors } from '@/src/theme/colors'
import { addPendingPayment, saveLicenseRecord } from '@/src/services/licenseLocal'

const ORANGE = '#FF6A00'
const ORANGE_SOFT = '#FFF1E6'
const SUPPORT_PHONE = '255750394671'

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error('Device code load timed out')), ms)
    }),
  ])
}

type PlanChoice = 'P1' | 'P2' | 'P3' | 'FULL'
type ModeTab = 'MOBILE_MONEY' | 'MANUAL_KEY'

type Plan = {
  tier: LicenseTier
  label: string
  price: string
  sw: string
  en: string
}

const PLANS: Record<PlanChoice, Plan> = {
  P1: {
    tier: 'P1',
    label: 'P1',
    price: '12,000',
    sw: 'Awamu 1 (Siku 1-10) — TSH 12,000',
    en: 'Installment 1 (Days 1-10) — TSH 12,000',
  },
  P2: {
    tier: 'P2',
    label: 'P2',
    price: '12,000',
    sw: 'Awamu 2 (Siku 11-20) — TSH 12,000',
    en: 'Installment 2 (Days 11-20) — TSH 12,000',
  },
  P3: {
    tier: 'FULL',
    label: 'P3',
    price: '12,000',
    sw: 'Awamu 3 ya Mwisho — TSH 12,000',
    en: 'Final Installment 3 — TSH 12,000',
  },
  FULL: {
    tier: 'FULL',
    label: 'FULL',
    price: '30,000',
    sw: 'Malipo Kamili — TSH 30,000',
    en: 'Full Payment — TSH 30,000',
  },
}

function WhatsAppLogo({ color, bg }: { color: string; bg: string }) {
  return (
    <View style={iconStyles.container}>
      <View style={[iconStyles.whatsappCircle, { borderColor: color }]}>
        <View style={[iconStyles.whatsappTail, { borderColor: color }]} />
      </View>
      <View
        style={[
          iconStyles.whatsappPointer,
          { backgroundColor: bg, borderColor: color },
        ]}
      />
    </View>
  )
}

function SmsLogo({ color }: { color: string }) {
  return (
    <View style={iconStyles.container}>
      <View style={[iconStyles.smsBox, { borderColor: color }]}>
        <View style={[iconStyles.dot, { backgroundColor: color }]} />
        <View style={[iconStyles.dot, { backgroundColor: color }]} />
        <View style={[iconStyles.dot, { backgroundColor: color }]} />
      </View>
      <View style={[iconStyles.smsPointer, { borderColor: color }]} />
    </View>
  )
}

const iconStyles = StyleSheet.create({
  container: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whatsappCircle: {
    width: 19,
    height: 19,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whatsappTail: {
    width: 8,
    height: 8,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    borderBottomLeftRadius: 4,
    transform: [{ rotate: '-10deg' }],
  },
  whatsappPointer: {
    position: 'absolute',
    bottom: 1,
    left: 2,
    width: 6,
    height: 6,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    transform: [{ rotate: '12deg' }],
  },
  smsBox: {
    width: 19,
    height: 14,
    borderRadius: 4,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2.5,
  },
  dot: {
    width: 2.5,
    height: 2.5,
    borderRadius: 2,
  },
  smsPointer: {
    position: 'absolute',
    bottom: 2,
    left: 5,
    width: 5,
    height: 5,
    borderLeftWidth: 2,
    borderBottomWidth: 2,
    transform: [{ rotate: '-20deg' }],
  },
})

export default function ActivationScreen() {
  const { colors, mode } = useTheme()
  const { language } = useI18n()
  const router = useRouter()
  const database = useSQLiteContext()

  const sw = language === 'sw'
  const styles = createStyles(colors)

  const [activeTab, setActiveTab] = useState<ModeTab>('MOBILE_MONEY')
  const [deviceCode, setDeviceCode] = useState('')
  const [deviceReady, setDeviceReady] = useState(false)
  const [deviceLoadFailed, setDeviceLoadFailed] = useState(false)
  const [deviceRetry, setDeviceRetry] = useState(0)
  const [deviceApproved, setDeviceApproved] = useState(false)

  const [pendingSetup, setPendingSetup] = useState<PendingWorkspaceSetup | null>(null)
  const [workspaceReady, setWorkspaceReady] = useState(true)
  const [workspaceFailed, setWorkspaceFailed] = useState(false)
  const workspacePreparing =
    pendingSetup !== null && !workspaceReady && !workspaceFailed
  const workspaceSaveFailedText = sw
    ? 'Imeshindwa kuhifadhi biashara yako. Jaribu tena.'
    : 'Could not save your business. Please try again.'

  const [selectedPlan, setSelectedPlan] = useState<PlanChoice>('FULL')
  const [txRef, setTxRef] = useState('')
  const [inputKey, setInputKey] = useState('')

  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [requestMessage, setRequestMessage] = useState<string | null>(null)
  const [messagingFallback, setMessagingFallback] = useState(false)

  const [checking, setChecking] = useState(false)
  const [sending, setSending] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const { showLoader, hideLoader } = useLoader()

  useEffect(() => {
    let mounted = true

    const initialize = async () => {
      showLoader(
        sw ? 'Inaandaa duka lako...' : 'Preparing your shop...',
        sw ? 'Preparing your shop...' : 'Preparing your shop...'
      )
      const entry = getPendingWorkspaceSetup()
      if (entry) {
        setPendingSetup(entry)
        setWorkspaceReady(entry.status === 'ready')
        setWorkspaceFailed(entry.status === 'error')
        if (entry.status === 'error') setError(workspaceSaveFailedText)
      }

      let status: LicenseStatus | null = null
      // Load the Device Code on its own first: a license-status failure (or
      // a slow load) must never leave the code stuck on "Loading…".
      try {
        const code = await withTimeout(getDeviceCode(), 8000)
        if (!mounted) return

        setDeviceCode(code)
        setDeviceReady(true)
        setDeviceLoadFailed(false)
      } catch (reason) {
        console.warn('Could not load device code:', reason)
        if (mounted) setDeviceLoadFailed(true)
      }

      try {
        const nextStatus = await getLicenseStatus()
        status = nextStatus

        if (!mounted) return

        setDeviceApproved(nextStatus.approved)

        if (status.clockTampered) {
          setNotice(
            sw
              ? 'Tarehe ya simu imebadilishwa. Rekebisha saa au weka kodi mpya.'
              : 'Device clock changed. Fix the date or enter a new key.',
          )
        } else if (status.tier === 'P1' && !status.approved) {
          setSelectedPlan('P2')
          setNotice(
            sw
              ? 'Muda wa Awamu 1 (siku 10) umeisha. Data zako ziko salama — lipia Awamu 2 (TSH 12,000).'
              : 'Installment 1 (10 days) ended. Your data is safe — pay Installment 2 (TSH 12,000).',
          )
        } else if (status.tier === 'P2' && !status.approved) {
          setSelectedPlan('P3')
          setNotice(
            sw
              ? 'Muda wa Awamu 2 umeisha. Lipia Awamu 3 (TSH 12,000) kufungua moja kwa moja.'
              : 'Installment 2 ended. Pay Installment 3 (TSH 12,000) to unlock permanently.',
          )
        }
      } catch (reason) {
        // Keep the already-loaded Device Code on screen; only log this.
        console.warn('Could not load license status:', reason)
      }

      if (entry && mounted) {
        try {
          await entry.promise
          if (mounted) {
            setWorkspaceReady(true)
            setWorkspaceFailed(false)
          }
        } catch {
          if (mounted) {
            setWorkspaceReady(false)
            setWorkspaceFailed(true)
            setError(workspaceSaveFailedText)
          }
        }
      }

      if (!mounted) return

      if (status?.approved && entry?.consume()) {
        router.replace('/(tabs)')
      } else {
        hideLoader()
      }
    }

    void initialize().catch((reason: unknown) => {
      console.error('Activation initialization failed:', reason)
      if (!mounted) return
      setError(
        sw
          ? 'Imeshindwa kuandaa taarifa za uanzishaji.'
          : 'Could not prepare activation details.',
      )
      hideLoader()
    })

    return () => {
      mounted = false
      hideLoader()
    }
  }, [sw, deviceRetry])

  const cleanRef = txRef.replace(/\s+/g, '').trim().toUpperCase()
  const plan = PLANS[selectedPlan]

  const buildRequestMessage = () => {
    if (sw) {
      return (
        'HABARI! NAOMBA ACTIVATION KEY.\n\n' +
        'SHOPFLOW ACTIVATION REQUEST\n\n' +
        `MPANGO:\n${plan.sw}\n\n` +
        `DEVICE CODE:\n${deviceCode}\n\n` +
        `PAYMENT REFERENCE:\n${cleanRef}\n\n` +
        'Tafadhali thibitisha malipo yangu na unitumie Activation Key.\n\n' +
        'Asante!'
      )
    }

    return (
      'HELLO! REQUESTING ACTIVATION KEY.\n\n' +
      'SHOPFLOW ACTIVATION REQUEST\n\n' +
      `PLAN:\n${plan.en}\n\n` +
      `DEVICE CODE:\n${deviceCode}\n\n` +
      `PAYMENT REFERENCE:\n${cleanRef}\n\n` +
      'Please confirm my payment and send my Activation Key.\n\n' +
      'Thank you!'
    )
  }

  const copyRequestMessage = async (message: string) => {
    try {
      await Clipboard.setStringAsync(message)
      return true
    } catch {
      return false
    }
  }

  const showMessagingFallback = async (message: string) => {
    setMessagingFallback(true)
    const copied = await copyRequestMessage(message)
    setNotice(
      copied
        ? sw
          ? 'Imeshindwa kufungua programu ya ujumbe. Ujumbe wa uanzishaji umenakiliwa. Unaweza kuutuma wewe mwenyewe.'
          : 'Unable to open the messaging application. The activation message has been copied. You can send it manually.'
        : sw
          ? 'Imeshindwa kufungua programu ya ujumbe. Nakili ujumbe hapo chini na uutume wewe mwenyewe.'
          : 'Unable to open the messaging application. Copy the message below and send it manually.',
    )
  }

  const sendRequest = async (channel: 'wa' | 'sms') => {
    if (!cleanRef) {
      setError(
        sw
          ? 'Weka Namba ya Muamala kwanza.'
          : 'Enter Payment Reference first.',
      )
      return
    }

    if (workspacePreparing || workspaceFailed) return

    if (!deviceReady || !deviceCode) {
      setError(
        sw
          ? 'Taarifa za kifaa hazijapatikana.'
          : 'Device information is not ready.',
      )
      return
    }

    const messageText = buildRequestMessage()
    const message = encodeURIComponent(messageText)
    setRequestMessage(messageText)
    setMessagingFallback(false)
    setError(null)
    setSending(true)
    setRequesting(true)

    // On mobile web, open the tab synchronously in the tap handler (before
    // any await) so popup blockers allow it. `noopener` would return null.
    let webWindow: Window | null = null
    if (channel === 'wa' && Platform.OS === 'web') {
      webWindow = window.open('', '_blank')
    }

    try {
      const installmentNumber = selectedPlan === 'P1' ? 1 : selectedPlan === 'P2' ? 2 : selectedPlan === 'P3' ? 3 : 0
      const expectedAmountMinor = selectedPlan === 'FULL' ? 3000000 : 1200000
      try {
        await addPendingPayment(database, null, installmentNumber, expectedAmountMinor, cleanRef)
      } catch (reason) {
        // Recording the pending payment must not block or be misreported as
        // a messaging failure.
        console.warn('Could not record pending payment:', reason)
      }

      if (channel === 'wa') {
        const webLink = `https://wa.me/${SUPPORT_PHONE}?text=${message}`
        if (Platform.OS === 'web') {
          if (webWindow) {
            webWindow.location.href = webLink
          } else if (!window.open(webLink, '_blank')) {
            throw new Error('WhatsApp could not be opened')
          }
        } else {
          const deepLink = `whatsapp://send?phone=${SUPPORT_PHONE}&text=${message}`
          let opened = false
          try {
            if (await Linking.canOpenURL(deepLink).catch(() => false)) {
              await Linking.openURL(deepLink)
              opened = true
            }
          } catch {
            opened = false
          }
          // wa.me opens the WhatsApp app when installed, else WhatsApp Web.
          if (!opened) await Linking.openURL(webLink)
        }
        setNotice(
          sw
            ? 'WhatsApp imefunguliwa na ombi lako la Activation Key liko tayari kutumwa.'
            : 'WhatsApp opened with your activation request ready to send.',
        )
      } else {
        const smsUrl = Platform.OS === 'ios'
          ? `sms:+${SUPPORT_PHONE}&body=${message}`
          : `sms:+${SUPPORT_PHONE}?body=${message}`
        if (Platform.OS === 'web') {
          const userAgent = navigator.userAgent
          const isMobileWeb = /Android|iPhone|iPad|iPod/i.test(userAgent)
            || (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1)
          // Desktop browsers usually have no SMS handler and fail silently.
          if (!isMobileWeb) throw new Error('SMS is not available on this device')
          window.location.href = smsUrl
        } else {
          const supported = await Linking.canOpenURL(smsUrl).catch(() => false)
          if (!supported) throw new Error('SMS is not available on this device')
          await Linking.openURL(smsUrl)
        }
        setNotice(
          sw
            ? 'SMS imefunguliwa na ombi lako la Activation Key liko tayari kutumwa.'
            : 'SMS opened with your activation request ready to send.',
        )
      }
    } catch {
      await showMessagingFallback(messageText)
    } finally {
      setSending(false)
      setRequesting(false)
    }
  }

  const handleCopyRequestMessage = async () => {
    if (!requestMessage) return
    if (await copyRequestMessage(requestMessage)) {
      setNotice(
        sw
          ? 'Ujumbe wa uanzishaji umenakiliwa.'
          : 'Activation message copied.',
      )
    }
  }

  const handleRetryDeviceCode = () => {
    setDeviceLoadFailed(false)
    setError(null)
    setDeviceRetry((attempt) => attempt + 1)
  }

  const handleCopyDeviceCode = async () => {
    if (!deviceCode) return
    if (await copyRequestMessage(deviceCode)) {
      setNotice(
        sw
          ? 'Device Code imenakiliwa.'
          : 'Device Code copied.',
      )
    } else {
      setNotice(
        sw
          ? 'Imeshindwa kunakili. Soma au andika kodi iliyo hapo juu.'
          : 'Could not copy. Read or write down the code above.',
      )
    }
  }

  const handleActivate = async () => {
    if (!inputKey.trim()) {
      setError(
        sw
          ? 'Tafadhali ingiza kodi uliyopewa.'
          : 'Please enter your activation key.',
      )
      return
    }

    if (workspacePreparing || workspaceFailed) return

    setChecking(true)
    setError(null)

    try {
      const unlockedTier = await activateDevice(inputKey.trim())

      if (!unlockedTier) {
        setError(
          sw
            ? 'Kodi si sahihi kwa kifaa hiki.'
            : 'Invalid key for this device.',
        )
        return
      }

      const status = await getLicenseStatus()
      await saveLicenseRecord(
        database,
        status,
        inputKey.trim(),
        '',
        await getDeviceCode(),
      )

      clearPendingWorkspaceSetup()
      router.replace('/login')
    } catch {
      setError(
        sw
          ? 'Imeshindwa kuthibitisha kodi. Jaribu tena.'
          : 'Could not verify the activation key. Try again.',
      )
    } finally {
      setChecking(false)
    }
  }

  const handleMobilePaymentSuccess = async (info: {
    externalId: string
    amount: number
    activationKey?: string
  }) => {
    try {
      if (info.activationKey) {
        const unlockedTier = await activateDevice(info.activationKey)
        if (unlockedTier) {
          await saveLicenseRecord(
            database,
            await getLicenseStatus(),
            info.activationKey,
            '',
            await getDeviceCode(),
          )
          clearPendingWorkspaceSetup()
          router.replace('/(tabs)')
          return
        }
      }

      if (info.externalId) {
        const claimResult = await claimPaidLicenseOnline(info.externalId)
        if (claimResult.state === 'unlocked') {
          clearPendingWorkspaceSetup()
          router.replace('/(tabs)')
          return
        }
      }
    } catch (reason) {
      console.warn('Auto activation after payment error:', reason)
    }

    // Switch to manual tab and auto fill the reference if auto key failed
    setTxRef(info.externalId)
    setActiveTab('MANUAL_KEY')
    setNotice(
      sw
        ? 'Malipo yamepokelewa kikamilifu! Weka Activation Key au omba kupitia WhatsApp.'
        : 'Payment received successfully! Enter Activation Key or request via WhatsApp.'
    )
  }

  const retryWorkspaceSetup = async () => {
    if (!pendingSetup || workspacePreparing) return

    setError(null)
    setWorkspaceFailed(false)
    setWorkspaceReady(false)

    try {
      await pendingSetup.retry()
    } catch {
      setWorkspaceFailed(true)
      setError(workspaceSaveFailedText)
      return
    }

    setWorkspaceReady(true)
    if (deviceApproved && pendingSetup.consume()) {
      router.replace('/(tabs)')
    }
  }

  return (
    <Screen>
      <View style={styles.container}>
        <View style={styles.topBar}>
          <View style={styles.pill}>
            <Text style={styles.pillText}>
              {sw
                ? 'Full 30,000 • Au 3 x 12,000'
                : 'Full 30,000 • Or 3 x 12,000'}
            </Text>
          </View>
          <Image
            accessibilityLabel="ShopFlow"
            source={SHOPFLOW_LOGO}
            resizeMode="cover"
            style={styles.topLogo}
          />
        </View>

        <Text style={styles.title}>
          {sw ? 'Washa' : 'Activate'}{' '}
          <Text style={styles.accent}>ShopFlow</Text>
        </Text>

        {/* Device Code is always visible, on both tabs and before any
            WhatsApp/SMS tap, so it can be read, written down or sent from
            another phone on devices without WhatsApp or a messaging app. */}
        <View style={styles.deviceCard}>
          <Text style={styles.deviceCodeLabel}>
            {sw ? 'Kodi ya Kifaa (Device Code)' : 'Device Code'}
          </Text>
          <Text
            selectable
            accessibilityLabel={`Device Code: ${deviceCode || (deviceLoadFailed ? (sw ? 'imeshindwa kupakia' : 'could not load') : (sw ? 'inapakiwa' : 'loading'))}`}
            style={[
              styles.deviceCodeText,
              deviceLoadFailed && !deviceCode ? styles.deviceCodeErrorText : null,
            ]}
          >
            {deviceCode || (deviceLoadFailed
              ? (sw ? 'Imeshindwa kupakia' : 'Could not load')
              : (sw ? 'Inapakiwa…' : 'Loading…'))}
          </Text>
          {deviceLoadFailed && !deviceCode ? (
            <Pressable
              accessibilityRole="button"
              onPress={handleRetryDeviceCode}
              style={({ pressed }) => [
                styles.channelBtn,
                styles.copyDeviceBtn,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.channelBtnText}>
                {sw ? 'Jaribu Tena Kupakia Device Code' : 'Retry Loading Device Code'}
              </Text>
            </Pressable>
          ) : null}
          <Text selectable style={styles.deviceHint}>
            {sw
              ? `Ionyeshe au uitume kwa msimamizi kwenye +${SUPPORT_PHONE}. Unaweza kuisoma, kuiandika au kuituma kutoka simu nyingine, hata bila WhatsApp/SMS kwenye simu hii. Mtumie pia Namba ya Muamala.`
              : `Show it or send it to support on +${SUPPORT_PHONE}. You can read it, write it down or send it from another phone, even without WhatsApp/SMS on this device. Include your Payment Reference too.`}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={!deviceCode}
            onPress={() => void handleCopyDeviceCode()}
            style={({ pressed }) => [
              styles.channelBtn,
              styles.copyDeviceBtn,
              (pressed || !deviceCode) && styles.pressed,
            ]}
          >
            <Text style={styles.channelBtnText}>
              {sw ? 'Nakili Device Code' : 'Copy Device Code'}
            </Text>
          </Pressable>
        </View>

        {notice ? (
          <Text style={styles.notice}>{notice}</Text>
        ) : null}

        {workspacePreparing ? (
          <Text style={styles.notice}>
            {sw ? 'Inaandaa biashara yako…' : 'Setting up your business…'}
          </Text>
        ) : null}

        {/* MODE SWITCHER TABS */}
        <View style={styles.modeTabs}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setActiveTab('MOBILE_MONEY')}
            style={[
              styles.modeTabBtn,
              activeTab === 'MOBILE_MONEY' && styles.modeTabBtnActive,
            ]}
          >
            <Text
              style={[
                styles.modeTabText,
                activeTab === 'MOBILE_MONEY' && styles.modeTabTextActive,
              ]}
            >
              {sw ? 'Lipia kwa Simu (M-Pesa / Airtel / Mixx / Halotel)' : 'Pay via Mobile Money'}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => setActiveTab('MANUAL_KEY')}
            style={[
              styles.modeTabBtn,
              activeTab === 'MANUAL_KEY' && styles.modeTabBtnActive,
            ]}
          >
            <Text
              style={[
                styles.modeTabText,
                activeTab === 'MANUAL_KEY' && styles.modeTabTextActive,
              ]}
            >
              {sw ? 'Weka Key / WhatsApp' : 'Enter Key / WhatsApp'}
            </Text>
          </Pressable>
        </View>

        {activeTab === 'MOBILE_MONEY' ? (
          <ActivationKeyScreen
            deviceId={deviceCode || 'SF-DEVICE'}
            initialLanguage={sw ? 'sw' : 'en'}
            isDarkMode={mode === 'dark'}
            onPaymentSuccess={handleMobilePaymentSuccess}
          />
        ) : (
          <Card>
            <Text style={styles.label}>
              {sw ? '1. Chagua Mpango wa Malipo' : '1. Choose Payment Plan'}
            </Text>

            <View style={styles.tierRow}>
              {(['FULL', 'P1', 'P2', 'P3'] as PlanChoice[]).map((choice) => {
                const active = selectedPlan === choice

                return (
                  <Pressable
                    key={choice}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setSelectedPlan(choice)
                      setRequestMessage(null)
                      setMessagingFallback(false)
                    }}
                    style={[
                      styles.tierBtn,
                      active && styles.tierBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.tierCode,
                        active && styles.tierTextActive,
                      ]}
                    >
                      {PLANS[choice].label}
                    </Text>

                    <Text
                      style={[
                        styles.tierSub,
                        active && styles.tierTextActive,
                      ]}
                    >
                      {PLANS[choice].price}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            <Text style={styles.planMeta}>
              {sw ? plan.sw : plan.en}
            </Text>

            <Text style={styles.label}>
              {sw ? '2. Namba ya Muamala' : '2. Payment Reference'}
            </Text>

            <TextInput
              value={txRef}
              onChangeText={(value) => {
                setTxRef(value.toUpperCase())
                setRequestMessage(null)
                setMessagingFallback(false)
                if (error) setError(null)
              }}
              placeholder="XIEURIWUT857"
              placeholderTextColor={colors.muted}
              autoCapitalize="characters"
              autoCorrect={false}
              editable={!sending}
              style={styles.input}
            />

            <View style={styles.channelButtons}>
              <Pressable
                accessibilityRole="button"
                disabled={sending || !deviceReady || workspacePreparing || workspaceFailed}
                onPress={() => void sendRequest('wa')}
                style={({ pressed }) => [
                  styles.channelBtn,
                  (pressed || sending || !deviceReady || workspacePreparing || workspaceFailed) && styles.pressed,
                ]}
              >
                <WhatsAppLogo color={ORANGE} bg={colors.surface} />

                <Text style={styles.channelBtnText}>
                  {sw ? 'Omba Kwa WhatsApp' : 'Request via WhatsApp'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={sending || !deviceReady || workspacePreparing || workspaceFailed}
                onPress={() => void sendRequest('sms')}
                style={({ pressed }) => [
                  styles.channelBtn,
                  (pressed || sending || !deviceReady || workspacePreparing || workspaceFailed) && styles.pressed,
                ]}
              >
                <SmsLogo color={ORANGE} />

                <Text style={styles.channelBtnText}>
                  {sw ? 'Omba Kwa SMS' : 'Request via SMS'}
                </Text>
              </Pressable>
            </View>

            {requestMessage ? (
              <View style={styles.fallbackWrap}>
                {messagingFallback ? (
                  <Text selectable style={styles.fallbackMessage}>
                    {requestMessage}
                  </Text>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={sending}
                  onPress={() => void handleCopyRequestMessage()}
                  style={({ pressed }) => [
                    styles.channelBtn,
                    (pressed || sending) && styles.pressed,
                  ]}
                >
                  <Text style={styles.channelBtnText}>
                    {sw ? 'Nakili Ujumbe' : 'Copy Message'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.divider} />

            <Text style={styles.label}>
              {sw ? '3. Ingiza Kodi ya Kufungulia' : '3. Enter Activation Key'}
            </Text>

            <TextInput
              value={inputKey}
              onChangeText={(value) => {
                // Usibadilishe kuwa UPPERCASE: key halisi (SF1....) ina
                // herufi ndogo za base64 ambazo ni muhimu kwa uthibitisho.
                setInputKey(value)
                if (error) setError(null)
              }}
              placeholder="SF1..."
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!checking}
              style={styles.keyInput}
            />

            {error ? (
              <Text style={styles.error}>{error}</Text>
            ) : null}

            {workspaceFailed ? (
              <Pressable
                accessibilityRole="button"
                disabled={workspacePreparing}
                onPress={() => void retryWorkspaceSetup()}
                style={({ pressed }) => [
                  styles.channelBtn,
                  styles.retryBtn,
                  (pressed || workspacePreparing) && styles.pressed,
                ]}
              >
                <Text style={styles.channelBtnText}>
                  {sw ? 'Jaribu Tena Kuhifadhi Biashara' : 'Retry Saving Business'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              accessibilityRole="button"
              disabled={checking || workspacePreparing || workspaceFailed}
              onPress={() => void handleActivate()}
              style={({ pressed }) => [
                styles.primaryBtn,
                (pressed || checking || workspacePreparing || workspaceFailed) && styles.pressed,
              ]}
            >
              <Text style={styles.primaryBtnText}>
                {checking
                  ? sw
                    ? 'Inathibitisha...'
                    : 'Verifying...'
                  : sw
                    ? 'Fungua App Sasa'
                    : 'Unlock App Now'}
              </Text>
            </Pressable>

            <Text style={styles.note}>
              {sw
                ? 'Kodi hii inafanya kazi kwenye kifaa hiki pekee, hata bila intaneti.'
                : 'This key works only on this device, even without internet.'}
            </Text>
          </Card>
        )}
      </View>

      <ShopFlowLoader
        overlay
        visible={checking || requesting || workspacePreparing}
        labelSw={requesting ? 'Inafungua ujumbe wa ombi...' : 'Inathibitisha Activation Key...'}
        labelEn={requesting ? 'Opening activation request...' : 'Verifying Activation Key...'}
      />
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      paddingBottom: 20,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10,
    },
    pill: {
      backgroundColor: ORANGE_SOFT,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
    },
    pillText: {
      color: ORANGE,
      fontSize: 11,
      fontWeight: '700',
    },
    topLogo: {
      width: 38,
      height: 38,
      borderRadius: 11,
    },
    title: {
      color: colors.text,
      fontSize: 26,
      fontWeight: '800',
      marginBottom: 10,
    },
    accent: {
      color: ORANGE,
    },
    deviceCard: {
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: ORANGE,
      borderRadius: 16,
      paddingVertical: 14,
      paddingHorizontal: 12,
      marginBottom: 12,
    },
    deviceCodeLabel: {
      color: ORANGE,
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 1,
      textAlign: 'center',
      textTransform: 'uppercase',
    },
    deviceCodeText: {
      color: colors.text,
      fontSize: 24,
      fontWeight: '900',
      letterSpacing: 2,
      textAlign: 'center',
      marginTop: 6,
    },
    deviceCodeErrorText: {
      color: colors.danger,
      fontSize: 16,
      letterSpacing: 0,
    },
    deviceHint: {
      color: colors.muted,
      fontSize: 12,
      lineHeight: 17,
      textAlign: 'center',
      marginTop: 8,
    },
    copyDeviceBtn: {
      marginTop: 10,
    },
    notice: {
      color: ORANGE,
      backgroundColor: ORANGE_SOFT,
      padding: 10,
      borderRadius: 10,
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 12,
      lineHeight: 18,
    },
    modeTabs: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 4,
      marginBottom: 14,
      gap: 4,
    },
    modeTabBtn: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    modeTabBtnActive: {
      backgroundColor: ORANGE,
    },
    modeTabText: {
      color: colors.muted,
      fontSize: 12,
      fontWeight: '700',
      textAlign: 'center',
    },
    modeTabTextActive: {
      color: '#FFFFFF',
    },
    label: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
      marginTop: 10,
      marginBottom: 7,
    },
    tierRow: {
      flexDirection: 'row',
      gap: 6,
      marginTop: 4,
    },
    tierBtn: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: colors.border,
      alignItems: 'center',
      backgroundColor: colors.surface,
    },
    tierBtnActive: {
      backgroundColor: ORANGE,
      borderColor: ORANGE,
    },
    tierCode: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '800',
    },
    tierSub: {
      color: colors.muted,
      fontSize: 10,
      fontWeight: '700',
      marginTop: 3,
    },
    tierTextActive: {
      color: '#FFFFFF',
    },
    planMeta: {
      color: ORANGE,
      fontSize: 12,
      fontWeight: '700',
      marginTop: 8,
      lineHeight: 18,
    },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 12,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    channelButtons: {
      gap: 10,
      marginTop: 14,
    },
    channelBtn: {
      flexDirection: 'row',
      gap: 9,
      borderRadius: 999,
      paddingVertical: 13,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: ORANGE,
      backgroundColor: colors.surface,
    },
    channelBtnText: {
      color: ORANGE,
      fontSize: 13,
      fontWeight: '700',
    },
    fallbackWrap: {
      gap: 8,
      marginTop: 10,
    },
    fallbackMessage: {
      color: colors.muted,
      fontSize: 12,
      lineHeight: 18,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 10,
      backgroundColor: colors.surface,
    },
    divider: {
      height: 1,
      backgroundColor: colors.border,
      marginVertical: 18,
    },
    keyInput: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 12,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      textAlign: 'center',
      letterSpacing: 1,
    },
    error: {
      color: colors.danger,
      fontSize: 13,
      fontWeight: '600',
      marginTop: 10,
      lineHeight: 19,
    },
    primaryBtn: {
      backgroundColor: ORANGE,
      borderRadius: 999,
      paddingVertical: 15,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 14,
    },
    primaryBtnText: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '700',
    },
    note: {
      color: colors.muted,
      fontSize: 12,
      lineHeight: 18,
      textAlign: 'center',
      marginTop: 12,
    },
    retryBtn: {
      marginTop: 12,
    },
    pressed: {
      opacity: 0.65,
    },
  })
}
