import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { actualizarEnlacesSLT, enVivoSLT, datosCrudosSLT } from '../lib/slt'
import { Panel, Button, Input, Select, PageHeader } from '../components/ui'
import { coincidePalabras } from '../lib/buscar'
import { BusquedaContext, R } from '../components/Resaltar'
import ScrollSuperior from '../components/ScrollSuperior'
import { etiquetaModelo } from '../lib/modelPhotos'
import { normalizarUrl, textoUrl, urlSegura, resolverUrls } from '../lib/urlPublicaSLT'

const n0 = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('es-ES', { maximumFractionDigits: 0 }))
const pct = (a, b) => (b > 0 ? (a / b * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + '%' : '—')
const fCorta = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '')
const hoyISO = () => new Date().toISOString().slice(0, 10)
const sumarDias = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const hace = (d) => { if (!d) return 'nunca'; const seg = Math.floor((Date.now() - new Date(d).getTime()) / 1000); if (seg < 60) return `hace ${Math.max(seg, 0)} s`; const min = Math.floor(seg / 60); return min < 1 ? 'hace un momento' : min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.floor(min / 60)} h` : `hace ${Math.floor(min / 1440)} d` }
const RANGOS = [['hoy', 'Hoy'], ['7', 'Últimos 7 días'], ['30', 'Últimos 30 días'], ['60', 'Últimos 60 días']]
const desdeDe = (r) => (r === 'hoy' ? hoyISO() : sumarDias(hoyISO(), -(Number(r) - 1)))

export default function SltLinks({ embebido = false }) {
  const { hasAnyRole, nivelIG } = useAuth()
  const puedeAsignar = nivelIG('enlaces').gestion   // Equipo → Permisos → Cuentas de Instagram → Enlaces de SLT → Gestión total (por defecto, admin y Manager de Instagram)
  const esAdmin = hasAnyRole(['admin'])
  const [obsoletas, setObsoletas] = useState(0)   // páginas/enlaces guardados que SLT ya no devuelve (se ocultan)
  const [crudo, setCrudo] = useState(null)       // diagnóstico: lo que SLT manda tal cual
  const [crudoBusy, setCrudoBusy] = useState(false)
  const [crudoErr, setCrudoErr] = useState('')
  const [crudoCopiado, setCrudoCopiado] = useState(false)
  const [cuentas, setCuentas] = useState([])
  const [paginas, setPaginas] = useState([])
  const [enlaces, setEnlaces] = useState([])
  const [diarios, setDiarios] = useState([])
  const [porLink, setPorLink] = useState([])
  const [estado, setEstado] = useState(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [rango, setRango] = useState('7')
  const [abierta, setAbierta] = useState(null)
  const [filtro, setFiltro] = useState('todas') // todas | sin_asignar
  const [vivo, setVivo] = useState(true)
  const [ultimoTick, setUltimoTick] = useState(null)
  const [tickErr, setTickErr] = useState('')
  const [, setReloj] = useState(0)
  const tickRef = useRef(false)

  async function cargar() {
    const [acc, pg, lk, pd, ld, st] = await Promise.all([
      supabase.from('instagram_accounts').select('id, username, bio_link, models!model_id(stage_name)').order('username'),
      supabase.from('slt_pages').select('*').order('slug'),
      supabase.from('slt_links').select('*'),
      supabase.from('slt_page_daily').select('*').gte('day', sumarDias(hoyISO(), -61)).limit(20000),
      supabase.from('slt_link_daily').select('*').gte('day', sumarDias(hoyISO(), -61)).limit(20000),
      supabase.from('slt_estado').select('ultima_sync, resumen').eq('id', 1).maybeSingle(),
    ])
    const fallo = [pg, lk, pd, ld, st].find((r) => r.error)
    if (fallo) setErr(/slt_/.test(fallo.error.message) ? 'Falta ejecutar la migración 84 en Supabase.' : fallo.error.message)
    else setErr('')
    // Lo que ya no existe en SLT no se enseña: cada lectura marca (synced_at) lo que SLT devuelve, así que lo que se quedó con una marca
    // anterior a la última lectura es una página/enlace que se borró o se cambió en SLT. (La función de Supabase los borra del todo.)
    const vigentes = (filas, grupo) => {
      const lista = (filas || []).filter(grupo)
      const ultima = lista.reduce((m, x) => (x.synced_at && x.synced_at > m ? x.synced_at : m), '')
      return { ok: ultima ? lista.filter((x) => x.synced_at && x.synced_at >= ultima) : lista, ultima }
    }
    const pv = vigentes(pg.data, () => true)
    const lv = vigentes(lk.data, (l) => l.tipo !== 'poplink'), pl = vigentes(lk.data, (l) => l.tipo === 'poplink')
    const enlacesVigentes = [...lv.ok, ...pl.ok]
    setObsoletas((pg.data || []).length - pv.ok.length + (lk.data || []).length - enlacesVigentes.length)
    setCuentas(acc.data || []); setPaginas(pv.ok); setEnlaces(enlacesVigentes)
    setDiarios(pd.data || []); setPorLink(ld.data || []); setEstado(st.data || null)
    setLoading(false)
    return st.data || null
  }

  async function actualizar(forzar, silencioso = false) {
    setBusy(true); if (!silencioso) setMsg('')
    try {
      const r = await actualizarEnlacesSLT(forzar)
      await cargar()
      if (!silencioso) {
        const s = r.resumen || {}
        setMsg(r.en_cache ? 'Ya estaba al día (se actualizó hace menos de 5 minutos).'
          : `✓ Actualizado: ${s.paginas ?? 0} páginas, ${s.enlaces ?? 0} enlaces, ${s.eventos ?? 0} clicks recientes leídos.${s.sin_asignar ? ` ${s.sin_asignar} página(s) sin cuenta asignada.` : ''}${s.paginas_borradas || s.enlaces_borrados ? ` Se han borrado ${s.paginas_borradas || 0} página(s) y ${s.enlaces_borrados || 0} enlace(s) que ya no existen en SLT.` : ''}${s.avisos?.length ? ' · ' + s.avisos.join(' · ') : ''}`)
      }
    } catch (e) {
      setMsg(/Failed to send|not found|404|FunctionsFetch/i.test(e.message) ? 'No se encuentra la función «slt-links» en Supabase: hay que crearla (mira el LEEME del lote).' : e.message)
    }
    setBusy(false)
  }

  // Tiempo real: cada 45 s (con la pestaña a la vista) se pide a SLT solo lo nuevo; además, si cambian los números
  // guardados (porque lo ha lanzado otra persona) la pantalla se refresca sola.
  async function tick() {
    if (tickRef.current || document.hidden) return
    tickRef.current = true
    try {
      await enVivoSLT(); await cargar(); setUltimoTick(Date.now()); setTickErr('')
    } catch (e) {
      const m = e.message || ''
      setTickErr(/Failed to send|not found|404|FunctionsFetch/i.test(m) ? 'No se encuentra la función «slt-links» en Supabase (mira el LEEME del lote).' : m)
      if (/limitado|300|429/i.test(m)) setVivo(false) // límite de SLT: se pausa para no empeorarlo
    }
    tickRef.current = false
  }

  useEffect(() => { cargar() }, [])
  useEffect(() => {
    if (!vivo) return undefined
    tick()
    const id = setInterval(tick, 45000)
    const alVolver = () => { if (!document.hidden) tick() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', alVolver) }
  }, [vivo])
  useEffect(() => {
    let t = null
    const programar = () => { if (tickRef.current) return; clearTimeout(t); t = setTimeout(() => cargar(), 1500) }
    const canal = supabase.channel('slt-enlaces')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slt_page_daily' }, programar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slt_pages' }, programar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slt_links' }, programar)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slt_link_daily' }, programar)
      .subscribe()
    return () => { clearTimeout(t); supabase.removeChannel(canal) }
  }, [])
  useEffect(() => { const id = setInterval(() => setReloj((x) => x + 1), 5000); return () => clearInterval(id) }, [])

  const desde = desdeDe(rango)
  const cuentaDe = useMemo(() => new Map(cuentas.map((c) => [c.id, c])), [cuentas])
  const enRango = (d) => d >= desde

  const filas = useMemo(() => paginas.map((p) => {
    const dias = diarios.filter((d) => d.page_id === p.page_id && enRango(d.day))
    const vistas = dias.reduce((t, d) => t + (d.views || 0), 0)
    const clicks = dias.reduce((t, d) => t + (d.clicks || 0), 0)
    const conVis = dias.filter((d) => d.visitors !== null && d.visitors !== undefined)
    const visitantes = conVis.length ? conVis.reduce((t, d) => t + d.visitors, 0) : null
    const serie = []
    for (let d = desde; d <= hoyISO(); d = sumarDias(d, 1)) {
      const x = dias.find((y) => y.day === d); serie.push({ dia: fCorta(d), Vistas: x?.views || 0, Clicks: x?.clicks || 0 })
    }
    return { ...p, vistas, clicks, visitantes, serie }
  }).sort((a, b) => b.clicks - a.clicks || b.vistas - a.vistas), [paginas, diarios, rango])

  // ¿existe ya la columna url_publica? (si no, falta ejecutar el SQL 165)
  const hayColumnaUrl = paginas.length === 0 || 'url_publica' in paginas[0]
  const hayColumnaRaw = paginas.length === 0 || 'raw' in paginas[0]
  const urls = useMemo(() => resolverUrls(paginas, cuentas), [paginas, cuentas])   // link real de cada web: el escrito a mano o el «Link bio» de la cuenta asignada
  const urlDe = (f) => urls.get(f.page_id)?.url || null
  const [busca, setBusca] = useState('')
  const visibles = filas.filter((f) => (filtro === 'todas' || !f.account_id) && (!busca.trim() || coincidePalabras(busca, [...Object.values(f).filter((v) => typeof v === 'string'), cuentaDe.get(f.account_id)?.username, cuentaDe.get(f.account_id)?.models?.stage_name, urlDe(f)])))
  const tot = useMemo(() => {
    const vistas = filas.reduce((t, f) => t + f.vistas, 0)
    const clicks = filas.reduce((t, f) => t + f.clicks, 0)
    const vis = filas.filter((f) => f.visitantes !== null)
    return { vistas, clicks, visitantes: vis.length ? vis.reduce((t, f) => t + f.visitantes, 0) : null }
  }, [filas])

  const clicksDe = (linkId) => {
    const ds = porLink.filter((d) => d.link_id === linkId && enRango(d.day))
    return { clicks: ds.reduce((t, d) => t + (d.clicks || 0), 0), humanos: ds.reduce((t, d) => t + (d.clicks_humanos || 0), 0) }
  }
  const primerDiaDetalle = useMemo(() => porLink.reduce((m, d) => (!m || d.day < m ? d.day : m), ''), [porLink])
  const poplinks = enlaces.filter((l) => l.tipo === 'poplink').map((l) => ({ ...l, ...clicksDe(l.link_id) })).sort((a, b) => b.clicks - a.clicks)

  async function asignar(tabla, id, campo, cuenta) {
    const { error } = await supabase.from(tabla).update({ account_id: cuenta || null }).eq(campo, id)
    if (error) { setMsg('No se pudo asignar: ' + error.message); return }
    await cargar()
  }
  // Guarda el link real de una página (vacío = quitarlo). Devuelve un texto de error o '' si fue bien.
  async function guardarUrl(pageId, texto) {
    const r = normalizarUrl(texto)
    if (!r.ok) return r.error
    const { data, error } = await supabase.from('slt_pages').update({ url_publica: r.url }).eq('page_id', pageId).select('page_id')
    if (error) return /url_publica/.test(error.message) ? 'Falta ejecutar el SQL 165 en Supabase.' : 'No se pudo guardar: ' + error.message
    if (!data || data.length === 0) return 'No se guardó: tu usuario no tiene permiso para cambiarlo (solo admin e IG manager).'
    await cargar()
    return ''
  }
  async function verCrudo() {
    setCrudoBusy(true); setCrudoErr(''); setCrudoCopiado(false)
    try { setCrudo(await datosCrudosSLT()) } catch (e) { setCrudo(null); setCrudoErr(e.message) }
    setCrudoBusy(false)
  }
  async function copiarCrudo() {
    try { await navigator.clipboard.writeText(JSON.stringify(crudo, null, 2)); setCrudoCopiado(true) } catch { setCrudoErr('No se pudo copiar: selecciona el texto y cópialo a mano.') }
  }
  const selCuenta = (valor, onChange) => (
    <select value={valor || ''} onChange={(e) => onChange(e.target.value)} disabled={!puedeAsignar} onClick={(e) => e.stopPropagation()}
      className="rounded px-2 py-1 text-xs max-w-[190px]" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }}>
      <option value="">— Sin asignar —</option>
      {cuentas.map((c) => <option key={c.id} value={c.id}>@{String(c.username || '').replace(/^@/, '')}{c.models?.stage_name ? ` · ${etiquetaModelo(c.models.stage_name)}` : ''}</option>)}
    </select>
  )
  const th = (t, extra = '') => <th key={t} className={`text-left px-3 py-2 font-medium whitespace-nowrap ${extra}`} style={{ color: 'var(--text-muted)' }}>{t}</th>
  const sinAsignar = filas.filter((f) => !f.account_id).length

  return (
    <div>
      {embebido
        ? <div className="flex justify-end mb-4"><Button onClick={() => actualizar(true)} disabled={busy}>{busy ? 'Actualizando…' : '🔄 Actualizar desde SLT'}</Button></div>
        : <PageHeader title="Enlaces de SLT" subtitle="Vistas y clicks de los enlaces de cada cuenta, leídos de SLT."
          action={<Button onClick={() => actualizar(true)} disabled={busy}>{busy ? 'Actualizando…' : '🔄 Actualizar desde SLT'}</Button>} />}

      {esAdmin && (
        <div className="mb-4">
          <button type="button" data-slt-crudo-boton onClick={verCrudo} disabled={crudoBusy} className="px-3 py-1.5 rounded-md text-xs" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }}>{crudoBusy ? 'Leyendo SLT…' : '🔍 Ver qué datos manda SLT (diagnóstico)'}</button>
          {crudoErr && <p data-slt-crudo-error className="text-xs mt-2" style={{ color: 'var(--danger)' }}>{crudoErr}</p>}
          {crudo && (
            <Panel className="mt-3 p-3">
              <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Esto es lo que SLT devuelve de tus páginas y enlaces (no incluye tu clave). Cópialo y pásaselo a Claude para que el link de cada página se rellene solo. <strong>{crudo.total_paginas}</strong> páginas · campos que trae cada página: <strong data-slt-crudo-claves>{(crudo.claves_de_cada_pagina || []).join(', ')}</strong></p>
              <button type="button" data-slt-crudo-copiar onClick={copiarCrudo} className="px-2 py-1 rounded text-xs mb-2" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>{crudoCopiado ? '✓ Copiado' : 'Copiar todo'}</button>
              <pre data-slt-crudo-json className="text-xs overflow-auto" style={{ maxHeight: 320, background: 'var(--panel-alt)', padding: 12, borderRadius: 6 }}>{JSON.stringify(crudo, null, 2)}</pre>
            </Panel>
          )}
        </div>
      )}

      {obsoletas > 0 && <p data-slt-obsoletas className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Se ocultan {obsoletas} elemento(s) antiguos que ya no existen en SLT (páginas o enlaces borrados o cambiados allí).</p>}

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="flex gap-2 flex-wrap">
          {RANGOS.map(([k, t]) => (
            <button key={k} type="button" onClick={() => setRango(k)} className="px-3 py-1.5 rounded-md text-xs"
              style={{ background: rango === k ? 'var(--accent)' : 'var(--panel-alt)', color: rango === k ? '#000' : 'var(--text)', border: '1px solid ' + (rango === k ? 'var(--accent)' : 'var(--border)') }}>{t}</button>
          ))}
        </div>
        <span className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          <style>{'@keyframes sltpulso{0%,100%{opacity:1}50%{opacity:.25}}'}</style>
          <button type="button" onClick={() => { setTickErr(''); setVivo((v) => !v) }} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md"
            style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: vivo ? 'var(--success)' : 'var(--text-muted)' }} title={vivo ? 'Pulsa para pausar' : 'Pulsa para reanudar'}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: vivo ? 'var(--success)' : 'var(--text-muted)', animation: vivo ? 'sltpulso 1.6s ease-in-out infinite' : 'none' }} />
            {vivo ? 'En vivo' : 'En pausa'}
          </button>
          {ultimoTick ? `Actualizado ${hace(new Date(ultimoTick))}` : `Última lectura de SLT: ${hace(estado?.ultima_sync)}`} · se refresca cada 45 s · fechas en hora UTC
        </span>
      </div>

      {err && <p className="text-sm mb-3" style={{ color: 'var(--danger)' }}>{err}</p>}
      {tickErr && <p className="text-sm mb-3" style={{ color: 'var(--danger)' }}>En vivo: {tickErr}</p>}
      {msg && <p className="text-sm mb-3" style={{ color: msg.startsWith('✓') || msg.startsWith('Ya estaba') ? 'var(--success)' : 'var(--danger)' }}>{msg}</p>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        {[['Vistas', n0(tot.vistas)], ['Clicks', n0(tot.clicks)], ['Clicks / vistas', pct(tot.clicks, tot.vistas)], ['Visitantes', n0(tot.visitantes)]].map(([k, v]) => (
          <Panel key={k} className="p-4"><p className="text-xs mb-1" style={{ color: 'var(--text-muted)' }}>{k}</p><p className="text-xl font-display font-semibold gold-text tabular-nums">{v}</p></Panel>
        ))}
      </div>

      <Panel className="mb-5">
        <div className="px-4 pt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium">Páginas de enlaces por cuenta</p>
          <div className="flex gap-2 items-center flex-wrap">
            <Input placeholder="🔎 Buscar página, cuenta, link…" value={busca} onChange={(e) => setBusca(e.target.value)} data-buscar-slt style={{ minWidth: 220 }} />
            <Select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
              <option value="todas">Todas ({filas.length})</option>
              <option value="sin_asignar">Sin cuenta asignada ({sinAsignar})</option>
            </Select>
          </div>
        </div>
        {loading ? <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p>
          : visibles.length === 0 ? <p className="p-6 text-sm text-center" style={{ color: 'var(--text-muted)' }}>{paginas.length ? (busca.trim() ? 'Ninguna página coincide con la búsqueda.' : 'No hay páginas en esta vista.') : 'Todavía no hay datos: pulsa «Actualizar desde SLT».'}</p> : (
            <ScrollSuperior>
              <table className="w-full text-sm">
                <thead><tr style={{ borderBottom: '1px solid var(--border)' }}>{['Link de la bio', 'Cuenta', 'Vistas', 'Clicks', 'Clicks / vistas', 'Visitantes', ''].map((t) => th(t))}</tr></thead>
                <BusquedaContext.Provider value={busca}><tbody>
                  {visibles.map((f) => (
                    <Fragment key={f.page_id}>
                      <tr style={{ borderBottom: abierta === f.page_id ? 'none' : '1px solid var(--border)', cursor: 'pointer' }} onClick={() => setAbierta(abierta === f.page_id ? null : f.page_id)}>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {urlDe(f)
                            ? <a href={urlDe(f)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} data-slt-link title="Abrir esta web (se abre en una pestaña nueva)" className="underline font-medium" style={{ color: 'var(--accent)' }}><R>{textoUrl(urlDe(f))}</R> ↗</a>
                            : <span className="font-medium"><R>{String(f.slug || f.display_name || f.page_id)}</R></span>}
                          <span className="text-xs block" data-slt-url style={{ color: 'var(--text-muted)' }}>{urlDe(f) ? (urls.get(f.page_id)?.origen === 'cuenta' ? 'Link bio de @' + String(urls.get(f.page_id).cuenta || '').replace(/^@/, '') + ' · ' : '') + 'Página SLT: ' + (f.slug || f.display_name || f.page_id) : (f.account_id ? 'La cuenta asignada no tiene «Link bio» (ponlo en Cuentas de Instagram)' : 'Asigna una cuenta para ver su link bio')}{f.published === false ? ' · sin publicar' : ''}</span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap" data-slt-cuenta>{selCuenta(f.account_id, (v) => asignar('slt_pages', f.page_id, 'page_id', v))}</td>
                        <td className="px-3 py-2.5 tabular-nums">{n0(f.vistas)}</td>
                        <td className="px-3 py-2.5 tabular-nums font-semibold">{n0(f.clicks)}</td>
                        <td className="px-3 py-2.5 tabular-nums">{pct(f.clicks, f.vistas)}</td>
                        <td className="px-3 py-2.5 tabular-nums">{n0(f.visitantes)}</td>
                        <td className="px-3 py-2.5 text-xs whitespace-nowrap" style={{ color: 'var(--accent)' }}>{abierta === f.page_id ? '▲ Ocultar' : '▼ Detalle'}</td>
                      </tr>
                      {abierta === f.page_id && (
                        <tr style={{ borderBottom: '1px solid var(--border)' }}>
                          <td colSpan={7} className="px-3 pb-4 pt-1">
                            <div className="flex flex-wrap items-center gap-2 mb-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                              Cuenta de Instagram: {selCuenta(f.account_id, (v) => asignar('slt_pages', f.page_id, 'page_id', v))}
                              {!puedeAsignar && <span>(solo admin e IG manager pueden cambiarla)</span>}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 mb-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                              Link de la bio (sale solo del «Link bio» de la cuenta asignada; escríbelo aquí solo para sustituirlo):
                              <EditorUrl key={f.page_id + '|' + (f.url_publica || '')} valor={f.url_publica || ''} puede={puedeAsignar && hayColumnaUrl} onGuardar={(v) => guardarUrl(f.page_id, v)} />
                              {!hayColumnaUrl && <span style={{ color: 'var(--danger)' }}>Falta ejecutar el SQL 165 en Supabase para poder guardarlo.</span>}
                            </div>
                            {esAdmin && <p className="text-xs mb-3" data-slt-campos style={{ color: 'var(--text-muted)' }}>{f.raw ? <>Campos que SLT manda de esta página: {Object.keys(f.raw).join(', ')}</> : (hayColumnaRaw ? 'Aún no hay datos crudos de esta página: pulsa «Actualizar desde SLT».' : 'Falta ejecutar el SQL 166 en Supabase para guardar los datos que manda SLT.')}</p>}
                            {rango !== 'hoy' && (
                              <div style={{ height: 200 }} className="mb-4">
                                <ResponsiveContainer width="100%" height="100%">
                                  <LineChart data={f.serie} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                                    <XAxis dataKey="dia" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} />
                                    <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 11 }} allowDecimals={false} />
                                    <Tooltip contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)' }} />
                                    <Legend />
                                    <Line type="monotone" dataKey="Vistas" stroke="var(--accent)" dot={false} strokeWidth={2} />
                                    <Line type="monotone" dataKey="Clicks" stroke="var(--success)" dot={false} strokeWidth={2} />
                                  </LineChart>
                                </ResponsiveContainer>
                              </div>
                            )}
                            <p className="text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: 'var(--accent)' }}>Clicks por enlace</p>
                            {(() => {
                              const ls = enlaces.filter((l) => l.page_id === f.page_id).map((l) => ({ ...l, ...clicksDe(l.link_id) })).sort((a, b) => b.clicks - a.clicks)
                              if (!ls.length) return <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Esta página no tiene enlaces.</p>
                              return (
                                <table className="w-full text-sm">
                                  <thead><tr style={{ borderBottom: '1px solid var(--border)' }}>{['Enlace', 'Destino', 'Clicks', 'Clicks humanos'].map((t) => th(t))}</tr></thead>
                                  <tbody>
                                    {ls.map((l) => (
                                      <tr key={l.link_id} style={{ borderBottom: '1px solid var(--border)' }}>
                                        <td className="px-3 py-1.5 whitespace-nowrap">{l.label || l.platform || 'Enlace'}{l.platform && l.label ? <span className="text-xs ml-1" style={{ color: 'var(--text-muted)' }}>({l.platform})</span> : null}</td>
                                        <td className="px-3 py-1.5 text-xs max-w-[320px] truncate" style={{ color: 'var(--text-muted)' }} title={l.url}>{l.url}</td>
                                        <td className="px-3 py-1.5 tabular-nums font-semibold">{n0(l.clicks)}</td>
                                        <td className="px-3 py-1.5 tabular-nums">{n0(l.humanos)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )
                            })()}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody></BusquedaContext.Provider>
              </table>
            </ScrollSuperior>
          )}
        <p className="px-4 pb-3 pt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          Vistas = cada carga de la página · Visitantes = personas distintas (sin contar hoy ni el tráfico marcado como bot). SLT solo da el detalle de clicks por enlace de los últimos 7 días, así que ese dato se va acumulando cada vez que se actualiza{primerDiaDetalle ? ` (guardado desde el ${fCorta(primerDiaDetalle)})` : ''}.
        </p>
      </Panel>

      {poplinks.length > 0 && (
        <Panel className="mb-5">
          <p className="font-medium px-4 pt-4">PopLinks (enlaces cortos igpopl.ink)</p>
          <ScrollSuperior>
            <table className="w-full text-sm">
              <thead><tr style={{ borderBottom: '1px solid var(--border)' }}>{['Cuenta', 'PopLink', 'Destino', 'Clicks', 'Clicks humanos'].map((t) => th(t))}</tr></thead>
              <tbody>
                {poplinks.map((l) => (
                  <tr key={l.link_id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td className="px-3 py-2 whitespace-nowrap">{selCuenta(l.account_id, (v) => asignar('slt_links', l.link_id, 'link_id', v))}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{l.poplink_url || l.label}</td>
                    <td className="px-3 py-2 text-xs max-w-[300px] truncate" style={{ color: 'var(--text-muted)' }} title={l.url}>{l.url}</td>
                    <td className="px-3 py-2 tabular-nums font-semibold">{n0(l.clicks)}</td>
                    <td className="px-3 py-2 tabular-nums">{n0(l.humanos)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollSuperior>
        </Panel>
      )}
    </div>
  )
}

// Caja para escribir/pegar el link real de una página. Se guarda al pulsar Enter, el botón o al salir de la caja.
function EditorUrl({ valor, puede, onGuardar }) {
  const [txt, setTxt] = useState(valor)
  const [err, setErr] = useState('')
  const [guardando, setGuardando] = useState(false)
  async function guardar() {
    if (txt.trim() === valor.trim() || guardando) return
    setGuardando(true); setErr('')
    const e = await onGuardar(txt)
    setGuardando(false); if (e) setErr(e)
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <input data-slt-url-input value={txt} disabled={!puede} placeholder="https://midominio.com" onChange={(e) => { setTxt(e.target.value); setErr('') }}
        onBlur={guardar} onKeyDown={(e) => { if (e.key === 'Enter') guardar() }}
        className="rounded px-2 py-1 text-xs" style={{ width: 280, background: 'var(--panel-alt)', border: '1px solid ' + (err ? 'var(--danger)' : 'var(--border)'), color: 'var(--text)' }} />
      {puede && <button type="button" data-slt-url-guardar onClick={guardar} disabled={guardando || txt.trim() === valor.trim()} className="px-2 py-1 rounded text-xs" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', opacity: guardando || txt.trim() === valor.trim() ? 0.5 : 1 }}>{guardando ? 'Guardando…' : 'Guardar'}</button>}
      {err && <span data-slt-url-error style={{ color: 'var(--danger)' }}>{err}</span>}
    </span>
  )
}
