import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  Globe,
  Lock,
  RefreshCw,
  Smartphone,
  type LucideIcon,
} from 'lucide-react-native';

type Language = 'sw' | 'en';

type MnoProvider =
  | 'Mpesa'
  | 'Airtel'
  | 'Mixx'
  | 'Halotel';

type TxStatus =
  | 'IDLE'
  | 'SENDING'
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'TIMEOUT';

import { getApiBaseUrl } from '@/src/services/api';

const DEFAULT_API_BASE = 'http://127.0.0.1:8000';

async function getPaymentApiBase(): Promise<string> {
  try {
    const url = await getApiBaseUrl();
    return url.replace(/\/api\/v1\/?$/, '');
  } catch {
    return DEFAULT_API_BASE;
  }
}

const BUDGET_PRESETS = [
  12000,
  30000,
];

const POLL_INTERVAL_MS = 3000;
const MAX_POLL_ATTEMPTS = 24;

const PROVIDERS: {
  id: MnoProvider;
  label: string;
  color: string;
  logo: number;
}[] = [
  {
    id: 'Mpesa',
    label: 'Vodacom M-Pesa',
    color: '#E60000',
    logo: require('@/assets/providers/vodacom-mpesa.png'),
  },
  {
    id: 'Airtel',
    label: 'Airtel Money',
    color: '#ED1C24',
    logo: require('@/assets/providers/airtel-money.png'),
  },
  {
    id: 'Mixx',
    label: 'Mixx by Yas',
    color: '#F97316',
    logo: require('@/assets/providers/mixx-by-yas.png'),
  },
  {
    id: 'Halotel',
    label: 'Halotel',
    color: '#F97316',
    logo: require('@/assets/providers/halotel.png'),
  },
];

const formatTsh = (amount: number) =>
  `TSH ${amount.toLocaleString('en-US')}`;

const COPY = {
  sw: {
    headerTitle: 'Malipo ya ShopFlow',
    subtitle: 'Washa kifaa chako na uendelee kutumia ShopFlow.',
    budgetLabel: '1. Chagua kiasi cha kulipia',
    customLabel: 'Au andika kiasi kingine (TSH)',
    providerLabel: '2. Chagua mtandao wako wa simu',
    phoneLabel: '3. Namba ya simu itakayopokea ombi la PIN',
    phonePlaceholder: 'Mfano: 0750394671',
    payBtn: 'Lipia Sasa',
    invalidAmount: 'Weka kiasi sahihi cha TSH (zaidi ya 0).',
    invalidPhone:
      'Weka namba sahihi ya Tanzania (mfano 0750394671).',
    sendingText: 'Inatuma ombi la malipo kwenye mtandao...',
    pendingTitle: 'Angalia skrini ya simu yako',
    pendingBody:
      'Dirisha la mtandao wako litatokea ili uweke PIN yako ya simu na kuthibitisha muamala.',
    paidTitle: 'Malipo yamepokelewa!',
    paidBody:
      'Muamala umethibitishwa. Unaweza kuendelea kutumia ShopFlow.',
    failedTitle: 'Muamala haukukamilika',
    failedBody:
      'Malipo yamesitishwa au yamekataliwa. Jaribu tena.',
    timeoutTitle: 'Bado tunasubiri uthibitisho',
    timeoutBody:
      'Kama tayari umeweka PIN kwenye simu yako, bonyeza Angalia Tena ili kuhakiki hali ya muamala.',
    checkAgainBtn: 'Angalia Tena',
    backBtn: 'Rudi Nyuma — Badili Namba ya Simu',
    retryBtn: 'Jaribu Malipo Mapya',
    refLabel: 'Kumbukumbu',
    selectedNetwork: 'Mtandao uliochaguliwa',
  },

  en: {
    headerTitle: 'ShopFlow Payment',
    subtitle: 'Activate your device and continue using ShopFlow.',
    budgetLabel: '1. Choose amount to pay',
    customLabel: 'Or enter another amount (TSH)',
    providerLabel: '2. Choose your mobile network',
    phoneLabel: '3. Phone number to receive the PIN prompt',
    phonePlaceholder: 'Example: 0750394671',
    payBtn: 'Pay Now',
    invalidAmount:
      'Enter a valid TSH amount greater than 0.',
    invalidPhone:
      'Enter a valid Tanzania number (e.g. 0750394671).',
    sendingText: 'Sending payment request to your network...',
    pendingTitle: 'Check your phone screen',
    pendingBody:
      'Your mobile network prompt will appear so you can enter your PIN and approve the payment.',
    paidTitle: 'Payment received!',
    paidBody:
      'Your transaction is confirmed. You can continue using ShopFlow.',
    failedTitle: 'Payment did not complete',
    failedBody:
      'The transaction was cancelled or declined. Please try again.',
    timeoutTitle: 'Still waiting for confirmation',
    timeoutBody:
      'If you already entered your PIN, tap Check Again to refresh the transaction status.',
    checkAgainBtn: 'Check Again',
    backBtn: 'Go Back — Change Phone Number',
    retryBtn: 'Start Another Payment',
    refLabel: 'Reference',
    selectedNetwork: 'Selected network',
  },
} as const;

interface ActivationKeyScreenProps {
  deviceId?: string;
  initialLanguage?: Language;
  isDarkMode?: boolean;

  onPaymentSuccess?: (info: {
    externalId: string;
    amount: number;
    activationKey?: string;
  }) => void;
}

const DARK_PALETTE = {
  bg: '#171A1D',
  card: '#23272B',
  innerBg: '#1D2125',
  border: '#3D444B',
  text: '#F2F4F7',
  muted: '#ADB4BE',
};

const LIGHT_PALETTE = {
  bg: '#F8FAFC',
  card: '#FFFFFF',
  innerBg: '#FFF7ED',
  border: '#E2E8F0',
  text: '#0F172A',
  muted: '#475569',
};

export default function ActivationKeyScreen({
  deviceId = 'SF-DEVICE',
  initialLanguage = 'sw',
  isDarkMode = true,
  onPaymentSuccess,
}: ActivationKeyScreenProps) {

  const [language, setLanguage] =
    useState<Language>(initialLanguage);

  const [amount, setAmount] = useState<number>(30000);

  const [customAmount, setCustomAmount] =
    useState<string>('30000');

  const [provider, setProvider] =
    useState<MnoProvider>('Mpesa');

  // Start empty: a pre-filled number can easily be mistaken for the
  // customer's own number and send the PIN prompt to the wrong phone.
  const [phone, setPhone] =
    useState<string>('');

  const [formError, setFormError] =
    useState<string>('');

  const [status, setStatus] =
    useState<TxStatus>('IDLE');

  const [externalId, setExternalId] =
    useState<string>('');

  const cancelledRef = useRef(false);

  const t = COPY[language];

  const palette = isDarkMode
    ? DARK_PALETTE
    : LIGHT_PALETTE;

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  // CHECK PAYMENT STATUS

  const pollStatus = async (
    txRef: string,
    paidAmount: number
  ) => {

    for (
      let attempt = 0;
      attempt < MAX_POLL_ATTEMPTS;
      attempt += 1
    ) {

      await new Promise((resolve) =>
        setTimeout(resolve, POLL_INTERVAL_MS)
      );

      if (cancelledRef.current) return;

      try {

        const apiBase = await getPaymentApiBase();
        const res = await fetch(
          `${apiBase}/payments/azampay/status/${encodeURIComponent(txRef)}`
        );

        if (!res.ok) continue;

        const data = await res.json();

        if (cancelledRef.current) return;

        if (data.status === 'PAID') {

          setStatus('PAID');

          onPaymentSuccess?.({
            externalId: txRef,
            amount: paidAmount,
            activationKey: data.activationKey || data.activation_key,
          });

          return;
        }

        if (data.status === 'FAILED') {

          setStatus('FAILED');

          return;
        }

      } catch {
        // Continue checking if network temporarily fails.
      }
    }

    if (!cancelledRef.current) {
      setStatus('TIMEOUT');
    }
  };

  // INITIATE PAYMENT

  const handlePay = async () => {

    const cleanDigits = phone.replace(/[^0-9]/g, '');

    const validPhone =
      (cleanDigits.startsWith('0') &&
        cleanDigits.length === 10) ||
      /^255\d{9}$/.test(cleanDigits);

    if (!amount || amount <= 0) {

      setFormError(t.invalidAmount);

      return;
    }

    if (!validPhone) {

      setFormError(t.invalidPhone);

      return;
    }

    cancelledRef.current = false;

    setFormError('');

    setStatus('SENDING');

    try {

      const apiBase = await getPaymentApiBase();
      const res = await fetch(
        `${apiBase}/payments/azampay/checkout`,
        {
          method: 'POST',

          headers: {
            'Content-Type': 'application/json',
          },

          body: JSON.stringify({
            phone: cleanDigits,
            amount,
            provider,
            deviceId,
          }),
        }
      );

      const data = await res.json().catch(() => ({}));

      if (cancelledRef.current) return;

      if (!res.ok || !data.externalId) {

        setStatus('IDLE');

        setFormError(
          data.detail ||
          data.error ||
          t.failedBody
        );

        return;
      }

      setExternalId(data.externalId);

      setStatus('PENDING');

      await pollStatus(data.externalId, amount);

    } catch {

      if (!cancelledRef.current) {

        setStatus('IDLE');

        setFormError(t.failedBody);
      }
    }
  };

  // MANUAL STATUS CHECK

  const handleManualRecheck = async () => {

    if (!externalId) return;

    cancelledRef.current = false;

    setStatus('PENDING');

    await pollStatus(externalId, amount);
  };

  // RESET PAYMENT

  const resetFlow = () => {

    cancelledRef.current = true;

    setStatus('IDLE');

    setExternalId('');

    setFormError('');
  };

  const busy =
    status === 'SENDING' ||
    status === 'PENDING';

  const selectedProvider = PROVIDERS.find(
    (item) => item.id === provider
  );

  // STATUS INFORMATION

  const getStatusInfo = (): { icon: LucideIcon; title: string; body: string; color: string } | null => {

    switch (status) {

      case 'SENDING':
        return {
          icon: RefreshCw,
          title: t.sendingText,
          body: '',
          color: '#F97316',
        };

      case 'PENDING':
        return {
          icon: Smartphone,
          title: t.pendingTitle,
          body: t.pendingBody,
          color: '#F97316',
        };

      case 'PAID':
        return {
          icon: CircleCheck,
          title: t.paidTitle,
          body: t.paidBody,
          color: '#10B981',
        };

      case 'FAILED':
        return {
          icon: CircleX,
          title: t.failedTitle,
          body: t.failedBody,
          color: '#EF4444',
        };

      case 'TIMEOUT':
        return {
          icon: Clock,
          title: t.timeoutTitle,
          body: t.timeoutBody,
          color: '#F97316',
        };

      default:
        return null;
    }
  };

  const statusInfo = getStatusInfo();
  const StatusIcon = statusInfo?.icon ?? null;

  return (

    <SafeAreaView
      style={[
        styles.safeArea,
        { backgroundColor: palette.bg },
      ]}
    >

      <StatusBar
        barStyle={
          isDarkMode
            ? 'light-content'
            : 'dark-content'
        }
      />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >

        {/* HEADER */}

        <View style={styles.header}>

          <View style={styles.headerInfo}>

            <Text
              style={[
                styles.headerTitle,
                { color: palette.text },
              ]}
            >
              {t.headerTitle}
            </Text>

            <Text
              style={[
                styles.subtitle,
                { color: palette.muted },
              ]}
            >
              {t.subtitle}
            </Text>

          </View>

          <Pressable
            onPress={() =>
              setLanguage((prev) =>
                prev === 'sw' ? 'en' : 'sw'
              )
            }
            style={[
              styles.langBtn,
              {
                backgroundColor: palette.card,
                borderColor: palette.border,
              },
            ]}
          >

            <Globe size={16} color={palette.muted} strokeWidth={2} />

            <Text
              style={[
                styles.langText,
                { color: palette.text },
              ]}
            >
              {language === 'sw'
                ? 'SW'
                : 'EN'}
            </Text>

          </Pressable>

        </View>

        {/* PAYMENT FORM */}

        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.card,
              borderColor: palette.border,
            },
          ]}
        >

          {/* AMOUNT */}

          <Text
            style={[
              styles.sectionLabel,
              { color: palette.text },
            ]}
          >
            {t.budgetLabel}
          </Text>

          <View style={styles.chipRow}>

            {BUDGET_PRESETS.map((preset) => {

              const active = amount === preset;

              return (

                <Pressable
                  key={preset}
                  disabled={busy}
                  onPress={() => {

                    setAmount(preset);

                    setCustomAmount(String(preset));

                    setFormError('');
                  }}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active
                        ? '#F97316'
                        : palette.innerBg,

                      borderColor: active
                        ? '#F97316'
                        : palette.border,
                    },
                  ]}
                >

                  <Text
                    style={[
                      styles.chipText,
                      {
                        color: active
                          ? '#FFFFFF'
                          : palette.text,
                      },
                    ]}
                  >
                    {formatTsh(preset)}
                  </Text>

                </Pressable>

              );
            })}

          </View>

          {/* CUSTOM AMOUNT */}

          <Text
            style={[
              styles.inputLabel,
              { color: palette.muted },
            ]}
          >
            {t.customLabel}
          </Text>

          <TextInput
            value={customAmount}
            editable={!busy}
            keyboardType="number-pad"
            onChangeText={(raw) => {

              const digits = raw.replace(
                /[^0-9]/g,
                ''
              );

              setCustomAmount(digits);

              setAmount(
                digits ? Number(digits) : 0
              );

              if (formError) setFormError('');
            }}
            placeholder="30000"
            placeholderTextColor={palette.muted}
            style={[
              styles.input,
              {
                backgroundColor: palette.innerBg,
                borderColor: palette.border,
                color: palette.text,
              },
            ]}
          />

          {/* PROVIDERS */}

          <Text
            style={[
              styles.sectionLabel,
              { color: palette.text },
            ]}
          >
            {t.providerLabel}
          </Text>

          <View style={styles.providerContainer}>

            {PROVIDERS.map((item) => {

              const active = provider === item.id;

              return (

                <Pressable
                  key={item.id}
                  disabled={busy}
                  accessibilityState={{ selected: active, disabled: busy }}
                  onPress={() => setProvider(item.id)}
                  style={[
                    styles.providerChip,
                    {
                      backgroundColor: active
                        ? item.color + '18'
                        : palette.innerBg,

                      borderColor: active
                        ? item.color
                        : palette.border,
                    },
                  ]}
                >
                  <Image
                    source={item.logo}
                    resizeMode="contain"
                    style={styles.providerLogo}
                  />

                  <Text
                    style={[
                      styles.providerText,
                      { color: palette.text },
                    ]}
                  >
                    {item.label}
                  </Text>

                  {active && (

                    <CircleCheck size={16} color={item.color} strokeWidth={2} />

                  )}

                </Pressable>

              );
            })}

          </View>

          {/* PHONE NUMBER */}

          <Text
            style={[
              styles.inputLabel,
              { color: palette.muted },
            ]}
          >
            {t.phoneLabel}
          </Text>

          <TextInput
            value={phone}
            editable={!busy}
            keyboardType="phone-pad"
            maxLength={12}
            onChangeText={(val) => {

              setPhone(val);

              if (formError) setFormError('');
            }}
            placeholder={t.phonePlaceholder}
            placeholderTextColor={palette.muted}
            style={[
              styles.input,
              {
                backgroundColor: palette.innerBg,
                borderColor: palette.border,
                color: palette.text,
              },
            ]}
          />

          {/* ERROR MESSAGE */}

          {!!formError && (

            <View style={styles.errorContainer}>

              <CircleAlert size={18} color="#EF4444" strokeWidth={2} />

              <Text style={styles.errorText}>
                {formError}
              </Text>

            </View>

          )}

          {/* PAYMENT BUTTON */}

          {status !== 'PAID' && (

            <Pressable
              onPress={handlePay}
              disabled={busy}
              style={({ pressed }) => [
                styles.primaryBtn,
                {
                  opacity:
                    pressed || busy ? 0.75 : 1,
                },
              ]}
            >

              {status === 'SENDING' ? (

                <ActivityIndicator
                  color="#FFFFFF"
                  size="small"
                />

              ) : (

                <>

                  <Lock size={19} color="#FFFFFF" strokeWidth={2} />

                  <Text style={styles.primaryBtnText}>
                    {t.payBtn}
                  </Text>

                </>

              )}

            </Pressable>

          )}

        </View>

        {/* PAYMENT STATUS */}

        {statusInfo && (

          <View
            style={[
              styles.statusCard,
              {
                backgroundColor: palette.card,
                borderColor: statusInfo.color,
              },
            ]}
          >

            <View style={styles.statusRow}>

              {status === 'SENDING' ? (

                <ActivityIndicator
                  color={statusInfo.color}
                  size="small"
                />

              ) : (

                <>{StatusIcon ? <StatusIcon size={27} color={statusInfo.color} strokeWidth={2} /> : null}</>

              )}

              <Text
                style={[
                  styles.statusTitle,
                  { color: palette.text },
                ]}
              >
                {statusInfo.title}
              </Text>

            </View>

            {!!statusInfo.body && (

              <Text
                style={[
                  styles.statusBody,
                  { color: palette.muted },
                ]}
              >
                {statusInfo.body}
              </Text>

            )}

            {/* TRANSACTION REFERENCE */}

            {!!externalId && (

              <View
                style={[
                  styles.referenceBox,
                  {
                    backgroundColor: palette.innerBg,
                  },
                ]}
              >

                <Text
                  style={[
                    styles.refLabel,
                    { color: palette.muted },
                  ]}
                >
                  {t.refLabel}
                </Text>

                <Text
                  selectable
                  style={[
                    styles.refText,
                    { color: palette.text },
                  ]}
                >
                  {externalId}
                </Text>

              </View>

            )}

            {/* MANUAL RECHECK */}

            {status === 'TIMEOUT' && (

              <Pressable
                onPress={handleManualRecheck}
                style={styles.primaryBtn}
              >

                <RefreshCw size={19} color="#FFFFFF" strokeWidth={2} />

                <Text style={styles.primaryBtnText}>
                  {t.checkAgainBtn}
                </Text>

              </Pressable>

            )}

            {/* BACK — stop waiting and go back to correct the phone
                number (wrong number, wrong network, changed mind). */}

            {(busy ||
              status === 'TIMEOUT') && (

              <Pressable
                accessibilityRole="button"
                onPress={resetFlow}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  {
                    backgroundColor: palette.innerBg,
                    borderColor: palette.border,
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >

                <ArrowLeft size={18} color={palette.text} strokeWidth={2} />

                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: palette.text },
                  ]}
                >
                  {t.backBtn}
                </Text>

              </Pressable>

            )}

            {/* RESET */}

            {(status === 'FAILED' ||
              status === 'PAID') && (

              <Pressable
                onPress={resetFlow}
                style={[
                  styles.secondaryBtn,
                  {
                    backgroundColor: palette.innerBg,
                    borderColor: palette.border,
                  },
                ]}
              >

                <Text
                  style={[
                    styles.secondaryBtnText,
                    { color: palette.text },
                  ]}
                >
                  {t.retryBtn}
                </Text>

              </Pressable>

            )}

          </View>

        )}

      </ScrollView>

    </SafeAreaView>
  );
}

// STYLES

const styles = StyleSheet.create({

  safeArea: {
    flex: 1,
  },

  content: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 40,
    gap: 20,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },

  headerInfo: {
    flex: 1,
    gap: 5,
  },

  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
  },

  subtitle: {
    fontSize: 13,
    lineHeight: 19,
  },

  langBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    height: 38,
    borderRadius: 20,
    borderWidth: 1,
  },

  langText: {
    fontSize: 13,
    fontWeight: '700',
  },

  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },

  sectionLabel: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 4,
  },

  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
  },

  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },

  chip: {
    paddingVertical: 11,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: 1,
  },

  chipText: {
    fontSize: 13,
    fontWeight: '700',
  },

  providerContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },

  providerChip: {
    width: '100%',
    minHeight: 104,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  providerLogo: {
    width: 96,
    height: 54,
  },

  providerText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },

  input: {
    height: 50,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },

  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#EF444415',
  },

  errorText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
    lineHeight: 18,
  },

  primaryBtn: {
    minHeight: 52,
    borderRadius: 13,
    backgroundColor: '#F97316',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    marginTop: 5,
    paddingHorizontal: 16,
  },

  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },

  statusCard: {
    borderRadius: 17,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },

  statusTitle: {
    fontSize: 15,
    fontWeight: '800',
    flex: 1,
  },

  statusBody: {
    fontSize: 13,
    lineHeight: 21,
  },

  referenceBox: {
    padding: 13,
    borderRadius: 11,
    gap: 6,
  },

  refLabel: {
    fontSize: 11,
    fontWeight: '600',
  },

  refText: {
    fontSize: 12,
    fontWeight: '700',
  },

  secondaryBtn: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 12,
  },

  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },

});