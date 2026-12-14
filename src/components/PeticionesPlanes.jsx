import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Panel, Button, Input, Select } from './ui'
import FotoIG from './FotoIG'
import { PAISES, banderaDe, etiquetaPais, COMBOS, totalPedido, compararPedido } from '../lib/paisesPublico'

const lbl = { color: 'var(--text-muted)' }
const VACIA = { id: null, account_id: '', n_nuevo_sugerente: 0, n_nuevo_marca: 0, n_ganador_sugerente: 0, n_ganador_marca: 0, pais: '', nota: '', recordar: true }
const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '')

// Panel «Peticiones de planificación»: lo que el admin / manager de IG pide a la planificadora (qué cuentas necesitan planificación, cuántos
// reels de cada tipo, a qué público va y una nota). La planificadora la ve como pendiente y crea la planificación desde la propia petición.
export default function PeticionesPlanes({ cuentas, planes, peticiones, publico, fotos = {}, tablasOk, puedeEditar, nombreDe, sinArroba, onCrearPlan, onAbrirPlan, onCambio, onCerrar }) {
  const [form, setForm] = useState(null)
  const [msg, setMsg] = useState('')
  const [guardando, setGuardando] = useState(false)
  const cuenta = (id) => cuentas.find((c) => c.id === id)
  const responsableDe = (id) => { const r = cuenta(id)?.assigned_to; return r ? nombreDe(r) : '' }
  const Foto = ({ id, size = 44 }) => <FotoIG url={cuenta(id)?.foto_url} url2={fotos[id]} nombre={cuenta(id)?.username || '?'} size={size} />
  const planDe = (pet) => planes.find((p) => p.id === pet.plan_id)
  const pendientes = useMemo(() => peticiones.filter((p) => !p.plan_id), [peticiones])
  const enCurso = useMemo(() => peticiones.filter((p) => p.plan_id), [peticiones])

  function nueva() { setMsg(''); setForm({ ...VACIA, account_id: cuentas[0]?.id || '', pais: publico[cuentas[0]?.id] || '' }) }
  function editar(p) { setMsg(''); setForm({ ...VACIA, ...p, pais: p.pais || '', nota: p.nota || '' }) }
  function cambiarCuentaForm(id) { setForm((f) => ({ ...f, account_id: id, pais: !f.id && (f.pais || '') === (publico[f.account_id] || '') ? publico[id] || '' : f.pais })) }

  async function guardar() {
    if (!form.account_id) { setMsg('Elige la cuenta.'); return }
    if (!COMBOS.some(([k]) => Number(form[k]) > 0)) { setMsg('Indica al menos un reel (en alguna de las 4 casillas).'); return }
    setGuardando(true); setMsg('')
    const fila = { account_id: form.account_id, pais: form.pais || null, nota: form.nota?.trim() || null, updated_at: new Date().toISOString() }
    COMBOS.forEach(([k]) => { fila[k] = Math.max(0, Math.floor(Number(form[k]) || 0)) })
    const r = form.id ? await supabase.from('ig_plan_peticiones').update(fila).eq('id', form.id) : await supabase.from('ig_plan_peticiones').insert([fila])
    if (r.error) { setGuardando(false); setMsg('No se pudo guardar: ' + r.error.message); return }
    // Si el público elegido es distinto al guardado en la cuenta y se pidió recordarlo, se guarda en la cuenta
    if (form.pais && form.recordar && form.pais !== (publico[form.account_id] || '')) {
      const r2 = await supabase.from('ig_cuentas_publico').upsert([{ account_id: form.account_id, pais: form.pais, updated_at: new Date().toISOString() }], { onConflict: 'account_id' })
      if (r2.error) setMsg('La petición se guardó, pero no el público de la cuenta: ' + r2.error.message)
    }
    setGuardando(false); setForm(null); onCambio()
  }
  async function borrar(p) {
    if (!confirm(`¿Borrar la petición de @${sinArroba(cuenta(p.account_id)?.username || '')}?${p.plan_id ? ' La planificación ya creada NO se borra.' : ''}`)) return
    const r = await supabase.from('ig_plan_peticiones').delete().eq('id', p.id)
    if (r.error) { setMsg('No se pudo borrar: ' + r.error.message); return }
    onCambio()
  }
  async function cambiarPublicoCuenta(id, pais) {
    const r = pais
      ? await supabase.from('ig_cuentas_publico').upsert([{ account_id: id, pais, updated_at: new Date().toISOString() }], { onConflict: 'account_id' })
      : await supabase.from('ig_cuentas_publico').delete().eq('account_id', id)
    if (r.error) { setMsg('No se pudo guardar el público de la cuenta: ' + r.error.message); return }
    onCambio()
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
          {pet.pais && <span className="text-sm" title={etiquetaPais(pet.pais)} data-peticion-bandera>{etiquetaPais(pet.pais)}</span>}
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
                {cuentas.map((c) => <option key={c.id} value={c.id}>{banderaDe(publico[c.id])} @{sinArroba(c.username)}{c.models?.stage_name ? ` · ${c.models.stage_name}` : ''}</option>)}
              </Select>
              <p className="text-xs mt-1 flex items-center gap-2" style={lbl} data-pet-form-resp><Foto id={form.account_id} size={24} /> 👤 Responsable: {responsableDe(form.account_id) || 'sin asignar'}</p>
            </div>
            <div>
              <label className="text-xs block mb-1" style={lbl}>Público al que va dirigida</label>
              <Select value={form.pais} onChange={(e) => setForm({ ...form, pais: e.target.value })} data-pet-pais>
                <option value="">— Sin indicar —</option>
                {PAISES.map(([c, b, n]) => <option key={c} value={c}>{b} {n}</option>)}
              </Select>
              {form.pais && form.pais !== (publico[form.account_id] || '') && (
                <label className="text-xs flex items-center gap-1.5 mt-1" style={lbl}><input type="checkbox" checked={form.recordar} onChange={(e) => setForm({ ...form, recordar: e.target.checked })} data-pet-recordar /> Guardar también como público de esta cuenta</label>
              )}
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
            <summary className="text-xs font-semibold cursor-pointer">🏳️ Público de cada cuenta ({Object.keys(publico).length} de {cuentas.length} indicados)</summary>
            <div className="grid gap-2 mt-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
              {cuentas.map((c) => (
                <div key={c.id} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0 truncate">@{sinArroba(c.username)}</span>
                  {puedeEditar
                    ? <div className="w-44"><Select value={publico[c.id] || ''} onChange={(e) => cambiarPublicoCuenta(c.id, e.target.value)} data-publico-cuenta={c.username}>
                        <option value="">— Sin indicar —</option>
                        {PAISES.map(([k, b, n]) => <option key={k} value={k}>{b} {n}</option>)}
                      </Select></div>
                    : <span className="text-xs">{etiquetaPais(publico[c.id])}</span>}
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </Panel>
  )
}
