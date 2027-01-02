import { useCallback, useState } from 'react'
import { useFocusEffect, useRouter } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { LicenseBanner } from '@/src/components/LicenseBanner'
import { LoadingState, Screen } from '@/src/components/NativeUi'
import { formatTzs } from '@/src/domain/money'
import { dashboardMetrics, type BackendRecentSale, type DashboardMetrics } from '@/src/domain/dashboard'
import { formatNumber } from '@/src/i18n/format'
import { getSalesSummary, type SalesSummary } from '@/src/repositories/sales'
import { getActiveWorkspace, type Permission, type Workspace } from '@/src/repositories/workspace'
import { ApiError, hasOnlineSession } from '@/src/services/api'
import { fetchMobileDashboard, fetchRecentSales } from '@/src/services/dashboard'
import { syncWorkspaceOutbox, type SyncSummary } from '@/src/services/sync'
import { useTheme, type ThemeColors } from '@/src/theme/colors'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useLoader } from '@/src/components/ShopFlowLoader'
import { Package, Plus, ReceiptText, Search, TrendingUp, Warehouse } from 'lucide-react-native'
import { getUserDashboardLayout } from '@/src/services/licenseLocal'

type FilterChip = 'all' | 'products' | 'cashbook'

export default function DashboardScreen() {
  const { colors } = useTheme()
  const { language, t, error: localizeError } = useI18n()
  const { hideLoader } = useLoader()
  const database = useSQLiteContext()
  const router = useRouter()
  const styles = createStyles(colors)

  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [summary, setSummary] = useState<SalesSummary | null>(null)
  const [permissions, setPermissions] = useState<Permission[]>([])
  const [canViewDashboard, setCanViewDashboard] = useState(false)
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null)
  const [recentSales, setRecentSales] = useState<BackendRecentSale[]>([])
  const [remoteError, setRemoteError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [onlineContext, setOnlineContext] = useState(false)

  const [activeChip, setActiveChip] = useState<FilterChip>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [visibleWidgets, setVisibleWidgets] = useState<string[]>([
    'total_sales', 'total_expenses', 'available_stock', 'recent_transactions',
    'top_selling', 'customer_overview', 'profit_summary', 'sales_performance',
  ])

  const sw = language === 'sw'

  const load = useCallback(async () => {
    try {
      const current = await getActiveWorkspace(database)
      const context = await database.getFirstAsync<{ setting_value: string }>(
        "SELECT setting_value FROM app_settings WHERE setting_key = 'active_context'",
      )
      setWorkspace(current)
      if (current) {
        const layout = await getUserDashboardLayout(database, current.userId)
        if (Array.isArray(layout)) {
          setVisibleWidgets((layout as unknown[]).filter((value): value is string => typeof value === 'string'))
        }
      }
      setOnlineContext(context?.setting_value === 'online')
      const currentPermissions = current?.role === 'owner'
        ? []
        : current
          ? (await database.getAllAsync<{ permission: Permission }>(
            `SELECT permission FROM user_store_permissions
             WHERE business_id = ? AND store_id = ? AND user_id = ?`,
            current.businessId,
            current.storeId,
            current.userId,
          )).map(({ permission }) => permission)
          : []
      const dashboardAllowed = current?.role === 'owner' || currentPermissions.includes('view_dashboard')
      setPermissions(currentPermissions)
      setCanViewDashboard(dashboardAllowed)
      setSummary(current && dashboardAllowed ? await getSalesSummary(database, current) : null)
      if (!dashboardAllowed) {
        setMetrics(null)
        setRecentSales([])
      }
      setError(null)
      return { current, isOnline: context?.setting_value === 'online', dashboardAllowed, currentPermissions }
    } catch (reason) {
      setError(localizeError(reason, 'dashboard.loadError'))
      return { current: null, isOnline: false, dashboardAllowed: false, currentPermissions: [] as Permission[] }
    }
  }, [database, localizeError])

  const loadRemote = useCallback(async (
    current: Workspace,
    currentPermissions: Permission[],
  ) => {
    setRemoteError(null)
    try {
      const report = await fetchMobileDashboard(database, current, localDate())
      setMetrics(dashboardMetrics(report))
      const canViewTransactions = current.role === 'owner' || currentPermissions.includes('sell')
      if (canViewTransactions) {
        try {
          setRecentSales(await fetchRecentSales(database, current))
        } catch (reason) {
          setRecentSales([])
          setRemoteError(localizeError(reason, 'dashboard.recentError'))
        }
      } else {
        setRecentSales([])
      }
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 403) {
        setCanViewDashboard(false)
        setSummary(null)
        setMetrics(null)
        setRecentSales([])
        setRemoteError(t('dashboard.noDashboardPermission'))
      } else {
        setMetrics(null)
        setRecentSales([])
        setRemoteError(localizeError(reason, 'dashboard.remoteError'))
      }
    }
  }, [database, localizeError, t])

  const syncNow = useCallback(async (current: Workspace) => {
    setSyncing(true)
    try {
      const result: SyncSummary = await syncWorkspaceOutbox(database, current)
      const loaded = await load()
      if (loaded.current && loaded.isOnline && loaded.dashboardAllowed && await hasOnlineSession()) {
        await loadRemote(loaded.current, loaded.currentPermissions)
      }
    } catch (reason) {
      await load()
    } finally {
      setSyncing(false)
    }
  }, [database, load, loadRemote])

  useFocusEffect(useCallback(() => {
    let active = true
    void (async () => {
      try {
        const loaded = await load()
        if (!active || !loaded.current || !loaded.dashboardAllowed) return
        if (loaded.isOnline && await hasOnlineSession()) {
          await loadRemote(loaded.current, loaded.currentPermissions)
          if (active) await syncNow(loaded.current)
        }
      } finally {
        if (active) hideLoader()
      }
    })()
    return () => { active = false }
  }, [database, load, loadRemote, syncNow, hideLoader]))

  if (error) {
    return (
      <Screen>
        <View style={styles.errorCard}><Text style={styles.errorText}>{error}</Text></View>
      </Screen>
    )
  }
  if (!workspace) return <Screen><LoadingState label={t('dashboard.loading')} /></Screen>

  const isLive = onlineContext && Boolean(metrics)
  const salesTotal = isLive ? metrics?.salesTotal ?? 0 : summary?.todayTotalMinor ?? 0
  const profitTotal = metrics?.netProfit ?? (salesTotal > 0 ? Math.round(salesTotal * 0.25) : 0)
  const stockCount = metrics?.stockQuantity ?? summary?.todayCount ?? 0
  const stockWorth = metrics?.netCash ?? salesTotal
  const summaryCards = [
    {
      id: 'total_sales',
      title: sw ? 'Mauzo ya Leo' : "Today's Sales",
      value: formatTzs(salesTotal, language),
      detail: isLive
        ? `${metrics?.transactionCount ?? 0} ${sw ? 'mauzo' : 'sales'}`
        : `${summary?.todayCount ?? 0} local`,
      icon: ReceiptText,
    },
    {
      id: 'profit_summary',
      title: sw ? 'Faida ya Leo' : "Today's Profit",
      value: formatTzs(profitTotal, language),
      detail: sw ? 'Makadirio ya faida' : 'Net margin estimate',
      icon: TrendingUp,
    },
    {
      id: 'available_stock',
      title: sw ? 'Jumla ya Bidhaa' : 'Total Products',
      value: formatNumber(stockCount, language),
      detail: sw ? 'Bidhaa zilizosajiliwa' : 'Registered catalog items',
      icon: Package,
    },
    {
      id: 'sales_performance',
      title: sw ? 'Thamani ya Stoo' : 'Stock Value',
      value: formatTzs(stockWorth, language),
      detail: sw ? 'Thamani yote ya stoo' : 'Total inventory worth',
      icon: Warehouse,
    },
  ]

  return (
    <Screen>
      {/* 1. TOP HEADER */}
      <View style={styles.topHeader}>
        <View style={styles.headerLeft}>
          <View style={styles.titleWrap}>
            <Text numberOfLines={1} style={styles.businessTitle}>
              {workspace.businessName || 'ShopFlow Workspace'}
            </Text>
            <Text style={styles.dashboardSubtitle}>
              {sw ? 'Dashibodi' : 'Dashboard'}
            </Text>
          </View>
        </View>

      </View>

      <LicenseBanner />

      {/* 2. SEARCH & AI BADGE BAR */}
      <View style={styles.searchBar}>
        <Search size={17} color={colors.accent} strokeWidth={2} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={sw ? 'Tafuta bidhaa au mauzo...' : 'Search products & sales...'}
          placeholderTextColor={colors.muted}
          style={styles.searchInput}
        />
        <View style={styles.aiBadge}>
          <Text style={styles.aiBadgeText}>AI LIVE</Text>
        </View>
      </View>

      {/* 3. FILTER CHIPS */}
      <View style={styles.chipRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setActiveChip('all')}
          style={[styles.chip, activeChip === 'all' && styles.chipActive]}
        >
          <Text style={[styles.chipText, activeChip === 'all' && styles.chipTextActive]}>
            {sw ? 'Mauzo Yote' : 'All Sales'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setActiveChip('products')
            router.push('/(tabs)/products')
          }}
          style={[styles.chip, activeChip === 'products' && styles.chipActive]}
        >
          <Text style={[styles.chipText, activeChip === 'products' && styles.chipTextActive]}>
            {sw ? 'Bidhaa' : 'Products'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setActiveChip('cashbook')
            router.push('/(tabs)/cashbook')
          }}
          style={[styles.chip, activeChip === 'cashbook' && styles.chipActive]}
        >
          <Text style={[styles.chipText, activeChip === 'cashbook' && styles.chipTextActive]}>
            {sw ? 'Daftari la Fedha' : 'Cashbook'}
          </Text>
        </Pressable>
      </View>

      {/* 4. SUMMARY CARDS (2x2 GRID) */}
      <View style={styles.gridContainer}>
        {(() => {
          const visibleCards = summaryCards.filter((card) => visibleWidgets.includes(card.id))
          const rows: (typeof visibleCards)[] = []
          for (let index = 0; index < visibleCards.length; index += 2) {
            rows.push(visibleCards.slice(index, index + 2))
          }
          return rows
        })().map((row, rowIndex) => (
          <View key={rowIndex} style={styles.gridRow}>
            {row.map((card) => {
              const Icon = card.icon
              return (
                <View key={card.title} style={styles.summaryCard}>
                  <View style={styles.cardHeaderRow}>
                    <Text numberOfLines={2} style={styles.cardTitle}>{card.title}</Text>
                    <View style={styles.cardIconBadge}>
                      <Icon size={15} color={colors.accent} strokeWidth={2} />
                    </View>
                  </View>
                  <Text
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                    numberOfLines={1}
                    style={styles.cardValue}
                  >
                    {card.value}
                  </Text>
                  <Text numberOfLines={2} style={styles.cardSubtext}>{card.detail}</Text>
                </View>
              )
            })}
          </View>
        ))}
      </View>

      {/* 5. QUICK OVERVIEW CONTAINER */}
      <View style={styles.overviewSection}>
        <Text style={styles.overviewSectionTitle}>
          {sw ? 'MUHTASARI WA HARAKA' : 'QUICK BUSINESS OVERVIEW'}
        </Text>

        <View style={styles.overviewCard}>
          <View style={styles.overviewRow}>
            <View style={styles.overviewItem}>
              <Text style={styles.overviewLabel}>{sw ? 'Miamala ya Leo' : 'Transactions'}</Text>
              <Text style={styles.overviewVal}>{summary?.todayCount ?? metrics?.transactionCount ?? 0}</Text>
            </View>
            <View style={styles.overviewDivider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={sw ? 'Ongeza Wateja Wanaodaiwa' : 'Add Customer Debt'}
              onPress={() => router.push({ pathname: '/(tabs)/accounts', params: { tab: 'customer_debts', action: 'add_debt' } })}
              style={styles.overviewItem}
            >
              <Text style={styles.overviewLabel}>{sw ? 'Madeni ya Wateja' : 'Customer Debts'}</Text>
              <Text style={styles.overviewVal}>{formatTzs(metrics?.customerDebt ?? 0, language)}</Text>
            </Pressable>
          </View>

          <View style={[styles.overviewRow, { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border }]}>
            <View style={styles.overviewItem}>
              <Text style={styles.overviewLabel}>{sw ? 'Stoo ya Chini' : 'Low Stock Alert'}</Text>
              <Text style={styles.overviewVal}>{metrics?.lowStockCount ?? 0}</Text>
            </View>
            <View style={styles.overviewDivider} />
            <View style={styles.overviewItem}>
              <Text style={styles.overviewLabel}>{sw ? 'Salio la Kasia' : 'Cash Balance'}</Text>
              <Text style={styles.overviewVal}>{formatTzs(metrics?.netCash ?? salesTotal, language)}</Text>
            </View>
          </View>
        </View>
      </View>

      {/* 6. FLOATING PRIMARY ACTION BUTTON */}
      <View style={styles.fabContainer}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/(tabs)/pos')}
          style={({ pressed }) => [styles.fabBtn, pressed && styles.pressed]}
        >
          <Plus size={18} color="#FFFFFF" strokeWidth={2} />
          <Text style={styles.fabText}>{sw ? 'Uza Sasa' : 'New Sale'}</Text>
        </Pressable>
      </View>

    </Screen>
  )
}

function localDate(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    topHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      marginBottom: 6,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    titleWrap: {
      justifyContent: 'center',
    },
    businessTitle: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '800',
    },
    dashboardSubtitle: {
      color: colors.accent,
      fontSize: 13,
      fontWeight: '700',
      marginTop: 1,
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: 14,
      paddingHorizontal: 12,
      height: 44,
      marginBottom: 10,
      gap: 8,
    },
    searchInput: {
      flex: 1,
      color: colors.text,
      fontSize: 13.5,
      fontWeight: '600',
    },
    aiBadge: {
      backgroundColor: colors.accentSurface,
      borderWidth: 1,
      borderColor: colors.accentBorder,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    aiBadgeText: {
      color: colors.accentText,
      fontSize: 10,
      fontWeight: '900',
      letterSpacing: 0.5,
    },
    chipRow: {
      flexDirection: 'row',
      gap: 8,
      marginBottom: 12,
    },
    chip: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipActive: {
      backgroundColor: colors.accent,
      borderColor: colors.accent,
    },
    chipText: {
      color: colors.muted,
      fontSize: 12,
      fontWeight: '700',
    },
    chipTextActive: {
      color: '#FFFFFF',
      fontWeight: '900',
    },
    gridContainer: {
      gap: 10,
      marginBottom: 12,
    },
    gridRow: {
      flexDirection: 'row',
      gap: 10,
    },
    summaryCard: {
      flex: 1,
      minWidth: 0,
      minHeight: 128,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 14,
      justifyContent: 'space-between',
    },
    cardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
      gap: 8,
    },
    cardTitle: {
      color: colors.text,
      fontSize: 12.5,
      fontWeight: '700',
      flex: 1,
      minWidth: 0,
    },
    cardIconBadge: {
      width: 24,
      height: 24,
      borderRadius: 6,
      backgroundColor: colors.accentSurface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardValue: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '800',
      flexShrink: 1,
    },
    cardSubtext: {
      color: colors.accent,
      fontSize: 11,
      lineHeight: 15,
      fontWeight: '600',
      marginTop: 2,
    },
    overviewSection: {
      marginTop: 4,
    },
    overviewSectionTitle: {
      color: colors.accent,
      fontSize: 11,
      fontWeight: '900',
      letterSpacing: 1,
      marginBottom: 8,
    },
    overviewCard: {
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 14,
    },
    overviewRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    overviewItem: {
      flex: 1,
      alignItems: 'center',
    },
    overviewDivider: {
      width: 1,
      height: 28,
      backgroundColor: colors.border,
    },
    overviewLabel: {
      color: colors.muted,
      fontSize: 11,
      fontWeight: '600',
    },
    overviewVal: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '800',
      marginTop: 2,
    },
    fabContainer: {
      alignItems: 'flex-end',
      marginTop: 8,
    },
    fabBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.accent,
      paddingHorizontal: 18,
      paddingVertical: 12,
      borderRadius: 25,
      shadowColor: colors.accent,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.4,
      shadowRadius: 8,
      elevation: 8,
    },
    fabText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '900',
    },
    errorCard: {
      backgroundColor: colors.surface,
      padding: 16,
      borderRadius: 14,
      margin: 20,
    },
    errorText: {
      color: colors.danger,
      fontSize: 14,
      fontWeight: '700',
    },
    pressed: {
      opacity: 0.7,
    },
  })
}
