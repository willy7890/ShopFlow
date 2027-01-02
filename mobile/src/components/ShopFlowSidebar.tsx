import { useMemo, useState } from 'react'
import { useLocalSearchParams, usePathname, useRouter, type Href } from 'expo-router'
import {
  BookOpen,
  Building2,
  ChartColumnIncreasing,
  ChartNoAxesCombined,
  ClipboardList,
  CreditCard,
  Database,
  Factory,
  FileText,
  HandCoins,
  Home,
  KeyRound,
  LogOut,
  Package,
  ReceiptText,
  ScrollText,
  Search,
  Settings,
  ShoppingCart,
  TrendingUp,
  Truck,
  Undo2,
  Users,
  UsersRound,
  Wallet,
  Warehouse,
  X,
  type LucideIcon,
} from 'lucide-react-native'
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'

import { AppIcon } from '@/src/components/AppIcon'
import { SHOPFLOW_LOGO } from '@/src/components/ShopFlowLoader'
import { SunMoonToggle } from '@/src/components/SunMoonToggle'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useTheme, type ThemeColors } from '@/src/theme/colors'
import { useEffect } from 'react'
import { useSQLiteContext } from 'expo-sqlite'
import { getActiveWorkspace } from '@/src/repositories/workspace'
import { getUserNavigationLayout } from '@/src/services/licenseLocal'

type NavItem = {
  key: string
  route: string
  icon: LucideIcon
  /** Route params, e.g. which internal tab the Accounts screen should open. */
  params?: Record<string, string>
  sw: string
  en: string
  section: string
}

// Accounts hosts several sections (customers, customer debts, supplier debts,
// refunds) behind internal tabs, so those entries MUST carry the tab param.
// Without it every entry landed on the default Customers tab and the debts
// section — including registering a debtor — was unreachable from here.
const NAV_ITEMS: NavItem[] = [
  // BUSINESS OPERATIONS
  { key: 'dashboard', route: '/(tabs)', icon: Home, sw: 'Dashibodi', en: 'Dashboard', section: 'ops' },
  { key: 'pos', route: '/(tabs)/pos', icon: ShoppingCart, sw: 'Uza Sasa (POS)', en: 'Point of Sale', section: 'ops' },
  { key: 'sales', route: '/(tabs)/sales', icon: ReceiptText, sw: 'Usimamizi wa Mauzo', en: 'Sales Management', section: 'ops' },
  { key: 'products', route: '/(tabs)/products', icon: Package, sw: 'Bidhaa', en: 'Products', section: 'ops' },
  { key: 'inventory', route: '/(tabs)/inventory', icon: Warehouse, sw: 'Stoo / Inventory', en: 'Inventory / Stock', section: 'ops' },
  { key: 'purchases', route: '/(tabs)/purchases', icon: Truck, sw: 'Manunuzi', en: 'Purchases', section: 'ops' },
  { key: 'suppliers', route: '/(tabs)/accounts', icon: Factory, params: { tab: 'supplier_debts' }, sw: 'Wauzaji (Suppliers)', en: 'Suppliers', section: 'ops' },

  // FINANCE & CUSTOMERS
  { key: 'customers', route: '/(tabs)/accounts', icon: Users, params: { tab: 'customers' }, sw: 'Wateja', en: 'Customers', section: 'finance' },
  { key: 'customer_debts', route: '/(tabs)/accounts', icon: HandCoins, params: { tab: 'customer_debts' }, sw: 'Madeni ya Wateja', en: 'Customer Debts', section: 'finance' },
  { key: 'supplier_debts', route: '/(tabs)/accounts', icon: FileText, params: { tab: 'supplier_debts' }, sw: 'Madeni ya Wauzaji', en: 'Supplier Debts', section: 'finance' },
  { key: 'refunds', route: '/(tabs)/accounts', icon: Undo2, params: { tab: 'refunds' }, sw: 'Chenji & Rerejesho', en: 'Change & Refunds', section: 'finance' },
  { key: 'cashbook', route: '/(tabs)/cashbook', icon: Wallet, sw: 'Daftari la Fedha', en: 'Cashbook', section: 'finance' },
  { key: 'expenses', route: '/(tabs)/cashbook', icon: CreditCard, sw: 'Matumizi (Expenses)', en: 'Expenses', section: 'finance' },
  { key: 'ledger', route: '/(tabs)/reports', icon: BookOpen, sw: 'Ledger ya Fedha', en: 'Financial Ledger', section: 'finance' },

  // REPORTS & ANALYTICS
  { key: 'reports', route: '/(tabs)/reports', icon: ChartNoAxesCombined, sw: 'Ripoti za Biashara', en: 'Business Reports', section: 'reports' },
  { key: 'pnl', route: '/(tabs)/reports', icon: TrendingUp, sw: 'Faida na Hasara', en: 'Profit & Loss', section: 'reports' },
  { key: 'stock_reports', route: '/(tabs)/reports', icon: ClipboardList, sw: 'Ripoti za Stoo', en: 'Inventory Reports', section: 'reports' },
  { key: 'analytics', route: '/(tabs)/reports', icon: ChartColumnIncreasing, sw: 'Uchambuzi wa Mauzo', en: 'Sales Analytics', section: 'reports' },

  // MANAGEMENT
  { key: 'employees', route: '/(tabs)/management', icon: UsersRound, sw: 'Wafanyakazi', en: 'Employees & Staff', section: 'mgmt' },
  { key: 'roles', route: '/(tabs)/management', icon: KeyRound, sw: 'Majukumu & Ruhusa', en: 'Roles & Permissions', section: 'mgmt' },
  { key: 'logs', route: '/(tabs)/management', icon: ScrollText, sw: 'Kumbukumbu (Logs)', en: 'Activity Logs', section: 'mgmt' },
  { key: 'profile', route: '/(tabs)/management', icon: Building2, sw: 'Taarifa za Biashara', en: 'Business Profile', section: 'mgmt' },
  { key: 'settings', route: '/(tabs)/management', icon: Settings, sw: 'Mipangilio & Msaada', en: 'Settings & Support', section: 'mgmt' },
  { key: 'backup', route: '/(tabs)/management', icon: Database, sw: 'Hifadhi (Backup)', en: 'Backup & Restore', section: 'mgmt' },
]

const SECTIONS = [
  { key: 'ops', sw: 'BUSINESS OPERATIONS', en: 'BUSINESS OPERATIONS' },
  { key: 'finance', sw: 'FINANCE & CUSTOMERS', en: 'FINANCE & CUSTOMERS' },
  { key: 'reports', sw: 'REPORTS & ANALYTICS', en: 'REPORTS & ANALYTICS' },
  { key: 'mgmt', sw: 'MANAGEMENT', en: 'MANAGEMENT' },
]

type SidebarProps = {
  visible: boolean
  isDark: boolean
  onClose: () => void
  onToggleTheme: () => void
  onSignOut?: () => void
}

const PRIMARY_NAV_KEYS = ['dashboard', 'pos', 'inventory', 'customers', 'expenses', 'reports', 'settings']

export function ShopFlowSidebar({
  visible,
  isDark,
  onClose,
  onToggleTheme,
  onSignOut,
}: SidebarProps) {
  const router = useRouter()
  const pathname = usePathname()
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>()
  const { colors } = useTheme()
  const { language } = useI18n()
  const database = useSQLiteContext()
  const [navigationKeys, setNavigationKeys] = useState<string[]>(PRIMARY_NAV_KEYS)

  const sw = language === 'sw'
  const [query, setQuery] = useState('')
  const styles = createStyles(colors)

  useEffect(() => {
    if (!visible) return
    void (async () => {
      try {
        const workspace = await getActiveWorkspace(database)
        if (!workspace) return
        const layout = await getUserNavigationLayout(database, workspace.userId)
        if (Array.isArray(layout)) {
          const permitted = (layout as unknown[])
            .filter((value): value is string => typeof value === 'string')
            .filter((key) => NAV_ITEMS.some((item) => item.key === key))
          setNavigationKeys(permitted)
        }
      } catch {
        setNavigationKeys(PRIMARY_NAV_KEYS)
      }
    })()
  }, [database, visible])

  const items = useMemo(() => {
    const navigationItems = NAV_ITEMS.filter((item) => navigationKeys.includes(item.key))
    const search = query.trim().toLowerCase()
    if (!search) return navigationItems
    return navigationItems.filter(
      (item) =>
        item.sw.toLowerCase().includes(search) ||
        item.en.toLowerCase().includes(search),
    )
  }, [navigationKeys, query])

  const isRouteActive = (item: NavItem) => {
    if (item.key === 'dashboard') {
      return pathname === '/' || pathname === '/(tabs)'
    }
    // Several sidebar entries share the Accounts route; the tab param decides.
    if (item.params?.tab) {
      return pathname.endsWith('/accounts') && tabParam === item.params.tab
    }
    const cleanRoute = item.route.replace('/(tabs)', '')
    return cleanRoute !== '' && pathname.endsWith(cleanRoute)
  }

  const navigateTo = (item: NavItem) => {
    onClose()
    if (item.params) {
      router.push({ pathname: item.route as Href, params: item.params } as Href)
    } else {
      router.push(item.route as Href)
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.drawerContainer}>
          {/* HEADER */}
          <View style={styles.headerRow}>
            <View style={styles.brandGroup}>
              <Image
                accessibilityLabel="ShopFlow"
                source={SHOPFLOW_LOGO}
                resizeMode="cover"
                style={styles.logoImage}
              />
              <View>
                <Text style={styles.brandTitle}>
                  Shop<Text style={{ color: colors.accent }}>Flow</Text>
                </Text>
                <Text style={styles.brandSub}>
                  {sw ? 'Mfumo wa Biashara' : 'Business Management'}
                </Text>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={styles.closeBtn}
            >
              <AppIcon icon={X} size={16} color={colors.muted} />
            </Pressable>
          </View>

          {/* SEARCH */}
          <View style={styles.searchBox}>
            <AppIcon icon={Search} size={16} color={colors.muted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={sw ? 'Tafuta menyu...' : 'Search menu...'}
              placeholderTextColor={colors.muted}
              style={styles.searchInput}
            />
          </View>

          {/* MENU SCROLLVIEW */}
          <ScrollView
            style={styles.menuScroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {SECTIONS.map((sec) => {
              const secItems = items.filter((item) => item.section === sec.key)
              if (secItems.length === 0) return null

              return (
                <View key={sec.key} style={styles.sectionWrap}>
                  <Text style={styles.sectionTitle}>
                    {sw ? sec.sw : sec.en}
                  </Text>

                  {secItems.map((item) => {
                    const active = isRouteActive(item)
                    const ItemIcon = item.icon

                    return (
                      <Pressable
                        key={item.key}
                        accessibilityRole="button"
                        onPress={() => navigateTo(item)}
                        style={({ pressed }) => [
                          styles.itemBtn,
                          active && styles.itemBtnActive,
                          pressed && styles.itemBtnPressed,
                        ]}
                      >
                        <View style={styles.itemGlyph}>
                          <AppIcon icon={ItemIcon} size={20} color={active ? colors.accentText : colors.muted} />
                        </View>
                        <Text style={[styles.itemLabel, active && styles.itemTextActive]}>
                          {sw ? item.sw : item.en}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              )
            })}
          </ScrollView>

          {/* FOOTER */}
          <View style={styles.footerRow}>
            <View style={styles.themeRow}>
              <View style={styles.themeCopy}>
                <Text style={styles.themeTitle}>
                  {sw ? 'Mandhari' : 'Theme'}
                </Text>
                <Text style={styles.themeValue}>
                  {isDark
                    ? (sw ? 'Mandhari ya giza' : 'Dark theme')
                    : (sw ? 'Mandhari ya mwanga' : 'Light theme')}
                </Text>
              </View>
              <SunMoonToggle isDark={isDark} onToggle={onToggleTheme} />
            </View>
            {onSignOut ? (
              <Pressable
                accessibilityRole="button"
                onPress={onSignOut}
                style={({ pressed }) => [
                  styles.logoutBtn,
                  pressed && styles.itemBtnPressed,
                ]}
              >
                <AppIcon icon={LogOut} size={18} color={colors.danger} />
                <Text style={styles.logoutText}>
                  {sw ? 'Toka Kwenye Akaunti' : 'Sign Out'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
        <Pressable style={styles.backdropPressable} onPress={onClose} />
      </View>
    </Modal>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.65)',
      flexDirection: 'row',
    },
    backdropPressable: {
      flex: 1,
    },
    drawerContainer: {
      flex: 1,
      width: '82%',
      maxWidth: 340,
      backgroundColor: colors.background,
      borderRightWidth: 1,
      borderRightColor: colors.border,
      paddingTop: 45,
      paddingHorizontal: 16,
      paddingBottom: 20,

      shadowColor: '#000000',
      shadowOffset: { width: 4, height: 0 },
      shadowOpacity: 0.5,
      shadowRadius: 10,
      elevation: 20,
    },
    menuScroll: {
      flex: 1,
      minHeight: 0,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      marginBottom: 12,
    },
    brandGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    logoImage: {
      width: 36,
      height: 36,
      borderRadius: 11,
    },
    brandTitle: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '800',
    },
    brandSub: {
      color: colors.muted,
      fontSize: 11,
    },
    closeBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 10,
      height: 40,
      marginBottom: 14,
      gap: 8,
    },
    searchInput: {
      flex: 1,
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    scrollContent: {
      paddingBottom: 20,
    },
    sectionWrap: {
      marginBottom: 18,
    },
    sectionTitle: {
      color: colors.accent,
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 1,
      marginBottom: 8,
    },
    itemBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 10,
      marginBottom: 3,
    },
    itemBtnActive: {
      backgroundColor: colors.accentSurface,
      borderWidth: 1,
      borderColor: colors.accentBorder,
    },
    itemBtnPressed: {
      opacity: 0.7,
    },
    itemGlyph: {
      width: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    itemLabel: {
      color: colors.text,
      fontSize: 13.5,
      fontWeight: '600',
    },
    itemTextActive: {
      color: colors.accentText,
      fontWeight: '800',
    },
    footerRow: {
      paddingTop: 14,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      gap: 10,
    },
    themeRow: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: 4,
    },
    themeCopy: {
      gap: 2,
    },
    themeTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
    },
    themeValue: {
      color: colors.muted,
      fontSize: 11,
    },
    logoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    logoutText: {
      color: colors.danger,
      fontSize: 13,
      fontWeight: '700',
    },
  })
}
