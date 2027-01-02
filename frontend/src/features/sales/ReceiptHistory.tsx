import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Eye, Printer } from 'lucide-react'
import { api } from '@/api'
import type { Method, ReceiptData } from '@/api/types'
import { useT } from '@/i18n'
import { Chip, QueryState, Table, useNotify } from '@/components/ui'
import { Receipt } from '@/features/pos/Receipt'
import { useAuth } from '@/store/auth'
import { useSync } from '@/offline/sync'
import { buildReceipt, downloadBlob, receiptFilename, settingsFromBusiness } from '@/lib/receipt'
import { generateReceiptPdf } from '@/lib/receiptPdf'
import { tzs } from '@/lib/utils'

const METHODS: Method[] = ['cash', 'mm', 'bank', 'credit']

export default function ReceiptHistory() {
  const { t } = useT()
  const notify = useNotify()
  const me = useAuth((s) => s.me)
  const queue = useSync((s) => s.items)
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [method, setMethod] = useState('')
  const [open, setOpen] = useState<ReceiptData | null>(null)
  const [reprintOpen, setReprintOpen] = useState<ReceiptData | null>(null)

  const filters = { search: search.trim() || undefined, dateFrom: from || undefined, dateTo: to || undefined, paymentMethod: method || undefined }
  const q = useQuery({ queryKey: ['receipts', filters], queryFn: () => api.sales.receipts(filters) })

  // Offline-queued sales have local receipts too, until they sync.
  const settings = settingsFromBusiness(me?.business)
  const local: ReceiptData[] = queue.filter((i) => i.state !== 'synced').map((i) => {
    const total = i.payload.items.reduce((a, l) => a + l.price * l.qty - Math.min(l.discount || 0, l.price * l.qty), 0)
    return buildReceipt({
      no: i.ref ?? i.clientId.slice(0, 6), date: i.at.slice(0, 10), type: i.payload.type, customer: i.payload.customer,
      total, paid: total, due: 0, initialPaid: total, methods: ['cash'], items: i.payload.items, payments: [], sync: i.state,
    }, settings, me?.user.name)
  }).filter((r) =>
    (!filters.search || r.receiptNumber.toLowerCase().includes(filters.search.toLowerCase()) || r.customer.toLowerCase().includes(filters.search.toLowerCase())) &&
    (!filters.dateFrom || r.date >= filters.dateFrom) && (!filters.dateTo || r.date <= filters.dateTo) &&
    (!filters.paymentMethod || r.paymentMethods.includes(filters.paymentMethod)))
  const rows = [...local, ...(q.data ?? [])]

  const view = async (r: ReceiptData) => {
    if (r.saleId && !r.sync) {
      try { setOpen(await api.sales.receipt(r.saleId)); return } catch (e) { notify((e as Error).message) }
    }
    setOpen(r)
  }
  const reprint = async (r: ReceiptData) => {
    if (!r.saleId || r.sync) { setReprintOpen(r); return }
    try { setReprintOpen(await api.sales.receipt(r.saleId)) } catch (e) { notify((e as Error).message) }
  }
  const pdf = (r: ReceiptData) => downloadBlob(generateReceiptPdf(r, r.business.paperSize), receiptFilename(r))

  return (
    <>
      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <input className="inp !max-w-[260px]" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('rc_search')} aria-label={t('rc_search')} />
        <label className="flex items-center gap-1.5 text-sm">{t('n_from')}<input type="date" className="inp !w-auto !min-h-[38px]" value={from} onChange={(e) => setFrom(e.target.value)} aria-label={t('n_from')} /></label>
        <label className="flex items-center gap-1.5 text-sm">{t('n_to')}<input type="date" className="inp !w-auto !min-h-[38px]" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('n_to')} /></label>
        <select className="inp !w-auto !min-h-[38px]" value={method} onChange={(e) => setMethod(e.target.value)} aria-label={t('x_pay')}>
          <option value="">{t('rc_all_methods')}</option>
          {METHODS.map((m) => <option key={m} value={m}>{t('x_' + m)}</option>)}
        </select>
      </div>
      <QueryState loading={q.isLoading} error={q.error} />
      {q.data && <Table empty={rows.length ? undefined : t('rc_none')} head={[t('rc_no'), t('i_date'), t('x_cust'), t('x_pay'), t('x_tot'), t('rc_status'), '']}>
        {rows.map((r) => (
          <tr key={r.receiptNumber}>
            <td className="td"><b>{r.receiptNumber}</b>{r.reprintCount > 0 && <span className="text-mu"> · {t('rc_reprint')} ×{r.reprintCount}</span>}</td>
            <td className="td">{r.date}{r.time ? ` ${r.time}` : ''}</td>
            <td className="td">{r.customer || t('walk')}</td>
            <td className="td">{r.paymentMethods.map((m) => t(m === 'mobile_money' ? 'x_mm' : 'x_' + m)).join(', ')}</td>
            <td className="td">{tzs(r.total)}</td>
            <td className="td"><Chip kind={r.due <= 0 ? 'ok' : r.paid > 0 ? 'p' : 'e'}>{r.status}</Chip> {r.sync && r.sync !== 'synced' && <Chip kind="p">{t('o_' + (r.sync === 'pending' ? 'pend' : r.sync))}</Chip>}</td>
            <td className="td whitespace-nowrap">
              <button className="lnk" onClick={() => void view(r)}><Eye size={15} /> {t('rc_view')}</button>
              <button className="lnk" onClick={() => void reprint(r)}><Printer size={15} /> {t('rc_reprint')}</button>
              <button className="lnk" onClick={() => pdf(r)} aria-label={t('rc_pdf')}><Download size={15} /> PDF</button>
            </td>
          </tr>
        ))}
      </Table>}
      {open && <Receipt receipt={open} closeLabel={t('n_close')} onClose={() => setOpen(null)} />}
      {reprintOpen && <Receipt receipt={reprintOpen} reprint closeLabel={t('n_close')} onClose={() => setReprintOpen(null)} />}
    </>
  )
}
