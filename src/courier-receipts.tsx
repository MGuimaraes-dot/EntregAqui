import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

type Receipt = {
  receipt_id: string; period_start: string; period_end: string; total_cents: number;
  delivery_count: number; reference: string; paid_at: string; acknowledged_at: string | null; confirmation_text: string
}
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const date = (value: string) => value.split('-').reverse().join('/')
const time = (value: string) => new Date(value).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})

export function CourierReceipts({ db,courier,day,admin }: { db: SupabaseClient; courier: string; day: string; admin: boolean }) {
  const [receipts,setReceipts] = useState<Receipt[]>()
  const [confirm,setConfirm] = useState<string>()
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  useEffect(() => {
    let active = true
    void db.rpc('ea_courier_receipts',{p_courier:courier,p_from:day,p_to:day,p_admin:admin}).then(({ data,error }) => {
      if (!active) return
      if (error) setMessage('Não foi possível carregar os comprovantes.')
      else setReceipts(data as Receipt[])
    })
    return () => { active = false }
  },[db,courier,day,admin])
  async function acknowledge(id: string) {
    if (admin || busy || confirm !== id) return
    setBusy(true)
    setMessage('')
    try {
      const { data,error } = await db.rpc('ea_acknowledge_courier_receipt',{p_receipt:id})
      if (error || typeof data !== 'string') throw new Error()
      setReceipts(previous => previous?.map(item => item.receipt_id === id ? { ...item,acknowledged_at:data } : item))
      setConfirm(undefined)
    } catch { setMessage('Não foi possível confirmar. Reabra o comprovante antes de tentar novamente.') }
    finally { setBusy(false) }
  }
  return <div className="mt-3">
    {!receipts && !message && <p role="status">Carregando comprovante…</p>}
    {receipts?.length === 0 && <p>Este pagamento não tem comprovante registrado no app.</p>}
    {receipts?.map(receipt => <section className="mt-2 rounded-lg border border-green-100 p-3" key={receipt.receipt_id}>
      <h4 className="font-semibold">Comprovante de repasse</h4>
      <p>{date(receipt.period_start)} a {date(receipt.period_end)} · {money.format(receipt.total_cents / 100)} · {receipt.delivery_count} corridas</p>
      <p>Baixa em {time(receipt.paid_at)} · Referência: {receipt.reference}</p>
      <p>{receipt.acknowledged_at ? 'Recebimento confirmado em ' + time(receipt.acknowledged_at) : 'Aguardando confirmação do motoboy'}</p>
      {receipt.acknowledged_at && <p>{receipt.confirmation_text}</p>}
      {!admin && !receipt.acknowledged_at && confirm !== receipt.receipt_id &&
        <button type="button" disabled={busy} onClick={() => setConfirm(receipt.receipt_id)}>Recebi o repasse</button>}
      {confirm === receipt.receipt_id && <div className="mt-2">
        <p>{receipt.confirmation_text}</p>
        <div className="actions">
          <button type="button" disabled={busy} onClick={() => void acknowledge(receipt.receipt_id)}>Confirmar recebimento</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setConfirm(undefined)}>Cancelar</button>
        </div>
      </div>}
    </section>)}
    {message && <p role="status">{message}</p>}
  </div>
}
