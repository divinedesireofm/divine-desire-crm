import { useEffect, useMemo, useRef, useState, Fragment } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useTabsPermitidas } from '../lib/tabsPermitidas'
import { getProfilesByRoles, getExtrabajadorIds } from '../lib/roles'
import { Panel, Button, Input, Select, PageHeader } from '../components/ui'
import { ModelAvatar } from '../components/ModelAvatar'
import { horarioTurno } from '../lib/horasTurno'
import { conNombres } from '../lib/nombresHorario'
import { Nombre } from '../components/NuevoEquipo'
import ScrollSuperior from '../components/ScrollSuperior'

const TURNOS = [
  { id: 'noche', n: 'Mañana', h: horarioTurno('noche') },
  { id: 'mañana', n: 'Tarde', h: horarioTurno('mañana') },
  { id: 'tarde', n: 'Noche', h: horarioTurno('tarde') },
]
const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

// Paleta de colores distintivos para los chatters (se asigna sola; el manager puede cambiarla)
const PALETA = ['#E8A33D', '#4F9DDE', '#E0607E', '#5CB88A', '#A67FE0', '#E5784B', '#3FB8C4', '#C9B037', '#D46BC1', '#7C93E8', '#8FC24F', '#C98A6B']
const colorValido = (c) => /^#[0-9a-fA-F]{6}$/.test(String(c || ''))

function mondayOf(date) {
  const d = new Date(date)
  const day = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - day)
  d.setHours(0, 0, 0, 0)
  return d
}
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x }
function isoDate(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
function fmtFecha(iso) { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }
function fechaHoyISO() { return isoDate(new Date()) }

export default function Schedules() {
  const { hasAnyRole } = useAuth()
  const esMgr = hasAnyRole(['admin', 'manager'])
  const [tabSel, setTab] = useState('sem')
  const tabsH = useTabsPermitidas('/horarios', [['sem'], ['grp']], tabSel)   // Equipo → Permisos
  const tab = tabsH.actual

  return (
    <div>
      <PageHeader title="Horarios" subtitle="Asignación semanal de chatters por turno y grupo de modelos." />
      <div className="flex gap-2 mb-5">
        {[['sem', 'Semana'], ['grp', 'Grupos de modelos']].filter(([id]) => tabsH.puede(id)).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className="px-3 py-1.5 rounded-full text-sm"
            style={{
              background: tab === id ? 'var(--accent-soft)' : 'var(--panel-alt)',
              border: `1px solid ${tab === id ? 'var(--accent)' : 'var(--border)'}`,
              color: tab === id ? 'var(--accent)' : 'var(--text)',
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'sem' ? <HorarioSemana esMgr={esMgr} /> : <Grupos esMgr={esMgr} />}
    </div>
  )
}

function HorarioSemana({ esMgr }) {
  const { profile } = useAuth()
  const [lunes, setLunes] = useState(() => mondayOf(new Date()))
  const [rows, setRows] = useState([])
  const [chatters, setChatters] = useState([])
  const [grupos, setGrupos] = useState([])
  const [add, setAdd] = useState(null)
  const [reps, setReps] = useState([])
  const [modelosCRM, setModelosCRM] = useState([])
  const [colores, setColores] = useState({})   // chatter_id -> color elegido
  const [pickerId, setPickerId] = useState(null)
  const [avisoColor, setAvisoColor] = useState('')
  const [errCarga, setErrCarga] = useState('')
  const [editRep, setEditRep] = useState(null)   // repetición que se está editando
  const repPanelRef = useRef(null)

  const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(lunes, i)), [lunes])

  async function load() {
    const desde = isoDate(dias[0]), hasta = isoDate(dias[6])
    try { await supabase.rpc('materializar_repeticiones', { p_desde: desde, p_hasta: hasta }) } catch (e) { /* migración 131 aún sin ejecutar */ }
    const [{ data: r0, error: errR }, u, { data: g }, ex, { data: rp }, { data: md }, { data: cl }] = await Promise.all([
      supabase.from('schedules').select('*').gte('fecha', desde).lte('fecha', hasta).limit(2000),
      getProfilesByRoles(['manager', 'chatter']),
      supabase.from('shift_groups').select('id, nombre, modelos').eq('activo', true).order('nombre'),
      getExtrabajadorIds(),
      supabase.from('schedule_repeticiones').select('*').eq('activo', true).order('desde'),
      supabase.from('models').select('id, stage_name, status').order('stage_name'),
      supabase.from('chatter_colores').select('chatter_id, color'),   // migración 141 (si aún no existe, se usan colores automáticos)
    ])
    setColores(Object.fromEntries((cl || []).filter((x) => colorValido(x.color)).map((x) => [x.chatter_id, x.color])))
    const r = await conNombres(r0)
    setErrCarga(errR ? 'No se pudieron cargar los turnos: ' + errR.message : '')
    setRows((r || []).filter((x) => !ex.has(x.chatter_id)).map((x) => (x.turno === 'madrugada' ? { ...x, turno: 'noche' } : x))); setChatters(u); setGrupos(g || []); setReps(rp || []); setModelosCRM((md || []).filter((m) => m.status !== 'baja'))
  }
  useEffect(() => { load() }, [lunes])

  const [papelera, setPapelera] = useState([])   // turnos quitados en esta sesión, para poder deshacer (el último primero)
  const [avisoBorrado, setAvisoBorrado] = useState('')
  const nombreTurno = (id) => TURNOS.find((t) => t.id === id)?.n || id

  async function borrar(h) {
    const quien = h.profiles?.full_name || 'este chatter'
    if (!confirm(`¿Quitar el turno de ${quien}?\n\n${nombreTurno(h.turno)} · ${fmtFecha(h.fecha)}${h.repeticion_id ? '\n\n(Solo se quita este día; la repetición semanal sigue con el resto.)' : ''}\n\nPodrás deshacerlo con el botón «Deshacer».`)) return
    if (h.repeticion_id) await supabase.rpc('excluir_dia_repeticion', { p_id: h.repeticion_id, p_fecha: h.fecha })
    else await supabase.from('schedules').delete().eq('id', h.id)
    setRows((rs) => rs.filter((x) => x.id !== h.id))
    setPapelera((p) => [h, ...p].slice(0, 30))
    setAvisoBorrado(`Turno de ${quien} quitado (${nombreTurno(h.turno)} · ${fmtFecha(h.fecha)}).`)
  }

  // Modelos que ya trae el grupo elegido: no se pueden volver a elegir a mano
  const modelosDelGrupo = (grupoId) => { const g = grupos.find((x) => x.id === grupoId); return g ? aLista(g.modelos) : [] }
  const sinModelosDelGrupo = (txt, grupoId) => { const del = modelosDelGrupo(grupoId); return aLista(txt).filter((n) => !del.some((d) => normN(d) === normN(n))).join(', ') }
  const panelRef = useRef(null)
  function editar(h) {
    setAdd({ editar: h, fecha: h.fecha, turno: h.turno, chatter_id: h.chatter_id, grupo_id: h.grupo_id || '', modelos: h.modelos || '' })
    setTimeout(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
  }
  // Guarda los cambios de un turno. Si venía de una repetición semanal, solo cambia ese día (se saca de la repetición y se crea un turno suelto)
  async function guardarEdicion() {
    const h = add.editar
    if (!add.chatter_id || !add.fecha) return
    const cambios = { fecha: add.fecha, turno: add.turno, chatter_id: add.chatter_id, grupo_id: add.grupo_id || null, modelos: sinModelosDelGrupo(add.modelos, add.grupo_id) || null }
    let error = null
    if (h.repeticion_id) {
      const r1 = await supabase.rpc('excluir_dia_repeticion', { p_id: h.repeticion_id, p_fecha: h.fecha })
      error = r1.error
      if (!error) { const r2 = await supabase.from('schedules').insert([{ ...cambios, creado_por: profile.id }]); error = r2.error }
    } else {
      const r = await supabase.from('schedules').update(cambios).eq('id', h.id); error = r.error
    }
    if (error) return alert('No se pudo guardar el turno: ' + error.message)
    setAvisoBorrado(`Turno de ${chatters.find((c) => c.id === add.chatter_id)?.full_name || h.profiles?.full_name || 'chatter'} actualizado (${nombreTurno(add.turno)} · ${fmtFecha(add.fecha)}).`)
    setAdd(null); load()
  }

  function abrirEditRep(rp) {
    setEditRep({ id: rp.id, chatter_id: rp.chatter_id, turno: rp.turno, grupo_id: rp.grupo_id || '', modelos: rp.modelos || '', dias: [...(rp.dias || [])], desde: rp.desde, hasta: rp.hasta || '', fin: rp.hasta ? 'fecha' : 'siempre' })
    setTimeout(() => repPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
  }
  // Guarda la repetición y vuelve a generar sus turnos desde hoy (los días pasados no se tocan)
  async function guardarEditRep() {
    const e = editRep
    if (!e.chatter_id) return
    if (!e.dias.length) return alert('Elige al menos un día de la semana')
    if (e.fin !== 'siempre' && !e.hasta) return alert('Elige hasta qué fecha se repite, o marca «Indefinidamente»')
    if (e.fin !== 'siempre' && e.hasta < e.desde) return alert('La fecha final no puede ser anterior a la de inicio')
    const { error } = await supabase.from('schedule_repeticiones').update({
      chatter_id: e.chatter_id, turno: e.turno, grupo_id: e.grupo_id || null, modelos: sinModelosDelGrupo(e.modelos, e.grupo_id) || null,
      dias: e.dias, desde: e.desde, hasta: e.fin === 'siempre' ? null : e.hasta, activo: true,
    }).eq('id', e.id)
    if (error) return alert('No se pudo guardar la repetición: ' + error.message)
    const { error: e2 } = await supabase.from('schedules').delete().eq('repeticion_id', e.id).gte('fecha', hoy)   // se regeneran con los datos nuevos
    if (e2) return alert('Se guardó la repetición, pero no se pudieron actualizar los turnos futuros: ' + e2.message)
    setEditRep(null)
    setAvisoBorrado('Repetición actualizada: los turnos desde hoy se han generado de nuevo con los cambios.')
    load()
  }

  async function deshacer() {
    const h = papelera[0]
    if (!h) return
    if (h.repeticion_id) {
      // se quita la excepción del día y la repetición vuelve a generar el turno al recargar
      const { data: rp } = await supabase.from('schedule_repeticiones').select('id, excepciones').eq('id', h.repeticion_id).maybeSingle()
      if (rp) {
        const { error } = await supabase.from('schedule_repeticiones').update({ excepciones: (rp.excepciones || []).filter((d) => d !== h.fecha) }).eq('id', rp.id)
        if (error) { setAvisoBorrado('No se pudo deshacer: ' + error.message); return }
      }
    } else {
      const { error } = await supabase.from('schedules').insert([{ fecha: h.fecha, turno: h.turno, chatter_id: h.chatter_id, grupo_id: h.grupo_id || null, modelos: h.modelos || null, creado_por: h.creado_por || profile.id }])
      if (error) { setAvisoBorrado('No se pudo deshacer: ' + error.message); return }
    }
    setPapelera((p) => p.slice(1))
    setAvisoBorrado(`Turno de ${h.profiles?.full_name || 'chatter'} recuperado (${nombreTurno(h.turno)} · ${fmtFecha(h.fecha)}).`)
    load()
  }

  const byKey = useMemo(() => {
    const g = {}
    for (const r of rows) { const k = r.fecha + '|' + r.turno; (g[k] = g[k] || []).push(r) }
    return g
  }, [rows])
  const hoy = fechaHoyISO()

  // Color de cada chatter: el elegido o, si no hay, uno automático de la paleta (estable según la lista de chatters)
  const idsOrdenados = useMemo(() => [...new Set([...chatters.map((c) => c.id), ...rows.map((r) => r.chatter_id)])].sort(), [chatters, rows])
  const colorDe = (id) => colores[id] || PALETA[Math.max(0, idsOrdenados.indexOf(id)) % PALETA.length]
  async function guardarColor(id, color) {
    setAvisoColor('')
    const anterior = colores[id]
    setColores((c) => { const n = { ...c }; if (color) n[id] = color; else delete n[id]; return n })
    const { error } = color
      ? await supabase.from('chatter_colores').upsert([{ chatter_id: id, color }], { onConflict: 'chatter_id' })
      : await supabase.from('chatter_colores').delete().eq('chatter_id', id)
    if (error) {
      setColores((c) => { const n = { ...c }; if (anterior) n[id] = anterior; else delete n[id]; return n })
      setAvisoColor(/chatter_colores/.test(error.message || '') ? 'Falta ejecutar la migración 141 en Supabase para poder guardar los colores.' : 'No se pudo guardar el color: ' + error.message)
    }
  }
  // Chatters con turno esta semana (para la leyenda de colores)
  const presentes = useMemo(() => {
    const m = new Map()
    for (const r of rows) if (!m.has(r.chatter_id)) m.set(r.chatter_id, r.profiles?.full_name || '—')
    return [...m.entries()].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre))
  }, [rows])
  // Modelos de un turno: las del grupo + las asignadas a mano, sin repetir
  const modelosDe = (h) => {
    const g = grupos.find((x) => x.id === h.grupo_id)
    const out = []
    for (const n of [...(g ? aLista(g.modelos) : []), ...aLista(h.modelos)]) if (!out.some((y) => normN(y) === normN(n))) out.push(n)
    return out
  }

  // Resumen por chatter de la semana mostrada: días, nº de días y modelos (según el grupo asignado)
  const resumen = useMemo(() => {
    const m = {}
    for (const r of rows) {
      const c = (m[r.chatter_id] = m[r.chatter_id] || { id: r.chatter_id, nombre: r.profiles?.full_name || '—', fechas: new Set(), grupos: new Set(), modelos: [] })
      c.fechas.add(r.fecha)
      const g = grupos.find((x) => x.id === r.grupo_id)
      if (g) c.grupos.add(g.nombre)
      for (const n of [...(g ? aLista(g.modelos) : []), ...aLista(r.modelos)]) if (!c.modelos.some((y) => normN(y) === normN(n))) c.modelos.push(n)
    }
    return Object.values(m).sort((a, b) => a.nombre.localeCompare(b.nombre)).map((c) => ({
      ...c,
      dias: [...c.fechas].sort().map((f) => DIAS[(new Date(f + 'T12:00:00').getDay() + 6) % 7].slice(0, 3)),
    }))
  }, [rows, grupos])

  async function detener(rp) {
    if (!confirm('¿Detener esta repetición desde hoy? Se borran los turnos futuros que generó.')) return
    await supabase.rpc('detener_repeticion', { p_id: rp.id, p_desde: hoy > rp.desde ? hoy : rp.desde })
    load()
  }

  return (
    <div>
      <Panel className="p-5 mb-4">
        <div className="flex items-center gap-3 mb-4">
          <button onClick={() => setLunes(addDays(lunes, -7))} className="px-2 py-1 rounded" style={{ border: '1px solid var(--border)' }}>‹</button>
          <strong className="min-w-[180px] text-center text-sm">{fmtFecha(isoDate(dias[0]))} – {fmtFecha(isoDate(dias[6]))}</strong>
          <button onClick={() => setLunes(addDays(lunes, 7))} className="px-2 py-1 rounded" style={{ border: '1px solid var(--border)' }}>›</button>
          <Button variant="ghost" onClick={() => setLunes(mondayOf(new Date()))}>Hoy</Button>
          {esMgr && (
            <button type="button" onClick={deshacer} disabled={!papelera.length} data-deshacer
              className="ml-auto px-3 py-1.5 rounded-full text-sm inline-flex items-center gap-1.5"
              style={{ background: papelera.length ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${papelera.length ? 'var(--accent)' : 'var(--border)'}`, color: papelera.length ? 'var(--accent)' : 'var(--text-muted)', opacity: papelera.length ? 1 : 0.6, cursor: papelera.length ? 'pointer' : 'default' }}
              title={papelera.length ? 'Recuperar el último turno quitado' : 'No hay nada que deshacer'}>
              ↶ Deshacer{papelera.length ? ` (${papelera.length})` : ''}
            </button>
          )}
        </div>
        {avisoBorrado && (
          <p data-aviso-borrado className="text-sm mb-3 px-3 py-2 rounded-md flex items-center gap-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
            <span className="flex-1">{avisoBorrado}</span>
            {esMgr && papelera.length > 0 && <button type="button" onClick={deshacer} className="underline" style={{ color: 'var(--accent)' }}>Deshacer</button>}
            <button type="button" onClick={() => setAvisoBorrado('')} aria-label="Cerrar aviso">✕</button>
          </p>
        )}
        {errCarga && <p className="text-sm mb-3" style={{ color: 'var(--danger)' }} data-error-horario>⚠️ {errCarga}</p>}
        {presentes.length > 0 && (
          <div className="mb-4" data-leyenda-colores>
            <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Chatters de la semana{esMgr ? ' · pulsa un color para cambiarlo' : ''}</p>
            <div className="flex flex-wrap gap-2">
              {presentes.map((c) => {
                const col = colorDe(c.id)
                return (
                  <div key={c.id} style={{ position: 'relative' }}>
                    <button type="button" disabled={!esMgr} onClick={() => setPickerId(pickerId === c.id ? null : c.id)} data-chip-chatter
                      className="inline-flex items-center gap-2 pl-2 pr-3 py-1 rounded-full text-xs font-medium"
                      style={{ background: `color-mix(in srgb, ${col} 18%, var(--panel))`, border: `1px solid color-mix(in srgb, ${col} 55%, transparent)`, color: 'var(--text)', cursor: esMgr ? 'pointer' : 'default' }}>
                      <span style={{ width: 12, height: 12, borderRadius: '50%', background: col, display: 'inline-block' }} />{c.nombre}
                    </button>
                    {esMgr && pickerId === c.id && (
                      <div data-selector-color className="rounded-lg p-3" style={{ position: 'absolute', zIndex: 30, top: '100%', left: 0, marginTop: 6, width: 236, background: 'var(--panel)', border: '1px solid var(--border)', boxShadow: '0 8px 24px rgba(0,0,0,.35)' }}>
                        <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Color de {c.nombre}</p>
                        <div className="grid grid-cols-6 gap-2 mb-3">
                          {PALETA.map((p) => (
                            <button key={p} type="button" aria-label={`Color ${p}`} onClick={() => { guardarColor(c.id, p); setPickerId(null) }}
                              style={{ width: 26, height: 26, borderRadius: '50%', background: p, border: col.toLowerCase() === p.toLowerCase() ? '2px solid var(--text)' : '2px solid transparent' }} />
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs flex items-center gap-2" style={{ color: 'var(--text-muted)' }}>Otro
                            <input type="color" value={col} onChange={(e) => guardarColor(c.id, e.target.value)} style={{ width: 34, height: 26, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }} />
                          </label>
                          <button type="button" className="text-xs underline" style={{ color: 'var(--text-muted)' }} onClick={() => { guardarColor(c.id, null); setPickerId(null) }}>Automático</button>
                          <button type="button" className="text-xs underline" style={{ color: 'var(--accent)' }} onClick={() => setPickerId(null)}>Cerrar</button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            {avisoColor && <p className="text-xs mt-2" style={{ color: 'var(--danger)' }}>{avisoColor}</p>}
          </div>
        )}
        <ScrollSuperior>
          <div style={{ display: 'grid', gridTemplateColumns: '110px repeat(7, minmax(128px, 1fr))', gap: 4 }}>
            <div />
            {dias.map((d, i) => (
              <div key={i} className="text-xs text-center py-1" style={{ color: 'var(--text-muted)' }}>
                {DIAS[i].slice(0, 3)}<br />{d.getDate()}/{d.getMonth() + 1}
              </div>
            ))}
            {TURNOS.map((t) => (
              <Fragment key={t.id}>
                <div className="text-xs py-2 pr-2" style={{ color: 'var(--text-muted)' }}>
                  {t.n}<br /><span style={{ fontSize: 10 }}>{t.h}</span>
                </div>
                {dias.map((d, i) => {
                  const iso = isoDate(d); const k = iso + '|' + t.id; const cell = byKey[k] || []
                  return (
                    <div
                      key={i}
                      className="rounded-md p-1 min-h-[52px]"
                      style={{ background: iso === hoy ? 'var(--accent-soft)' : 'var(--panel-alt)', border: '1px solid var(--border)' }}
                    >
                      {cell.map((h) => {
                        const col = colorDe(h.chatter_id); const gr = grupos.find((g) => g.id === h.grupo_id); const mods = modelosDe(h)
                        return (
                          <div key={h.id} data-turno-chatter className="rounded-md mb-1.5 px-2 py-1.5 text-xs" style={{ background: `color-mix(in srgb, ${col} 17%, var(--panel))`, borderLeft: `4px solid ${col}`, border: `1px solid color-mix(in srgb, ${col} 35%, transparent)`, borderLeftWidth: 4, borderLeftColor: col }}>
                            <div className="flex justify-between items-start gap-1">
                              <strong className="leading-tight" style={{ color: 'var(--text)' }}>{h.profiles?.full_name ? <Nombre n={h.profiles.full_name} /> : '—'}</strong>
                              {esMgr && (
                                <span className="flex items-center gap-1.5 leading-none">
                                  <span onClick={() => editar(h)} className="cursor-pointer" title="Editar este turno" data-editar-turno style={{ color: 'var(--accent)' }}>✎</span>
                                  <span onClick={() => borrar(h)} className="cursor-pointer" title="Quitar este turno" style={{ color: 'var(--danger)' }}>✕</span>
                                </span>
                              )}
                            </div>
                            {(gr || mods.length > 0) && (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {gr && <span className="px-1.5 rounded-full" style={{ fontSize: 10, border: `1px solid ${col}`, color: 'var(--text)' }}>{gr.nombre}</span>}
                                {mods.map((n) => <span key={n} className="px-1.5 rounded-full" style={{ fontSize: 10, background: `color-mix(in srgb, ${col} 30%, transparent)`, color: 'var(--text)' }}>{n}</span>)}
                              </div>
                            )}
                          </div>
                        )
                      })}
                      {esMgr && (
                        <button
                          onClick={() => setAdd({ fecha: iso, turno: t.id, chatter_id: chatters[0]?.id || '', grupo_id: '', modelos: '' })}
                          className="text-xs w-full text-left opacity-60 hover:opacity-100"
                          style={{ color: 'var(--accent)' }}
                        >
                          + asignar
                        </button>
                      )}
                    </div>
                  )
                })}
              </Fragment>
            ))}
          </div>
        </ScrollSuperior>
      </Panel>

      <Panel className="p-5 mb-4">
        <p className="text-sm font-medium mb-3">Resumen de la semana por chatter</p>
        {resumen.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Nadie asignado esta semana.</p>
        ) : (
          <ScrollSuperior>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-left" style={{ color: 'var(--text-muted)' }}>
                  <th className="py-1 pr-3 font-normal">Chatter</th><th className="py-1 pr-3 font-normal">Días que trabaja</th>
                  <th className="py-1 pr-3 font-normal">Nº de días</th><th className="py-1 font-normal">Modelos asignadas</th>
                </tr>
              </thead>
              <tbody>
                {resumen.map((c) => (
                  <tr key={c.nombre} style={{ borderTop: '1px solid var(--border)' }}>
                    <td className="py-2 pr-3 font-medium"><span style={{ width: 10, height: 10, borderRadius: '50%', background: colorDe(c.id), display: 'inline-block', marginRight: 8 }} />{c.nombre}</td>
                    <td className="py-2 pr-3">{c.dias.join(', ')}</td>
                    <td className="py-2 pr-3">{c.dias.length}</td>
                    <td className="py-2" style={{ color: c.modelos.length ? 'var(--text)' : 'var(--text-muted)' }}>
                      {c.modelos.length ? c.modelos.join(', ') : 'Sin modelos asignadas'}
                      {c.grupos.size > 0 && <span style={{ color: 'var(--text-muted)' }}> · {[...c.grupos].join(', ')}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollSuperior>
        )}
      </Panel>

      {esMgr && reps.length > 0 && (
        <Panel className="p-5 mb-4">
          <p className="text-sm font-medium mb-3">Repeticiones activas</p>
          {reps.map((rp) => (
            <div key={rp.id} className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5" style={{ borderTop: '1px solid var(--border)' }}>
              <span>
                <strong>{chatters.find((c) => c.id === rp.chatter_id)?.full_name || 'Chatter'}</strong> · {TURNOS.find((t) => t.id === rp.turno)?.n} · {rp.dias.map((d) => DIAS[d].slice(0, 3)).join(', ')} ·{' '}
                desde {fmtFecha(rp.desde)} {rp.hasta ? `hasta ${fmtFecha(rp.hasta)}` : '· indefinidamente'}
              </span>
              <span className="flex items-center gap-3">
                <button onClick={() => abrirEditRep(rp)} data-editar-repeticion className="hover:underline" style={{ color: 'var(--accent)' }}>Editar</button>
                <button onClick={() => detener(rp)} className="hover:underline" style={{ color: 'var(--danger)' }}>Detener</button>
              </span>
            </div>
          ))}
        </Panel>
      )}

      {esMgr && editRep && (
        <Panel className="p-5 mb-6">
          <div ref={repPanelRef} />
          <p className="text-sm font-medium mb-1" data-panel-repeticion>Editar repetición</p>
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Los cambios se aplican a los turnos de hoy en adelante; los días ya pasados se quedan como estaban.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <Select value={editRep.turno} onChange={(e) => setEditRep({ ...editRep, turno: e.target.value })}>
              {TURNOS.map((t) => <option key={t.id} value={t.id}>{t.n} ({t.h})</option>)}
            </Select>
            <Select value={editRep.chatter_id} onChange={(e) => setEditRep({ ...editRep, chatter_id: e.target.value })}>
              {!chatters.some((c) => c.id === editRep.chatter_id) && <option value={editRep.chatter_id}>Chatter actual</option>}
              {chatters.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
            </Select>
            <Select value={editRep.grupo_id} onChange={(e) => setEditRep({ ...editRep, grupo_id: e.target.value, modelos: sinModelosDelGrupo(editRep.modelos, e.target.value) })}>
              <option value="">— sin grupo —</option>
              {grupos.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
            </Select>
            <Input type="date" value={editRep.desde} onChange={(e) => setEditRep({ ...editRep, desde: e.target.value })} />
          </div>
          <SelectorModelos modelos={modelosCRM} value={editRep.modelos} onChange={(v) => setEditRep({ ...editRep, modelos: v })} titulo="Modelos asignadas manualmente (además del grupo, si eliges uno)"
            bloqueadas={modelosDelGrupo(editRep.grupo_id)} motivoBloqueo={`Ya está incluida en el grupo «${grupos.find((g) => g.id === editRep.grupo_id)?.nombre || ''}», que ya está asignado`} />
          <div className="mb-3 p-3 rounded-md" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
            <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Días de la semana en los que se repite</p>
            <div className="flex flex-wrap gap-2 mb-3">
              {DIAS.map((d, i) => {
                const on = editRep.dias.includes(i)
                return (
                  <button key={d} type="button" onClick={() => setEditRep({ ...editRep, dias: on ? editRep.dias.filter((x) => x !== i) : [...editRep.dias, i].sort() })}
                    className="px-2.5 py-1 rounded-full text-xs"
                    style={{ background: on ? 'var(--accent-soft)' : 'var(--panel)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, color: on ? 'var(--accent)' : 'var(--text)' }}>
                    {d.slice(0, 3)}
                  </button>
                )
              })}
            </div>
            <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>¿Hasta cuándo?</p>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={editRep.fin !== 'siempre'} onChange={() => setEditRep({ ...editRep, fin: 'fecha' })} /> Hasta una fecha</label>
              {editRep.fin !== 'siempre' && <Input type="date" value={editRep.hasta || ''} min={editRep.desde} onChange={(e) => setEditRep({ ...editRep, hasta: e.target.value })} />}
              <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={editRep.fin === 'siempre'} onChange={() => setEditRep({ ...editRep, fin: 'siempre' })} /> Indefinidamente</label>
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={guardarEditRep}>Guardar cambios</Button>
            <Button variant="ghost" onClick={() => setEditRep(null)}>Cancelar</Button>
          </div>
        </Panel>
      )}

      {add && (
        <Panel className="p-5 mb-6">
          <div ref={panelRef} />
          <p className="text-sm font-medium mb-3" data-panel-turno>{add.editar ? 'Editar turno' : 'Asignar turno'}</p>
          {add.editar?.repeticion_id && <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Este turno viene de una repetición semanal: los cambios se aplican solo a este día y el resto de la repetición no se toca.</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <Input type="date" value={add.fecha} onChange={(e) => setAdd({ ...add, fecha: e.target.value })} />
            <Select value={add.turno} onChange={(e) => setAdd({ ...add, turno: e.target.value })}>
              {TURNOS.map((t) => <option key={t.id} value={t.id}>{t.n} ({t.h})</option>)}
            </Select>
            <Select value={add.chatter_id} onChange={(e) => setAdd({ ...add, chatter_id: e.target.value })}>
              {add.chatter_id && !chatters.some((c) => c.id === add.chatter_id) && <option value={add.chatter_id}>{add.editar?.profiles?.full_name || 'Chatter actual'}</option>}
              {chatters.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
            </Select>
            <Select value={add.grupo_id} onChange={(e) => setAdd({ ...add, grupo_id: e.target.value, modelos: sinModelosDelGrupo(add.modelos, e.target.value) })}>
              <option value="">— sin grupo —</option>
              {grupos.map((g) => <option key={g.id} value={g.id}>{g.nombre}</option>)}
            </Select>
          </div>
          <SelectorModelos modelos={modelosCRM} value={add.modelos} onChange={(v) => setAdd({ ...add, modelos: v })} titulo="Modelos asignadas manualmente (además del grupo, si eliges uno)"
            bloqueadas={modelosDelGrupo(add.grupo_id)} motivoBloqueo={`Ya está incluida en el grupo «${grupos.find((g) => g.id === add.grupo_id)?.nombre || ''}», que ya está asignado`} />
          {!add.editar && <label className="flex items-center gap-2 text-sm mb-3 cursor-pointer">
            <input type="checkbox" checked={!!add.repetir} onChange={(e) => setAdd({ ...add, repetir: e.target.checked, dias: add.dias || [(new Date(add.fecha + 'T12:00:00').getDay() + 6) % 7], fin: add.fin || 'fecha' })} />
            Repetir este horario cada semana
          </label>}
          {!add.editar && add.repetir && (
            <div className="mb-3 p-3 rounded-md" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
              <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Días de la semana en los que se repite</p>
              <div className="flex flex-wrap gap-2 mb-3">
                {DIAS.map((d, i) => {
                  const on = (add.dias || []).includes(i)
                  return (
                    <button key={d} type="button" onClick={() => setAdd({ ...add, dias: on ? add.dias.filter((x) => x !== i) : [...add.dias, i] })}
                      className="px-2.5 py-1 rounded-full text-xs"
                      style={{ background: on ? 'var(--accent-soft)' : 'var(--panel)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, color: on ? 'var(--accent)' : 'var(--text)' }}>
                      {d.slice(0, 3)}
                    </button>
                  )
                })}
              </div>
              <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>¿Hasta cuándo?</p>
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={add.fin !== 'siempre'} onChange={() => setAdd({ ...add, fin: 'fecha' })} /> Hasta una fecha</label>
                {add.fin !== 'siempre' && <Input type="date" value={add.hasta || ''} min={add.fecha} onChange={(e) => setAdd({ ...add, hasta: e.target.value })} />}
                <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={add.fin === 'siempre'} onChange={() => setAdd({ ...add, fin: 'siempre' })} /> Indefinidamente</label>
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <Button
              onClick={async () => {
                if (add.editar) return guardarEdicion()
                if (!add.chatter_id) return
                const { repetir, dias: dsel, fin, hasta, ...base } = add
                base.modelos = sinModelosDelGrupo(base.modelos, base.grupo_id)
                if (repetir) {
                  if (!dsel?.length) return alert('Elige al menos un día de la semana')
                  if (fin !== 'siempre' && !hasta) return alert('Elige hasta qué fecha se repite, o marca «Indefinidamente»')
                  const { error } = await supabase.from('schedule_repeticiones').insert([{
                    chatter_id: base.chatter_id, turno: base.turno, grupo_id: base.grupo_id || null, modelos: base.modelos || null,
                    dias: dsel, desde: base.fecha, hasta: fin === 'siempre' ? null : hasta, creado_por: profile.id,
                  }])
                  if (error) return alert('No se pudo guardar la repetición: ' + error.message)
                } else {
                  await supabase.from('schedules').insert([{ ...base, grupo_id: base.grupo_id || null, modelos: base.modelos || null, creado_por: profile.id }])
                }
                setAdd(null); load()
              }}
            >
              {add.editar ? "Guardar cambios" : "Guardar"}
            </Button>
            <Button variant="ghost" onClick={() => setAdd(null)}>Cancelar</Button>
          </div>
        </Panel>
      )}
    </div>
  )
}

// El campo `modelos` del grupo es texto («Alicia, Violeta, Valen»). Se convierte a lista y de vuelta.
const aLista = (txt) => String(txt || '').split(/[,\n]+/).map((x) => x.trim()).filter(Boolean)
const normN = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()

function SelectorModelos({ modelos, value, onChange, titulo = 'Modelos del grupo', bloqueadas = [], motivoBloqueo = '' }) {
  const [q, setQ] = useState('')
  const elegidas = aLista(value)
  const enCRM = new Set(modelos.map((m) => normN(m.stage_name)))
  const sueltas = elegidas.filter((n) => !enCRM.has(normN(n))) // nombres antiguos que ya no coinciden con ninguna modelo del CRM
  const estaOn = (nombre) => elegidas.some((n) => normN(n) === normN(nombre))
  const estaBloq = (nombre) => bloqueadas.some((n) => normN(n) === normN(nombre))   // ya van incluidas por el grupo asignado
  function alternar(nombre) {
    if (estaBloq(nombre)) return
    const nuevo = estaOn(nombre) ? elegidas.filter((n) => normN(n) !== normN(nombre)) : elegidas.concat([nombre])
    onChange(nuevo.join(', '))
  }
  const visibles = modelos.filter((m) => !q.trim() || normN(m.stage_name).includes(normN(q)))
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between gap-3 mb-2">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{titulo} · {elegidas.length} seleccionada{elegidas.length === 1 ? '' : 's'}{bloqueadas.length > 0 ? ` · ${bloqueadas.length} ya en el grupo` : ''}</p>
        <input
          value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar modelo…"
          className="px-3 py-1 rounded-md text-xs outline-none"
          style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)', width: 160 }}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {visibles.map((m) => {
          const bloq = estaBloq(m.stage_name)
          const on = !bloq && estaOn(m.stage_name)
          return (
            <button
              key={m.id} type="button" onClick={() => alternar(m.stage_name)} disabled={bloq} data-modelo-bloqueada={bloq ? '1' : undefined}
              title={bloq ? motivoBloqueo : undefined}
              className="inline-flex items-center gap-2 pl-1 pr-3 py-1 rounded-full text-sm"
              style={{ background: on ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px ${bloq ? 'dashed' : 'solid'} ${on ? 'var(--accent)' : 'var(--border)'}`, color: on ? 'var(--accent)' : 'var(--text)', opacity: bloq ? 0.45 : 1, cursor: bloq ? 'not-allowed' : 'pointer' }}
            >
              <ModelAvatar name={m.stage_name} size={26} />
              {bloq ? '🔒 ' : on ? '✓ ' : ''}{m.stage_name}
            </button>
          )
        })}
        {visibles.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Ninguna modelo coincide.</p>}
      </div>
      {sueltas.length > 0 && (
        <p className="text-xs mt-2" style={{ color: 'var(--gold)' }}>
          Estos nombres no coinciden con ninguna modelo del CRM: {sueltas.join(', ')}.{' '}
          <button type="button" className="underline" onClick={() => onChange(elegidas.filter((n) => enCRM.has(normN(n))).join(', '))}>Quitarlos</button>
        </p>
      )}
    </div>
  )
}

function Grupos({ esMgr }) {
  const [rows, setRows] = useState([])
  const [edit, setEdit] = useState(null)
  const [errNombre, setErrNombre] = useState(false)
  const [modelos, setModelos] = useState([])

  async function load() {
    const [{ data }, { data: md }] = await Promise.all([
      supabase.from('shift_groups').select('*').order('esquema').order('nombre'),
      supabase.from('models').select('id, stage_name, status').order('stage_name'),
    ])
    setRows(data || [])
    setModelos((md || []).filter((m) => m.status !== 'baja'))
  }
  useEffect(() => { load() }, [])

  async function borrar(g) {
    if (!confirm(`¿Eliminar el grupo "${g.nombre}"?`)) return
    await supabase.from('shift_groups').delete().eq('id', g.id)
    load()
  }

  return (
    <div>
      {esMgr && (
        <Button className="mb-4" onClick={() => { setErrNombre(false); setEdit({ nombre: '', modelos: '' }) }}>+ Nuevo grupo</Button>
      )}
      {rows.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Sin grupos todavía</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
          {[...rows].sort((x, y) => x.nombre.localeCompare(y.nombre)).map((g) => (
            <Panel key={g.id} className="p-4">
              <p className="font-medium mb-1">{g.nombre}</p>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 mb-3">
                {aLista(g.modelos).map((n) => (
                  <span key={n} className="inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <ModelAvatar name={modelos.find((m) => normN(m.stage_name) === normN(n))?.stage_name || n} size={22} />{n}
                  </span>
                ))}
              </div>
              {esMgr && (
                <div className="flex gap-2">
                  <button onClick={() => setEdit({ ...g })} className="text-xs hover:underline" style={{ color: 'var(--accent)' }}>Editar</button>
                  <button onClick={() => borrar(g)} className="text-xs hover:underline" style={{ color: 'var(--danger)' }}>Eliminar</button>
                </div>
              )}
            </Panel>
          ))}
        </div>
      )}

      {edit && (
        <Panel className="p-5 mt-4">
          <p className="text-sm font-medium mb-3">{edit.id ? 'Editar grupo' : 'Nuevo grupo'}</p>
          <div className="mb-3">
            <Input placeholder="Nombre del grupo" value={edit.nombre} onChange={(e) => { setErrNombre(false); setEdit({ ...edit, nombre: e.target.value }) }} style={errNombre ? { borderColor: 'var(--danger)' } : undefined} />
            {errNombre && <p className="text-xs mt-1" style={{ color: 'var(--danger)' }}>Falta poner el nombre del grupo.</p>}
          </div>
          <SelectorModelos modelos={modelos} value={edit.modelos} onChange={(v) => setEdit({ ...edit, modelos: v })} />
          <div className="flex gap-2">
            <Button
              onClick={async () => {
                if (!edit.nombre.trim()) { setErrNombre(true); return }
                const payload = { nombre: edit.nombre.trim(), modelos: edit.modelos }
                if (edit.id) await supabase.from('shift_groups').update(payload).eq('id', edit.id)
                else await supabase.from('shift_groups').insert([{ ...payload, esquema: 'General', activo: true }])
                setEdit(null); load()
              }}
            >
              Guardar
            </Button>
            <Button variant="ghost" onClick={() => { setEdit(null); setErrNombre(false) }}>Cancelar</Button>
          </div>
        </Panel>
      )}
    </div>
  )
}
