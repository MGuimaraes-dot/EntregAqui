import { useEffect, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

type Store = { id: string; trade_name: string; city: string; state_code: string; enabled: boolean }
type Order = { id: string; status: string; created_at: string; total_cents: number; trade_name: string; dropoff_address: string | null }
type Quote = { quote_id: string; total_cents: number; expires_at: string; distance_meters: number }
type Work = { stores: Store[]; orders: Order[] }
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const states: Record<string,string> = {
  scheduled: 'Agendada', searching: 'Aguardando motoboy', assigned: 'Motoboy a caminho da coleta',
  at_pickup: 'Motoboy na coleta', collected: 'Em transporte', at_dropoff: 'No destino',
  delivered: 'Entregue', cancelled: 'Cancelada', returning: 'Em devolução', returned: 'Devolvida',
}

export function StoreOrders({ db }: { db: SupabaseClient }) {
  const [work, setWork] = useState<Work>()
  const [storeId, setStoreId] = useState('')
  const [quote, setQuote] = useState<Quote>()
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  async function refresh() {
    const { data, error } = await db.rpc('ea_my_store_orders')
    if (error) throw error
    setWork(data as Work)
  }

  useEffect(() => {
    let active = true
    void db.rpc('ea_my_store_orders').then(({ data,error }) => {
      if (active && !error) setWork(data as Work)
    })
    return () => { active = false }
  }, [db])

  async function estimate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = new FormData(event.currentTarget)
    setQuote(undefined)
    setMessage('')
    setPending(true)
    try {
      const { data,error } = await db.functions.invoke('ea-store-quote', {
        body: { store_id: form.get('store_id'), pickup: form.get('pickup'), dropoff: form.get('dropoff') },
      })
      if (error) {
        const context = error.context
        const detail = context instanceof Response ? await context.json().catch(() => null) : null
        setMessage(typeof detail?.error === 'string' ? detail.error : 'A cotação está indisponível. Tente novamente.')
        return
      }
      setQuote(data as Quote)
    } catch { setMessage('A cotação está indisponível. Tente novamente.') }
    finally { setPending(false) }
  }

  async function book() {
    if (!quote || pending) return
    if (Date.parse(quote.expires_at) <= Date.now()) {
      setQuote(undefined)
      setMessage('A cotação venceu. Calcule novamente.')
      return
    }
    setPending(true)
    setMessage('')
    try {
      const { error } = await db.rpc('ea_book_delivery', { p_quote: quote.quote_id })
      if (error) {
        setMessage(error.message.includes('crédito') ? 'Crédito indisponível ou insuficiente. Consulte o ADM.' : 'Não foi possível confirmar o pedido. Atualize a lista antes de tentar novamente.')
        return
      }
      setQuote(undefined)
      setMessage('Pedido registrado. Confira o andamento abaixo.')
      await refresh().catch(() => setMessage('Pedido registrado. Toque em Atualizar pedidos para conferir.'))
    } catch { setMessage('Não foi possível verificar a confirmação. Atualize a lista antes de tentar novamente.') }
    finally { setPending(false) }
  }

  const enabled = work?.stores.filter(store => store.enabled) ?? []
  const selected = enabled.find(store => store.id === storeId) ?? enabled[0]
  if (!work?.stores.length) return null

  return <section className="card">
    <h2>Pedidos da loja</h2>
    {selected ? <form onSubmit={estimate} onChange={() => { setQuote(undefined); setMessage('') }}>
      <label>Loja<select name="store_id" disabled={pending} value={selected.id} onChange={event => setStoreId(event.target.value)}>
        {enabled.map(store => <option value={store.id} key={store.id}>{store.trade_name} · {store.city}/{store.state_code}</option>)}
      </select></label>
      <label>Endereço de coleta<input name="pickup" placeholder="Rua, número e bairro" required minLength={6} maxLength={200} disabled={pending} /></label>
      <label>Endereço de entrega<input name="dropoff" placeholder="Rua, número e bairro" required minLength={6} maxLength={200} disabled={pending} /></label>
      <button disabled={pending}>{pending && !quote ? 'Aguarde…' : 'Calcular frete'}</button>
    </form> : <p>Nenhuma cidade vinculada está habilitada para novos pedidos.</p>}
    {quote && <div className="actions">
      <p><strong>{money.format(quote.total_cents / 100)}</strong> · {(quote.distance_meters / 1000).toLocaleString('pt-BR')} km</p>
      <button type="button" disabled={pending} onClick={() => void book()}>Confirmar e reservar crédito</button>
    </div>}
    {message && <p role="status">{message}</p>}
    <h3 className="mt-5 font-semibold">Pedidos recentes</h3>
    <button type="button" className="secondary" disabled={pending} onClick={() => void refresh().catch(() => setMessage('Não foi possível atualizar os pedidos.'))}>Atualizar pedidos</button>
    {work.orders.length === 0 && <p>Nenhum pedido registrado.</p>}
    <ul className="city-list">{work.orders.map(order => <li key={order.id}>
      <span><strong>{order.dropoff_address ?? order.trade_name}</strong><br />{states[order.status] ?? order.status} · {new Date(order.created_at).toLocaleString('pt-BR')}</span>
      <span>{money.format(order.total_cents / 100)}</span>
    </li>)}</ul>
  </section>
}
