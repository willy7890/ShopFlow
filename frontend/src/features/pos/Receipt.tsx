import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer, RotateCcw, Share2, X } from 'lucide-react'
import { api } from '@/api'
import type { PaperSize, ReceiptData, Sale } from '@/api/types'
import { useT } from '@/i18n'
import { Chip, Modal, Seg, useNotify } from '@/components/ui'
import { useAuth } from '@/store/auth'
import { downloadBlob, receiptFilename, buildReceipt, receiptLineTotal, settingsFromBusiness, SHOPFLOW_TAGLINE } from '@/lib/receipt'
import { generateReceiptPdf } from '@/lib/receiptPdf'
import { tzs } from '@/lib/utils'

const methodLabel = (t: ReturnType<typeof useT>['t'], m: string) =>
  m === 'mobile_money' ? t('x_mm') : t('x_' + m)

function printPaper(paper: PaperSize) {
  if (typeof window === 'undefined' || typeof window.print !== 'function') return
  let style = document.getElementById('receipt-page-style') as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = 'receipt-page-style'
    document.head.appendChild(style)
  }
  style.textContent = paper === 'A4'
    ? '@page { size: A4; margin: 12mm; }'
    : '@page { size: 80mm auto; margin: 0; }'
  window.print()
}

export function Receipt({ sale, receipt: receiptProp, onClose, closeLabel, reprint }: {
  sale?: Sale; receipt?: ReceiptData; onClose: () => void; closeLabel: string; reprint?: boolean
}) {
  const { t } = useT()
  const notify = useNotify()
  const me = useAuth((s) => s.me)
  const settingsQuery = useQuery({ queryKey: ['receipt-settings'], queryFn: api.business.receiptSettings })
  const settings = settingsQuery.data ?? settingsFromBusiness(me?.business)
  const [paper, setPaper] = useState<PaperSize>(settings.paperSize)
  const [backendReceipt, setBackendReceipt] = useState<ReceiptData | null>(null)
  const [busy, setBusy] = useState('')
  useEffect(() => { setPaper(settingsQuery.data?.paperSize ?? settingsFromBusiness(me?.business).paperSize) }, [settingsQuery.dataUpdatedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  const saleId = receiptProp?.saleId ?? sale?.id
  const receiptNo = receiptProp?.receiptNumber ?? sale?.no
  useEffect(() => {
    if (receiptProp || !sale?.id || sale.sync === 'pending') return
    let alive = true
    api.sales.receipt(sale.id).then((r) => { if (alive) setBackendReceipt(r) }).catch((error: Error) => { if (alive) notify(error.message || 'Receipt could not be loaded.') })
    return () => { alive = false }
  }, [receiptProp, sale?.id, sale?.sync, notify]) // eslint-disable-line react-hooks/exhaustive-deps

  const data: ReceiptData = receiptProp ?? backendReceipt ?? buildReceipt(
    sale ?? { no: '', date: '', type: 'pos', customer: '', total: 0, paid: 0, due: 0, initialPaid: 0, methods: [], items: [], payments: [] },
    settings, me?.user.name,
  )
  // Business block: a backend snapshot already honours the display flags saved at generation time.
  const business = receiptProp?.business ?? backendReceipt?.business ?? settings
  const isReprint = reprint ?? data.reprintCount > 0
  const a4 = paper === 'A4'

  const downloadPdf = () => {
    const blob = generateReceiptPdf(data, paper)
    downloadBlob(blob, receiptFilename(data))
  }

  const doPrint = async (isReprintPrint: boolean) => {
    if (saleId && !data.sync) {
      setBusy('print')
      try {
        if (isReprintPrint) await api.sales.reprint(saleId)
        else await api.sales.recordPrint(saleId)
      } catch (error) {
        notify((error as Error).message || t('a_err'))
      }
      setBusy('')
    }
    printPaper(paper)
  }

  const shareWhatsApp = async () => {
    const blob = generateReceiptPdf(data, paper)
    const file = new File([blob], receiptFilename(data), { type: 'application/pdf' })
    const text = `${t('rc_title')} ${data.receiptNumber} · ${tzs(data.total)}`
    try {
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
      if (nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: 'ShopFlow', text })
        return
      }
    } catch {
      return // user dismissed the OS share sheet — nothing was sent
    }
    // No OS share mechanism here: deliver the PDF locally instead of claiming a send.
    downloadBlob(blob, receiptFilename(data))
    notify(t('rc_pdf_saved'))
  }

  const totalsRows: [string, string, boolean?][] = [
    [t('x_sub'), tzs(data.subtotal)],
    ...(data.discount > 0 ? [[t('x_disc'), `−${tzs(data.discount)}`] as [string, string]] : []),
    ...(data.tax > 0 ? [[t('tax'), tzs(data.tax)] as [string, string]] : []),
    [t('x_tot'), tzs(data.total), true],
    [t('x_paid'), tzs(data.paid)],
    ...(data.due > 0 ? [[t('x_due'), tzs(data.due)] as [string, string]] : []),
    ...(data.change > 0 ? [[t('rc_change'), tzs(data.change)] as [string, string]] : []),
  ]

  return (
    <Modal open wide onClose={onClose} title={receiptProp ? t('rc_title') : t('x_done')}>
      <div className="flex flex-wrap items-center gap-2 mb-3 print:hidden">
        <span className="text-sm font-semibold">{t('rc_paper')}</span>
        <Seg value={paper} onChange={setPaper} options={[['80mm', t('rc_thermal')], ['A4', t('rc_a4')]]} />
        {isReprint && <Chip kind="p">{t('rc_reprint')}</Chip>}
        {data.sync === 'pending' && <Chip kind="p">{t('o_pend')}</Chip>}
      </div>

      <div className="overflow-x-auto bg-bd/30 rounded-lg p-3 print:bg-white print:p-0">
        <div
          id="receipt-print-area"
          data-paper={paper}
          className={`mx-auto bg-white text-black shadow-sm print:shadow-none ${a4 ? 'w-full max-w-[640px] p-8 text-sm' : 'w-[302px] p-4 text-[11px]'}`}
          style={{ fontFamily: a4 ? undefined : 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
        >
          {/* ShopFlow branding — always first */}
          <div className="text-center">
            <img src="/shopflow-logo.png" alt="ShopFlow" className={(a4 ? 'h-14 w-14' : 'h-10 w-10') + ' mx-auto object-cover'} />
            <p className={`font-extrabold tracking-wide text-[#0f8a98] ${a4 ? 'text-2xl mt-2' : 'text-lg mt-1'}`}>SHOPFLOW</p>
            <p className={a4 ? 'text-sm text-neutral-500' : 'text-[10px] text-neutral-500'}>{SHOPFLOW_TAGLINE}</p>
          </div>

          {/* Business information */}
          <div className="text-center mt-3">
            {business.logoUrl && <img src={business.logoUrl} alt={business.businessName} className={a4 ? 'max-h-20 mx-auto mb-2 object-contain' : 'max-h-14 mx-auto mb-1 object-contain'} />}
            {business.businessName && <p className={`font-bold ${a4 ? 'text-xl' : 'text-sm'}`}>{business.businessName}</p>}
            {business.showAddress && business.address && <p className="text-neutral-600">{business.address}</p>}
            {business.showPhone && business.phone && <p className="text-neutral-600">{business.phone}</p>}
            {business.showEmail && business.email && <p className="text-neutral-600">{business.email}</p>}
            {business.showTinVat && business.tinVat && <p className="text-neutral-600">{t('rc_tin')}: {business.tinVat}</p>}
          </div>

          <hr className="border-dashed border-neutral-300 my-3" />

          {/* Transaction information */}
          <div className="space-y-0.5">
            <div className="flex justify-between"><span className="text-neutral-500">{t('rc_no')}</span><b>{data.receiptNumber || receiptNo}</b></div>
            <div className="flex justify-between"><span className="text-neutral-500">{t('i_date')}</span><span>{data.date}{data.time ? ` · ${data.time}` : ''}</span></div>
            {data.cashier && <div className="flex justify-between"><span className="text-neutral-500">{t('rc_cashier')}</span><span>{data.cashier}</span></div>}
            <div className="flex justify-between"><span className="text-neutral-500">{t('x_cust')}</span><span>{data.customer || t('walk')}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">{t('x_pay')}</span><span>{data.paymentMethods.map((m) => methodLabel(t, m)).join(', ') || '—'}</span></div>
            <div className="flex justify-between"><span className="text-neutral-500">{t('rc_status')}</span><b className="uppercase">{data.status}</b></div>
          </div>

          <hr className="border-dashed border-neutral-300 my-3" />

          {/* Items */}
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-neutral-500">
                <th className="text-left font-semibold pb-1">{t('rc_item')}</th>
                <th className="text-right font-semibold pb-1 px-1">{t('i_qty')}</th>
                <th className="text-right font-semibold pb-1 px-1">{t('rc_unit')}</th>
                <th className="text-right font-semibold pb-1">{t('x_tot')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((l, i) => (
                <tr key={i} className="align-top">
                  <td className="py-0.5 pr-1">{l.name}{l.discount > 0 && <span className="block text-neutral-500">−{tzs(Math.min(l.discount, l.price * l.qty))}</span>}</td>
                  <td className="py-0.5 px-1 text-right">{l.qty}</td>
                  <td className="py-0.5 px-1 text-right whitespace-nowrap">{tzs(l.price)}</td>
                  <td className="py-0.5 text-right whitespace-nowrap font-semibold">{tzs(receiptLineTotal(l))}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <hr className="border-dashed border-neutral-300 my-3" />

          {/* Totals from the saved transaction */}
          <div className="space-y-0.5">
            {totalsRows.map(([label, value, strong]) => (
              <div key={label} className={`flex justify-between ${strong ? 'font-bold text-[1.05em]' : ''}`}><span>{label}</span><span>{value}</span></div>
            ))}
            {data.payments.filter((p) => p.amount > 0).length > 1 && data.payments.filter((p) => p.amount > 0).map((p, i) => (
              <div key={i} className="flex justify-between text-neutral-600"><span>{methodLabel(t, p.method)}</span><span>{tzs(p.amount)}</span></div>
            ))}
          </div>

          <hr className="border-dashed border-neutral-300 my-3" />
          <p className={`text-center font-semibold ${a4 ? 'text-base' : ''}`}>{business.footerMessage || t('rc_thanks')}</p>
          <div className="text-center mt-2 text-neutral-400">
            <p>Powered by ShopFlow</p>
            <p>{SHOPFLOW_TAGLINE}</p>
          </div>
          {isReprint && <p className="text-center font-bold mt-2 tracking-widest text-neutral-500">— {t('rc_reprint').toUpperCase()} —</p>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mt-4 print:hidden">
        <button className="btn flex-1 min-w-[130px]" disabled={busy === 'print'} onClick={() => void doPrint(!!reprint)}>
          <Printer size={16} />{reprint ? t('rc_reprint') : t('x_print')}
        </button>
        <button className="btn btn-ghost flex-1 min-w-[130px]" onClick={downloadPdf}><Download size={16} />{t('rc_pdf')}</button>
        <button className="btn btn-ghost flex-1 min-w-[160px]" onClick={() => void shareWhatsApp()}><Share2 size={16} />{t('rc_share_wa')}</button>
        <button className="btn btn-ghost" onClick={onClose}><X size={16} />{closeLabel}</button>
        {receiptNo && saleId && !reprint && data.reprintCount > 0 && <span className="text-xs text-mu self-center"><RotateCcw size={12} /> {t('rc_printed')}: {data.printCount}</span>}
      </div>
    </Modal>
  )
}
