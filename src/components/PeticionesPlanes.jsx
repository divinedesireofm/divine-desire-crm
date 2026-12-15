import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Panel, Button, Input, Select } from './ui'
import FotoIG from './FotoIG'
import SelectorPaises from './SelectorPaises'
import ConNew from './ConNew'
import { Banderas } from './Banderas'
import { estadoDeCuenta, normalizaEstado } from '../lib/cuentasIGSecciones'
import { nombrePais, COMBOS, totalPedido, compararPedido, analizarPublico, aListaPublico } from '../lib/paisesPublico'

const lbl = { color: 'var(--text-muted)' }
const VACIA = { id: null, account_id: '', n_nuevo_sugerente: 0, n_nuevo_marca: 0, n_ganador_sugerente: 0, n_ganador_marca: 0, nota: '' }
const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '')

// Panel «Peticiones de planificación»: lo que el admin / manager de IG pide a la planificadora (qué cuentas necesitan planificación, cuántos
// reels de cada tipo, a qué público va y una nota). La planificadora la ve como pendiente y crea la planificación desde la propia petición.
export default function PeticionesPlanes({ nuevas = new Set(), cuentas, planes, peticiones, publico, fotos = {}, tablasOk, puedeEditar, nombreDe, sinArroba, onCrearPlan, onAbrirPlan, onCambio, onCambioCuentas, onCerrar }) {
  const [form, setForm] = useState(null)
  const [msg, setMsg] = useState('')
  const [guardando, setGuardando] = useState(false)
  const cuenta = (id) => cuentas.find((c) => c.id === id)
  const responsableDe = (id) => { const r = cuenta(id)?.assigned_to; return r ? nombreDe(r) : '' }
  // Solo cuentas operativas (estado ACTIVA y no dadas de baja): son las que se ofrecen para peticiones y para el público
  const dadaDeBaja = (c) => !!c.archivada || normalizaEstado(estadoDeCuenta(c)) !== 'ACTIVA'
  const vivas = cuentas.filter((c) => !dadaDeBaja(c))
  // Cuentas agrupadas por modelo (una columna por modelo, en orden alfabético; sin modelo al final)
  const columnasModelos = (() => {
    const m = new Map()
    vivas.forEach((c) => { const k = c.models?.stage_name || 'Sin modelo'; if (!m.has(k)) m.set(k, []); m.get(k).push(c) })
    m.forEach((l) => l.sort((a, b) => sinArroba(a.username).toLowerCase().localeCompare(sinArroba(b.username).toLowerCase())))
    return [...m.entries()].sort((a, b) => (a[0] === 'Sin modelo') - (b[0] === 'Sin modelo') || a[0].localeCompare(b[0]))
  })()
  const Foto = ({ id, size = 44 }) => <ConNew show={nuevas.has(id)}><FotoIG url={cuenta(id)?.foto_url} url2={fotos[id]} nombre={cuenta(id)?.username || '?'} size={size} /></ConNew>
  const planDe = (pet) => planes.find((p) => p.id === pet.plan_id)
  const pendientes = useMemo(() => peticiones.filter((p) => !p.plan_id), [peticiones])
  const enCurso = useMemo(() => peticiones.filter((p) => p.plan_id), [peticiones])

  function nueva() { setMsg(''); setForm({ ...VACIA, account_id: vivas[0]?.id || '' }) }
  function editar(p) { setMsg(''); setForm({ ...VACIA, ...p, nota: p.nota || '' }) }
  function cambiarCuentaForm(id) { setForm((f) => ({ ...f, account_id: id })) }

  async function guardar() {
    if (!form.account_id) { setMsg('Elige la cuenta.'); return }
    if (!COMBOS.some(([k]) => Number(form[k]) > 0)) { setMsg('Indica al menos un reel (en alguna de las 4 casillas).'); return }
    setGuardando(true); setMsg('')
    const fila = { account_id: form.account_id, nota: form.nota?.trim() || null, updated_at: new Date().toISOString() }   // el público sale siempre del de la cuenta
    COMBOS.forEach(([k]) => { fila[k] = Math.max(0, Math.floor(Number(form[k]) || 0)) })
    const r = form.id ? await supabase.from('ig_plan_peticiones').update(fila).eq('id', form.id) : await supabase.from('ig_plan_peticiones').insert([fila])
    if (r.error) { setGuardando(false); setMsg('No se pudo guardar: ' + r.error.message); return }
    setGuardando(false); setForm(null); onCambio()
  }
  async function borrar(p) {
    if (!confirm(`¿Borrar la petición de @${sinArroba(cuenta(p.account_id)?.username || '')}?${p.plan_id ? ' La planificación ya creada NO se borra.' : ''}`)) return
    const r = await supabase.from('ig_plan_peticiones').delete().eq('id', p.id)
    if (r.error) { setMsg('No se pudo borrar: ' + r.error.message); return }
    onCambio()
  }
  // El público de la cuenta es la columna «Público» de Cuentas de Instagram (instagram_accounts.target_audience): se cambia ahí mismo.
  // Los textos que no son un país de la lista (p. ej. «Español») se conservan.
  async function cambiarPublicoCuenta(c, codigosTxt) {
    const { otros } = analizarPublico(c.target_audience)
    const lista = aListaPublico(codigosTxt ? codigosTxt.split(',') : [], otros)
    const r = await supabase.from('instagram_accounts').update({ target_audience: lista.length ? lista : null }).eq('id', c.id).select('id')
    if (r.error || !r.data?.length) { setMsg('No se pudo guardar el público de @' + sinArroba(c.username) + (r.error ? ': ' + r.error.message : ' (sin permiso para editar la cuenta).')); return }
    setMsg(''); onCambioCuentas ? onCambioCuentas() : onCambio()
  }

  const chips = (pet) => COMBOS.filter(([k]) => Number(pet[k]) > 0).map(([k, , , etq]) => (
    <span key={k} className="px-2 py-0.5 rounded-full text-xs" style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}>{pet[k]} {etq.toLowerCase()}</span>
  ))
  const Tarjeta = ({ pet }) => {
    const c = cuenta(pet.account_id)
    const plan = planDe(pet)
    const cmp = plan ? compararPedido(pet, plan.dias) : null
    return (
      <div className="rounded-lg p-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }} data-peticion={pet.id} data-peticion-estado={pet.plan_id ? 'curso' : 'pendiente'}>
        <div className="flex items-center gap-3 flex-wrap">
          <span data-peticion-foto className="shrink-0"><Foto id={pet.account_id} /></span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <strong className="text-sm">@{sinArroba(c?.username || '—')}</strong>
              {c?.models?.stage_name && <span className="text-xs" style={lbl}>{c.models.stage_name}</span>}
            </div>
            <p className="text-xs" data-peticion-responsable style={lbl}>👤 Responsable: {responsableDe(pet.account_id) ? <strong style={{ color: 'var(--text)' }}>{responsableDe(pet.account_id)}</strong> : 'sin asignar'}</p>
          </div>
          {(publico[pet.account_id] || pet.pais) && <span className="text-sm" title="Público de la cuenta (el de Cuentas de Instagram)" data-peticion-bandera><Banderas valor={publico[pet.account_id] || pet.pais} nombres /></span>}
          <span className="ml-auto text-xs" style={lbl}>{totalPedido(pet)} reels · pedida el {fmt(pet.created_at)}{pet.created_by ? ' por ' + nombreDe(pet.created_by) : ''}</span>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2">{chips(pet)}</div>
        {pet.nota && <p className="text-xs mt-2 whitespace-pre-wrap" style={{ color: 'var(--text)' }} data-peticion-nota>📝 {pet.nota}</p>}
        {cmp && (
          <p className="text-xs mt-2" data-peticion-cumple style={{ color: cmp.ok ? 'var(--success)' : 'var(--warning, #d97706)' }}>
            {cmp.ok ? '✓ La planificación lleva todo lo pedido' : '⚠ A la planificación le faltan: ' + cmp.filas.filter((f) => !f.ok).map((f) => `${f.falta} ${f.etq.toLowerCase()}`).join(', ')}
            {plan?.estado === 'borrador' ? ' · borrador' : ''}
          </p>
        )}
        <div className="flex flex-wrap gap-2 mt-2">
          {!pet.plan_id && <Button onClick={() => onCrearPlan(pet)} data-peticion-crear>Crear planificación</Button>}
          {pet.plan_id && plan && <Button variant="ghost" onClick={() => onAbrirPlan(plan)} data-peticion-abrir>Abrir la planificación</Button>}
          {pet.plan_id && !plan && <span className="text-xs" style={lbl}>La planificación enlazada ya no existe (o no se carga en esta lista).</span>}
          {puedeEditar && <Button variant="ghost" onClick={() => editar(pet)} data-peticion-editar>Editar</Button>}
          {puedeEditar && <Button variant="ghost" onClick={() => borrar(pet)} data-peticion-borrar style={{ color: 'var(--danger)' }}>Borrar</Button>}
        </div>
      </div>
    )
  }

  return (
    <Panel className="p-5 mb-4" data-peticiones-panel>
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div>
          <p className="font-medium">📋 Peticiones de planificación</p>
          <p className="text-xs" style={lbl}>Lo que se necesita planificar: cuenta, cuántos reels de cada tipo, público y una nota. Quien planifica pulsa «Crear planificación» y se rellena sola.</p>
        </div>
        <div className="flex gap-2">
          {puedeEditar && tablasOk && <Button onClick={nueva} data-peticion-nueva>+ Nueva petición</Button>}
          <button type="button" onClick={onCerrar} aria-label="Cerrar peticiones" className="text-sm px-2" style={lbl}>✕</button>
        </div>
      </div>
      {!tablasOk && <p className="text-sm rounded px-3 py-2" style={{ color: 'var(--danger)', border: '1px solid var(--danger)' }} data-peticiones-sin-sql>⚠ Falta ejecutar el SQL 173 en Supabase para usar las peticiones, la nota general y la bandera de público.</p>}
      {msg && <p className="text-sm mb-2" style={{ color: 'var(--danger)' }}>{msg}</p>}

      {form && (
        <div className="rounded-lg p-3 mb-4" style={{ background: 'var(--panel-alt)', border: '1px solid var(--accent)' }} data-peticion-form>
          <p className="text-sm font-medium mb-2">{form.id ? 'Editar petición' : 'Nueva petición'}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <div>
              <label className="text-xs block mb-1" style={lbl}>Cuenta de Instagram</label>
              <Select value={form.account_id} onChange={(e) => cambiarCuentaForm(e.target.value)} data-pet-cuenta>
                {cuentas.filter((c) => !dadaDeBaja(c) || c.id === form.account_id).map((c) => <option key={c.id} value={c.id}>@{sinArroba(c.username)}{c.models?.stage_name ? ` · ${c.models.stage_name}` : ''}</option>)}
              </Select>
              <p className="text-xs mt-1 flex items-center gap-2" style={lbl} data-pet-form-resp><Foto id={form.account_id} size={24} /> 👤 Responsable: {responsableDe(form.account_id) || 'sin asignar'}</p>
            </div>
            <div>
              <label className="text-xs block mb-1" style={lbl}>Público de la cuenta (el de Cuentas de Instagram)</label>
              <p className="text-sm py-2" data-pet-publico>{publico[form.account_id] ? <Banderas valor={publico[form.account_id]} nombres /> : <span style={lbl}>Sin indicar — se cambia en «Público de cada cuenta» (abajo) o en Cuentas de Instagram</span>}</p>
            </div>
          </div>
          <p className="text-xs mb-1" style={lbl}>Cuántos reels de cada tipo debe llevar la planificación</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
            {COMBOS.map(([k, , , etq]) => (
              <div key={k}>
                <label className="text-xs block mb-1">{etq}</label>
                <Input type="number" min={0} max={50} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} data-pet-num={k} />
              </div>
            ))}
          </div>
          <p className="text-xs mb-3" style={lbl}>Total: <strong data-pet-total>{COMBOS.reduce((t, [k]) => t + (Math.max(0, Math.floor(Number(form[k]) || 0))), 0)}</strong> reels</p>
          <div className="mb-3">
            <label className="text-xs block mb-1" style={lbl}>Nota general para esta planificación (interna: no la ve la modelo)</label>
            <textarea value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} rows={3} data-pet-nota placeholder="Ej.: centrarse en reels de gimnasio; evitar el baile de la semana pasada…"
              className="w-full px-3 py-2 rounded-md text-sm outline-none resize-none" style={{ background: 'var(--panel)', border: '1px solid var(--border)', color: 'var(--text)' }} />
          </div>
          <div className="flex gap-2">
            <Button onClick={guardar} disabled={guardando} data-pet-guardar>{guardando ? 'Guardando…' : 'Guardar petición'}</Button>
            <Button variant="ghost" onClick={() => setForm(null)}>Cancelar</Button>
          </div>
        </div>
      )}

      {tablasOk && (
        <>
          <p className="text-xs font-semibold mb-2">Pendientes de planificar ({pendientes.length})</p>
          <div className="grid gap-3 mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))' }}>
            {pendientes.length === 0 && <p className="text-sm" style={lbl} data-peticiones-vacio>No hay peticiones pendientes.</p>}
            {pendientes.map((p) => <Tarjeta key={p.id} pet={p} />)}
          </div>
          {enCurso.length > 0 && (
            <details className="mb-4" data-peticiones-curso>
              <summary className="text-xs font-semibold cursor-pointer mb-2">Ya con planificación ({enCurso.length})</summary>
              <div className="grid gap-3 mt-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))' }}>
                {enCurso.map((p) => <Tarjeta key={p.id} pet={p} />)}
              </div>
            </details>
          )}
          <details data-publico-cuentas>
            <summary className="text-xs font-semibold cursor-pointer">🏳️ Público de cada cuenta ({vivas.filter((c) => publico[c.id]).length} de {vivas.length} indicados)</summary>
            <p className="text-xs mt-2" style={lbl}>Es la misma columna «Público» de Cuentas de Instagram: lo que cambies aquí cambia allí, y al revés. Máximo 2 países por cuenta.</p>
            <div className="grid gap-3 mt-3 items-start" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))' }} data-publico-columnas>
              {columnasModelos.map(([modelo, lista]) => (
                <div key={modelo} className="rounded-lg p-2.5 space-y-2.5" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }} data-publico-modelo={modelo}>
                  <p className="text-xs font-bold uppercase tracking-wide pb-1.5" style={{ color: 'var(--accent)', borderBottom: '1px solid var(--border)' }}>{modelo} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>· {lista.length} {lista.length === 1 ? 'cuenta' : 'cuentas'}</span></p>
                  {lista.map((c) => {
                    const { codigos } = analizarPublico(c.target_audience)
                    return (
                      <div key={c.id} className="text-sm space-y-1" data-publico-fila={c.username}>
                        <span className="flex items-center gap-2 min-w-0" data-publico-foto><span className="shrink-0"><Foto id={c.id} size={28} /></span><span className="truncate font-medium">@{sinArroba(c.username)}</span></span>
                        {puedeEditar
                          ? <SelectorPaises value={codigos.slice(0, 2).join(',')} onChange={(v) => cambiarPublicoCuenta(c, v)} dataAttr={c.username} />
                          : <span className="text-xs"><Banderas valor={codigos.slice(0, 2)} nombres /></span>}
                        {codigos.length > 2 && <p className="text-[11px]" style={{ color: 'var(--warning, #d97706)' }} data-publico-mas-de-dos>⚠ En Cuentas de Instagram hay {codigos.length} países; aquí se enseñan los 2 primeros.</p>}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </Panel>
  )
}
