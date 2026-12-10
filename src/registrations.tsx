import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

const roles = { customer: 'Pessoa física', store: 'Loja', courier: 'Motoboy' }
type Kind = keyof typeof roles
type Options = { cities: { id: string; label: string }[]; registrations: { id: string; kind: Kind; status: string; review_note: string | null; needs_documents: boolean }[] }
type Pending = { id: string; kind: Kind; legal_name: string; phone: string; document_number: string; trade_name: string | null; city: string }

const documentLabels = { cnh: 'CNH', crlv: 'CRLV', selfie: 'Selfie', owner_id: 'Documento do responsável pela loja' }
type DocumentKind = keyof typeof documentLabels
type Attachment = { document_kind: DocumentKind; object_path: string }
const requiredDocuments: Record<Kind, DocumentKind[]> = {
  customer: [], store: ['owner_id'], courier: ['cnh', 'crlv', 'selfie'],
}
const documentBucket = 'ea-cadastro-documentos'
const imageTypes = ['image/jpeg', 'image/png', 'image/webp']
const extensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }

export function Registrations({ db }: { db: SupabaseClient }) {
  const uploaded = useRef(new WeakMap<File, string>())
  const [options, setOptions] = useState<Options>()
  const [kind, setKind] = useState<Kind>('customer')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const load = useCallback(async () => {
    const { data, error } = await db.rpc('ea_registration_options')
    if (error) throw error
    setOptions(data as Options)
  }, [db])
  useEffect(() => { void load().catch(() => setMessage('Não foi possível carregar os cadastros.')) }, [load])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const digits = String(data.get('document') ?? '').replace(/[.\s\/-]/g,'')
    setBusy(true)
    setMessage('')
    try {
      const paths: Partial<Record<DocumentKind, string>> = {}
      const docs = requiredDocuments[kind]
      if (docs.length) {
        const files = docs.map(doc => ({ doc, file: data.get(doc) }))
        if (files.some(({ doc,file }) => !(file instanceof File) || file.size <= 0 || file.size > 10 * 1024 * 1024
            || !Object.hasOwn(extensions,file.type) || (doc === 'selfie' && !imageTypes.includes(file.type)))) {
          setMessage('Selecione todos os arquivos obrigatórios, em formato aceito e com até 10 MB por arquivo.')
          return
        }
        const { data: session, error: sessionError } = await db.auth.getSession()
        if (sessionError || !session.session) throw new Error('Sessão indisponível')
        for (const { doc,file } of files) {
          if (!(file instanceof File)) continue
          const existing = uploaded.current.get(file)
          if (existing?.split('/')[1] === doc) { paths[doc] = existing; continue }
          const path = session.session.user.id + '/' + doc + '/' + crypto.randomUUID() + '.' + extensions[file.type]
          const { error } = await db.storage.from(documentBucket).upload(path, file, { contentType: file.type, upsert: false })
          if (error) { setMessage('Falha ao enviar ' + documentLabels[doc] + '. Confira a conexão e tente novamente.'); return }
          uploaded.current.set(file,path)
          paths[doc] = path
        }
      }
      const { error } = await db.rpc('ea_submit_registration_documents', {
        p_kind: kind, p_city: data.get('city'), p_name: data.get('name'),
        p_phone: String(data.get('phone')).replace(/[()\s-]/g,''), p_document: digits || null,
        p_trade_name: data.get('trade_name'), p_paths: paths,
      })
      if (error) { setMessage(error.code === '42501' ? 'Confirme seu e-mail e tente novamente.' : 'Confira o cadastro, em especial documento, telefone e cidade.'); return }
      setMessage(kind === 'customer' ? 'Cadastro concluído. Solicitações de pessoa física serão liberadas com o pagamento online.' : 'Cadastro enviado para análise.')
      await load()
    } catch { setMessage('Não foi possível confirmar. Recarregue e confira o status.') }
    finally { setBusy(false) }
  }
  const existing = options?.registrations.find(item => item.kind === kind)
  return <section className="card">
    <h2>Cadastros</h2>
    {options && <label>Tipo de cadastro<select disabled={busy} value={kind} onChange={e => { setKind(e.target.value as Kind); setMessage('') }}>
      {Object.entries(roles).map(([key,label]) => <option value={key} key={key}>{label}</option>)}
    </select></label>}
    {existing && <p>{({ pending: 'Em análise', approved: 'Aprovado', rejected: 'Devolvido para correção', suspended: 'Suspenso' })[existing.status] ?? existing.status}{existing.review_note && existing.status === 'rejected' ? ' · ' + existing.review_note : ''}</p>}
    {options && options.cities.length === 0 && <p>Nenhuma cidade está habilitada para cadastro.</p>}
    {options && options.cities.length > 0 && (!existing || existing.status === 'rejected' || existing.needs_documents) && <form onSubmit={submit} key={kind}>
      <label>Cidade<select name="city" required defaultValue=""><option value="" disabled>Selecione</option>
        {options.cities.map(city => <option key={city.id} value={city.id}>{city.label}</option>)}</select></label>
      <label>{kind === 'store' ? 'Razão social' : 'Nome completo'}<input name="name" required maxLength={180} /></label>
      {kind === 'store' && <label>Nome fantasia<input name="trade_name" required maxLength={180} /></label>}
      <label>WhatsApp com código do país<input type="tel" name="phone" required placeholder="+5511999999999" /></label>
      <label>{kind === 'store' ? 'CNPJ' : kind === 'customer' ? 'CPF (opcional)' : 'CPF'}<input name="document" inputMode="numeric" required={kind !== 'customer'} /></label>
      {requiredDocuments[kind].map(doc => <label key={doc}>{documentLabels[doc]}
        <input type="file" name={doc} required disabled={busy}
          accept={(doc === 'selfie' ? imageTypes : [...imageTypes,'application/pdf']).join(',')} />
      </label>)}
      {requiredDocuments[kind].length > 0 && <p>Até 10 MB por arquivo. A selfie deve ser uma imagem.</p>}
      <button disabled={busy}>{busy ? 'Enviando…' : 'Enviar cadastro'}</button>
    </form>}
    {message && <p role="status">{message}</p>}
  </section>
}

export function RegistrationReview({ db }: { db: SupabaseClient }) {
  const [items, setItems] = useState<Pending[]>()
  const [selected, setSelected] = useState<Pending>()
  const [attachments, setAttachments] = useState<Attachment[]>()
  const [activeDownload, setActiveDownload] = useState(false)
  const [approve, setApprove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const load = useCallback(async (after: string | null = null) => {
    const { data, error } = await db.rpc('ea_list_pending_registrations', { p_after: after })
    if (error) throw error
    setItems(data as Pending[])
  }, [db])
  useEffect(() => { void load().catch(() => setMessage('Não foi possível carregar os cadastros em análise.')) }, [load])
  useEffect(() => {
    if (!selected) return
    let active = true
    void db.rpc('ea_registration_attachment_list', { p_registration: selected.id }).then(({ data,error }) => {
      if (!active) return
      if (error) setMessage('Não foi possível carregar os anexos.')
      else setAttachments(data as Attachment[])
    })
    return () => { active = false }
  }, [db,selected])

  async function download(attachment: Attachment) {
    setActiveDownload(true)
    try {
      const { data,error } = await db.storage.from(documentBucket).download(attachment.object_path)
      if (error || !data) throw new Error('Anexo indisponível')
      const url = URL.createObjectURL(data)
      const link = document.createElement('a')
      link.href = url
      link.download = attachment.document_kind + '.' + attachment.object_path.split('.').at(-1)
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch { setMessage('Não foi possível baixar o documento.') }
    finally { setActiveDownload(false) }
  }

  const hasRequiredAttachments = Boolean(selected && attachments &&
    requiredDocuments[selected.kind].every(kind => attachments.some(item => item.document_kind === kind)))

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected || busy || (approve && !hasRequiredAttachments)) return
    const data = new FormData(event.currentTarget)
    const amount = String(data.get('credit') ?? '').trim().replace(',', '.')
    const cents = Math.round(Number(amount) * 100)
    const needsCredit = approve && selected.kind === 'store'
    if (needsCredit && (!/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isSafeInteger(cents))) {
      setMessage('Informe um limite de crédito válido.')
      return
    }
    setBusy(true)
    try {
      const { error } = await db.rpc('ea_review_registration', {
        p_registration: selected.id, p_approve: approve, p_reason: data.get('reason'),
        p_limit_cents: needsCredit ? cents : null,
      })
      if (error) throw error
      setSelected(undefined)
      setMessage(approve ? 'Cadastro aprovado.' : 'Cadastro devolvido para correção.')
      await load()
    } catch { setMessage('Não foi possível confirmar. Atualize a lista antes de reenviar.') }
    finally { setBusy(false) }
  }

  return <section className="card">
    <h2>Cadastros em análise</h2>
    {items?.length === 0 && <p>Nenhum cadastro pendente nesta página.</p>}
    <ul className="city-list">{items?.map(item => <li key={item.id}>
      <span><strong>{item.trade_name ?? item.legal_name}</strong><br />{roles[item.kind]} · {item.city}</span>
      <button type="button" className="secondary" disabled={busy} onClick={() => { setAttachments(undefined); setSelected(item); setApprove(false); setMessage('') }}>Analisar</button>
    </li>)}</ul>
    {items && items.length === 50 && <button type="button" className="secondary" disabled={busy} onClick={() => {
      setSelected(undefined); void load(items[49].id).catch(() => setMessage('Não foi possível carregar a página seguinte.'))
    }}>Próxima página</button>}
    {selected && <form key={selected.id} onSubmit={save} className="mt-4">
      <p>{selected.legal_name} · {selected.document_number} · {selected.phone}</p>
      {attachments ? <>
        {attachments.length === 0 && <p>Nenhum documento anexado.</p>}
        <div className="actions">{attachments.map(attachment =>
          <button key={attachment.document_kind} type="button" className="secondary" disabled={busy || activeDownload}
            onClick={() => void download(attachment)}>Baixar {documentLabels[attachment.document_kind]}</button>)}</div>
      </> : <p>Carregando anexos…</p>}
      <label>Decisão<select value={String(approve)} onChange={e => setApprove(e.target.value === 'true')}>
        <option value="false">Solicitar correção</option><option value="true" disabled={!hasRequiredAttachments}>Aprovar</option>
      </select></label>
      {approve && selected.kind === 'store' && <label>Limite de crédito (R$)<input name="credit" inputMode="decimal" required /></label>}
      <label>Motivo<input name="reason" required maxLength={500} /></label>
      <div className="actions">
        <button disabled={busy}>Salvar decisão</button>
        <button type="button" disabled={busy} className="secondary" onClick={() => setSelected(undefined)}>Cancelar</button>
      </div>
    </form>}
    {message && <p role="status">{message}</p>}
  </section>
}
