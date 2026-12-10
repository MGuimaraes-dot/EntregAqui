import { useEffect, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

interface City {
  id: string
  ibge_code: string
  name: string
  state_code: string
  enabled: boolean
}

const states = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const columns = 'id,ibge_code,name,state_code,enabled'

export function Cities({ db }: { db: SupabaseClient }) {
  const [cities, setCities] = useState<City[]>()
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const [draft, setDraft] = useState<{ id: string; enabled: boolean }>()

  useEffect(() => {
    let active = true
    void db.from('ea_cities').select(columns).order('name').then(({ data, error }) => {
      if (!active) return
      if (error) setMessage('Não foi possível carregar as cidades. Recarregue para tentar novamente.')
      else setCities(data)
    })
    return () => { active = false }
  }, [db])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    setPending(true)
    setMessage('')
    try {
      const { data, error } = await db.from('ea_cities').insert({
        name: String(fields.get('name')).trim(),
        ibge_code: String(fields.get('ibge')).trim(),
        state_code: String(fields.get('state')),
      }).select(columns).single()
      if (error) {
        setMessage(error.code === '23505' ? 'Já existe uma cidade com esse código IBGE.' : 'Não foi possível cadastrar a cidade.')
        return
      }
      setCities(previous => [...(previous ?? []), data].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')))
      form.reset()
      setMessage('Cidade cadastrada.')
    } catch { setMessage('Não foi possível cadastrar a cidade.') }
    finally { setPending(false) }
  }

  async function saveStatus(city: City, enabled: boolean) {
    setPending(true)
    setMessage('')
    try {
      const { data, error } = await db.from('ea_cities').update({ enabled })
        .eq('id', city.id).eq('enabled', city.enabled).select(columns).single()
      if (error) throw error
      setCities(previous => previous?.map(item => item.id === city.id ? data : item))
      setDraft(undefined)
      setMessage('Situação da cidade atualizada.')
    } catch { setMessage('Não foi possível atualizar a cidade. Recarregue para conferir a situação atual.') }
    finally { setPending(false) }
  }

  return <section className="card">
    <h2>Cidades · Administração</h2>
    {cities && <form onSubmit={create}>
      <div className="fields">
        <label>Cidade<input name="name" required maxLength={120} /></label>
        <label>UF<select name="state" required defaultValue=""><option value="" disabled>Selecione</option>{states.map(state => <option key={state}>{state}</option>)}</select></label>
        <label>Código IBGE<input name="ibge" inputMode="numeric" pattern="[0-9]{7}" required /></label>
      </div>
      <button disabled={pending}>Cadastrar cidade</button>
    </form>}
    {!cities && !message && <p role="status">Carregando cidades…</p>}
    {cities?.length === 0 && <p>Nenhuma cidade cadastrada.</p>}
    <ul className="city-list">{cities?.map(city => <li key={city.id}>
      <span><strong>{city.name} · {city.state_code}</strong><br />{city.enabled ? 'Habilitada' : 'Desabilitada'} · {city.ibge_code}</span>
      {draft?.id === city.id ? <div className="grid gap-2">
        <label>Situação
          <select disabled={pending} value={String(draft.enabled)} onChange={event => setDraft({ id: city.id, enabled: event.target.value === 'true' })}>
            <option value="true">Habilitada</option>
            <option value="false">Desabilitada</option>
          </select>
        </label>
        <button type="button" disabled={pending || draft.enabled === city.enabled} onClick={() => void saveStatus(city, draft.enabled)}>Salvar alterações</button>
        <button className="secondary" type="button" disabled={pending} onClick={() => setDraft(undefined)}>Cancelar</button>
      </div> : <button className="secondary" type="button" disabled={pending} onClick={() => setDraft({ id: city.id, enabled: city.enabled })}>Alterar situação</button>}
    </li>)}</ul>
    {message && <p role="status">{message}</p>}
  </section>
}
