import { Tabs, useRouter, useSegments, type Href } from 'expo-router'
import { useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { Home, Menu, Package, Settings, ShoppingCart, Warehouse } from 'lucide-react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useSQLiteContext } from 'expo-sqlite'
import { AppIcon } from '@/src/components/AppIcon'
import { SHOPFLOW_LOGO } from '@/src/components/ShopFlowLoader'
import { ShopFlowSidebar } from '@/src/components/ShopFlowSidebar'
import { clearActiveSession } from '@/src/repositories/workspace'
import { useTheme } from '@/src/theme/colors'
import { useI18n } from '@/src/i18n/I18nProvider'

export default function TabLayout() {
  const { colors, mode, toggleMode } = useTheme()
  const { language, t } = useI18n()
  const insets = useSafeAreaInsets()
  const database = useSQLiteContext()
  const router = useRouter()
  const segments = useSegments()
  const [sidebarVisible, setSidebarVisible] = useState(false)
  const activeRoute = segments[1] ?? 'index'
  const visibleTabs = [
    { name: 'index', route: '/(tabs)' as Href, label: t('tabs.home'), icon: Home },
    { name: 'pos', route: '/(tabs)/pos' as Href, label: t('tabs.sell'), icon: ShoppingCart },
    { name: 'products', route: '/(tabs)/products' as Href, label: t('tabs.products'), icon: Package },
    { name: 'inventory', route: '/(tabs)/inventory' as Href, label: t('tabs.stock'), icon: Warehouse },
    { name: 'management', route: '/(tabs)/management' as Href, label: t('tabs.manage'), icon: Settings },
  ]
  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <View style={[styles.appBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={language === 'sw' ? 'Fungua menyu' : 'Open menu'}
          onPress={() => setSidebarVisible(true)}
          style={({ pressed }) => [styles.menuButton, pressed && styles.pressed]}
        >
          <AppIcon icon={Menu} size={22} color={colors.accent} />
        </Pressable>
        <Image
          accessibilityLabel="ShopFlow"
          source={SHOPFLOW_LOGO}
          resizeMode="cover"
          style={styles.appBarLogo}
        />
        <Text style={[styles.appBarTitle, { color: colors.text }]}>ShopFlow</Text>
      </View>
      <Tabs
        detachInactiveScreens
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.tab,
          tabBarStyle: {
            display: 'none',
          },
        }}
      >
        <Tabs.Screen name="index" options={{ title: t('tabs.home') }} />
        <Tabs.Screen name="pos" options={{ title: t('tabs.sell') }} />
        <Tabs.Screen name="products" options={{ title: t('tabs.products') }} />
        <Tabs.Screen name="inventory" options={{ title: t('tabs.stock') }} />
        <Tabs.Screen name="management" options={{ title: t('tabs.manage') }} />
        {/* Keep these routes navigable while hiding their tab buttons. */}
        <Tabs.Screen name="accounts" options={{ tabBarButton: () => null }} />
        <Tabs.Screen name="purchases" options={{ tabBarButton: () => null }} />
        <Tabs.Screen name="cashbook" options={{ tabBarButton: () => null }} />
        <Tabs.Screen name="reports" options={{ tabBarButton: () => null }} />
        <Tabs.Screen name="assistant" options={{ tabBarButton: () => null }} />
        <Tabs.Screen name="sales" options={{ tabBarButton: () => null }} />
        <Tabs.Screen name="sync" options={{ tabBarButton: () => null }} />
      </Tabs>
      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            height: 68 + insets.bottom,
            paddingBottom: Math.max(insets.bottom, 8),
          },
        ]}
      >
        {visibleTabs.map((item) => {
          const selected = activeRoute === item.name
          return (
            <Pressable
              key={item.name}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={item.label}
              onPress={() => router.navigate(item.route)}
              style={({ pressed }) => [
                styles.bottomItem,
                pressed && styles.pressed,
              ]}
            >
              <AppIcon
                icon={item.icon}
                size={22}
                color={selected ? colors.accent : colors.tab}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.bottomLabel,
                  { color: selected ? colors.accent : colors.tab },
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
      <ShopFlowSidebar
        visible={sidebarVisible}
        isDark={mode === 'dark'}
        onClose={() => setSidebarVisible(false)}
        onToggleTheme={() => { void toggleMode() }}
        onSignOut={() => {
          void (async () => {
            await clearActiveSession(database)
            setSidebarVisible(false)
            router.replace('/login')
          })()
        }}
      />
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  appBar: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  menuButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  appBarLogo: {
    width: 34,
    height: 34,
    borderRadius: 10,
  },
  appBarTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  bottomBar: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'stretch',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 5,
  },
  bottomItem: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 2,
  },
  bottomLabel: {
    maxWidth: '100%',
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  pressed: { opacity: 0.7 },
})
