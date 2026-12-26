import ResumenReelsCaja from '../components/ResumenReelsCaja'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { PERMISO_PLANES_MARCAR_MODELO, PERMISO_PLANES_MARCAR_ASISTENTE } from '../lib/navigation'
import { Panel } from '../components/ui'
import CopyButton from '../components/CopyButton'
import { textoPlan, textoDia, textoPeriodo } from './IGPlans'
import EjemploAdjunto from '../components/EjemploAdjunto'
import { ejemplosDe } from '../lib/planVideos'
import VideoReel from '../components/VideoReel'
import TextoConLinks from '../components/TextoConLinks'
import ImagenesReel from '../components/ImagenesReel'

const nOrigen = (id) => (id === 'ganador' ? 'Ganador' : 'Nuevo')
const nTipo = (id) => (id === 'marca_personal' ? 'Marca personal' : 'Sugerente')
const esUrl = (t) => /^https?:\/\//i.test(String(t || '').trim())

// Contenido de una planificación en solo lectura (se muestra desplegado dentro de la lista)
// paraModelo: la modelo solo ve la planificación (el «hecho» y el «No realizado» los marca el equipo). paraAsistente: el asistente la ve sin marcar nada ni ver los «hechos». Sin ninguno (admin, manager, planner): ve los «hechos» y puede marcarlos a mano.
export default function PlanContenido({ plan, usuario, linkPlan, paraModelo = false, paraAsistente = false, onHechos = null, onNoRealizado = null, soloAireLibre = false }) {
  const texto = useMemo(() => textoPlan(plan, usuario || 'cuenta'), [plan, usuario])
  const { hasAnyRole, puedeVer } = useAuth()
  const puedeMarcarManual = !paraModelo && !paraAsistente && hasAnyRole(['admin', 'planner', 'ig_manager']) // admin, manager y planificador pueden marcar «hecho» uno a uno, como la modelo
  // Por defecto la modelo y el asistente solo consultan; el admin puede darles el marcado en Equipo → Permisos
  const permModelo = paraModelo && puedeVer(PERMISO_PLANES_MARCAR_MODELO, [])
  const permAsist = paraAsistente && puedeVer(PERMISO_PLANES_MARCAR_ASISTENTE, [])
  const puedeNoReal = puedeMarcarManual || permModelo
  const [editados, setEditados] = useState({}) // { 'dia:reel': fecha } reels subidos (solo si el asistente tiene permiso de marcar)
  const lbl = { color: 'var(--text-muted)' }
  // Reels marcados como hechos por la modelo: ella los marca; el equipo los ve
  const [hechos, setHechos] = useState({}) // { 'dia:reel': fecha }
  const [errHecho, setErrHecho] = useState('')
  // «No realizado»: la modelo explica por escrito por qué no ha podido hacer un reel. { 'dia:reel': { motivo, at } }
  const [noReal, setNoReal] = useState({})
  const [motivoAbierto, setMotivoAbierto] = useState(null) // clave del reel cuyo cuadro de motivo está abierto
  const [motivoTexto, setMotivoTexto] = useState('')
  const [guardandoNR, setGuardandoNR] = useState(false)
  const cargarNoReal = () => {
    if (paraAsistente) return Promise.resolve()
    const q = paraModelo ? supabase.rpc('mis_reels_no_realizados') : supabase.from('plan_reels_no_realizados').select('plan_id, dia, reel, motivo, marcado_at').eq('plan_id', plan.id)
    return Promise.resolve(q).then(({ data }) => {
      if (!data) return
      const m = {}; data.filter((h) => h.plan_id === plan.id).forEach((h) => { m[h.dia + ':' + h.reel] = { motivo: h.motivo, at: h.marcado_at } }); setNoReal(m)
    }).catch(() => {})
  }
  useEffect(() => { cargarNoReal() }, [plan.id, paraModelo, paraAsistente]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let vivo = true
    if (paraAsistente) return undefined   // el asistente no ve los «hechos» de la modelo
    const q = paraModelo ? supabase.rpc('mis_reels_hechos') : supabase.from('plan_reels_hechos').select('plan_id, dia, reel, hecho_at').eq('plan_id', plan.id)
    Promise.resolve(q).then(({ data }) => {
      if (!vivo) return
      const m = {}; (data || []).filter((h) => h.plan_id === plan.id).forEach((h) => { m[h.dia + ':' + h.reel] = h.hecho_at }); setHechos(m)
    }).catch(() => {})
    return () => { vivo = false }
  }, [plan.id, paraModelo, paraAsistente])
  // Reels «subidos»: solo existen si al asistente se le ha dado el permiso de marcarlos
  useEffect(() => {
    if (paraModelo || !(permAsist || puedeMarcarManual)) return undefined
    let vivo = true
    Promise.resolve(supabase.from('plan_reels_editados').select('plan_id, dia, reel, editado_at').eq('plan_id', plan.id)).then(({ data }) => {
      if (!vivo || !data) return
      const m = {}; data.forEach((h) => { m[h.dia + ':' + h.reel] = h.editado_at }); setEditados(m)
    }).catch(() => {})
    return () => { vivo = false }
  }, [plan.id, paraModelo, permAsist, puedeMarcarManual])
  // El equipo ve los checks casi en directo: se refrescan solos mientras la planificación está abierta
  useEffect(() => {
    if (paraModelo) return undefined
    const t = setInterval(() => {
      if (!paraAsistente) Promise.resolve(supabase.from('plan_reels_hechos').select('plan_id, dia, reel, hecho_at').eq('plan_id', plan.id)).then(({ data }) => {
        if (!data) return
        const m = {}; data.forEach((h) => { m[h.dia + ':' + h.reel] = h.hecho_at }); setHechos(m)
      }).catch(() => {})
      cargarNoReal()
    }, 20000)
    return () => clearInterval(t)
  }, [plan.id, paraModelo, paraAsistente])
  // Con permiso (Equipo → Permisos), el asistente marca «subido» y la modelo marca «hecho»
  async function marcarEditado(di, ri) {
    const k = di + ':' + ri; const ya = !!editados[k]
    setErrHecho('')
    setEditados((h) => { const n = { ...h }; if (ya) delete n[k]; else n[k] = new Date().toISOString(); return n })
    const { error } = await supabase.rpc('marcar_reel_editado', { p_plan: plan.id, p_dia: di, p_reel: ri, p_editado: !ya })
    if (error) { setErrHecho('No se pudo guardar el cambio: ' + (/permiso|permission|policy/i.test(error.message || '') ? 'no tienes permiso para marcar reels.' : 'inténtalo de nuevo.')); setEditados((h) => { const n = { ...h }; if (ya) n[k] = new Date().toISOString(); else delete n[k]; return n }) }
    else if (onHechos) onHechos(plan.id, k, !ya)
  }
  async function marcar(di, ri) {
    const k = di + ':' + ri; const ya = !!hechos[k]
    setErrHecho('')
    if (!ya && noReal[k]) {   // pasa de «No realizado» a «Hecho»: se quita el motivo
      setNoReal((n0) => { const n = { ...n0 }; delete n[k]; return n })
      Promise.resolve(supabase.rpc('marcar_reel_no_realizado', { p_plan: plan.id, p_dia: di, p_reel: ri, p_motivo: '', p_activo: false })).catch(() => {})
      if (onNoRealizado) onNoRealizado(plan.id, k, false)
    }
    setHechos((h) => { const n = { ...h }; if (ya) delete n[k]; else n[k] = new Date().toISOString(); return n })
    const { error } = await supabase.rpc('marcar_reel_hecho', { p_plan: plan.id, p_dia: di, p_reel: ri, p_hecho: !ya })
    if (error) { setErrHecho('No se pudo guardar el cambio: ' + (/permiso|permission|policy/i.test(error.message || '') ? 'no tienes permiso para marcar reels.' : 'inténtalo de nuevo.')); setHechos((h) => { const n = { ...h }; if (ya) n[k] = new Date().toISOString(); else delete n[k]; return n }) }
    else if (onHechos) onHechos(plan.id, di + ':' + ri, !ya)
  }
  // Marcado manual del equipo (admin y planificador): hace lo mismo que cuando lo marca la modelo
  async function marcarManual(di, ri) {
    const k = di + ':' + ri; const ya = !!hechos[k]
    setErrHecho('')
    const quitabaNoReal = !ya && !!noReal[k]
    if (quitabaNoReal) setNoReal((n0) => { const n = { ...n0 }; delete n[k]; return n })
    setHechos((h) => { const n = { ...h }; if (ya) delete n[k]; else n[k] = new Date().toISOString(); return n })
    const { error } = await supabase.rpc('marcar_reel_hecho_equipo', { p_plan: String(plan.id), p_dia: di, p_reel: ri, p_hecho: !ya })
    if (error) {
      setErrHecho(/marcar_reel_hecho_equipo|function|schema cache/i.test(error.message || '') ? 'Falta ejecutar el SQL del lote 364 en Supabase (marcar hechos a mano).' : 'No se pudo guardar el cambio: ' + (error.message || 'inténtalo de nuevo.'))
      setHechos((h) => { const n = { ...h }; if (ya) n[k] = new Date().toISOString(); else delete n[k]; return n })
      if (quitabaNoReal) cargarNoReal()
      return
    }
    if (onHechos) onHechos(plan.id, k, !ya)
    if (quitabaNoReal && onNoRealizado) onNoRealizado(plan.id, k, false)
  }
  function abrirMotivo(k) { setErrHecho(''); setMotivoTexto(noReal[k]?.motivo || ''); setMotivoAbierto(k) }
  async function guardarNoReal(di, ri) {
    const k = di + ':' + ri; const motivo = motivoTexto.trim()
    if (!motivo) { setErrHecho('Escribe por qué no has podido hacerlo.'); return }
    setGuardandoNR(true); setErrHecho('')
    const { error } = await supabase.rpc(paraModelo ? 'marcar_reel_no_realizado' : 'marcar_reel_no_realizado_equipo', { p_plan: paraModelo ? plan.id : String(plan.id), p_dia: di, p_reel: ri, p_motivo: motivo, p_activo: true })
    setGuardandoNR(false)
    if (error) { setErrHecho(/marcar_reel_no_realizado_equipo|function|schema cache/i.test(error.message || '') ? 'Falta ejecutar el SQL del lote 372 en Supabase (marcar «No realizado»).' : 'No se pudo guardar: ' + (error.message || 'inténtalo de nuevo.')); return }
    const eraHecho = !!hechos[k]
    setNoReal((n0) => ({ ...n0, [k]: { motivo, at: new Date().toISOString() } }))
    if (eraHecho) { setHechos((h) => { const n = { ...h }; delete n[k]; return n }); if (onHechos) onHechos(plan.id, k, false) }
    setMotivoAbierto(null); setMotivoTexto('')
    if (onNoRealizado) onNoRealizado(plan.id, k, true)
  }
  async function quitarNoReal(di, ri) {
    const k = di + ':' + ri; const antes = noReal[k]
    setErrHecho('')
    setNoReal((n0) => { const n = { ...n0 }; delete n[k]; return n })
    const { error } = await supabase.rpc(paraModelo ? 'marcar_reel_no_realizado' : 'marcar_reel_no_realizado_equipo', { p_plan: paraModelo ? plan.id : String(plan.id), p_dia: di, p_reel: ri, p_motivo: '', p_activo: false })
    if (error) { setErrHecho('No se pudo guardar el cambio. Inténtalo de nuevo.'); setNoReal((n0) => ({ ...n0, [k]: antes })) }
    else if (onNoRealizado) onNoRealizado(plan.id, k, false)
  }
  const fmtH = (ts) => new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  const total = (plan.dias || []).reduce((a, d) => a + (d.reels?.length || 0), 0)
  const hechosN = Object.keys(hechos).length
  const noRealN = Object.keys(noReal).length
  const hecho = (k) => !paraAsistente && !!hechos[k]   // reel «hecho» (lo marca el equipo; el asistente no ve los hechos)
  return (
    <div>
      {total > 0 && (
        <p className="text-sm mb-3 flex flex-wrap gap-x-5 gap-y-1" data-progreso>
          {!paraAsistente && <span data-progreso-hechos>✅ {paraModelo ? 'Reels hechos' : 'Hechos por la modelo'}: <strong>{hechosN}/{total}</strong></span>}
          {(permAsist || Object.keys(editados).length > 0) && !paraModelo && <span data-progreso-editados>⬆️ Subidos: <strong>{Object.keys(editados).length}/{total}</strong></span>}
          {!paraAsistente && noRealN > 0 && <span data-progreso-no-realizados style={{ color: 'var(--warning, #d97706)' }}>🚫 No realizados: <strong>{noRealN}</strong></span>}
        </p>
      )}
      {errHecho && <p className="text-sm mb-2" style={{ color: 'var(--danger)' }}>{errHecho}</p>}
      <div className="flex flex-wrap gap-2 mb-3">
        <CopyButton text={texto} label="📋 Copiar texto" variant="primary" />   {/* lo principal: el texto (con los links de los videos) que se manda a la modelo */}
        {!paraModelo && !paraAsistente && <CopyButton text={linkPlan} label="🔗 Copiar link de esta planificación" />}
      </div>
      {(plan.periodo_desde || plan.periodo_hasta) && <p className="text-sm mb-3">📅 <strong>Planificación del</strong> {textoPeriodo(plan)}</p>}
      {plan.reglas?.trim() && (
        <Panel className="p-4 mb-4">
          <p className="text-xs mb-1" style={lbl}>Reglas / avisos</p>
          <p className="text-sm whitespace-pre-wrap"><TextoConLinks texto={plan.reglas} /></p>
        </Panel>
      )}
      <ResumenReelsCaja dias={plan.dias} titulo="Resumen de reels" marca="data-resumen-vista" />

      <div className="space-y-4">
        {soloAireLibre && <p className="text-sm rounded-md px-3 py-2" data-filtro-aire-libre style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent)' }}>🌳 Mostrando solo los reels que se graban al aire libre.</p>}
        {(plan.dias || []).map((d, di) => (soloAireLibre && !(d.reels || []).some((r) => r.aire_libre) ? null : (
          <Panel key={di} className="p-4">
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <p className="font-medium">Día {di + 1}</p>
              <CopyButton text={textoDia(d, di)} label={`Copiar día ${di + 1}`} />
            </div>
            <div className="space-y-3">
              {(d.reels || []).map((r, ri) => (soloAireLibre && !r.aire_libre ? null : (
                <div key={ri} className="rounded-md p-3 text-sm" style={{ background: 'var(--panel-alt)', border: `1px solid ${noReal[di + ':' + ri] && !paraAsistente ? 'var(--warning, #d97706)' : hecho(di + ':' + ri) ? 'var(--success, #30a46c)' : 'var(--border)'}` }}>
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                    <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--gold, var(--accent))' }}>
                      {hecho(di + ':' + ri) ? '✅ ' : ''}<span data-num-reel={`${di + 1}.${ri + 1}`}>{di + 1}.{ri + 1}</span> · {nOrigen(r.origen)} · {nTipo(r.tipo)}{r.fuente === 'original' ? ' · 💡 Idea original' : ''}{r.prueba ? ' · 🧪 Prueba' : ''}{r.aire_libre ? ' · 🌳 Al aire libre' : ''}
                    </p>
                    {paraModelo || paraAsistente ? null : (
                      <span className="flex items-center gap-2 flex-wrap">
                        <span data-check-modelo={di + ':' + ri} className="text-xs px-2 py-0.5 rounded-full" style={hechos[di + ':' + ri] ? { background: 'var(--success, #30a46c)', color: '#fff' } : { border: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                          {hechos[di + ':' + ri] ? `✓ Modelo: hecho · ${fmtH(hechos[di + ':' + ri])}` : '☐ Modelo: pendiente'}
                        </span>
                        {editados[di + ':' + ri] && <span data-check-editado={di + ':' + ri} className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'var(--success, #30a46c)', color: '#fff' }}>{`✓ Subido · ${fmtH(editados[di + ':' + ri])}`}</span>}
                        {noReal[di + ':' + ri] && <span data-no-realizado-equipo={di + ':' + ri} className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'var(--warning, #d97706)', color: '#fff' }}>🚫 No realizado · {fmtH(noReal[di + ':' + ri].at)}</span>}
                      </span>
                    )}
                  </div>
                  {r.tematica?.trim() && <p className="mb-1">🎯 <strong>Temática:</strong> <TextoConLinks texto={r.tematica} /></p>}
                  {r.fuente === 'original' && r.idea?.trim() && (
                    <div className="rounded-md p-3 mb-2 whitespace-pre-wrap" style={{ border: '1px solid var(--gold, var(--accent))', background: 'var(--accent-soft)' }} data-idea-vista>
                      <p className="text-xs font-semibold mb-1" style={{ color: 'var(--gold, var(--accent))' }}>💡 Idea original</p>
                      <TextoConLinks texto={r.idea} />
                    </div>
                  )}
                  {r.fuente !== 'original' && r.link?.trim() && (
                    <p className="mb-1 flex items-center gap-2 flex-wrap">
                      <span>🔗</span>
                      {esUrl(r.link)
                        ? <a href={r.link.trim()} target="_blank" rel="noopener noreferrer" className="underline break-all" style={{ color: 'var(--accent)' }}>{r.link.trim()}</a>
                        : <span className="break-all">{r.link.trim()}</span>}
                      <CopyButton text={r.link.trim()} label="Copiar link" />
                    </p>
                  )}
                  {r.video?.path && <VideoReel video={r.video} soloLectura />}
                  <ImagenesReel imagenes={r.imagenes || []} />
                  {(paraModelo || paraAsistente) && r.aire_libre && (
                    <p className="mt-2 mb-1 text-sm font-medium rounded-md px-3 py-2" data-lugar-reel="aire_libre"
                      style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}>
                      🌳 Este reel se graba al aire libre
                    </p>
                  )}
                  {r.gancho?.trim() && <p className="mb-1 mt-1 whitespace-pre-wrap">🎣 <TextoConLinks texto={r.gancho} /></p>}
                  <EjemploAdjunto clave="ej_gancho" etiqueta="gancho" adjunto={r.ej_gancho} />
                  {r.texto?.trim() && <p className="whitespace-pre-wrap">📝 <TextoConLinks texto={r.texto} /></p>}
                  <EjemploAdjunto clave="ej_texto" etiqueta="indicaciones" adjunto={r.ej_texto} />
                  {r.edicion?.trim() && <p className="whitespace-pre-wrap mt-1">📹 <strong>Edición:</strong> <TextoConLinks texto={r.edicion} /></p>}
                  <EjemploAdjunto clave="ej_edicion" etiqueta="edición" adjunto={r.ej_edicion} />
                  {!r.tematica?.trim() && !r.link?.trim() && !r.idea?.trim() && !(r.imagenes || []).length && !r.gancho?.trim() && !r.texto?.trim() && !r.edicion?.trim() && !r.video?.path && !ejemplosDe(r).length && <p style={lbl}>Sin contenido todavía.</p>}
                  {!paraModelo && !paraAsistente && !puedeMarcarManual && noReal[di + ':' + ri] && (
                    <div className="rounded-md p-3 mt-2 whitespace-pre-wrap" data-motivo-no-realizado={di + ':' + ri} style={{ border: '1px solid var(--warning, #d97706)', background: 'var(--panel)' }}>
                      <p className="text-xs font-semibold mb-1" style={{ color: 'var(--warning, #d97706)' }}>🚫 Motivo de la modelo por el que no se hizo</p>
                      {noReal[di + ':' + ri].motivo}
                    </div>
                  )}
                  {puedeMarcarManual && (
                    <div className="mt-3 flex items-center gap-2 flex-wrap">
                      <button type="button" onClick={() => marcarManual(di, ri)} data-hecho-manual={di + ':' + ri} className="text-xs font-medium px-3 py-1.5 rounded-full"
                        style={{ background: hechos[di + ':' + ri] ? 'var(--success, #30a46c)' : 'transparent', color: hechos[di + ':' + ri] ? '#fff' : 'var(--text)', border: '1px solid var(--success, #30a46c)' }}
                        title={hechos[di + ':' + ri] ? 'Pulsa para desmarcarlo' : 'Márcalo como hecho en nombre de la modelo'}>
                        {hechos[di + ':' + ri] ? `✓ Hecho (manual) · ${fmtH(hechos[di + ':' + ri])} · desmarcar` : '✋ Marcar como hecho (manual)'}
                      </button>
                    </div>
                  )}
                  {permModelo && <div className="mt-3"><button type="button" onClick={() => marcar(di, ri)} data-hecho={di + ':' + ri} className="text-base font-medium px-4 py-3 rounded-full w-full"
                        style={{ background: hechos[di + ':' + ri] ? 'var(--success, #30a46c)' : 'transparent', color: hechos[di + ':' + ri] ? '#fff' : 'var(--text)', border: '1px solid var(--success, #30a46c)' }}>
                        {hechos[di + ':' + ri] ? `✓ Hecho · ${fmtH(hechos[di + ':' + ri])}` : 'Marcar como hecho'}
                      </button></div>}
                  {puedeNoReal && <div className="mt-3">
                      {motivoAbierto === di + ':' + ri ? (
                        <div className="mt-2 rounded-md p-3" data-no-realizado-form={di + ':' + ri} style={{ border: '1px solid var(--warning, #d97706)', background: 'var(--panel)' }}>
                          <label className="text-sm font-medium block mb-1">¿Por qué no se ha podido hacer este reel?</label>
                          <textarea rows={3} autoFocus value={motivoTexto} onChange={(e) => setMotivoTexto(e.target.value)} data-no-realizado-motivo={di + ':' + ri}
                            placeholder="Motivo (ej.: la modelo estará fuera de casa, no tiene el material…)"
                            className="w-full rounded-md px-3 py-2 text-base" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }} />
                          <div className="flex gap-2 mt-2">
                            <button type="button" onClick={() => guardarNoReal(di, ri)} disabled={guardandoNR || !motivoTexto.trim()} data-no-realizado-guardar={di + ':' + ri}
                              className="flex-1 text-base font-medium px-4 py-3 rounded-full" style={{ background: 'var(--warning, #d97706)', color: '#fff', opacity: guardandoNR || !motivoTexto.trim() ? 0.5 : 1 }}>{guardandoNR ? 'Guardando…' : 'Guardar'}</button>
                            <button type="button" onClick={() => { setMotivoAbierto(null); setMotivoTexto('') }} data-no-realizado-cancelar className="text-base px-4 py-3 rounded-full" style={{ border: '1px solid var(--border)', color: 'var(--text-muted)' }}>Cancelar</button>
                          </div>
                        </div>
                      ) : noReal[di + ':' + ri] ? (
                        <div className="mt-2 rounded-md p-3 text-sm" data-no-realizado={di + ':' + ri} style={{ border: '1px solid var(--warning, #d97706)', background: 'var(--panel)' }}>
                          <p className="font-medium" style={{ color: 'var(--warning, #d97706)' }}>🚫 No realizado · {fmtH(noReal[di + ':' + ri].at)}</p>
                          <p className="whitespace-pre-wrap mt-1">{noReal[di + ':' + ri].motivo}</p>
                          <div className="flex gap-4 mt-2">
                            <button type="button" onClick={() => abrirMotivo(di + ':' + ri)} data-no-realizado-editar className="text-sm underline" style={{ color: 'var(--accent)' }}>Editar motivo</button>
                            <button type="button" onClick={() => quitarNoReal(di, ri)} data-no-realizado-quitar className="text-sm underline" style={{ color: 'var(--text-muted)' }}>Quitar «No realizado»</button>
                          </div>
                        </div>
                      ) : (
                        <button type="button" onClick={() => abrirMotivo(di + ':' + ri)} data-no-realizado-btn={di + ':' + ri} className="text-xs font-medium px-3 py-1.5 rounded-full"
                          style={{ background: 'transparent', color: 'var(--text)', border: '1px solid var(--warning, #d97706)' }}>🚫 No realizado</button>
                      )}</div>}
                  {permAsist && <div className="mt-3"><button type="button" onClick={() => marcarEditado(di, ri)} data-editado={di + ':' + ri} className="text-base font-medium px-4 py-3 rounded-full w-full"
                        style={{ background: editados[di + ':' + ri] ? 'var(--success, #30a46c)' : 'transparent', color: editados[di + ':' + ri] ? '#fff' : 'var(--text)', border: '1px solid var(--success, #30a46c)' }}>
                        {editados[di + ':' + ri] ? `✓ Subido · ${fmtH(editados[di + ':' + ri])}` : 'Marcar como subido'}
                      </button></div>}
                </div>
              )))}
            </div>
          </Panel>
        )))}
      </div>
    </div>
  )
}
