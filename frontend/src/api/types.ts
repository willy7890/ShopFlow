export type Role = 'owner' | 'manager' | 'storemgr' | 'cashier' | 'accountant' | 'invmgr'
export type Method = 'cash' | 'mm' | 'bank' | 'credit'
export type SyncState = 'pending' | 'synced' | 'failed' | 'conflict'
export interface User { id: string; name: string; email: string; role: Role; permissions: string[]; businessPermissions?: string[]; isSuperAdmin: boolean }
export type PaperSize = '80mm' | 'A4'
export interface ReceiptSettings {
  businessName: string; logoUrl?: string; address?: string; phone?: string; email?: string; tinVat?: string
  paperSize: PaperSize; footerMessage: string
  showAddress: boolean; showPhone: boolean; showEmail: boolean; showTinVat: boolean
}
export interface Business { id: string; name: string; mode: 'pos' | 'quick'; currency: string; timezone: string; type?: string; phone?: string; address?: string; region?: string; email?: string; tinVat?: string; logoUrl?: string; receiptPaperSize?: PaperSize; receiptFooter?: string; showAddress?: boolean; showPhone?: boolean; showEmail?: boolean; showTinVat?: boolean }
export interface Store { id: string; name: string }
export interface Entitlements { plan: 'pro' | 'book'; status: string; renew: string; features: Record<string, boolean>; limits: { stores: number; employees: number } }
export interface Me { user: User; business: Business | null; stores: Store[]; entitlements: Entitlements }
export interface Category { id: number; name: string; parent: number; archived?: boolean }
export interface Variant { id: number; label: string; barcode: string; sku: string; buy: number; sell: number; stock: number; min: number }
export interface Product { id: number; name: string; categoryId: number; brand: string; unit: string; image?: string; archived?: boolean; variants: Variant[] }
export interface Movement { date: string; product: string; type: 'sale' | 'purchase' | 'adjust' | 'opening' | 'return' | 'restock'; qty: number; ref: string; user: string; store: string }
export interface Person { id: string; name: string; phone: string }
export interface Payment { method: Method; amount: number; ref?: string; status: 'confirmed' | 'pending' | 'failed' | 'credit' }
export interface SaleItem { variantId?: number; name: string; qty: number; price: number; discount: number }
export interface Sale {
  id?: string; no: string; date: string; time?: string; type: 'pos' | 'quick'; customer: string; customerPhone?: string; cashier?: string; status?: string
  total: number; paid: number; due: number; initialPaid: number; subtotal?: number; discount?: number; tax?: number
  methods: Method[]; items: SaleItem[]; payments: Payment[]; voided?: boolean; voidDate?: string; sync?: SyncState; description?: string
}
export interface ReceiptItem { name: string; qty: number; price: number; discount: number }
export interface ReceiptData {
  receiptNumber: string; saleId?: string; receiptId?: string; date: string; time?: string; cashier?: string
  customer: string; customerPhone?: string; status: string; paymentMethods: string[]; payments: Payment[]
  items: ReceiptItem[]; subtotal: number; discount: number; tax: number; total: number; paid: number; due: number; change: number
  currency: string; sync?: SyncState; printCount: number; reprintCount: number; business: ReceiptSettings
}
export interface ReceiptFilters { search?: string; customer?: string; dateFrom?: string; dateTo?: string; paymentMethod?: string }
export interface SalePayload { clientId: string; type: 'pos' | 'quick'; customer: string; items: SaleItem[]; payments: { method: Method; amount: number }[]; description?: string }
export type OrderStatus = 'draft' | 'confirmed' | 'preparing' | 'ready' | 'fulfilled' | 'converted' | 'cancelled'
export interface OrderItem { id: string; order_id: string; variant_id: string; product_name: string; variant_name: string; sku: string; quantity: string; unit_price: string; line_total: string }
export interface Order { id: string; business_id: string; store_id: string; customer_id: string | null; order_number: string; customer_name: string | null; customer_phone: string | null; status: OrderStatus; subtotal: string; discount: string; total_amount: string; paid_amount: string; balance_due: string; note: string | null; converted_sale_id: string | null; created_by: string; created_at: string; updated_at: string; items: OrderItem[] }
export interface OrderListOptions { search?: string; status?: OrderStatus; storeId?: string; offset?: number; limit?: number }
export interface Purchase { no: string; date: string; supplier: string; lines: { variantId: string | number; name: string; qty: number; cost: number }[]; total: number; paid: number }
export interface PurchasePayload { supplier: string; lines: { variantId: number; qty: number; cost: number }[]; paid: number }
export interface Expense { id: string | number; date: string; category: string; amount: number; method: Method; store: string; description: string; receipt?: string; edited?: boolean }
export interface Employee { id: string; name: string; email: string; role: Role; stores: string[]; permissions: string[]; status: 'active' | 'inactive' | 'invited' }
export interface AdminPlan { id: string; slug: string; name: string; description: string | null; price: string; currency: string; duration_days: number; trial_days: number; features: Record<string, boolean | number | string>; entitlement_schema_version: number; is_active: boolean; archived_at: string | null }
export interface AdminBusiness { id: string; name: string; business_type: string; currency: string; is_active: boolean; created_at: string; subscription: { id?: string; plan_id: string | null; status: string; effective_status?: string | null; started_at?: string; expires_at: string | null; renewal_price?: string; currency?: string } | null }
export interface AdminBusinessDetail extends AdminBusiness { owner_user_id: string | null; owner_name: string | null; owner_email: string | null; store_count: number; employee_count: number; user_count: number; product_count: number; sales_count: number }
export interface AdminSubscription { id: string; business_id: string; business_name: string; plan_id: string | null; status: string; effective_status: string | null; started_at: string; expires_at: string | null; renewal_price: string; currency: string; feature_overrides: Record<string, boolean | number | string>; entitlement_mode: 'legacy' | 'enforced'; created_at: string }
export interface BusinessSubscription { id: string; business_id: string; plan_id: string | null; status: string; effective_status: string | null; started_at: string; expires_at: string | null; last_billed_at: string | null; renewal_price: string; currency: string; feature_overrides: Record<string, boolean | number | string>; entitlement_mode: 'legacy' | 'enforced'; created_at: string }
export interface SubscriptionPaymentMethodSetting { id: string; currency: string; method: 'manual' | 'mobile_money' | 'bank' | 'cash'; display_name: string; recipient_name: string; recipient_details: string; reference_instructions: string; is_active: boolean; evidence_supported: boolean; updated_at: string }
export interface SubscriptionPaymentInstructions { currency: string; instructions: string; configured: boolean; methods: SubscriptionPaymentMethodSetting[] }
export interface InitialPlanSetup { plans: AdminPlan[]; created_slugs: string[]; unchanged_slugs: string[] }
export interface PlatformCurrencyTotals { currency: string; sales_revenue: string; expenses: string; gross_profit: string | null; outstanding_debt: string; supplier_liabilities: string; transaction_count: number }
export interface PlatformUserBusiness { business_id: string; business_name: string; business_is_active: boolean; role: string; membership_is_active: boolean; subscription_status: string | null; subscription_expires_at: string | null; plan_id: string | null; plan_name: string | null }
export interface PlatformUser { id: string; full_name: string; email: string; phone: string | null; is_active: boolean; is_super_admin: boolean; is_email_verified: boolean; created_at: string; last_login_at: string | null; businesses: PlatformUserBusiness[] }
export interface PlatformUserDetail extends PlatformUser { audit_history: PlatformAudit[] }
export interface PlatformStore { id: string; business_id: string; name: string; code: string; address: string | null; is_active: boolean }
export interface PlatformAnalytics { business_count: number; active_business_count: number; user_count: number; store_count: number; employee_count: number; product_count: number; transaction_count: number; active_subscription_count: number; pending_subscription_count: number; confirmed_subscription_revenue: string | null; currency: string | null; currency_totals: PlatformCurrencyTotals[]; business_growth: { month: string; businesses: number }[] }
export interface PlatformGlobalReport { start_date: string | null; end_date: string | null; business_count: number; active_business_count: number; suspended_business_count: number; user_count: number; store_count: number; product_count: number; transaction_count: number; currency_totals: PlatformCurrencyTotals[] }
export interface PlatformReportSale { id: string; sale_number: string; customer_name: string | null; status: string; total_amount: string; paid_amount: string; balance_due: string; created_at: string; store_id: string }
export interface PlatformCashbookEntry { id: string; store_id: string | null; entry_type: string; direction: 'in' | 'out'; amount: string; category: string; note: string | null; created_at: string }
export interface PlatformStockMovement { id: string; store_id: string; store_name?: string; variant_id: string; movement_type: string; quantity_delta: string; unit_cost: string; reference_type: string | null; reference_id: string | null; note: string | null; created_at: string }
export interface PlatformSupplierPayment { id: string; supplier_id: string; supplier_name: string; amount: string; method: string; reference: string | null; note: string | null; status: string; created_at: string }
export interface PlatformBusinessReport { sales: { total_sales: string; total_refunds: string; net_sales: string; total_transactions: number }; profit: { gross_revenue: string; cost_of_goods_sold: string; gross_profit: string; net_profit: string }; expenses: string; expense_categories: { category: string; amount: string }[]; transactions: PlatformReportSale[]; cashbook: PlatformCashbookEntry[]; cashbook_balance: { total_in: string; total_out: string; net_balance: string }; inventory: { total_variants: number; total_stock_value: string; total_retail_value: string; low_stock_items: { product_name: string; quantity: string }[]; best_selling_products: { product_name: string; quantity_sold: string }[]; slow_moving_products: { product_name: string; quantity_sold?: string; quantity_in_stock?: string }[] }; stock_movements: PlatformStockMovement[]; debtors: { customer_count: number; total_outstanding: string; customers: { customer_id?: string; name: string; outstanding_balance: string }[] }; suppliers: { supplier_count: number; total_payables: string; suppliers: { supplier_id?: string; name: string; payable_balance: string }[] }; supplier_payments: PlatformSupplierPayment[]; store_performance: { store_id: string; store_name: string; sales_total: string; expense_total: string; net_cash: string; transaction_count: number }[] }
export interface PlatformAudit { id: string; business_id: string | null; user_id: string | null; event_type: string; details: Record<string, unknown>; created_at: string }
export interface PlatformRecoveryRequest {
  id: string; account_id: string; customer_name: string | null; email: string | null; phone: string | null
  identity_type: 'email' | 'phone'; reason: string; status: 'pending' | 'approved' | 'rejected' | 'completed'
  delivery_status: 'not_sent' | 'pending' | 'sent' | 'failed'; verification_method: string | null; verification_notes: string | null
  approved_by_user_id: string | null; approved_at: string | null; rejected_by_user_id: string | null; rejected_at: string | null
  rejection_reason: string | null; reset_expires_at: string | null; completed_at: string | null; submitted_at: string
  audit_history: { id: string; actor_user_id: string | null; action: string; details: Record<string, string | number | boolean | null>; created_at: string }[]
}
export interface SubscriptionPayment { id: string; business_id: string; business_name: string; subscription_id: string; plan_id: string | null; plan_name: string | null; amount: string; currency: string; payment_method: string; transaction_reference: string | null; paid_at: string; status: 'pending' | 'confirmed' | 'failed' | 'refunded'; confirmation_user_id: string | null; confirmed_at: string | null; confirmation_details: string | null; refund_amount: string | null; refunded_at: string | null; refund_details: string | null; created_at: string }
export interface RevenuePeriod { period: string; currency: string; confirmed_amount: string; refunded_amount: string }
export interface RevenueByPlan { plan_id: string | null; plan_name: string; currency: string; confirmed_amount: string }
export interface PlatformRevenue { start_date: string; end_date: string; daily: RevenuePeriod[]; monthly: RevenuePeriod[]; yearly: RevenuePeriod[]; by_plan: RevenueByPlan[]; pending_count: number; pending_amount_by_currency: PlatformCurrencyTotals[]; failed_count: number; refunds_by_currency: PlatformCurrencyTotals[]; active_paying_business_count: number; expired_subscription_count: number }
export interface AiAnswer { text: string; cards: { title: string; value: string }[]; recommendation: boolean; context: string }
export interface CashEntry { date: string; type: 'open' | 'sale' | 'collect' | 'expense' | 'refund' | 'purchase' | 'spay'; ref: string; method: string; in: number; out: number; balance: number }
export interface Dashboard { sales: number; received: number; debt: number; expenses: number; grossProfit: number | null; netProfit: number; recent: Sale[]; top: { name: string; qty: number }[]; low: { name: string; stock: number }[]; byStore: { store: string; sales: number }[]; series: { label: string; value: number }[] }
export interface SyncResult { clientId: string; state: SyncState; message?: string }
export interface QueueItem { clientId: string; payload: SalePayload; state: SyncState; message?: string; at: string; ref?: string }
