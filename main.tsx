import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { Cities } from './cities'
import { Finance } from './finance'
import { StoreOrders } from './store-orders'
import { Registrations, RegistrationReview } from './registrations'
import { Tariffs } from './tariffs'
import { Courier } from './courier'
import './style.css'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const client = url && key ? createClient(url, key, { auth: { flowType: 'pkce' } }) : null
const redirect = window.location.origin + window.location.pathname
const recoveryUrl = redirect + '?recovery=1'

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="card"><h2>{title}</h2>{children}</section>
}

function AccountForm({ db }: { db: SupabaseClient }) {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login')
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const email = String(fields.get('email')).trim()
    const password = String(fields.get('password') ?? '')
    setPending(true)
    setMessage('')
    try {
      if (mode === 'reset') {
        const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: recoveryUrl })
        if (error) throw error
        setMessage('Se o e-mail estiver cadastrado, você receberá as instruções de recuperação.')
      } else if (mode === 'signup') {
        const { data, error } = await db.auth.signUp({ email, password, options: { emailRedirectTo: redirect } })
        if (error) throw error
        if (!data.session) setMessage('Confira seu e-mail para confirmar o cadastro.')
      } else {
        const { error } = await db.auth.signInWithPassword({ email, password })
        if (error) throw error
      }
    } catch {
      setMessage(mode === 'login' ? 'Confira o e-mail, a senha e a confirmação da conta.' : 'Não foi possível concluir. Tente novamente em instantes.')
    } finally {
      setPending(false)
    }
  }

  return <Card title={{ login: 'Entrar', signup: 'Criar conta', reset: 'Recuperar senha' }[mode]}>
    <form onSubmit={submit}>
      <label>E-mail<input type="email" name="email" autoComplete="email" required /></label>
      {mode !== 'reset' && <label>Senha<input type="password" name="password" minLength={mode === 'signup' ? 12 : undefined} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required /></label>}
      <button disabled={pending}>{mode === 'reset' ? 'Enviar instruções' : 'Continuar'}</button>
    </form>
    {message && <p role="status">{message}</p>}
    <div className="actions">
      {(['login', 'signup', 'reset'] as const).filter(item => item !== mode).map(item =>
        <button key={item} type="button" className="secondary" disabled={pending} onClick={() => { setMode(item); setMessage('') }}>
          {{ login: 'Entrar', signup: 'Criar conta', reset: 'Esqueci a senha' }[item]}
        </button>)}
    </div>
  </Card>
}

function PasswordReset({ db, onDone }: { db: SupabaseClient; onDone: () => void }) {
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    setPending(true)
    try {
      const { error } = await db.auth.updateUser({ password })
      if (error) throw error
      onDone()
    } catch {
      setMessage('Não foi possível atualizar a senha. Confira o link e tente novamente.')
    } finally {
      setPending(false)
    }
  }
  return <Card title="Escolher nova senha"><form onSubmit={submit}>
    <label>Nova senha<input name="password" type="password" autoComplete="new-password" minLength={12} required /></label>
    <button disabled={pending}>Salvar senha</button>
  </form>{message && <p role="alert">{message}</p>}</Card>
}

function Profile({ db }: { db: SupabaseClient }) {
  const [name, setName] = useState('')
  const [exists, setExists] = useState(false)
  const [ready, setReady] = useState(false)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => {
    let active = true
    void db.from('ea_profiles').select('display_name').maybeSingle().then(({ data, error }) => {
      if (!active) return
      if (error) { setMessage('Não foi possível carregar o perfil. Recarregue para tentar novamente.'); return }
      setExists(Boolean(data))
      setName(data?.display_name ?? '')
      setReady(true)
    })
    return () => { active = false }
  }, [db])
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    const display_name = name.trim()
    try {
      if (!display_name) { setMessage('Preencha seu nome de exibição.'); return }
      const result = exists
        ? await db.from('ea_profiles').update({ display_name }).select('display_name').single()
        : await db.from('ea_profiles').insert({ display_name }).select('display_name').single()
      if (result.error) throw result.error
      setExists(true)
      setName(result.data.display_name)
      setMessage('Perfil salvo.')
    } catch { setMessage('Não foi possível salvar o perfil. Tente novamente.') }
    finally { setPending(false) }
  }
  return <Card title="Meu perfil">
    {!ready && !message && <p role="status">Carregando perfil…</p>}
    {ready && <form onSubmit={save}>
      <label>Nome de exibição<input value={name} onChange={event => setName(event.target.value)} autoComplete="name" required maxLength={120} /></label>
      <button disabled={pending}>Salvar perfil</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </Card>
}

function Security({ db, session, showAdmin }: { db: SupabaseClient; session: Session; showAdmin: boolean }) {
  const [factor, setFactor] = useState<{ id: string; secret?: string }>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [authorized, setAuthorized] = useState(false)
  useEffect(() => {
    let active = true
    void db.rpc('ea_has_admin_permission', { requested_permission: 'cities.manage' }).then(({ data, error }) => {
      if (active) setAuthorized(!error && data === true)
    })
    return () => { active = false }
  }, [db, session.access_token])

  async function start() {
    setPending(true)
    setMessage('')
    try {
      const { data, error } = await db.auth.mfa.listFactors()
      if (error) throw error
      const existing = data.totp[0]
      if (existing) { setFactor({ id: existing.id }); return }
      const result = await db.auth.mfa.enroll({ factorType: 'totp' })
      if (result.error) throw result.error
      setFactor({ id: result.data.id, secret: result.data.totp.secret })
    } catch { setMessage('Não foi possível iniciar a verificação. Tente novamente.') }
    finally { setPending(false) }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!factor) return
    setPending(true)
    const code = String(new FormData(event.currentTarget).get('code'))
    try {
      const { error } = await db.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
      if (error) throw error
      setFactor(undefined)
      setMessage('Verificação concluída.')
    } catch { setMessage('Código inválido ou expirado. Confira o aplicativo autenticador.') }
    finally { setPending(false) }
  }

  return <>
    <Card title="Segurança">
      {authorized ? <p>Verificação em duas etapas concluída para esta sessão.</p> : !factor &&
        <button type="button" className="secondary" onClick={() => void start()} disabled={pending}>Configurar ou verificar autenticador</button>}
      {factor && <form onSubmit={verify}>
        {factor.secret && <p>Adicione esta chave ao seu aplicativo autenticador <code className="secret">{factor.secret}</code></p>}
        <label>Código de seis dígitos<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required /></label>
        <button disabled={pending}>Verificar código</button>
      </form>}
      {message && <p role="status">{message}</p>}
    </Card>
    {authorized && showAdmin && <><Cities db={db} /><Tariffs db={db} /><RegistrationReview db={db} /><Finance db={db} admin /></>}
  </>
}

type AccountPage = 'profile' | 'orders' | 'courier' | 'finance' | 'admin'
const accountPages: { id: AccountPage; label: string }[] = [
  { id: 'profile', label: 'Conta' },
  { id: 'orders', label: 'Pedidos' },
  { id: 'courier', label: 'Corridas' },
  { id: 'finance', label: 'Pagamentos' },
  { id: 'admin', label: 'Administração' },
]

function AccountWorkspace({ db,session }: { db: SupabaseClient; session: Session }) {
  const [page,setPage] = useState<AccountPage>('profile')
  const [access,setAccess] = useState({ orders:false,courier:false,admin:false })
  useEffect(() => {
    let active = true
    void Promise.allSettled([
      db.rpc('ea_my_store_orders'),
      db.rpc('ea_courier_work'),
      db.rpc('ea_has_admin_permission',{ requested_permission:'cities.manage' }),
    ]).then(([orders,courier,admin]) => {
      if (!active) return
      setAccess({
        orders: orders.status === 'fulfilled' && Boolean(orders.value.data?.stores?.length),
        courier: courier.status === 'fulfilled' && Boolean(courier.value.data?.registration_status),
        admin: admin.status === 'fulfilled' && admin.value.data === true,
      })
    })
    return () => { active = false }
  },[db,session.access_token])
  const showPage = (id: AccountPage) => id === 'orders' ? access.orders
    : id === 'courier' ? access.courier : id === 'admin' ? access.admin
    : id === 'finance' ? access.orders || access.courier : true
  const current = showPage(page) ? page : 'profile'
  return <>
    <nav className="actions mb-4" aria-label="Áreas da conta">
      {accountPages.filter(item => showPage(item.id)).map(item =>
        <button key={item.id} type="button" className={current === item.id ? undefined : 'secondary'}
          aria-pressed={current === item.id} onClick={() => setPage(item.id)}>{item.label}</button>)}
    </nav>
    {current === 'profile' && <div className="grid gap-4"><Profile db={db} /><Registrations db={db} /><Security db={db} session={session} showAdmin={false} /></div>}
    {current === 'orders' && <StoreOrders db={db} />}
    <div hidden={current !== 'courier'}>{access.courier && <Courier db={db} />}</div>
    {current === 'finance' && <Finance db={db} />}
    {current === 'admin' && <div className="grid gap-4"><Security db={db} session={session} showAdmin /></div>}
  </>
}

function App({ db }: { db: SupabaseClient }) {
  const [session, setSession] = useState<Session | null>()
  const [recovery, setRecovery] = useState(new URLSearchParams(window.location.search).has('recovery'))
  const [message, setMessage] = useState('')
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event, value) => {
      setSession(value)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
    })
    return () => data.subscription.unsubscribe()
  }, [db])

  return <>
    <header><a href={redirect} className="brand">Entreg<span>Aqui</span></a>
      {session && <button type="button" className="secondary" onClick={async () => {
        const { error } = await db.auth.signOut()
        if (error) setMessage('Não foi possível encerrar a sessão.')
      }}>Sair</button>}
    </header>
    <main>
      <div className="hero"><h1>{session ? 'Minha conta' : 'Entregas urbanas para lojas e particulares'}</h1></div>
      {message && <p role="alert">{message}</p>}
      {session === undefined ? <p role="status">Carregando…</p> : !session ? <AccountForm db={db} /> : recovery ?
        <PasswordReset db={db} onDone={() => { window.history.replaceState(null, '', redirect); setRecovery(false) }} /> :
        <AccountWorkspace key={session.user.id} db={db} session={session} />}
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(client ? <App db={client} /> :
  <main><h1>EntregAqui</h1><p role="alert">A conexão com o serviço de autenticação precisa ser configurada.</p></main>)
