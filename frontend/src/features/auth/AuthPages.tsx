import { useForm } from 'react-hook-form'
import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '@/api'
import { useAuth } from '@/store/auth'
import { useT, TFn } from '@/i18n'
import { Field } from '@/components/ui'
import { AuthFrame, PasswordField } from './AuthFrame'

const email = (t: TFn) => z.string().min(1, t('req')).email(t('bademail'))
const pass = (t: TFn) => z.string().min(12, t('minpass')).refine((value) => /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value), t('strongpass'))
const err = (e: unknown) => (e as Error)?.message

export function Login() {
  const { t } = useT(); const nav = useNavigate(); const { setSession, expired } = useAuth()
  const [showAdminBootstrap, setShowAdminBootstrap] = useState(false)
  const [bootstrapSecret, setBootstrapSecret] = useState('')
  const [bootstrapPassword, setBootstrapPassword] = useState('')
  const schema = z.object({ email: email(t), password: pass(t) })
  const f = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) })
  const m = useMutation({
    mutationFn: (d: z.infer<typeof schema>) => api.auth.login(d.email, d.password),
    onSuccess: (r) => { setSession(r.token, r.me, r.refreshToken); nav(r.me.user.isSuperAdmin ? '/platform-admin' : r.me.business ? '/' : '/onboarding') },
    onError: (error) => {
      if (error.message.toLowerCase().includes('configured super admin bootstrap is required')) {
        setShowAdminBootstrap(true)
        setBootstrapPassword(f.getValues('password'))
      }
    },
  })
  const bootstrap = useMutation({
    mutationFn: api.auth.bootstrapAdmin,
    onSuccess: (r) => { setSession(r.token, r.me, r.refreshToken); setBootstrapPassword(''); setBootstrapSecret(''); nav('/platform-admin') },
  })
  return (
    <AuthFrame title={t('wb')}>
      <h1 className="text-3xl font-bold text-center mb-1">{t('login')}</h1><p className="text-mu text-center mb-6">{t('loginSub')}</p>
      {expired && <p className="text-sm border border-dashed border-bd rounded-lg p-2 mb-4" role="alert">{t('sess')}</p>}
      <form onSubmit={f.handleSubmit((d) => m.mutate(d))} noValidate>
        <Field label={t('email')} type="email" autoComplete="email" error={f.formState.errors.email?.message} {...f.register('email')} />
        <PasswordField label={t('pass')} autoComplete="current-password" error={f.formState.errors.password?.message} {...f.register('password')} />
        <Link className="lnk text-sm" to="/forgot">{t('forgot')}</Link>
        {m.error && !m.error.message.toLowerCase().includes('configured super admin bootstrap is required') && <p className="text-er text-sm my-2" role="alert">{err(m.error)}</p>}
        <button className="btn w-full mt-2 !rounded-full" disabled={m.isPending}>{m.isPending ? t('wait') : t('login')}</button>
      </form>
      <div className="border-t border-bd mt-5 pt-4">
        <button type="button" className="lnk text-sm" onClick={() => setShowAdminBootstrap((shown) => !shown)}>{t('adminBootstrap')}</button>
        {showAdminBootstrap && <div className="mt-3">
          <p className="text-sm text-mu mb-3">{t('adminBootstrapHint')}</p>
          <Field
            label={t('adminBootstrapPassword')}
            type="password"
            autoComplete="current-password"
            value={bootstrapPassword}
            onChange={(event) => setBootstrapPassword(event.target.value)}
          />
          <Field
            label={t('adminBootstrapSecret')}
            type="password"
            autoComplete="off"
            value={bootstrapSecret}
            onChange={(event) => setBootstrapSecret(event.target.value)}
          />
          {bootstrap.error && <p className="text-er text-sm mb-2" role="alert">{err(bootstrap.error)}</p>}
          <button
            type="button"
            className="btn btn-ghost w-full"
            disabled={bootstrap.isPending || !bootstrapPassword || !bootstrapSecret}
            onClick={async () => {
              bootstrap.mutate({ password: bootstrapPassword, bootstrap_secret: bootstrapSecret })
            }}
          >
            {bootstrap.isPending ? t('wait') : t('adminBootstrapSubmit')}
          </button>
        </div>}
      </div>
      <p className="text-center text-sm text-mu mt-5">{t('noAcc')} <Link className="lnk" to="/register">{t('reg')}</Link></p>
    </AuthFrame>
  )
}

export function Register() {
  const { t } = useT(); const nav = useNavigate(); const [notice, setNotice] = useState('')
  const [accountId, setAccountId] = useState('')
  const schema = z.object({ name: z.string().min(1, t('req')), email: email(t), password: pass(t) })
  const f = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) })
  const m = useMutation({ mutationFn: api.auth.register, onSuccess: (r) => { setNotice(r.message); setAccountId(r.account_id); f.reset({ name: f.getValues('name'), email: r.email, password: '' }) } })
  return (
    <AuthFrame title={t('wl')} reverse>
      <h1 className="text-3xl font-bold text-center mb-1">{t('reg')}</h1><p className="text-mu text-center mb-6">{t('regSub')}</p>
      {notice && <p className="text-ok text-sm mb-3" role="status">{notice}</p>}
      {accountId && <p className="text-sm mb-3"><strong>{t('recoveryAccountId')}</strong> <code>{accountId}</code></p>}
      <form onSubmit={f.handleSubmit((d) => m.mutate(d))} noValidate>
        <Field label={t('name')} error={f.formState.errors.name?.message} {...f.register('name')} />
        <Field label={t('email')} type="email" error={f.formState.errors.email?.message} {...f.register('email')} />
        <PasswordField label={t('pass')} autoComplete="new-password" error={f.formState.errors.password?.message} {...f.register('password')} />
        {m.error && <p className="text-er text-sm my-2" role="alert">{err(m.error)}</p>}
        <button className="btn w-full !rounded-full" disabled={m.isPending}>{m.isPending ? t('wait') : t('create')}</button>
      </form>
      <p className="text-center text-sm text-mu mt-5">{t('haveAcc')} <Link className="lnk" to="/login">{t('login')}</Link></p>
    </AuthFrame>
  )
}

export function Forgot() {
  const { t } = useT()
  const [reference, setReference] = useState('')
  const schema = z.object({
    account_id: z.string().trim().min(1, t('req')),
    identity: z.string().trim().min(3, t('req')),
    reason: z.string().trim().min(10, t('req')),
  })
  const f = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) })
  const m = useMutation({
    mutationFn: api.auth.requestRecovery,
    onSuccess: (result) => { setReference(result.reference); f.reset() },
  })
  const status = useQuery({
    queryKey: ['password-recovery-status', reference],
    queryFn: () => api.auth.recoveryStatus(reference),
    enabled: false,
  })
  return (
    <AuthFrame title={t('wb')}>
      <h1 className="text-2xl font-bold text-center mb-1">{t('fTitle')}</h1><p className="text-mu text-center mb-6">{t('fSub')}</p>
      <p className="text-sm text-mu mb-4">{t('recoveryOffline')}</p>
      <form onSubmit={f.handleSubmit((d) => m.mutate(d))} noValidate>
        <Field label={t('recoveryAccountId')} error={f.formState.errors.account_id?.message} {...f.register('account_id')} />
        <Field label={t('recoveryIdentity')} error={f.formState.errors.identity?.message} {...f.register('identity')} />
        <Field label={t('recoveryReason')} error={f.formState.errors.reason?.message} {...f.register('reason')} />
        {m.isSuccess && <p className="text-ok font-semibold mb-3" role="status">{m.data.message}<br />{t('recoveryReference')}: <code>{m.data.reference}</code></p>}
        {m.error && <p className="text-er text-sm my-2" role="alert">{err(m.error)}</p>}
        <button className="btn w-full !rounded-full" disabled={m.isPending}>{m.isPending ? t('wait') : t('recoverySubmit')}</button>
      </form>
      <div className="border-t border-bd mt-5 pt-4">
        <Field label={t('recoveryReference')} value={reference} onChange={(event) => setReference(event.target.value)} />
        <button type="button" className="btn btn-ghost mt-2" disabled={status.isFetching || reference.trim().length < 16} onClick={() => void status.refetch()}>
          {status.isFetching ? t('wait') : t('recoveryTrack')}
        </button>
        {status.data && <p role="status" className="text-sm text-mu mt-2">{status.data.status}: {status.data.message}</p>}
        {status.error && <p role="alert" className="text-er text-sm mt-2">{err(status.error)}</p>}
      </div>
      <p className="text-center mt-5"><Link className="lnk" to="/login">{t('back')}</Link></p>
    </AuthFrame>
  )
}

export function Reset() {
  const { t } = useT(); const nav = useNavigate(); const [q] = useSearchParams()
  const schema = z.object({ password: pass(t), password2: z.string() }).refine((d) => d.password === d.password2, { path: ['password2'], message: t('ns_mis') })
  const f = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) })
  const m = useMutation({ mutationFn: (d: z.infer<typeof schema>) => api.auth.reset(q.get('token') ?? '', d.password), onSuccess: () => nav('/login') })
  return (
    <AuthFrame title={t('wb')}>
      <h1 className="text-2xl font-bold text-center mb-6">{t('rs_t')}</h1>
      <form onSubmit={f.handleSubmit((d) => m.mutate(d))} noValidate>
        <PasswordField label={t('ns_pw1')} error={f.formState.errors.password?.message} {...f.register('password')} />
        <PasswordField label={t('ns_pw2')} error={f.formState.errors.password2?.message} {...f.register('password2')} />
        {m.error && <p className="text-er text-sm my-2" role="alert">{err(m.error)}</p>}
        <button className="btn w-full !rounded-full" disabled={m.isPending}>{m.isPending ? t('wait') : t('p_save')}</button>
      </form>
    </AuthFrame>
  )
}
