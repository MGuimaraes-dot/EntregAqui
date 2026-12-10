import { useCallback, useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

type Offer = { id: string; expires_at: string; city: string; distance_meters: number; earnings_cents: number }
type Delivery = { id: string; status: string; city: string; earnings_cents: number }
type Work = { registration_status: string | null; offers: Offer[]; active: Delivery[] }

const statusNames: Record<string, string> = {
  assigned: 'A caminho da coleta', at_pickup: 'Na coleta', collected: 'A caminho da entrega',
  at_dropoff: 'No destino', returning: 'Em devolução',
}
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function LocationSharing({ db, delivery }: { db: SupabaseClient; delivery: string }) {
  const [sharing, setSharing] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!sharing) return
    if (!window.isSecureContext || !navigator.geolocation) {
      setMessage('Abra o site por HTTPS em um aparelho com localização.')
      setSharing(false)
      return
    }
    let active = true
    let sending = false
    let lastSent = 0
    let lastCapture = 0
    const watch = navigator.geolocation.watchPosition(async ({ coords, timestamp }) => {
      if (!active || sending || timestamp <= lastCapture || (lastCapture > 0 && performance.now() - lastSent < 5000)) return
      sending = true
      try {
        const { error } = await db.rpc('ea_record_delivery_location', {
          p_delivery: delivery, p_latitude: coords.latitude, p_longitude: coords.longitude,
          p_accuracy: coords.accuracy, p_captured_at: new Date(timestamp).toISOString(),
        })
        if (!active) return
        if (error) {
          setMessage(error.code === '42501'
            ? 'A corrida deixou de aceitar esta localização. Atualize o painel.'
            : 'Falha ao enviar localização. Confira o sinal e a conexão.')
          if (error.code === '42501') setSharing(false)
          return
        }
        lastCapture = timestamp
        lastSent = performance.now()
        setMessage('Última posição enviada às ' + new Date(timestamp).toLocaleTimeString('pt-BR'))
      } catch {
        if (active) setMessage('Falha ao enviar localização. Confira a conexão.')
      } finally {
        sending = false
      }
    }, error => {
      if (!active) return
      if (error.code === 1) {
        setMessage('Permita a localização nas configurações do navegador.')
        setSharing(false)
      } else {
        setMessage('GPS indisponível no momento. Confira o sinal do aparelho.')
      }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 })
    return () => { active = false; navigator.geolocation.clearWatch(watch) }
  }, [db, delivery, sharing])

  return <div>
    <p>Mantenha esta página aberta durante o compartilhamento.</p>
    <button type="button" className="secondary" onClick={() => {
      setMessage(sharing ? 'Compartilhamento pausado.' : 'Aguardando localização do aparelho…')
      setSharing(!sharing)
    }}>{sharing ? 'Parar compartilhamento' : 'Compartilhar localização'}</button>
    {message && <p role="status">{message}</p>}
  </div>
}

export function Courier({ db }: { db: SupabaseClient }) {
  const [work, setWork] = useState<Work>()
  const [unavailable, setUnavailable] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    try {
      const { data, error } = await db.rpc('ea_courier_work')
      setUnavailable(Boolean(error))
      if (!error) setWork(data as Work)
    } catch {
      setUnavailable(true)
    }
  }, [db])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, 5000)
    return () => window.clearInterval(timer)
  }, [refresh])

  async function act(action: 'accept' | 'decline' | 'arrival', id: string) {
    setPending(true)
    setMessage('')
    try {
      const result = action === 'arrival'
        ? await db.rpc('ea_mark_arrival', { p_delivery: id })
        : await db.rpc(action === 'accept' ? 'ea_accept_offer' : 'ea_decline_offer', { p_offer: id })
      if (result.error || result.data === false) setMessage('A ação não foi concluída. Atualizei a lista para você tentar novamente.')
    } catch {
      setMessage('Não foi possível concluir. Confira a conexão.')
    } finally {
      await refresh()
      setPending(false)
    }
  }

  if (!work?.registration_status && !unavailable) return null
  return <section className="card">
    <h2>Painel do motoboy</h2>
    {unavailable && <p role="alert">Não foi possível atualizar as corridas.</p>}
    {work?.registration_status && work.registration_status !== 'approved' && <p>Seu cadastro ainda não está liberado para receber ofertas.</p>}
    {work?.registration_status === 'approved' && work.offers.length === 0 && work.active.length === 0 && <p>Você está sem ofertas ou corridas ativas.</p>}
    {work?.offers.map(offer => <article className="mb-4" key={offer.id}>
      <h3>Oferta em {offer.city}</h3>
      <p>{(offer.distance_meters / 1000).toLocaleString('pt-BR')} km · {money.format(offer.earnings_cents / 100)}</p>
      <p>Até {new Date(offer.expires_at).toLocaleTimeString('pt-BR')}</p>
      <div className="actions">
        <button type="button" disabled={pending} onClick={() => void act('accept', offer.id)}>Aceitar</button>
        <button type="button" className="secondary" disabled={pending} onClick={() => void act('decline', offer.id)}>Recusar</button>
      </div>
    </article>)}
    {work?.active.map(delivery => <article className="mb-4" key={delivery.id}>
      <h3>{delivery.city} · {statusNames[delivery.status] ?? delivery.status}</h3>
      <p>Ganho previsto {money.format(delivery.earnings_cents / 100)}</p>
      {(delivery.status === 'assigned' || delivery.status === 'collected') &&
        <button type="button" disabled={pending} onClick={() => void act('arrival', delivery.id)}>Registrar chegada</button>}
      <LocationSharing db={db} delivery={delivery.id} />
    </article>)}
    {message && <p role="status">{message}</p>}
  </section>
}
