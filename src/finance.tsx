import { useEffect, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CourierReceipts } from './courier-receipts'

type Day = { kind: 'store' | 'courier'; entity_id: string; entity_label: string; local_day: string;
  period_end: string; expected_day: string; paid: boolean; total_cents: number; delivery_count: number; paid_at: string | null }
type Detail = { delivery_id: string; amount_cents: number; completed_at: string }
const money = (value: number) => new Intl.NumberFormat('pt-BR',{ style: 'currency', currency: 'BRL' }).format(value / 100)
const dayLabel = (day: string) => day.split('-').reverse().join('/')
const localDate = () => new Intl.DateTimeFormat('sv-SE',{ timeZone: 'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date())

function Block({ db, row, admin, refresh }: { db: SupabaseClient; row: Day; admin: boolean; refresh: () => void }) {
  const [open,setOpen] = useState(false)
  const [items,setItems] = useState<Detail[]>()
  const [confirm,setConfirm] = useState(false)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const eligible = row.expected_day <= localDate()
  async function expand() {
    if (open) { setOpen(false); setConfirm(false); return }
    setOpen(true)
    if (items) return
    const { data,error } = await db.rpc('ea_period_finance_details',{
      p_kind: row.kind,p_entity: row.entity_id,p_day: row.local_day,p_paid:row.paid,p_admin:admin,
    })
    if (error) setMessage('Não foi possível carregar as corridas.')
    else setItems(data as Detail[])
  }
  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!confirm || busy) return
    const proof = String(new FormData(event.currentTarget).get('proof') ?? '').trim()
    if (!proof) { setMessage('Informe a referência do comprovante.'); return }
    setBusy(true)
    try {
      const { error } = await db.rpc('ea_settle_finance_period',{
        p_kind:row.kind,p_entity:row.entity_id,p_day:row.local_day,p_total_cents:row.total_cents,
        p_count:row.delivery_count,p_reference:proof,
      })
      if (error) { setMessage('Não foi possível registrar a baixa. Atualize e confira o bloco.'); return }
      refresh()
    } catch { setMessage('Não foi possível confirmar a baixa. Atualize antes de tentar de novo.') }
    finally { setBusy(false) }
  }
  return <article className="border-t border-green-100 py-3">
    <button className="secondary flex w-full justify-between gap-3 text-left" type="button" aria-expanded={open} onClick={() => void expand()}>
      <span>{dayLabel(row.local_day)} a {dayLabel(row.period_end)} · {row.entity_label}<br />{row.kind === 'store' ? 'Loja' : 'Motoboy'} · {row.delivery_count} {row.delivery_count === 1 ? 'corrida' : 'corridas'}</span>
      <strong>{money(row.total_cents)}</strong>
    </button>
    {open && <div className="px-2 pt-2">
      {!row.paid && <p>{row.kind === 'store' ? 'Vencimento' : 'Previsão do repasse'}: {dayLabel(row.expected_day)}</p>}
      {row.paid && row.paid_at && <p>Baixa registrada em {new Date(row.paid_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}.</p>}
      {items && <ul>{items.map(item => <li key={item.delivery_id}>
        {new Date(item.completed_at).toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'})} · Corrida {item.delivery_id.slice(0,8)} · {money(item.amount_cents)}
      </li>)}</ul>}
      {row.paid && row.kind === 'courier' && <CourierReceipts db={db} courier={row.entity_id} day={row.local_day} admin={admin} />}
      {admin && !row.paid && eligible && !confirm && <button type="button" onClick={() => setConfirm(true)}>Registrar baixa</button>}
      {admin && !row.paid && !eligible && <p>Baixa disponível a partir do vencimento deste período.</p>}
      {confirm && <form onSubmit={pay}>
        <label>Referência do Pix ou comprovante<input name="proof" required maxLength={200} disabled={busy} /></label>
        <p>Confirme somente após verificar que o valor foi acertado por fora.</p>
        <div className="actions"><button disabled={busy}>Confirmar como pago</button>
          <button type="button" disabled={busy} className="secondary" onClick={() => setConfirm(false)}>Cancelar</button></div>
      </form>}
      {message && <p role="status">{message}</p>}
    </div>}
  </article>
}

const weekdays = ['Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado','Domingo']
type Rule = { kind: 'store' | 'courier'; start_weekday: number; pay_weekday: number; starts_on: string | null; scheduled: boolean }

function FinanceRules({ db }: { db: SupabaseClient }) {
  const [rules,setRules] = useState<Rule[]>([])
  const [draft,setDraft] = useState<Rule>()
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [version,setVersion] = useState(0)
  useEffect(() => {
    let active = true
    void db.rpc('ea_finance_week_rules').then(({ data,error }) => {
      if (!active) return
      if (error) setMessage('Não foi possível carregar as regras semanais.')
      else setRules(data as Rule[])
    })
    return () => { active = false }
  },[db,version])
  async function save(form: HTMLFormElement | null) {
    if (!draft || busy || !form?.reportValidity()) return
    setBusy(true)
    try {
      const { data,error } = await db.rpc('ea_save_finance_week_rule',{
        p_kind:draft.kind,p_start:draft.start_weekday,p_pay:draft.pay_weekday,
        p_reason:String(new FormData(form).get('reason') ?? '').trim(),
      })
      if (error) throw error
      setDraft(undefined)
      setMessage('Alteração salva. Vigência a partir de ' + dayLabel(data as string) + '.')
      setVersion(value => value+1)
    } catch { setMessage('Não foi possível confirmar o salvamento. Atualize e confira.') }
    finally { setBusy(false) }
  }
  return <details className="mt-5">
    <summary className="cursor-pointer font-semibold">Configurar fechamentos semanais</summary>
    {(['store','courier'] as const).map(profile => {
      const current = rules.find(rule => rule.kind === profile && !rule.scheduled)
      const queued = rules.find(rule => rule.kind === profile && rule.scheduled)
      if (!current) return null
      return <div key={profile} className="mt-3 border-t border-green-100 pt-2">
        <strong>{profile === 'store' ? 'Loja' : 'Motoboy'}</strong>
        <p>{weekdays[current.start_weekday-1]} a {weekdays[(current.start_weekday+5)%7]} · Acerto na {weekdays[current.pay_weekday-1]}</p>
        {queued && queued.starts_on && <p>Programado para {dayLabel(queued.starts_on)}: início na {weekdays[queued.start_weekday-1]}, acerto na {weekdays[queued.pay_weekday-1]}.</p>}
        {!draft && <button type="button" className="secondary" onClick={() => { setDraft(queued ?? current); setMessage('') }}>Alterar</button>}
        {draft?.kind === profile && <form onSubmit={event => event.preventDefault()}>
          <label>Início da semana<select disabled={busy} value={draft.start_weekday} onChange={event => setDraft({ ...draft,start_weekday:Number(event.target.value) })}>
            {weekdays.map((label,i) => <option value={i+1} key={label}>{label}</option>)}</select></label>
          <label>Dia do acerto<select disabled={busy} value={draft.pay_weekday} onChange={event => setDraft({ ...draft,pay_weekday:Number(event.target.value) })}>
            {weekdays.map((label,i) => <option value={i+1} key={label}>{label}</option>)}</select></label>
          <label>Motivo da alteração<input name="reason" maxLength={300} required disabled={busy} /></label>
          <div className="actions">
            <button type="button" disabled={busy} onClick={event => void save(event.currentTarget.form)}>Salvar alterações</button>
            <button type="button" disabled={busy} className="secondary" onClick={() => setDraft(undefined)}>Cancelar</button>
          </div>
        </form>}
      </div>
    })}
    {message && <p role="status">{message}</p>}
  </details>
}

export function Finance({ db, admin = false }: { db: SupabaseClient; admin?: boolean }) {
  const [month,setMonth] = useState(localDate().slice(0,7))
  const [paid,setPaid] = useState(false)
  const [rows,setRows] = useState<Day[]>()
  const [kind,setKind] = useState('all')
  const [version,setVersion] = useState(0)
  const [failed,setFailed] = useState(false)
  useEffect(() => {
    let active = true
    if (!/^\d{4}-\d\d$/.test(month)) return
    const [year, part] = month.split('-').map(Number)
    const last = new Date(Date.UTC(year,part,0)).toISOString().slice(0,10)
    setRows(undefined)
    setFailed(false)
    void db.rpc('ea_period_finance',{p_from:month+'-01',p_to:last,p_paid:paid,p_admin:admin}).then(({ data,error }) => {
      if (active) { setFailed(Boolean(error)); if (!error) setRows(data as Day[]) }
    })
    return () => { active = false }
  },[db,month,paid,admin,version])
  const visible = rows?.filter(row => kind === 'all' || row.kind === kind)
  return <section className="card">
    <h2>{admin ? 'Financeiro · ADM' : 'Meus pagamentos'}</h2>
    <div className="actions">
      <button type="button" className={paid ? 'secondary' : undefined} aria-pressed={!paid} onClick={() => setPaid(false)}>Pendentes</button>
      <button type="button" className={!paid ? 'secondary' : undefined} aria-pressed={paid} onClick={() => setPaid(true)}>Pagos</button>
    </div>
    <label className="mt-3">Mês de início do período<input type="month" value={month} onChange={event => { if (event.target.value) setMonth(event.target.value) }} /></label>
    {admin && <label>Perfil<select value={kind} onChange={event => setKind(event.target.value)}><option value="all">Todos</option><option value="store">Lojas</option><option value="courier">Motoboys</option></select></label>}
    {failed && <p role="alert">Não foi possível consultar o financeiro.</p>}
    {!rows && !failed && <p role="status">Carregando…</p>}
    {visible?.length === 0 && <p>Nenhum bloco neste período.</p>}
    {admin && <FinanceRules db={db} />}
    {visible?.map(row => <Block key={row.kind + row.entity_id + row.local_day + row.paid} row={row} db={db} admin={admin}
      refresh={() => setVersion(value => value + 1)} />)}
  </section>
}
