import { useCallback, useState } from 'react'
import * as Crypto from 'expo-crypto'
import { useFocusEffect, useRouter, type Href } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Button, Card, Field, LoadingState, PageTitle, Screen } from '@/src/components/NativeUi'
import { formatTzs, multiplyMoney, parseTzsAmount } from '@/src/domain/money'
import { listProducts, type LocalProduct } from '@/src/repositories/catalog'
import { listSuppliers, type SupplierAccount } from '@/src/repositories/accounts'
import { createPurchase, listPurchases, type PurchaseHistoryEntry } from '@/src/repositories/purchases'
import { getActiveWorkspace, type Workspace } from '@/src/repositories/workspace'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useTheme, type ThemeColors } from '@/src/theme/colors'
import { formatDateTime, formatNumber } from '@/src/i18n/format'

interface PurchaseLineInput {
  variantId: string
  productName: string
  sku: string
  quantity: number
  unitCostMinor: number
}

export default function PurchasesScreen() {
  const database = useSQLiteContext()
  const router = useRouter()
  const { language } = useI18n()
  const { colors } = useTheme()
  const styles = createStyles(colors)
  const sw = language === 'sw'
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [suppliers, setSuppliers] = useState<SupplierAccount[]>([])
  const [products, setProducts] = useState<LocalProduct[]>([])
  const [purchases, setPurchases] = useState<PurchaseHistoryEntry[]>([])
  const [supplierId, setSupplierId] = useState('')
  const [supplierReference, setSupplierReference] = useState('')
  const [selectedProduct, setSelectedProduct] = useState<LocalProduct | null>(null)
  const [quantity, setQuantity] = useState('1')
  const [unitCost, setUnitCost] = useState('')
  const [lines, setLines] = useState<PurchaseLineInput[]>([])
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const current = await getActiveWorkspace(database)
      setWorkspace(current)
      if (!current) {
        setSuppliers([])
        setProducts([])
        setPurchases([])
        return
      }
      const [supplierRows, productRows, purchaseRows] = await Promise.all([
        listSuppliers(database, current),
        listProducts(database, current),
        listPurchases(database, current),
      ])
      setSuppliers(supplierRows)
      setProducts(productRows.filter((product) => product.trackStock))
      setPurchases(purchaseRows)
      setError(null)
    } finally {
      setLoading(false)
    }
  }, [database])

  useFocusEffect(useCallback(() => {
    void load().catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : (sw ? 'Imeshindwa kupakia manunuzi.' : 'Could not load purchases.'))
    })
  }, [load, sw]))

  const addLine = () => {
    if (!selectedProduct) {
      setError(sw ? 'Chagua bidhaa iliyofuatiliwa.' : 'Select a tracked product.')
      return
    }
    const parsedQuantity = Number(quantity.trim())
    const parsedUnitCost = parseTzsAmount(unitCost)
    if (!Number.isSafeInteger(parsedQuantity) || parsedQuantity <= 0 || parsedUnitCost === null) {
      setError(sw ? 'Weka idadi kamili na gharama halali ya TZS.' : 'Enter a whole quantity and a valid TZS cost.')
      return
    }

    const nextLines = [
      ...lines.filter((line) => line.variantId !== selectedProduct.variantId),
      {
        variantId: selectedProduct.variantId,
        productName: selectedProduct.name,
        sku: selectedProduct.sku,
        quantity: parsedQuantity,
        unitCostMinor: parsedUnitCost,
      },
    ]
    try {
      const total = nextLines.reduce(
        (sum, line) => sum + multiplyMoney(line.unitCostMinor, line.quantity),
        0,
      )
      if (!Number.isSafeInteger(total)) throw new Error('Purchase total is too large to represent safely.')
      setLines(nextLines)
      setSelectedProduct(null)
      setQuantity('1')
      setUnitCost('')
      setError(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const totalMinor = lines.reduce(
    (sum, line) => sum + line.unitCostMinor * line.quantity,
    0,
  )

  const submitPurchase = async () => {
    if (!workspace || !supplierId || lines.length === 0) {
      setError(sw ? 'Chagua muuzaji na bidhaa zilizopokelewa.' : 'Select a supplier and the products received.')
      return
    }
    setSaving(true)
    setError(null)
    setMessage(null)
    try {
      const result = await createPurchase(database, workspace, {
        supplierId,
        supplierReference,
        items: lines.map(({ variantId, quantity: receivedQuantity, unitCostMinor }) => ({
          variantId,
          quantity: receivedQuantity,
          unitCostMinor,
        })),
      }, () => Crypto.randomUUID())
      setLines([])
      setSupplierReference('')
      setMessage(sw
        ? `Manunuzi ${result.purchaseNumber} yamehifadhiwa · ${formatTzs(result.totalMinor, language)}`
        : `Purchase ${result.purchaseNumber} recorded · ${formatTzs(result.totalMinor, language)}`)
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <Screen><LoadingState label={sw ? 'Inapakia...' : 'Loading...'} /></Screen>
  }

  return (
    <Screen>
      <PageTitle
        title={sw ? 'Manunuzi' : 'Purchases'}
        subtitle={sw ? 'Rekodi bidhaa zilizopokelewa na deni la muuzaji.' : 'Record received goods and the resulting supplier payable.'}
      />
      {error ? <Card><Text accessibilityRole="alert" style={styles.error}>{error}</Text></Card> : null}
      {message ? <Card><Text style={styles.success}>{message}</Text></Card> : null}

      <Card>
        <Text style={styles.sectionTitle}>{sw ? 'Muuzaji' : 'Supplier'}</Text>
        {suppliers.length === 0 ? (
          <>
            <Text style={styles.muted}>{sw ? 'Sajili muuzaji kabla ya kurekodi manunuzi.' : 'Register a supplier before recording a purchase.'}</Text>
            <Button
              label={sw ? 'Fungua Wauzaji' : 'Open Suppliers'}
              secondary
              onPress={() => router.push({
                pathname: '/(tabs)/accounts',
                params: { tab: 'supplier_debts' },
              } as Href)}
            />
          </>
        ) : suppliers.map((supplier) => (
          <Pressable
            key={supplier.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: supplierId === supplier.id }}
            onPress={() => setSupplierId(supplier.id)}
          >
            <View style={[styles.choice, supplierId === supplier.id && styles.choiceSelected]}>
              <Text style={styles.name}>{supplier.name}</Text>
              <Text style={styles.muted}>{formatTzs(supplier.balanceMinor, language)} {sw ? 'deni' : 'payable'}</Text>
            </View>
          </Pressable>
        ))}
        <Field
          label={sw ? 'Namba ya Ankara ya Muuzaji (si lazima)' : 'Supplier invoice/reference (optional)'}
          value={supplierReference}
          onChangeText={setSupplierReference}
          autoCapitalize="characters"
          maxLength={100}
        />
        <Text style={styles.muted}>
          {sw
            ? 'Manunuzi yanarekodiwa kama deni. Rekodi malipo ya awali au ya sehemu kwenye Madeni ya Wauzaji.'
            : 'Purchases post as supplier payables. Record any full or partial payment in Supplier Debts.'}
        </Text>
      </Card>

      <Card>
        <Text style={styles.sectionTitle}>{sw ? 'Bidhaa zilizopokelewa' : 'Products received'}</Text>
        {products.length === 0 ? (
          <Text style={styles.muted}>{sw ? 'Hakuna bidhaa za kufuatilia stoo.' : 'No stock-tracked products are available.'}</Text>
        ) : products.map((product) => (
          <Pressable
            key={product.variantId}
            accessibilityRole="button"
            accessibilityState={{ selected: selectedProduct?.variantId === product.variantId }}
            onPress={() => {
              setSelectedProduct(product)
              setQuantity('1')
              setUnitCost(String(product.costPriceMinor))
            }}
          >
            <View style={[styles.choice, selectedProduct?.variantId === product.variantId && styles.choiceSelected]}>
              <Text style={styles.name}>{product.name}</Text>
              <Text style={styles.muted}>{product.sku} · {formatNumber(product.quantity, language)} {product.unitCode} {sw ? 'stoo' : 'in stock'}</Text>
            </View>
          </Pressable>
        ))}
        {selectedProduct ? (
          <>
            <Text style={styles.selected}>{selectedProduct.name}</Text>
            <Field
              label={sw ? 'Idadi iliyopokelewa' : 'Quantity received'}
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="number-pad"
            />
            <Field
              label={sw ? 'Gharama kwa kipande (TZS)' : 'Unit cost (TZS)'}
              value={unitCost}
              onChangeText={setUnitCost}
              keyboardType="number-pad"
            />
            <Button label={sw ? 'Ongeza bidhaa' : 'Add product'} secondary onPress={addLine} />
          </>
        ) : null}
      </Card>

      <Card>
        <Text style={styles.sectionTitle}>{sw ? 'Muhtasari wa manunuzi' : 'Purchase summary'}</Text>
        {lines.length === 0 ? (
          <Text style={styles.muted}>{sw ? 'Ongeza bidhaa zilizopokelewa ili kuendelea.' : 'Add received products to continue.'}</Text>
        ) : lines.map((line) => (
          <View key={line.variantId} style={styles.lineRow}>
            <View style={styles.lineDetails}>
              <Text style={styles.name}>{line.productName}</Text>
              <Text style={styles.muted}>{line.sku} · {formatNumber(line.quantity, language)} × {formatTzs(line.unitCostMinor, language)}</Text>
            </View>
            <View style={styles.lineEnd}>
              <Text style={styles.name}>{formatTzs(line.unitCostMinor * line.quantity, language)}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setLines((current) => current.filter((item) => item.variantId !== line.variantId))}
              >
                <Text style={styles.remove}>{sw ? 'Ondoa' : 'Remove'}</Text>
              </Pressable>
            </View>
          </View>
        ))}
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>{sw ? 'Jumla ya deni' : 'Total payable'}</Text>
          <Text style={styles.totalValue}>{formatTzs(totalMinor, language)}</Text>
        </View>
        <Button
          label={saving ? (sw ? 'Inahifadhi...' : 'Saving...') : (sw ? 'Hifadhi Manunuzi' : 'Record Purchase')}
          onPress={() => void submitPurchase()}
          disabled={saving || !supplierId || lines.length === 0}
        />
      </Card>

      <Text style={styles.sectionTitle}>{sw ? 'Historia ya Manunuzi' : 'Purchase history'}</Text>
      {purchases.length === 0 ? (
        <Card><Text style={styles.muted}>{sw ? 'Bado hakuna manunuzi.' : 'No purchases recorded yet.'}</Text></Card>
      ) : purchases.map((purchase) => (
        <Card key={purchase.purchaseId} style={styles.historyCard}>
          <View style={styles.lineRow}>
            <View style={styles.lineDetails}>
              <Text style={styles.name}>{purchase.purchaseNumber} · {purchase.supplierName}</Text>
              <Text style={styles.muted}>
                {formatDateTime(purchase.createdAt, language)} · {formatNumber(purchase.itemCount, language)} {sw ? 'bidhaa' : 'items'}
              </Text>
              {purchase.supplierReference ? <Text style={styles.muted}>{purchase.supplierReference}</Text> : null}
            </View>
            <Text style={styles.totalValue}>{formatTzs(purchase.totalMinor, language)}</Text>
          </View>
        </Card>
      ))}
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
    choice: { borderColor: colors.border, borderRadius: 10, borderWidth: 1, gap: 4, marginTop: 7, padding: 11 },
    choiceSelected: { backgroundColor: colors.accentSurface, borderColor: colors.accent },
    selected: { color: colors.text, fontSize: 14, fontWeight: '700' },
    name: { color: colors.text, fontSize: 14, fontWeight: '600' },
    muted: { color: colors.muted, fontSize: 12, lineHeight: 18 },
    lineRow: { alignItems: 'center', flexDirection: 'row', gap: 12, justifyContent: 'space-between' },
    lineDetails: { flex: 1, gap: 3 },
    lineEnd: { alignItems: 'flex-end', gap: 5 },
    totalRow: { alignItems: 'center', borderTopColor: colors.border, borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12 },
    totalLabel: { color: colors.text, fontSize: 15, fontWeight: '700' },
    totalValue: { color: colors.text, fontSize: 15, fontWeight: '800' },
    remove: { color: colors.danger, fontSize: 12, fontWeight: '700' },
    historyCard: { paddingVertical: 13 },
    error: { color: colors.danger },
    success: { color: colors.success },
  })
}
