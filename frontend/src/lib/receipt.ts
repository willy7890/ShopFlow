import type { Business, Method, PaperSize, Payment, ReceiptData, ReceiptSettings, Sale } from '@/api/types'
import { lineTotal, totals } from './cart'
import { tzs } from './utils'

export const DEFAULT_FOOTER = 'Thank you for shopping with us!'
export const SHOPFLOW_TAGLINE = 'Smart Business Management'

export const defaultReceiptSettings = (businessName = ''): ReceiptSettings => ({
  businessName, paperSize: '80mm', footerMessage: DEFAULT_FOOTER,
  showAddress: true, showPhone: true, showEmail: true, showTinVat: true,
})

export function settingsFromBusiness(business?: Business | null, overrides?: Partial<ReceiptSettings>): ReceiptSettings {
  const base: ReceiptSettings = {
    businessName: business?.name ?? '',
    logoUrl: business?.logoUrl,
    address: business?.address,
    phone: business?.phone,
    email: business?.email,
    tinVat: business?.tinVat,
    paperSize: business?.receiptPaperSize ?? '80mm',
    footerMessage: business?.receiptFooter || DEFAULT_FOOTER,
    showAddress: business?.showAddress ?? true,
    showPhone: business?.showPhone ?? true,
    showEmail: business?.showEmail ?? true,
    showTinVat: business?.showTinVat ?? true,
  }
  return { ...base, ...(overrides ?? {}) }
}

/** Normalise a backend payment method ("mobile_money") to the UI method ("mm"). */
export const uiMethod = (method: string): Method =>
  (method === 'mobile_money' ? 'mm' : method) as Method

/** Totals always come from the saved sale, never re-estimated from the cart. */
export function buildReceipt(sale: Sale, settings: ReceiptSettings, cashierFallback?: string): ReceiptData {
  const items = (sale.items.length ? sale.items : [{ name: sale.description ?? '—', qty: 1, price: sale.total, discount: 0 }])
    .map((l) => ({ name: l.name, qty: l.qty, price: l.price, discount: l.discount || 0 }))
  const t = totals(items)
  const subtotal = sale.subtotal ?? t.sub
  const discount = sale.discount ?? t.discount
  const tax = sale.tax ?? 0
  const total = sale.total
  const paid = sale.paid
  const due = sale.due
  const payments: Payment[] = sale.payments?.length ? sale.payments : sale.methods.map((m) => ({ method: m, amount: paid, status: 'confirmed' as const }))
  const paymentMethods = [...new Set(payments.filter((p) => p.amount > 0).map((p) => p.method))]
  const status = sale.voided ? 'voided' : sale.status ?? (due <= 0 ? 'completed' : paid > 0 ? 'partial' : 'credit')
  return {
    receiptNumber: sale.no, saleId: sale.id, date: sale.date, time: sale.time, cashier: sale.cashier || cashierFallback,
    customer: sale.customer || '', customerPhone: sale.customerPhone, status,
    paymentMethods: paymentMethods.length ? paymentMethods : sale.methods, payments, items,
    subtotal, discount, tax, total, paid, due, change: paid > total ? paid - total : 0,
    currency: 'TZS', sync: sale.sync, printCount: 0, reprintCount: 0, business: settings,
  }
}

export function receiptToSale(r: ReceiptData): Sale {
  const methods = r.paymentMethods.map(uiMethod)
  return {
    id: r.saleId, no: r.receiptNumber, date: r.date, time: r.time, type: 'pos', customer: r.customer,
    customerPhone: r.customerPhone, cashier: r.cashier, status: r.status,
    total: r.total, paid: r.paid, due: r.due, initialPaid: r.paid, subtotal: r.subtotal, discount: r.discount, tax: r.tax,
    methods, items: r.items, payments: r.payments, sync: r.sync,
  }
}

const num = (v: unknown) => Number(v ?? 0)

/** Map the FastAPI receipt payload (string amounts) onto ReceiptData. */
export function receiptFromBackend(payload: Record<string, any>): ReceiptData {
  const business = (payload.business ?? {}) as Record<string, any>
  const settings: ReceiptSettings = {
    businessName: business.name ?? '',
    logoUrl: business.logo_url ?? undefined,
    address: business.address ?? undefined,
    phone: business.phone ?? undefined,
    email: business.email ?? undefined,
    tinVat: business.tin_vat ?? undefined,
    paperSize: ((business.paper_size === 'A4' ? 'A4' : '80mm') as PaperSize),
    footerMessage: business.footer_message || DEFAULT_FOOTER,
    showAddress: true, showPhone: true, showEmail: true, showTinVat: true,
  }
  const payments: Payment[] = (payload.payments ?? []).map((p: any) => ({
    method: uiMethod(String(p.method)), amount: num(p.amount),
    ref: p.reference ?? undefined, status: p.status === 'confirmed' ? 'confirmed' : 'pending',
  }))
  return {
    receiptNumber: payload.receipt_number ?? payload.sale_number ?? '',
    saleId: payload.sale_id, receiptId: payload.receipt_id ?? undefined,
    date: (payload.transaction_date ?? String(payload.created_at ?? '').slice(0, 10) ?? ''),
    time: payload.transaction_time ?? (payload.created_at ? String(payload.created_at).slice(11, 19) : undefined),
    cashier: payload.cashier_name ?? undefined,
    customer: payload.customer_name ?? '', customerPhone: payload.customer_phone ?? undefined,
    status: payload.status ?? 'completed',
    paymentMethods: (payload.payment_methods ?? payments.map((p) => p.method)).map(String),
    payments,
    items: (payload.items ?? []).map((i: any) => ({
      name: i.name ?? `${i.product_name ?? ''} ${i.variant_name ?? ''}`.trim(),
      qty: num(i.quantity ?? i.qty), price: num(i.unit_price ?? i.price), discount: num(i.discount),
    })),
    subtotal: num(payload.subtotal), discount: num(payload.discount), tax: num(payload.tax_amount ?? payload.tax),
    total: num(payload.total_amount ?? payload.total), paid: num(payload.paid_amount ?? payload.paid),
    due: num(payload.balance_due ?? payload.due), change: num(payload.change_amount ?? payload.change),
    currency: payload.currency ?? 'TZS',
    printCount: num(payload.print_count), reprintCount: num(payload.reprint_count),
    business: settings,
  }
}

export const money = (n: number) => tzs(n)
/** Line total for a receipt item (discount-aware, matches cart.ts). */
export const receiptLineTotal = (l: ReceiptData['items'][number]) => lineTotal(l)

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  // Revoke after the browser has taken the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const receiptFilename = (r: ReceiptData) => `receipt-${r.receiptNumber.replace(/[^\w-]+/g, '-')}.pdf`
