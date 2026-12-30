import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as Crypto from 'expo-crypto'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import { FileText, HandCoins, Plus, UserPlus, X } from 'lucide-react-native'
import { useSQLiteContext } from 'expo-sqlite'
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Button, Card, Field, LoadingState, PageTitle, Screen } from '@/src/components/NativeUi'
import { parseTzsAmount, formatTzs } from '@/src/domain/money'
import {
  createCustomer,
  createSupplier,
  exportCustomerStatementPdf,
  generateCustomerStatementData,
  listChangeRefunds,
  listCustomers,
  listCustomerLedgerEntries,
  listSuppliers,
  listSupplierLedgerEntries,
  recordChangeReturnPayment,
  recordCustomerDebt,
  recordCustomerPayment,
  recordSupplierBill,
  recordSupplierPayment,
  setCustomerArchived,
  setSupplierArchived,
  updateCustomer,
  updateSupplier,
  type CustomerAccount,
  type CustomerType,
  type ChangeRefund,
  type AccountLedgerEntry,
  type SupplierAccount,
} from '@/src/repositories/accounts'
import { getActiveWorkspace, type Permission, type Workspace } from '@/src/repositories/workspace'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useTheme, type ThemeColors } from '@/src/theme/colors'

type MainTab = 'customers' | 'customer_debts' | 'supplier_debts' | 'refunds'
type ProfileTab = 'overview' | 'ledger' | 'statement'

const MNO_PROVIDERS = [
  { id: 'mpesa', label: 'Vodacom M-Pesa', logo: require('@/assets/providers/vodacom-mpesa.png') },
  { id: 'airtel', label: 'Airtel Money', logo: require('@/assets/providers/airtel-money.png') },
  { id: 'mixx', label: 'Mixx by Yas', logo: require('@/assets/providers/mixx-by-yas.png') },
  { id: 'halotel', label: 'Halotel', logo: require('@/assets/providers/halotel.png') },
]

export default function AccountsScreen() {
  const { colors } = useTheme()
  const styles = createStyles(colors)
  const { language, t, error: localizeError } = useI18n()
  const database = useSQLiteContext()
  const sw = language === 'sw'

  const { tab: tabParam, action: actionParam } = useLocalSearchParams<{ tab?: string; action?: string }>()
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [permissions, setPermissions] = useState<Permission[]>([])
  const [activeTab, setActiveTab] = useState<MainTab>('customers')
  const [profileTab, setProfileTab] = useState<ProfileTab>('overview')

  // DATA STATES
  const [customers, setCustomers] = useState<CustomerAccount[]>([])
  const [suppliers, setSuppliers] = useState<SupplierAccount[]>([])
  const [refunds, setRefunds] = useState<ChangeRefund[]>([])
  const [customerEntries, setCustomerEntries] = useState<AccountLedgerEntry[]>([])
  const [supplierEntries, setSupplierEntries] = useState<AccountLedgerEntry[]>([])

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null)
  const [selectedSupplierId, setSelectedSupplierId] = useState<string | null>(null)
  const [selectedRefundId, setSelectedRefundId] = useState<string | null>(null)

  // FILTERS
  const [customerSearch, setCustomerSearch] = useState('')
  const [supplierSearch, setSupplierSearch] = useState('')
  const [customerTypeFilter, setCustomerTypeFilter] = useState<string>('all')
  const [includeArchivedCustomers, setIncludeArchivedCustomers] = useState(false)
  const [includeArchivedSuppliers, setIncludeArchivedSuppliers] = useState(false)

  // FORM STATES - CUSTOMER
  const [showAddCustomer, setShowAddCustomer] = useState(false)
  const [editingCustomer, setEditingCustomer] = useState(false)
  const [custName, setCustName] = useState('')
  const [custPhone, setCustPhone] = useState('')
  const [custAltPhone, setCustAltPhone] = useState('')
  const [custEmail, setCustEmail] = useState('')
  const [custAddress, setCustAddress] = useState('')
  const [custType, setCustType] = useState<CustomerType>('regular')
  const [custNotes, setCustNotes] = useState('')

  // FORM STATES - CUSTOMER PAYMENT
  const [payCustAmount, setPayCustAmount] = useState('')
  const [payCustMethod, setPayCustMethod] = useState<'cash' | 'mobile_money' | 'bank' | 'other'>('cash')
  const [payCustMno, setPayCustMno] = useState('mpesa')
  const [payCustRef, setPayCustRef] = useState('')
  const [payCustNote, setPayCustNote] = useState('')

  // FORM STATES - SUPPLIER
  const [showAddSupplier, setShowAddSupplier] = useState(false)
  const [editingSupplier, setEditingSupplier] = useState(false)
  const [suppName, setSuppName] = useState('')
  const [suppPhone, setSuppPhone] = useState('')
  const [suppBillAmount, setSuppBillAmount] = useState('')
  const [suppBillNote, setSuppBillNote] = useState('')

  // FORM STATES - SUPPLIER PAYMENT
  const [paySuppAmount, setPaySuppAmount] = useState('')
  const [paySuppMethod, setPaySuppMethod] = useState<'cash' | 'mobile_money' | 'bank' | 'other'>('cash')
  const [paySuppRef, setPaySuppRef] = useState('')
  const [paySuppNote, setPaySuppNote] = useState('')

  // FORM STATES - ADD CUSTOMER DEBT ("Ongeza Wateja Wanaodaiwa")
  const [showAddDebt, setShowAddDebt] = useState(false)
  const [debtCustomerMode, setDebtCustomerMode] = useState<'existing' | 'new'>('existing')
  const [debtCustomerId, setDebtCustomerId] = useState<string | null>(null)
  const [debtNewName, setDebtNewName] = useState('')
  const [debtNewPhone, setDebtNewPhone] = useState('')
  const [debtAmount, setDebtAmount] = useState('')
  const [debtNote, setDebtNote] = useState('')
  const [debtRef, setDebtRef] = useState('')
  const [debtError, setDebtError] = useState<string | null>(null)
  // Synchronous re-entry guard: a double-tap on "Save Debt" must not write
  // the debt twice (state-based `saving` alone updates too late for that).
  const debtSubmittingRef = useRef(false)

  // FORM STATES - REFUND RETURN
  const [payRefundAmount, setPayRefundAmount] = useState('')
  const [payRefundMethod, setPayRefundMethod] = useState<'cash' | 'mobile_money' | 'bank' | 'other'>('cash')
  const [payRefundMno, setPayRefundMno] = useState('mpesa')
  const [payRefundRef, setPayRefundRef] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const current = await getActiveWorkspace(database)
      setWorkspace(current)
      if (!current) return

      const userPermissions = current.role === 'owner'
        ? ['sell', 'manage_inventory', 'manage_customers', 'manage_suppliers', 'manage_finance'] as Permission[]
        : (await database.getAllAsync<{ permission: Permission }>(
          `SELECT permission FROM user_store_permissions
           WHERE business_id = ? AND store_id = ? AND user_id = ?`,
          current.businessId,
          current.storeId,
          current.userId,
        )).map(({ permission }) => permission)
      setPermissions(userPermissions)

      const [nextCustomers, nextSuppliers, nextRefunds] = await Promise.all([
        listCustomers(database, current, includeArchivedCustomers),
        listSuppliers(database, current, includeArchivedSuppliers),
        listChangeRefunds(database, current),
      ])

      setCustomers(nextCustomers)
      setSuppliers(nextSuppliers)
      setRefunds(nextRefunds)

      setSelectedCustomerId((selected) => nextCustomers.some((item) => item.id === selected) ? selected : (nextCustomers[0]?.id ?? null))
      setSelectedSupplierId((selected) => nextSuppliers.some((item) => item.id === selected) ? selected : (nextSuppliers[0]?.id ?? null))
      setSelectedRefundId((selected) => nextRefunds.some((item) => item.id === selected) ? selected : (nextRefunds[0]?.id ?? null))
    } finally {
      setLoading(false)
    }
  }, [database, includeArchivedCustomers, includeArchivedSuppliers])

  useFocusEffect(useCallback(() => {
    void load().catch((reason: unknown) => setError(localizeError(reason, 'accounts.loadError')))
  }, [load, localizeError]))

  useEffect(() => {
    if (!workspace || !selectedCustomerId) {
      setCustomerEntries([])
      return
    }
    let active = true
    void listCustomerLedgerEntries(database, workspace, selectedCustomerId)
      .then((entries) => { if (active) setCustomerEntries(entries) })
      .catch((reason: unknown) => { if (active) setError(localizeError(reason, 'accounts.loadError')) })
    return () => { active = false }
  }, [database, localizeError, selectedCustomerId, workspace])

  useEffect(() => {
    if (!workspace || !selectedSupplierId) {
      setSupplierEntries([])
      return
    }
    let active = true
    void listSupplierLedgerEntries(database, workspace, selectedSupplierId)
      .then((entries) => { if (active) setSupplierEntries(entries) })
      .catch((reason: unknown) => { if (active) setError(localizeError(reason, 'accounts.loadError')) })
    return () => { active = false }
  }, [database, localizeError, selectedSupplierId, workspace])

  const runAction = async (action: () => Promise<void>, successMessage: string): Promise<boolean> => {
    if (!workspace) return false
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      await action()
      await load()
      setNotice(successMessage)
      return true
    } catch (reason) {
      setError(localizeError(reason, 'accounts.saveError'))
      return false
    } finally {
      setSaving(false)
    }
  }

  const openAddDebtForm = () => {
    setDebtError(null)
    if (debtCustomerMode === 'existing' && !debtCustomerId) {
      setDebtCustomerId(selectedCustomerId ?? customers[0]?.id ?? null)
    }
    setShowAddDebt((prev) => !prev)
  }

  const submitCustomerDebt = async () => {
    if (debtSubmittingRef.current) return
    setDebtError(null)
    if (!workspace) {
      setDebtError(sw ? 'Tafadhali ingia kwanza kabla ya kuhifadhi deni.' : 'Please sign in before saving a debt.')
      return
    }
    const amountMinor = parseTzsAmount(debtAmount)
    // Validate on the form itself: never navigate away or drop typed values.
    if (!amountMinor) {
      setDebtError(sw ? 'Ingiza kiasi sahihi cha deni (TSH).' : 'Enter a valid debt amount (TSH).')
      return
    }
    if (debtCustomerMode === 'existing' && !debtCustomerId) {
      setDebtError(sw ? 'Chagua mteja anayedaiwa, au chagua kuongeza mteja mpya.' : 'Select the indebted customer, or choose to add a new customer.')
      return
    }
    if (debtCustomerMode === 'new' && !debtNewName.trim()) {
      setDebtError(sw ? 'Ingiza jina la mteja mpya.' : 'Enter the new customer name.')
      return
    }
    if (!debtNote.trim()) {
      setDebtError(sw ? 'Ingiza maelezo ya deni (sababu ya mkopo).' : 'Enter the debt details (reason for the credit).')
      return
    }
    debtSubmittingRef.current = true
    let createdCustomerId: string | null = null
    try {
    const saved = await runAction(async () => {
      const result = await recordCustomerDebt(database, workspace, debtCustomerMode === 'new'
        ? { newCustomer: { name: debtNewName, phone: debtNewPhone }, amountMinor, note: debtNote, reference: debtRef }
        : { customerId: debtCustomerId ?? undefined, amountMinor, note: debtNote, reference: debtRef }, () => Crypto.randomUUID())
      createdCustomerId = result.customerId
      setDebtAmount(''); setDebtNote(''); setDebtRef(''); setDebtNewName(''); setDebtNewPhone('')
      setShowAddDebt(false)
    }, sw ? 'Deni limesajiliwa kikamilifu!' : 'Customer debt registered successfully!')
    if (saved && createdCustomerId) setSelectedCustomerId(createdCustomerId)
    } finally {
      debtSubmittingRef.current = false
    }
  }

  // FILTERED DATA
  const filteredCustomers = useMemo(() => customers.filter((c) => {
    const matchesSearch = `${c.name} ${c.phone} ${c.id}`.toLowerCase().includes(customerSearch.trim().toLowerCase())
    const matchesType = customerTypeFilter === 'all' || c.customerType === customerTypeFilter
    return matchesSearch && matchesType
  }), [customerSearch, customerTypeFilter, customers])

  const debtorCustomers = useMemo(() => customers.filter((c) => c.balanceMinor > 0), [customers])
  const debtorSuppliers = useMemo(() => suppliers.filter((s) => s.balanceMinor > 0), [suppliers])

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId)
  const selectedSupplier = suppliers.find((s) => s.id === selectedSupplierId)
  const selectedRefund = refunds.find((r) => r.id === selectedRefundId)

  // CALCULATIONS
  const totalCustomerDebtMinor = useMemo(() => debtorCustomers.reduce((sum, c) => sum + c.balanceMinor, 0), [debtorCustomers])
  const totalSupplierDebtMinor = useMemo(() => debtorSuppliers.reduce((sum, s) => sum + s.balanceMinor, 0), [debtorSuppliers])
  const totalRefundsOwedMinor = useMemo(() => refunds.reduce((sum, r) => sum + r.outstandingRefundMinor, 0), [refunds])

  // Open the section requested by the caller (sidebar, dashboard, POS...)
  // instead of always landing on the default Customers tab.
  useEffect(() => {
    const validTabs: MainTab[] = ['customers', 'customer_debts', 'supplier_debts', 'refunds']
    if (tabParam && validTabs.includes(tabParam as MainTab)) {
      setActiveTab(tabParam as MainTab)
    }
    if (actionParam === 'add_debt') {
      setActiveTab('customer_debts')
      setShowAddDebt(true)
    }
  }, [tabParam, actionParam])

  // Preselect a customer for the deep-linked add-debt form once data loads.
  // Kept separate from the effect above so a list reload (e.g. after saving)
  // can never re-open a form the user just closed; an explicit user
  // selection is never overwritten.
  useEffect(() => {
    if (actionParam !== 'add_debt' || debtCustomerMode !== 'existing') return
    setDebtCustomerId((prev) => prev ?? selectedCustomerId ?? customers[0]?.id ?? null)
  }, [actionParam, debtCustomerMode, customers, selectedCustomerId])

  if (loading) return <Screen><LoadingState label={t('common.loading')} /></Screen>
  if (!workspace) return <Screen><PageTitle title={t('accounts.title')} /><Card><Text style={styles.muted}>{t('accounts.signInRequired')}</Text></Card></Screen>

  return (
    <Screen>
      <PageTitle title={sw ? 'Wateja & Madeni' : 'Customers & Debts'} subtitle={workspace.businessName} />

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {notice ? <Text style={styles.noticeText}>{notice}</Text> : null}

      {/* TOP TAB NAVIGATION */}
      <View style={styles.tabRow}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setActiveTab('customers')}
          style={[styles.mainTab, activeTab === 'customers' && styles.mainTabActive]}
        >
          <Text style={[styles.mainTabText, activeTab === 'customers' && styles.mainTabTextActive]}>
            {sw ? 'Wateja' : 'Customers'} ({customers.length})
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setActiveTab('customer_debts')}
          style={[styles.mainTab, activeTab === 'customer_debts' && styles.mainTabActive]}
        >
          <Text style={[styles.mainTabText, activeTab === 'customer_debts' && styles.mainTabTextActive]}>
            {sw ? 'Madeni ya Wateja' : 'Customer Debts'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setActiveTab('supplier_debts')}
          style={[styles.mainTab, activeTab === 'supplier_debts' && styles.mainTabActive]}
        >
          <Text style={[styles.mainTabText, activeTab === 'supplier_debts' && styles.mainTabTextActive]}>
            {sw ? 'Madeni ya Wauzaji' : 'Supplier Debts'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setActiveTab('refunds')}
          style={[styles.mainTab, activeTab === 'refunds' && styles.mainTabActive]}
        >
          <Text style={[styles.mainTabText, activeTab === 'refunds' && styles.mainTabTextActive]}>
            {sw ? 'Chenji & Refunds' : 'Refunds'}
          </Text>
        </Pressable>
      </View>

      {/* 1. CUSTOMERS DIRECTORY & PROFILES */}
      {activeTab === 'customers' ? (
        <View style={styles.tabSection}>
          <Card>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>{sw ? 'Orodha ya Wateja' : 'Customer Directory'}</Text>
              <Button
                label={showAddCustomer ? (sw ? 'Funga Form' : 'Close') : (sw ? 'Sajili Mteja' : 'New Customer')}
                icon={showAddCustomer ? <X size={15} color={colors.text} strokeWidth={2} /> : <UserPlus size={15} color={colors.text} strokeWidth={2} />}
                onPress={() => setShowAddCustomer((prev) => !prev)}
                secondary
              />
            </View>

            {/* ADD CUSTOMER FORM */}
            {showAddCustomer ? (
              <View style={styles.formBox}>
                <Text style={styles.formTitle}>{sw ? 'Sajili Mteja Mpya' : 'Register New Customer'}</Text>
                <Field label={sw ? 'Jina Buje la Mteja *' : 'Full Name *'} value={custName} onChangeText={setCustName} />
                <Field label={sw ? 'Namba ya Simu' : 'Phone Number'} value={custPhone} onChangeText={setCustPhone} keyboardType="phone-pad" />
                <Field label={sw ? 'Namba ya Pili (Alt Phone)' : 'Alternative Phone'} value={custAltPhone} onChangeText={setCustAltPhone} keyboardType="phone-pad" />
                <Field label={sw ? 'Barua Pepe (Email)' : 'Email Address'} value={custEmail} onChangeText={setCustEmail} autoCapitalize="none" keyboardType="email-address" />
                <Field label={sw ? 'Anwani ya Makazi/Duka' : 'Physical Address'} value={custAddress} onChangeText={setCustAddress} />
                <Field label={sw ? 'Maelezo / Notes' : 'Notes'} value={custNotes} onChangeText={setCustNotes} />

                <Text style={styles.inputLabel}>{sw ? 'Aina ya Mteja:' : 'Customer Type:'}</Text>
                <View style={styles.chipOptionRow}>
                  {(['regular', 'wholesale', 'retail', 'credit'] as CustomerType[]).map((type) => (
                    <Pressable
                      key={type}
                      accessibilityRole="button"
                      onPress={() => setCustType(type)}
                      style={[styles.typeChip, custType === type && styles.typeChipActive]}
                    >
                      <Text style={[styles.typeChipText, custType === type && styles.typeChipTextActive]}>
                        {type.toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Button
                  label={saving ? (sw ? 'Inahifadhi...' : 'Saving...') : (sw ? 'Hifadhi Mteja' : 'Save Customer')}
                  onPress={() => void runAction(async () => {
                    await createCustomer(database, workspace, {
                      name: custName,
                      phone: custPhone,
                      altPhone: custAltPhone,
                      email: custEmail,
                      address: custAddress,
                      customerType: custType,
                      notes: custNotes,
                    }, () => Crypto.randomUUID())
                    setCustName(''); setCustPhone(''); setCustAltPhone(''); setCustEmail(''); setCustAddress(''); setCustNotes('')
                    setShowAddCustomer(false)
                  }, sw ? 'Mteja amesajiliwa kikamilifu!' : 'Customer created successfully!')}
                  disabled={saving || !custName.trim()}
                />
              </View>
            ) : null}

            {/* SEARCH & FILTERS */}
            <Field label={sw ? 'Tafuta Mteja (Jina / Simu / ID)...' : 'Search Customer...'} value={customerSearch} onChangeText={setCustomerSearch} />

            <View style={styles.filterChipRow}>
              {(['all', 'regular', 'wholesale', 'retail', 'credit'] as const).map((ft) => (
                <Pressable
                  key={ft}
                  accessibilityRole="button"
                  onPress={() => setCustomerTypeFilter(ft)}
                  style={[styles.smallFilterChip, customerTypeFilter === ft && styles.smallFilterChipActive]}
                >
                  <Text style={[styles.smallFilterText, customerTypeFilter === ft && styles.smallFilterTextActive]}>
                    {ft === 'all' ? (sw ? 'Aina Zote' : 'All Types') : ft.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* CUSTOMERS LIST */}
            {filteredCustomers.length === 0 ? (
              <Text style={styles.emptyText}>{sw ? 'Hakuna mteja aliyepatikana.' : 'No customers found.'}</Text>
            ) : (
              filteredCustomers.map((customer) => {
                const isSelected = customer.id === selectedCustomerId

                return (
                  <View key={customer.id} style={[styles.itemCard, isSelected && styles.itemCardSelected]}>
                    <Pressable accessibilityRole="button" onPress={() => setSelectedCustomerId(customer.id)} style={styles.itemMainInfo}>
                      <View style={styles.itemRowTop}>
                        <Text style={styles.itemName}>{customer.name}</Text>
                        <View style={[styles.badge, customer.balanceMinor > 0 ? styles.badgeDebt : styles.badgeOk]}>
                          <Text style={styles.badgeText}>
                            {customer.balanceMinor > 0 ? (sw ? `Deni: ${formatTzs(customer.balanceMinor, language)}` : `Debt: ${formatTzs(customer.balanceMinor, language)}`) : (sw ? 'Safi' : 'Clear')}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.itemSubText}>
                        ID: {customer.id.slice(0, 8).toUpperCase()} · Simu: {customer.phone || 'N/A'} · Aina: {customer.customerType.toUpperCase()}
                      </Text>
                    </Pressable>

                    {/* EXPANDED PROFILE TABS */}
                    {isSelected ? (
                      <View style={styles.profileContainer}>
                        <View style={styles.subTabRow}>
                          <Pressable accessibilityRole="button" onPress={() => setProfileTab('overview')} style={[styles.subTab, profileTab === 'overview' && styles.subTabActive]}>
                            <Text style={[styles.subTabText, profileTab === 'overview' && styles.subTabTextActive]}>{sw ? 'Maelezo' : 'Overview'}</Text>
                          </Pressable>
                          <Pressable accessibilityRole="button" onPress={() => setProfileTab('ledger')} style={[styles.subTab, profileTab === 'ledger' && styles.subTabActive]}>
                            <Text style={[styles.subTabText, profileTab === 'ledger' && styles.subTabTextActive]}>{sw ? 'Miamala' : 'Ledger'}</Text>
                          </Pressable>
                          <Pressable accessibilityRole="button" onPress={() => setProfileTab('statement')} style={[styles.subTab, profileTab === 'statement' && styles.subTabActive]}>
                            <Text style={[styles.subTabText, profileTab === 'statement' && styles.subTabTextActive]}>{sw ? 'Statement' : 'Statement'}</Text>
                          </Pressable>
                        </View>

                        {profileTab === 'overview' ? (
                          <View style={styles.profileDetails}>
                            <Text style={styles.metaRow}>{sw ? 'Jumla ya Mauzo:' : 'Total Purchases:'} {formatTzs(customer.totalPurchasesMinor, language)}</Text>
                            <Text style={styles.metaRow}>{sw ? 'Jumla ya Malipo:' : 'Total Paid:'} {formatTzs(customer.totalPaidMinor, language)}</Text>
                            <Text style={styles.metaRow}>{sw ? 'Deni Linalodaiwa:' : 'Outstanding Debt:'} {formatTzs(customer.balanceMinor, language)}</Text>
                            <Text style={styles.metaRow}>{sw ? 'Chenji Inayodaiwa Mteja:' : 'Refund Due to Customer:'} {formatTzs(customer.refundDueMinor, language)}</Text>
                            {customer.address ? <Text style={styles.metaRow}>{sw ? 'Anwani:' : 'Address:'} {customer.address}</Text> : null}
                            {customer.notes ? <Text style={styles.metaRow}>{sw ? 'Notes:' : 'Notes:'} {customer.notes}</Text> : null}

                            <View style={styles.profileActions}>
                              <Button
                                label={customer.isActive ? (sw ? 'Weka Archived' : 'Archive') : (sw ? 'Rudisha Active' : 'Restore')}
                                onPress={() => void runAction(async () => {
                                  await setCustomerArchived(database, workspace, customer.id, Boolean(customer.isActive), () => Crypto.randomUUID())
                                }, sw ? 'Taarifa za mteja zimesasishwa!' : 'Customer updated!')}
                                secondary
                              />
                            </View>
                          </View>
                        ) : null}

                        {profileTab === 'ledger' ? (
                          <View style={styles.profileDetails}>
                            {customerEntries.length === 0 ? (
                              <Text style={styles.emptyText}>{sw ? 'Hakuna miamala bado.' : 'No entries found.'}</Text>
                            ) : (
                              customerEntries.map((e) => (
                                <View key={e.id} style={styles.ledgerRow}>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.ledgerType}>{e.entryType === 'debt' ? (sw ? 'Deni / Credit Sale' : 'Debt') : (sw ? 'Malipo / Payment' : 'Payment')}</Text>
                                    <Text style={styles.ledgerNote}>{e.note || 'N/A'}</Text>
                                    <Text style={styles.ledgerDate}>{new Date(e.createdAt).toLocaleString()}</Text>
                                  </View>
                                  <Text style={[styles.ledgerAmount, e.entryType === 'debt' ? styles.amountDebt : styles.amountPaid]}>
                                    {formatTzs(e.amountMinor, language)}
                                  </Text>
                                </View>
                              ))
                            )}
                          </View>
                        ) : null}

                        {profileTab === 'statement' ? (
                          <View style={styles.profileDetails}>
                            <Text style={styles.formTitle}>{sw ? 'Pakua Statement ya Mteja (PDF)' : 'Export Customer Statement (PDF)'}</Text>
                            <Button
                              label={sw ? 'Tengeneza & Pakua PDF' : 'Generate & Print PDF'}
                              icon={<FileText size={17} color="#17191C" strokeWidth={2} />}
                              onPress={() => void (async () => {
                                try {
                                  setSaving(true)
                                  const data = await generateCustomerStatementData(database, workspace, customer.id)
                                  await exportCustomerStatementPdf(data, workspace.businessName, language === 'sw' ? 'sw' : 'en')
                                } catch (reason) {
                                  setError(localizeError(reason, 'accounts.saveError'))
                                } finally {
                                  setSaving(false)
                                }
                              })()}
                              disabled={saving}
                            />
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                )
              })
            )}
          </Card>
        </View>
      ) : null}

      {/* 2. CUSTOMER DEBTS MODULE */}
      {activeTab === 'customer_debts' ? (
        <View style={styles.tabSection}>
          <Card>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>{sw ? 'Dashibodi ya Madeni ya Wateja' : 'Customer Debt Summary'}</Text>
              <Button
                label={showAddDebt ? (sw ? 'Funga Form' : 'Close') : (sw ? 'Ongeza Wateja Wanaodaiwa' : 'Add Customer Debt')}
                icon={showAddDebt
                  ? <X size={16} color="#17191C" strokeWidth={2} />
                  : <UserPlus size={16} color="#17191C" strokeWidth={2} />}
                onPress={openAddDebtForm}
              />
            </View>
            <View style={styles.summaryCardBox}>
              <Text style={styles.summaryLabel}>{sw ? 'Jumla ya Madeni ya Wateja:' : 'Total Customer Debts:'}</Text>
              <Text style={styles.summaryValue}>{formatTzs(totalCustomerDebtMinor, language)}</Text>
              <Text style={styles.summarySub}>{debtorCustomers.length} {sw ? 'wateja wanaodaiwa' : 'debtors'}</Text>
            </View>

            {/* ADD CUSTOMER DEBT FORM */}
            {showAddDebt ? (
              <View style={styles.formBox}>
                <Text style={styles.formTitle}>
                  {sw ? 'Sajili Deni la Mteja Mpya' : 'Register a Customer Debt'}
                </Text>

                <View style={styles.chipOptionRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: debtCustomerMode === 'existing' }}
                    onPress={() => { setDebtCustomerMode('existing'); setDebtError(null); setDebtCustomerId((prev) => prev ?? selectedCustomerId ?? customers[0]?.id ?? null) }}
                    style={[styles.typeChip, styles.debtModeChip, debtCustomerMode === 'existing' && styles.typeChipActive]}
                  >
                    <Text style={[styles.typeChipText, debtCustomerMode === 'existing' && styles.typeChipTextActive]}>
                      {sw ? 'Mteja Aliyopo' : 'Existing Customer'}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: debtCustomerMode === 'new' }}
                    onPress={() => { setDebtCustomerMode('new'); setDebtError(null) }}
                    style={[styles.typeChip, styles.debtModeChip, debtCustomerMode === 'new' && styles.typeChipActive]}
                  >
                    <Text style={[styles.typeChipText, debtCustomerMode === 'new' && styles.typeChipTextActive]}>
                      {sw ? 'Mteja Mpya' : 'New Customer'}
                    </Text>
                  </Pressable>
                </View>

                {debtCustomerMode === 'existing' ? (
                  customers.length === 0 ? (
                    <Text style={styles.emptyText}>
                      {sw ? 'Hakuna mteja aliyesajiliwa. Chagua "Mteja Mpya" hapo juu.' : 'No customers registered. Choose "New Customer" above.'}
                    </Text>
                  ) : (
                    <View>
                      <Text style={styles.inputLabel}>{sw ? 'Chagua Mteja *' : 'Select Customer *'}</Text>
                      {customers.map((customer) => {
                        const isChosen = customer.id === debtCustomerId
                        return (
                          <Pressable
                            key={customer.id}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isChosen }}
                            onPress={() => { setDebtCustomerId(customer.id); setDebtError(null) }}
                            style={[styles.debtCustomerRow, isChosen && styles.itemCardSelected]}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={styles.itemName}>{customer.name}</Text>
                              <Text style={styles.itemSubText}>
                                {sw ? 'Simu' : 'Phone'}: {customer.phone || 'N/A'} · {sw ? 'Deni la Sasa' : 'Current Debt'}: {formatTzs(customer.balanceMinor, language)}
                              </Text>
                            </View>
                            {isChosen ? <HandCoins size={18} color={colors.accent} strokeWidth={2} /> : null}
                          </Pressable>
                        )
                      })}
                    </View>
                  )
                ) : (
                  <View>
                    <Field label={sw ? 'Jina la Mteja Mpya *' : 'New Customer Name *'} value={debtNewName} onChangeText={setDebtNewName} />
                    <Field label={sw ? 'Namba ya Simu' : 'Phone Number'} value={debtNewPhone} onChangeText={setDebtNewPhone} keyboardType="phone-pad" />
                  </View>
                )}

                <Field label={sw ? 'Kiasi cha Deni (TSH) *' : 'Debt Amount (TSH) *'} value={debtAmount} onChangeText={setDebtAmount} keyboardType="numeric" />
                <Field label={sw ? 'Maelezo ya Deni *' : 'Debt Details *'} value={debtNote} onChangeText={setDebtNote} placeholder={sw ? 'Mfano: Bidhaa kwa mkopo' : 'Example: Goods on credit'} />
                <Field label={sw ? 'Kumbukumbu / Ref No.' : 'Reference No.'} value={debtRef} onChangeText={setDebtRef} />

                {debtError ? <Text style={styles.errorText}>{debtError}</Text> : null}

                <Button
                  label={saving ? (sw ? 'Inahifadhi...' : 'Saving...') : (sw ? 'Hifadhi Deni' : 'Save Debt')}
                  icon={<Plus size={16} color="#17191C" strokeWidth={2} />}
                  onPress={() => void submitCustomerDebt()}
                  disabled={saving}
                />
              </View>
            ) : null}

            {/* RECORD PAYMENT SECTION */}
            {selectedCustomer && selectedCustomer.balanceMinor > 0 ? (
              <View style={styles.formBox}>
                <Text style={styles.formTitle}>
                  {sw ? `Kusanya Malipo kutoka kwa: ${selectedCustomer.name}` : `Collect Payment from: ${selectedCustomer.name}`}
                </Text>
                <Text style={styles.metaRow}>{sw ? 'Deni Linalobaki:' : 'Remaining Debt:'} {formatTzs(selectedCustomer.balanceMinor, language)}</Text>

                <Field label={sw ? 'Kiasi Kilichopokelewa (TSH) *' : 'Amount Received (TSH) *'} value={payCustAmount} onChangeText={setPayCustAmount} keyboardType="numeric" />
                <Field label={sw ? 'Kumbukumbu / Ref No.' : 'Payment Reference'} value={payCustRef} onChangeText={setPayCustRef} />
                <Field label={sw ? 'Maelezo / Notes' : 'Notes'} value={payCustNote} onChangeText={setPayCustNote} />

                <Text style={styles.inputLabel}>{sw ? 'Njia ya Malipo:' : 'Payment Source:'}</Text>
                <View style={styles.chipOptionRow}>
                  {(['cash', 'mobile_money', 'bank', 'other'] as const).map((m) => (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      onPress={() => setPayCustMethod(m)}
                      style={[styles.typeChip, payCustMethod === m && styles.typeChipActive]}
                    >
                      <Text style={[styles.typeChipText, payCustMethod === m && styles.typeChipTextActive]}>
                        {m.replace('_', ' ').toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {payCustMethod === 'mobile_money' ? (
                  <View style={{ marginTop: 8 }}>
                    <Text style={styles.inputLabel}>{sw ? 'Mtandao wa Simu:' : 'Mobile Network:'}</Text>
                    <View style={styles.providerGrid}>
                      {MNO_PROVIDERS.map((p) => (
                        <Pressable
                          key={p.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: payCustMno === p.id }}
                          onPress={() => setPayCustMno(p.id)}
                          style={[styles.providerCard, payCustMno === p.id && styles.providerCardActive]}
                        >
                          <Image source={p.logo} resizeMode="contain" style={styles.providerLogo} />
                          <Text style={[styles.providerName, payCustMno === p.id && styles.providerNameActive]}>
                            {p.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ) : null}

                <Button
                  label={saving ? (sw ? 'Inahifadhi...' : 'Saving...') : (sw ? 'Thibitisha Malipo' : 'Record Payment')}
                  onPress={() => void runAction(async () => {
                    const parsed = parseTzsAmount(payCustAmount)
                    if (!parsed) return
                    await recordCustomerPayment(
                      database,
                      workspace,
                      selectedCustomer.id,
                      parsed,
                      payCustNote,
                      payCustMethod,
                      payCustMethod === 'mobile_money' ? payCustMno : undefined,
                      payCustRef,
                      () => Crypto.randomUUID(),
                    )
                    setPayCustAmount(''); setPayCustRef(''); setPayCustNote('')
                  }, sw ? 'Malipo yamefanikiwa kurekodiwa!' : 'Payment recorded successfully!')}
                  disabled={saving || !parseTzsAmount(payCustAmount)}
                />
              </View>
            ) : null}

            {/* DEBTORS LIST */}
            <Text style={styles.sectionHeading}>{sw ? 'Orodha ya Wateja Wanaodaiwa' : 'Outstanding Debtors'}</Text>
            {debtorCustomers.length === 0 ? (
              <Text style={styles.emptyText}>{sw ? 'Hakuna mteja anayedaiwa kwa sasa.' : 'No customer debts.'}</Text>
            ) : (
              debtorCustomers.map((customer) => (
                <Pressable
                  key={customer.id}
                  accessibilityRole="button"
                  onPress={() => setSelectedCustomerId(customer.id)}
                  style={[styles.itemCard, customer.id === selectedCustomerId && styles.itemCardSelected]}
                >
                  <View style={styles.itemRowTop}>
                    <Text style={styles.itemName}>{customer.name}</Text>
                    <Text style={styles.amountDebt}>{formatTzs(customer.balanceMinor, language)}</Text>
                  </View>
                  <Text style={styles.itemSubText}>Simu: {customer.phone || 'N/A'} · Bonyeza hapa kulipa</Text>
                </Pressable>
              ))
            )}
          </Card>
        </View>
      ) : null}

      {/* 3. SUPPLIER DEBTS MODULE */}
      {activeTab === 'supplier_debts' ? (
        <View style={styles.tabSection}>
          <Card>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>{sw ? 'Madeni ya Wauzaji (Suppliers)' : 'Supplier Debts'}</Text>
              <Button
                label={showAddSupplier ? (sw ? 'Funga Form' : 'Close') : (sw ? 'Sajili Muuzaji' : 'New Supplier')}
                icon={showAddSupplier ? <X size={15} color={colors.text} strokeWidth={2} /> : <Plus size={15} color={colors.text} strokeWidth={2} />}
                onPress={() => setShowAddSupplier((prev) => !prev)}
                secondary
              />
            </View>

            {/* ADD SUPPLIER FORM */}
            {showAddSupplier ? (
              <View style={styles.formBox}>
                <Text style={styles.formTitle}>{sw ? 'Sajili Muuzaji Mpya' : 'Add Supplier'}</Text>
                <Field label={sw ? 'Jina la Muuzaji *' : 'Supplier Name *'} value={suppName} onChangeText={setSuppName} />
                <Field label={sw ? 'Namba ya Simu' : 'Phone Number'} value={suppPhone} onChangeText={setSuppPhone} keyboardType="phone-pad" />
                <Button
                  label={saving ? (sw ? 'Inahifadhi...' : 'Saving...') : (sw ? 'Hifadhi Muuzaji' : 'Save Supplier')}
                  onPress={() => void runAction(async () => {
                    await createSupplier(database, workspace, { name: suppName, phone: suppPhone }, () => Crypto.randomUUID())
                    setSuppName(''); setSuppPhone(''); setShowAddSupplier(false)
                  }, sw ? 'Muuzaji amesajiliwa!' : 'Supplier added!')}
                  disabled={saving || !suppName.trim()}
                />
              </View>
            ) : null}

            <View style={styles.summaryCardBox}>
              <Text style={styles.summaryLabel}>{sw ? 'Jumla ya Madeni ya Wauzaji:' : 'Total Supplier Payable:'}</Text>
              <Text style={styles.summaryValue}>{formatTzs(totalSupplierDebtMinor, language)}</Text>
              <Text style={styles.summarySub}>{debtorSuppliers.length} {sw ? 'wauzaji wanaotudai' : 'suppliers'}</Text>
            </View>

            {/* RECORD SUPPLIER PAYMENT FORM */}
            {selectedSupplier && selectedSupplier.balanceMinor > 0 ? (
              <View style={styles.formBox}>
                <Text style={styles.formTitle}>{sw ? `Lipia Muuzaji: ${selectedSupplier.name}` : `Pay Supplier: ${selectedSupplier.name}`}</Text>
                <Text style={styles.metaRow}>{sw ? 'Deni Linalotakiwa Kulipwa:' : 'Outstanding Payable:'} {formatTzs(selectedSupplier.balanceMinor, language)}</Text>

                <Field label={sw ? 'Kiasi unacholipa (TSH) *' : 'Payment Amount (TSH) *'} value={paySuppAmount} onChangeText={setPaySuppAmount} keyboardType="numeric" />
                <Field label={sw ? 'Kumbukumbu / Ref' : 'Payment Reference'} value={paySuppRef} onChangeText={setPaySuppRef} />
                <Field label={sw ? 'Maelezo / Notes' : 'Notes'} value={paySuppNote} onChangeText={setPaySuppNote} />

                <Text style={styles.inputLabel}>{sw ? 'Njia ya Malipo:' : 'Payment Source:'}</Text>
                <View style={styles.chipOptionRow}>
                  {(['cash', 'mobile_money', 'bank', 'other'] as const).map((m) => (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      onPress={() => setPaySuppMethod(m)}
                      style={[styles.typeChip, paySuppMethod === m && styles.typeChipActive]}
                    >
                      <Text style={[styles.typeChipText, paySuppMethod === m && styles.typeChipTextActive]}>
                        {m.replace('_', ' ').toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Button
                  label={saving ? (sw ? 'Inahifadhi...' : 'Saving...') : (sw ? 'Thibitisha Malipo ya Muuzaji' : 'Confirm Supplier Payment')}
                  onPress={() => void runAction(async () => {
                    const parsed = parseTzsAmount(paySuppAmount)
                    if (!parsed) return
                    await recordSupplierPayment(database, workspace, selectedSupplier.id, parsed, paySuppNote, paySuppMethod, paySuppRef, () => Crypto.randomUUID())
                    setPaySuppAmount(''); setPaySuppRef(''); setPaySuppNote('')
                  }, sw ? 'Malipo ya muuzaji yamekamilika!' : 'Supplier payment recorded!')}
                  disabled={saving || !parseTzsAmount(paySuppAmount)}
                />
              </View>
            ) : null}

            {/* SUPPLIER LIST */}
            <Text style={styles.sectionHeading}>{sw ? 'Orodha ya Wauzaji' : 'Supplier Directory'}</Text>
            {suppliers.length === 0 ? (
              <Text style={styles.emptyText}>{sw ? 'Hakuna muuzaji aliyesajiliwa.' : 'No suppliers registered.'}</Text>
            ) : (
              suppliers.map((supplier) => (
                <Pressable
                  key={supplier.id}
                  accessibilityRole="button"
                  onPress={() => setSelectedSupplierId(supplier.id)}
                  style={[styles.itemCard, supplier.id === selectedSupplierId && styles.itemCardSelected]}
                >
                  <View style={styles.itemRowTop}>
                    <Text style={styles.itemName}>{supplier.name}</Text>
                    <Text style={supplier.balanceMinor > 0 ? styles.amountDebt : styles.amountPaid}>
                      {formatTzs(supplier.balanceMinor, language)}
                    </Text>
                  </View>
                  <Text style={styles.itemSubText}>Simu: {supplier.phone || 'N/A'}</Text>
                </Pressable>
              ))
            )}
          </Card>
        </View>
      ) : null}

      {/* 4. CHANGE & CUSTOMER REFUNDS MODULE */}
      {activeTab === 'refunds' ? (
        <View style={styles.tabSection}>
          <Card>
            <Text style={styles.cardTitle}>{sw ? 'Usimamizi wa Chenji & Refunds' : 'Change & Refund Management'}</Text>
            <Text style={styles.muted}>
              {sw
                ? 'Fuatilia chenji ambazo hazijarudishwa kwa wateja (Scenario A/B/C) na marejesho mengine.'
                : 'Track unreturned customer change liabilities and return payments.'}
            </Text>

            <View style={styles.summaryCardBox}>
              <Text style={styles.summaryLabel}>{sw ? 'Jumla ya Chenji / Refunds Zinazodaiwa:' : 'Total Outstanding Refunds Owed:'}</Text>
              <Text style={styles.summaryValue}>{formatTzs(totalRefundsOwedMinor, language)}</Text>
            </View>

            {/* RETURN CHANGE FORM */}
            {selectedRefund && selectedRefund.outstandingRefundMinor > 0 ? (
              <View style={styles.formBox}>
                <Text style={styles.formTitle}>
                  {sw ? `Rudisha Chenji kwa: ${selectedRefund.customerName}` : `Return Change to: ${selectedRefund.customerName}`}
                </Text>
                <Text style={styles.metaRow}>{sw ? 'Chenji Inayotakiwa Kurudishwa:' : 'Outstanding Change Due:'} {formatTzs(selectedRefund.outstandingRefundMinor, language)}</Text>

                <Field label={sw ? 'Kiasi unachorudisha (TSH) *' : 'Amount Returning (TSH) *'} value={payRefundAmount} onChangeText={setPayRefundAmount} keyboardType="numeric" />
                <Field label={sw ? 'Kumbukumbu / Reference' : 'Reference'} value={payRefundRef} onChangeText={setPayRefundRef} />

                <Text style={styles.inputLabel}>{sw ? 'Njia ya Kurudisha:' : 'Payment Source:'}</Text>
                <View style={styles.chipOptionRow}>
                  {(['cash', 'mobile_money', 'bank', 'other'] as const).map((m) => (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      onPress={() => setPayRefundMethod(m)}
                      style={[styles.typeChip, payRefundMethod === m && styles.typeChipActive]}
                    >
                      <Text style={[styles.typeChipText, payRefundMethod === m && styles.typeChipTextActive]}>
                        {m.replace('_', ' ').toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Button
                  label={saving ? (sw ? 'Inahifadhi...' : 'Saving...') : (sw ? 'Thibitisha Kurudisha Chenji' : 'Confirm Return Change')}
                  onPress={() => void runAction(async () => {
                    const parsed = parseTzsAmount(payRefundAmount)
                    if (!parsed) return
                    await recordChangeReturnPayment(
                      database,
                      workspace,
                      selectedRefund.id,
                      parsed,
                      payRefundMethod,
                      payRefundMethod === 'mobile_money' ? payRefundMno : undefined,
                      payRefundRef,
                      () => Crypto.randomUUID(),
                    )
                    setPayRefundAmount(''); setPayRefundRef('')
                  }, sw ? 'Chenji imerudishwa kikamilifu!' : 'Change return recorded!')}
                  disabled={saving || !parseTzsAmount(payRefundAmount)}
                />
              </View>
            ) : null}

            {/* REFUNDS LIST TABLE */}
            <Text style={styles.sectionHeading}>{sw ? 'Orodha ya Chenji & Refunds' : 'Refund Liabilities List'}</Text>
            {refunds.length === 0 ? (
              <Text style={styles.emptyText}>{sw ? 'Hakuna chenji inayodaiwa kwa sasa.' : 'No change refunds found.'}</Text>
            ) : (
              refunds.map((refund) => (
                <Pressable
                  key={refund.id}
                  accessibilityRole="button"
                  onPress={() => setSelectedRefundId(refund.id)}
                  style={[styles.itemCard, refund.id === selectedRefundId && styles.itemCardSelected]}
                >
                  <View style={styles.itemRowTop}>
                    <Text style={styles.itemName}>{refund.customerName}</Text>
                    <View style={[styles.badge, refund.status === 'returned' ? styles.badgeOk : styles.badgeDebt]}>
                      <Text style={styles.badgeText}>{refund.status.toUpperCase()}</Text>
                    </View>
                  </View>
                  <Text style={styles.metaRow}>
                    {sw ? 'Chenji Yote:' : 'Change Due:'} {formatTzs(refund.changeDueMinor, language)} · {sw ? 'Iliyorudishwa:' : 'Returned:'} {formatTzs(refund.changeReturnedMinor, language)}
                  </Text>
                  <Text style={styles.amountDebt}>
                    {sw ? 'Inayodaiwa Bado:' : 'Remaining:'} {formatTzs(refund.outstandingRefundMinor, language)}
                  </Text>
                </Pressable>
              ))
            )}
          </Card>
        </View>
      ) : null}
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    tabRow: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 3,
      marginBottom: 14,
      gap: 3,
    },
    mainTab: {
      flex: 1,
      paddingVertical: 9,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    mainTabActive: {
      backgroundColor: colors.accent,
    },
    mainTabText: {
      color: colors.muted,
      fontSize: 11.5,
      fontWeight: '700',
      textAlign: 'center',
    },
    mainTabTextActive: {
      color: '#FFFFFF',
      fontWeight: '900',
    },
    tabSection: {
      gap: 12,
    },
    cardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    cardTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '800',
    },
    muted: {
      color: colors.muted,
      fontSize: 12,
      lineHeight: 18,
    },
    formBox: {
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 12,
      marginVertical: 10,
      gap: 8,
    },
    formTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '800',
      marginBottom: 4,
    },
    inputLabel: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
      marginTop: 4,
    },
    chipOptionRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginVertical: 4,
    },
    providerGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginVertical: 4,
    },
    providerCard: {
      width: '48.5%',
      minHeight: 92,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: 8,
      paddingVertical: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    providerCardActive: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSurface,
    },
    providerLogo: {
      width: 76,
      height: 34,
    },
    providerName: {
      color: colors.text,
      fontSize: 11,
      lineHeight: 14,
      textAlign: 'center',
      fontWeight: '700',
    },
    providerNameActive: {
      color: colors.accentText,
    },
    typeChip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    typeChipActive: {
      backgroundColor: colors.accent,
      borderColor: colors.accent,
    },
    typeChipText: {
      color: colors.muted,
      fontSize: 11,
      fontWeight: '700',
    },
    typeChipTextActive: {
      color: '#FFFFFF',
      fontWeight: '900',
    },
    filterChipRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginVertical: 8,
    },
    smallFilterChip: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 14,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    smallFilterChipActive: {
      backgroundColor: colors.accent,
      borderColor: colors.accent,
    },
    smallFilterText: {
      color: colors.muted,
      fontSize: 11,
      fontWeight: '700',
    },
    smallFilterTextActive: {
      color: '#FFFFFF',
      fontWeight: '800',
    },
    itemCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 12,
      marginBottom: 8,
    },
    itemCardSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSurface,
    },
    itemMainInfo: {
      gap: 4,
    },
    itemRowTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    itemName: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '800',
    },
    itemSubText: {
      color: colors.muted,
      fontSize: 11.5,
    },
    metaRow: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
      marginTop: 2,
    },
    badge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    badgeDebt: {
      backgroundColor: colors.accentSurface,
      borderWidth: 1,
      borderColor: colors.accentBorder,
    },
    badgeOk: {
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    badgeText: {
      color: colors.accentText,
      fontSize: 10,
      fontWeight: '800',
    },
    profileContainer: {
      marginTop: 10,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    subTabRow: {
      flexDirection: 'row',
      gap: 6,
      marginBottom: 10,
    },
    subTab: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    subTabActive: {
      backgroundColor: colors.accent,
      borderColor: colors.accent,
    },
    subTabText: {
      color: colors.muted,
      fontSize: 11,
      fontWeight: '700',
    },
    subTabTextActive: {
      color: '#FFFFFF',
      fontWeight: '800',
    },
    profileDetails: {
      gap: 6,
    },
    profileActions: {
      marginTop: 8,
    },
    ledgerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    ledgerType: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '800',
    },
    ledgerNote: {
      color: colors.muted,
      fontSize: 11,
    },
    ledgerDate: {
      color: colors.muted,
      fontSize: 10,
    },
    ledgerAmount: {
      fontSize: 13,
      fontWeight: '800',
    },
    amountDebt: {
      color: colors.danger,
    },
    amountPaid: {
      color: colors.success,
    },
    summaryCardBox: {
      backgroundColor: colors.accentSurface,
      borderColor: colors.accentBorder,
      borderWidth: 1,
      borderRadius: 12,
      padding: 14,
      marginVertical: 10,
    },
    summaryLabel: {
      color: colors.accentText,
      fontSize: 12,
      fontWeight: '700',
    },
    summaryValue: {
      color: colors.text,
      fontSize: 22,
      fontWeight: '900',
      marginTop: 2,
    },
    summarySub: {
      color: colors.muted,
      fontSize: 11,
      marginTop: 2,
    },
    sectionHeading: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '800',
      marginTop: 12,
      marginBottom: 8,
    },
    emptyText: {
      color: colors.muted,
      fontSize: 12,
      textAlign: 'center',
      marginVertical: 12,
    },
    debtModeChip: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 4,
    },
    debtCustomerRow: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      flexDirection: 'row',
      gap: 8,
      marginTop: 6,
      padding: 10,
    },
    errorText: {
      color: colors.danger,
      fontSize: 13,
      fontWeight: '700',
      marginBottom: 8,
    },
    noticeText: {
      color: colors.accentText,
      backgroundColor: colors.accentSurface,
      borderColor: colors.accentBorder,
      borderWidth: 1,
      padding: 10,
      borderRadius: 8,
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 8,
    },
  })
}
