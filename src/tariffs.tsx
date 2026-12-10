import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

type City = { id: string; name: string; state_code: string }
const fields = [
  ['included_meters', 'Distância incluída (km)', 1000, 3],
  ['courier_base_cents', 'Valor base do motoboy (R$)', 100, 2],
  ['platform_cents', 'Taxa base do EntregAqui (R$)', 100, 2],
  ['courier_per_km_cents', 'Valor total por km excedente (R$)', 100, 2],
  ['rain_cents', 'Adicional de chuva (R$)', 100, 2],
  ['peak_cents', 'Adicional de pico (R$)', 100, 2],
  ['quote_valid_seconds', 'Validade do orçamento (segundos)', 1, 0],
] as const
type Field = typeof fields[number][0]
type Tariff = Record<Field, number>
type Current = { tariff: (Tariff & { split_distance_overage: boolean }) | null; surcharges: { rain_enabled: boolean; peak_enabled: boolean } | null }
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function readNumber(raw: FormDataEntryValue | null, multiplier: number, decimals: number) {
  if (typeof raw !== 'string') throw new Error()
  const value = raw.trim().replace(',', '.')
  const pattern = decimals ? new RegExp('^\\d+(?:\\.\\d{1,' + decimals + '})?$') : /^\d+$/
  if (!pattern.test(value)) throw new Error()
  const result = Math.round(Number(value) * multiplier)
  if (!Number.isSafeInteger(result)) throw new Error()
  return result
}

function CityTariff({ db, city }: { db: SupabaseClient; city: string }) {
  const [current, setCurrent] = useState<Current>()
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [base, setBase] = useState({ courier: '', app: '' })

  async function load() {
    const { data, error } = await db.rpc('ea_city_tariff', { p_city: city })
    if (error) throw error
    return data as Current
  }
  useEffect(() => {
    let active = true
    void load().then(data => { if (active) setCurrent(data) }).catch(() => {
      if (active) setMessage('Não foi possível carregar a tarifa desta cidade.')
    })
    return () => { active = false }
  }, [db, city])

  function alter() {
    setMessage('')
    setBase({
      courier: current?.tariff ? String(current.tariff.courier_base_cents / 100) : '',
      app: current?.tariff ? String(current.tariff.platform_cents / 100) : '',
    })
    setEditing(true)
  }

  async function save(form: HTMLFormElement | null) {
    if (!editing || saving || !form?.reportValidity()) return
    const data = new FormData(form)
    const reason = String(data.get('reason') ?? '').trim()
    let tariff: Tariff
    try {
      tariff = Object.fromEntries(fields.map(([key,, multiplier,decimals]) =>
        [key,readNumber(data.get(key),multiplier,decimals)])) as Tariff
      if (!reason || tariff.quote_valid_seconds <= 0) throw new Error()
    } catch {
      setMessage('Confira os números, informe uma validade maior que zero e descreva o motivo.')
      return
    }
    setSaving(true)
    setMessage('')
    const surcharges = { rain_enabled: data.has('rain_enabled'), peak_enabled: data.has('peak_enabled') }
    try {
      const { error } = await db.rpc('ea_save_city_tariff', {
        p_city: city, p_reason: reason, p_included_meters: tariff.included_meters,
        p_courier_base: tariff.courier_base_cents, p_platform: tariff.platform_cents,
        p_overage: tariff.courier_per_km_cents, p_rain: tariff.rain_cents, p_peak: tariff.peak_cents,
        p_quote_valid_seconds: tariff.quote_valid_seconds,
        p_rain_enabled: surcharges.rain_enabled, p_peak_enabled: surcharges.peak_enabled,
      })
      if (error) throw error
      setCurrent({ tariff: { ...tariff, split_distance_overage: true }, surcharges })
      setEditing(false)
      setMessage('Tarifa publicada para novos orçamentos.')
    } catch {
      setMessage('Não foi possível confirmar o salvamento. Confira a tarifa publicada antes de repetir a operação.')
    } finally { setSaving(false) }
  }

  const tariff = current?.tariff
  let baseTotal: number | undefined
  try { baseTotal = readNumber(base.courier,100,2) + readNumber(base.app,100,2) } catch { /* Campos ainda em edição. */ }
  return <>
    {current && !editing && <>
      {tariff ? <>
        <p>Até {(tariff.included_meters / 1000).toLocaleString('pt-BR')} km · Loja paga {money.format((tariff.courier_base_cents + tariff.platform_cents) / 100)}</p>
        <p>Motoboy {money.format(tariff.courier_base_cents / 100)} · EntregAqui {money.format(tariff.platform_cents / 100)}</p>
        <p>Excedente {money.format(tariff.courier_per_km_cents / 100)}/km · {tariff.split_distance_overage ? '50% para cada' : 'integral ao motoboy'}</p>
        <p>Chuva {current.surcharges?.rain_enabled ? 'ativa' : 'inativa'} · Pico {current.surcharges?.peak_enabled ? 'ativo' : 'inativo'}</p>
      </> : <p>Esta cidade ainda não tem tarifa própria publicada.</p>}
      <button type="button" onClick={alter}>Alterar</button>
    </>}
    {editing && <form onSubmit={event => event.preventDefault()} onChange={event => {
      const input: EventTarget = event.target
      if (!(input instanceof HTMLInputElement)) return
      if (input.name === 'courier_base_cents') setBase(previous => ({ ...previous, courier: input.value }))
      if (input.name === 'platform_cents') setBase(previous => ({ ...previous, app: input.value }))
    }}>
      <fieldset disabled={saving} className="grid gap-3">
        {fields.map(([key,label,multiplier]) => <label key={key}>{label}
          <input name={key} inputMode="decimal" required defaultValue={tariff ? String(tariff[key] / multiplier) : ''} />
        </label>)}
        {baseTotal !== undefined && <p>Preço base para a loja: {money.format(baseTotal / 100)}</p>}
        <p>O excedente é dividido entre o motoboy e o EntregAqui. Chuva e pico vão integralmente ao motoboy.</p>
        <label className="flex flex-row items-center"><input className="w-auto" type="checkbox" name="rain_enabled" defaultChecked={current?.surcharges?.rain_enabled} /> Ativar adicional de chuva</label>
        <label className="flex flex-row items-center"><input className="w-auto" type="checkbox" name="peak_enabled" defaultChecked={current?.surcharges?.peak_enabled} /> Ativar adicional de pico</label>
        <label>Motivo do ajuste<input name="reason" required maxLength={250} /></label>
      </fieldset>
      <div className="actions">
        <button type="button" disabled={saving} onClick={event => void save(event.currentTarget.form)}>{saving ? 'Salvando…' : 'Salvar alterações'}</button>
        <button className="secondary" type="button" disabled={saving} onClick={() => { setEditing(false); setMessage('') }}>Cancelar</button>
      </div>
    </form>}
    {!current && !message && <p role="status">Carregando tarifa…</p>}
    {message && <p role="status">{message}</p>}
  </>
}

export function Tariffs({ db }: { db: SupabaseClient }) {
  const [cities, setCities] = useState<City[]>()
  const [city, setCity] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void db.from('ea_cities').select('id,name,state_code').order('name').then(({ data, error }) => {
      if (!active) return
      if (error) setFailed(true)
      else setCities(data)
    })
    return () => { active = false }
  }, [db])

  return <section className="card">
    <h2>Tarifas por cidade</h2>
    {failed && <p role="alert">Não foi possível carregar as cidades.</p>}
    {!cities && !failed && <p role="status">Carregando cidades…</p>}
    {cities?.length === 0 && <p>Cadastre uma cidade no painel acima e recarregue a página.</p>}
    {cities && cities.length > 0 && <label>Cidade
      <select value={city} onChange={event => setCity(event.target.value)}>
        <option value="">Selecione a cidade</option>
        {cities.map(item => <option key={item.id} value={item.id}>{item.name} · {item.state_code}</option>)}
      </select>
    </label>}
    {city && <CityTariff key={city} db={db} city={city} />}
  </section>
}
