import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '@/api'
import { useAuth } from '@/store/auth'
import { useUi } from '@/store/ui'
import { useT } from '@/i18n'
import { Field, PageHeader, Panel, Seg, useNotify } from '@/components/ui'
import { PasswordField } from '@/features/auth/AuthFrame'
import type { ReceiptSettings } from '@/api/types'
import { settingsFromBusiness, DEFAULT_FOOTER } from '@/lib/receipt'
import { shrinkImage } from '@/lib/utils'

function ReceiptSettingsPanel() {
  const { t } = useT(); const notify = useNotify(); const qc = useQueryClient()
  const { me, setMe } = useAuth(); const b = me!.business!
  const canEdit = ['owner', 'manager', 'storemgr'].includes(me!.user.role)
  const q = useQuery({ queryKey: ['receipt-settings'], queryFn: api.business.receiptSettings })
  const [form, setForm] = useState<ReceiptSettings>(() => settingsFromBusiness(b))
  useEffect(() => { if (q.data) setForm(q.data) }, [q.data])
  const set = (patch: Partial<ReceiptSettings>) => setForm((f) => ({ ...f, ...patch }))
  const save = useMutation({
    mutationFn: (s: ReceiptSettings) => api.business.saveReceiptSettings(s),
    onSuccess: (s) => {
      qc.invalidateQueries({ queryKey: ['receipt-settings'] })
      if (me) setMe({ ...me, business: me.business ? { ...me.business, name: s.businessName, address: s.address, phone: s.phone, email: s.email, tinVat: s.tinVat, logoUrl: s.logoUrl, receiptPaperSize: s.paperSize, receiptFooter: s.footerMessage, showAddress: s.showAddress, showPhone: s.showPhone, showEmail: s.showEmail, showTinVat: s.showTinVat } : me.business })
      notify(t('rc_saved'))
    },
    onError: (e: Error) => notify(e.message),
  })
  const shows: [keyof ReceiptSettings, string][] = [
    ['showAddress', t('rc_show_addr')], ['showPhone', t('rc_show_phone')], ['showEmail', t('rc_show_email')], ['showTinVat', t('rc_show_tin')],
  ]
  return (
    <Panel title={t('rc_settings')}>
      <Field label={t('bName')} value={form.businessName} disabled={!canEdit} onChange={(e) => set({ businessName: e.target.value })} />
      <Field label={t('addr')} value={form.address ?? ''} disabled={!canEdit} onChange={(e) => set({ address: e.target.value })} />
      <div className="grid sm:grid-cols-2 gap-x-3">
        <Field label={t('phone')} value={form.phone ?? ''} disabled={!canEdit} onChange={(e) => set({ phone: e.target.value })} />
        <Field label={t('emailOpt')} type="email" value={form.email ?? ''} disabled={!canEdit} onChange={(e) => set({ email: e.target.value })} />
      </div>
      <Field label={t('rc_tin')} value={form.tinVat ?? ''} disabled={!canEdit} onChange={(e) => set({ tinVat: e.target.value })} />
      <div className="mb-4">
        <span className="block text-sm font-semibold mb-1">{t('rc_logo')}</span>
        {form.logoUrl
          ? <div className="flex items-center gap-3"><img src={form.logoUrl} alt={form.businessName} className="max-h-16 object-contain border border-bd rounded-lg p-1" />
              {canEdit && <button className="btn btn-ghost" onClick={() => set({ logoUrl: undefined })}>{t('rc_remove_logo')}</button>}</div>
          : <p className="text-sm text-mu mb-2">{t('rc_logo_hint')}</p>}
        {canEdit && <input type="file" accept="image/*" className="inp mt-2" aria-label={t('rc_logo')}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void shrinkImage(f).then((url) => { if (url) set({ logoUrl: url }) }) }} />}
      </div>
      <div className="mb-4">
        <span className="block text-sm font-semibold mb-2">{t('rc_default_paper')}</span>
        <Seg value={form.paperSize} onChange={(paperSize) => canEdit && set({ paperSize })} options={[['80mm', t('rc_thermal')], ['A4', t('rc_a4')]]} />
      </div>
      <Field label={t('rc_footer')} value={form.footerMessage} disabled={!canEdit} placeholder={DEFAULT_FOOTER} onChange={(e) => set({ footerMessage: e.target.value })} />
      <div className="mb-4">
        <span className="block text-sm font-semibold mb-2">{t('rc_show')}</span>
        <div className="flex flex-wrap gap-4">
          {shows.map(([key, label]) => (
            <label key={key} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={!!form[key]} disabled={!canEdit} onChange={(e) => set({ [key]: e.target.checked } as Partial<ReceiptSettings>)} />{label}
            </label>
          ))}
        </div>
      </div>
      {canEdit
        ? <button className="btn" disabled={save.isPending || !form.businessName.trim()} onClick={() => save.mutate(form)}>{save.isPending ? t('wait') : t('p_save')}</button>
        : <p className="text-sm text-mu">{t('forbid')}</p>}
    </Panel>
  )
}

export default function Settings() {
  const { t } = useT(); const ui = useUi(); const { me, setMe, expire } = useAuth(); const notify = useNotify(); const b = me!.business!
  const [name, setName] = useState(b.name); const [pw, setPw] = useState({ a: '', b: '', c: '' }); const [pe, setPe] = useState<Record<string, string>>({})
  const save = useMutation({ mutationFn: (d: Parameters<typeof api.business.update>[0]) => api.business.update(d), onSuccess: (m) => { setMe(m); notify(t('p_saved')) } })
  const changePw = () => {
    const e: Record<string, string> = {}; if (!pw.a) e.a = t('req'); if (pw.b.length < 8) e.b = t('minpass'); if (pw.b !== pw.c) e.c = t('ns_mis'); setPe(e)
    if (!Object.keys(e).length) { notify(t('ns_ok')); setPw({ a: '', b: '', c: '' }) }   // TODO: POST /auth/change-password
  }
  return (
    <div className="max-w-[680px]">
      <PageHeader title={t('nav').settings} />
      <Panel title={t('prof')}><Field label={t('bName')} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn mb-3" disabled={save.isPending || !name.trim()} onClick={() => save.mutate({ name })}>{t('p_save')}</button>
        <div className="border border-bd rounded-xl bg-sf divide-y divide-bd text-sm">{[[t('cur'), b.currency], [t('tz'), b.timezone], [t('role'), t('r_' + me!.user.role)]].map(([k, v]) => <div key={k} className="flex justify-between p-3"><span className="text-mu">{k}</span><b>{v}</b></div>)}</div></Panel>
      <Panel title={t('mode')}><Seg value={b.mode} onChange={(mode) => save.mutate({ mode })} options={[['pos', t('mp')], ['quick', t('mq')]]} /><p className="text-sm text-mu mt-2">{t('mnote')}</p></Panel>
      <ReceiptSettingsPanel />
      <Panel title={t('lang')}><Seg value={ui.lang} onChange={ui.setLang} options={[['sw', 'Kiswahili'], ['en', 'English']]} /></Panel>
      <Panel title={t('theme')}><Seg value={ui.theme} onChange={ui.setTheme} options={[['light', t('light')], ['dark', t('dark')], ['system', t('auto')]]} /></Panel>
      <Panel title={t('ns_sec')}><PasswordField label={t('ns_pw0')} value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} error={pe.a} /><PasswordField label={t('ns_pw1')} value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} error={pe.b} /><PasswordField label={t('ns_pw2')} value={pw.c} onChange={(e) => setPw({ ...pw, c: e.target.value })} error={pe.c} />
        <div className="flex gap-2"><button className="btn" onClick={changePw}>{t('ns_chg')}</button><button className="btn btn-ghost" onClick={expire}>{t('ns_exp')}</button></div></Panel>
      <Panel title={t('ns_links')}><div className="flex flex-wrap gap-2">{[['/sync', t('o_title')], ['/employees', t('nav').employees], ['/stores', t('nav').stores], ['/subscription', t('nav').subscription]].map(([to, l]) => <Link key={to} className="btn btn-ghost" to={to}>{l}</Link>)}</div></Panel>
      <p className="text-sm text-mu border border-dashed border-bd rounded-lg p-2">{t('ns_del')}</p>
    </div>
  )
}
