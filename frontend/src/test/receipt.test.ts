import { describe, expect, it } from 'vitest'
import { buildReceipt, defaultReceiptSettings } from '../lib/receipt'
import { generateReceiptPdf } from '../lib/receiptPdf'
import { mockApi } from '../api/mock'
import type { Sale } from '../api/types'

const sale: Sale = {
  id: 'INV-9000', no: 'INV-9000', date: '2026-12-31', time: '10:15:00', type: 'pos', customer: 'Mama Neema', cashier: 'Cashier A',
  total: 7500, paid: 7500, due: 0, initialPaid: 7500, subtotal: 8000, discount: 500, methods: ['cash'],
  items: [{ name: 'Sukari 1kg', qty: 2, price: 3500, discount: 500 }, { name: 'Maji 1.5L', qty: 1, price: 1000, discount: 0 }],
  payments: [{ method: 'cash', amount: 7500, status: 'confirmed' }],
}

describe('receipt management', () => {
  it('builds totals from saved sale', () => {
    const r = buildReceipt(sale, defaultReceiptSettings('Duka Langu'))
    expect(r.subtotal).toBe(8000); expect(r.discount).toBe(500); expect(r.total).toBe(7500); expect(r.change).toBe(0)
    expect(r.paymentMethods).toEqual(['cash'])
  })
  it('walk-in + change', () => {
    const r = buildReceipt({ ...sale, customer: '', paid: 8000, due: 0 }, defaultReceiptSettings('X'))
    expect(r.change).toBe(500); expect(r.customer).toBe('')
  })
  it('generates a valid PDF (80mm and A4) with ShopFlow branding', async () => {
    const r = buildReceipt(sale, { ...defaultReceiptSettings('Duka Langu'), logoUrl: undefined })
    for (const paper of ['80mm', 'A4'] as const) {
      const blob = generateReceiptPdf(r, paper)
      const buf = new Uint8Array(await blob.arrayBuffer())
      const text = new TextDecoder('latin1').decode(buf)
      expect(text.startsWith('%PDF-')).toBe(true)
      expect(text).toContain('SHOPFLOW')
      expect(text).toContain('Smart Business Management')
      expect(text).toContain('INV-9000')
      expect(text).toContain('TZS 7,500')
      expect(text).toContain('%%EOF')
      expect(buf.length).toBeGreaterThan(500)
    }
  })
  it('mock receipts filter + reprint does not change stock', async () => {
    const before = (await mockApi.catalog.products()).find((p) => p.id === 3)!.variants[0].stock
    const list = await mockApi.sales.receipts({ search: 'INV-0148' })
    expect(list.length).toBe(1); expect(list[0].receiptNumber).toBe('INV-0148')
    const byCustomer = await mockApi.sales.receipts({ customer: 'neema' })
    expect(byCustomer.some((r) => r.customer === 'Mama Neema')).toBe(true)
    const byMethod = await mockApi.sales.receipts({ paymentMethod: 'mm' })
    expect(byMethod.every((r) => r.paymentMethods.includes('mm'))).toBe(true)
    const first = await mockApi.sales.receipt('INV-0148')
    const re = await mockApi.sales.reprint('INV-0148')
    expect(re.reprintCount).toBe(first.reprintCount + 1)
    expect((await mockApi.catalog.products()).find((p) => p.id === 3)!.variants[0].stock).toBe(before)
    await expect(mockApi.sales.receipt('NOPE-1')).rejects.toThrow()
  })
  it('mock receipt settings round-trip', async () => {
    const saved = await mockApi.business.saveReceiptSettings({ businessName: 'Duka la Test', paperSize: 'A4', footerMessage: 'Karibu tena!', showPhone: false })
    expect(saved.businessName).toBe('Duka la Test'); expect(saved.paperSize).toBe('A4'); expect(saved.showPhone).toBe(false)
    const loaded = await mockApi.business.receiptSettings()
    expect(loaded.footerMessage).toBe('Karibu tena!')
  })
})
