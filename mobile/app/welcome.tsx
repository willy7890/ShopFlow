import { useRouter } from 'expo-router'
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { Check, ChevronRight, Package, ShieldCheck, TrendingUp, Users } from 'lucide-react-native'
import { FlagLanguageToggle } from '@/src/components/FlagLanguageToggle'
import { Screen } from '@/src/components/NativeUi'
import { SHOPFLOW_LOGO } from '@/src/components/ShopFlowLoader'
import { SunMoonToggle } from '@/src/components/SunMoonToggle'
import { TypewriterText } from '@/src/components/TypewriterText'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useTheme, type ThemeColors } from '@/src/theme/colors'

const ORANGE = '#FF6A00'
const ORANGE_SOFT = '#FFF1E6'

const FEATURE_ICONS = [TrendingUp, Package, Users, ShieldCheck] as const

const COPY = {
  sw: {
    tagline: 'Biashara Makini. Ukuaji Bora.',
    welcomePrefix: 'Karibu',
    typewriterPrefix: 'Simamia ',
    typewriterWords: [
      'Biashara Yako',
      'Mauzo Yako',
      'Stoo Yako',
      'Wateja Wako',
      'Faida Yako',
    ],
    subtitle:
      'Fuatilia mauzo yako, hifadhi taarifa za stoo, na ukue kwa kujiamini.',
    features: [
      {
        title: 'Fuatilia Mauzo',
        desc: 'Ripoti na takwimu za kila siku',
        bg: '#F0F5FF',
        iconBg: '#DBEAFE',
      },
      {
        title: 'Simamia Stoo',
        desc: 'Dhibiti bidhaa na arifa za stoo',
        bg: '#F0FDF4',
        iconBg: '#DCFCE7',
      },
      {
        title: 'Kumbukumbu za Wateja',
        desc: 'Orodha ya wateja na madeni',
        bg: '#FAF5FF',
        iconBg: '#F3E8FF',
      },
      {
        title: 'Bila Mtandao 100%',
        desc: 'Inafanya kazi bila bando au intaneti',
        bg: '#FFF7ED',
        iconBg: '#FFEDD5',
      },
    ],
    getStarted: 'Anza Sasa',
    login: 'Ingia Kwenye Akaunti Yako',
    footerTitle: 'Taarifa Zako Ziko Salama Daima',
    footerSub: 'Inafanya Kazi Kabisa Bila Mtandao',
  },
  en: {
    tagline: 'Smart Business. Better Growth.',
    welcomePrefix: 'Welcome to',
    typewriterPrefix: 'Manage ',
    typewriterWords: [
      'Your Business',
      'Your Sales',
      'Your Inventory',
      'Your Customers',
      'Your Profits',
    ],
    subtitle:
      'Track your sales, organize stock, and grow your business with confidence.',
    features: [
      {
        title: 'Track Sales',
        desc: 'Real-time sales & profit reports',
        bg: '#F0F5FF',
        iconBg: '#DBEAFE',
      },
      {
        title: 'Stock & Inventory',
        desc: 'Manage items & low-stock alerts',
        bg: '#F0FDF4',
        iconBg: '#DCFCE7',
      },
      {
        title: 'Customer Records',
        desc: 'Keep track of buyers & debts',
        bg: '#FAF5FF',
        iconBg: '#F3E8FF',
      },
      {
        title: '100% Offline Ready',
        desc: 'Works without internet data',
        bg: '#FFF7ED',
        iconBg: '#FFEDD5',
      },
    ],
    getStarted: 'Get Started',
    login: 'Login to Your Account',
    footerTitle: 'Your Data is Always Safe',
    footerSub: 'Works Completely Offline',
  },
} as const

export default function WelcomeScreen() {
  const { colors, mode, toggleMode } = useTheme()
  const { language, setLanguage, t } = useI18n()
  const router = useRouter()
  const { height, width } = useWindowDimensions()
  const compact = height < 700
  const text = language === 'sw' ? COPY.sw : COPY.en
  const featureCardWidth = width >= 768 ? '23.5%' : '48.5%'
  const featureRows = width >= 768
    ? [text.features]
    : [text.features.slice(0, 2), text.features.slice(2, 4)]
  const styles = createStyles(colors, compact, mode === 'dark')

  const topHeader = (
    <View style={styles.topBar}>
      <View style={styles.topBrand}>
        <Image
          accessibilityLabel={t('welcome.logoDescription')}
          source={SHOPFLOW_LOGO}
          resizeMode="cover"
          style={styles.topLogo}
        />
        <Text style={styles.topBrandName}>ShopFlow</Text>
      </View>

      <View style={styles.topControls}>
        <FlagLanguageToggle
          language={language === 'sw' ? 'sw' : 'en'}
          onChange={(next) => setLanguage(next)}
        />
        <SunMoonToggle isDark={mode === 'dark'} onToggle={toggleMode} />
      </View>
    </View>
  )

  return (
    <Screen header={topHeader}>
      <View style={styles.content}>
        {/* Hero Banner Section */}
        <View style={styles.hero}>
          <View style={styles.taglinePill}>
            <View style={styles.taglineDot} />
            <Text style={styles.taglineText}>{text.tagline}</Text>
          </View>

          <Text style={styles.title}>
            {text.welcomePrefix}
            {'\n'}
            <Text style={styles.titleAccent}>ShopFlow</Text>
          </Text>

          {/* Animated Typewriter Phrase */}
          <View style={styles.typewriterRow}>
            <Text style={styles.typewriterPrefix}>{text.typewriterPrefix}</Text>
            <TypewriterText
              words={text.typewriterWords}
              style={styles.typewriterTarget}
              cursorColor={ORANGE}
            />
          </View>

          <Text style={styles.subtitle}>{text.subtitle}</Text>
        </View>

        {/* Professional 2x2 Feature Cards Grid */}
        <View style={styles.featureGrid}>
          {featureRows.map((row, rowIndex) => (
            <View key={rowIndex} style={styles.featureRow}>
              {row.map((item) => {
                const index = text.features.findIndex((feature) => feature.title === item.title)
                const FeatureIcon = FEATURE_ICONS[index] ?? TrendingUp
                return (
                  <View
                    key={item.title}
                    style={[
                      styles.featureCard,
                      { backgroundColor: mode === 'dark' ? colors.surface : item.bg },
                      { width: featureCardWidth },
                    ]}
                  >
                    <View style={[styles.featureIconBadge, { backgroundColor: item.iconBg }]}>
                      <FeatureIcon size={19} color="#17191C" strokeWidth={2} />
                    </View>
                    <View style={styles.featureTextWrap}>
                      <Text style={[styles.featureTitle, { color: colors.text }]}>
                        {item.title}
                      </Text>
                      <Text style={[styles.featureDesc, { color: colors.muted }]} numberOfLines={2}>
                        {item.desc}
                      </Text>
                    </View>
                  </View>
                )
              })}
            </View>
          ))}
        </View>

        {/* Action Buttons */}
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/setup')}
            style={({ pressed }) => [
              styles.primaryBtn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.primaryBtnText}>{text.getStarted}</Text>
            <ChevronRight size={18} color="#FFFFFF" strokeWidth={2} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/login')}
            style={({ pressed }) => [
              styles.outlineBtn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.outlineBtnText}>{text.login}</Text>
          </Pressable>
        </View>

        {/* Security & Offline Badge Footer */}
        <View style={styles.footerBadge}>
          <View style={styles.checkDot}>
            <Check size={14} color="#FFFFFF" strokeWidth={2.5} />
          </View>
          <View>
            <Text style={styles.footerTitle}>{text.footerTitle}</Text>
            <Text style={styles.footerSub}>{text.footerSub}</Text>
          </View>
        </View>
      </View>
    </Screen>
  )
}

function createStyles(colors: ThemeColors, compact: boolean, isDark: boolean) {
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
    content: {
      flexGrow: 1,
      justifyContent: 'space-between',
      gap: compact ? 14 : 20,
      paddingVertical: compact ? 4 : 10,
    },
    hero: {
      gap: 8,
      marginTop: 2,
    },
    taglinePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      backgroundColor: ORANGE_SOFT,
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: '#FCE3D2',
    },
    taglineDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: ORANGE,
    },
    taglineText: {
      color: ORANGE,
      fontSize: 12.5,
      fontWeight: '700',
      letterSpacing: 0.1,
    },
    title: {
      color: colors.text,
      fontSize: compact ? 30 : 36,
      lineHeight: compact ? 36 : 42,
      fontWeight: '800',
      letterSpacing: -0.5,
      marginTop: 4,
    },
    titleAccent: {
      color: ORANGE,
    },
    typewriterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      marginVertical: 2,
    },
    typewriterPrefix: {
      fontSize: compact ? 17 : 19,
      fontWeight: '700',
      color: colors.text,
    },
    typewriterTarget: {
      fontSize: compact ? 17 : 19,
      fontWeight: '800',
      color: ORANGE,
    },
    subtitle: {
      color: colors.muted,
      fontSize: compact ? 13.5 : 14.5,
      lineHeight: 21,
    },
    featureGrid: {
      gap: 10,
    },
    featureRow: {
      width: '100%',
      flexDirection: 'row',
      gap: 10,
      justifyContent: 'space-between',
    },
    featureCard: {
      flexShrink: 0,
      borderRadius: 16,
      padding: 12,
      borderWidth: 1,
      borderColor: isDark ? colors.border : '#EAECEF',
      gap: 8,
      minHeight: 118,
    },
    featureIconBadge: {
      width: 38,
      height: 38,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    featureTextWrap: {
      gap: 2,
    },
    featureTitle: {
      fontSize: 13,
      fontWeight: '700',
    },
    featureDesc: {
      fontSize: 11,
      lineHeight: 15,
    },
    actions: {
      gap: 10,
      marginTop: 4,
    },
    primaryBtn: {
      backgroundColor: ORANGE,
      borderRadius: 14,
      paddingVertical: 15,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 4,
      shadowColor: ORANGE,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.25,
      shadowRadius: 8,
      elevation: 4,
    },
    primaryBtnText: {
      color: '#FFFFFF',
      fontSize: 16,
      fontWeight: '800',
    },
    outlineBtn: {
      borderRadius: 14,
      paddingVertical: 14,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: ORANGE,
      backgroundColor: isDark ? colors.surface : 'transparent',
    },
    outlineBtnText: {
      color: colors.text,
      fontSize: 14.5,
      fontWeight: '700',
    },
    pressed: {
      opacity: 0.82,
      transform: [{ scale: 0.99 }],
    },
    footerBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      paddingTop: 4,
    },
    checkDot: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: ORANGE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    footerTitle: {
      color: colors.text,
      fontSize: 12.5,
      fontWeight: '700',
    },
    footerSub: {
      color: colors.muted,
      fontSize: 11.5,
    },
  })
}
