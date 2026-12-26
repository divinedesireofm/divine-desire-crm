import { coincidePalabras } from '../lib/buscar'
import { BusquedaContext, R } from './Resaltar'
import { aplicaSincronia, HOJA_DE_TABLA, sincronizarCuenta, borrarEnGeneral, anotarCompradaEnStock } from '../lib/sincronizarCuenta'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Panel, Button, Input, Select } from './ui'
import FiltroBotones from './FiltroBotones'
import { compararAuto } from '../lib/ordenAutomatico'
import { leerOrden, guardarOrden as recordarOrden } from '../lib/ordenGuardado'
import CeldaCopia from './CeldaCopia'
import QrCelda from './QrCelda'
import ScrollSuperior from './ScrollSuperior'
import Desplegable from './Desplegable'
import { moverFila, guardarOrden } from '../lib/ordenManual'
import { useAuth } from '../context/AuthContext'
import { PERMISO_IG_CONTRASENAS, PERMISO_IG_2FA } from '../lib/navigation'
import { urlInstagram, usuarioIG } from '../lib/instagramLink'
import InsigniaVerificada from './InsigniaVerificada'
import FotoIG from './FotoIG'
import { useVerificadasIG, esVerificadaIG } from '../lib/verificadasIG'
import { estadoDeCuenta, normalizaEstado } from '../lib/cuentasIGSecciones'
import { conjuntoExtrabajadores, conEtiqueta, ETIQUETA_EXTRA } from '../lib/personasIG'
import { etiquetaModelo, modelosElegibles } from '../lib/modelPhotos'

const vacio = (v) => v === null || v === undefined || v === ''
const claveIG = (t) => { try { return String(usuarioIG(t) || '').trim().replace(/^@+/, '').toLowerCase() } catch { return '' } }
const cmp = (x, y) => (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true }))

// Color de la etiqueta de estado según la palabra
export function colorEstado(e) {
  const t = String(e || '').toUpperCase()
  if (t.startsWith('ACTIV')) return 'var(--success)'
  // Los 3 estados de baja, en tres rojos: ELIMINADA (suave) < PERDIDA (medio) < SUSPENDIDA INDEFINIDAMENTE (el más intenso)
  if (t.startsWith('SUSP') && t.includes('INDEF')) return '#FF1F2E'
  if (t.startsWith('PERD')) return '#EE7780'
  if (t.startsWith('ELIMIN')) return '#F6B4BA'
  if (t.startsWith('SUSP') || t.startsWith('BLOQ') || t.startsWith('RESTR') || t.startsWith('PERD')) return 'var(--danger)'
  return 'var(--gold)'
}
export function Etiqueta({ estado }) {
  const c = colorEstado(estado)
  return <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap" style={{ background: `color-mix(in srgb, ${c} ${/INDEF/i.test(estado || '') ? 24 : 16}%, transparent)`, color: c, fontWeight: /INDEF/i.test(estado || '') ? 700 : undefined }}><span className="w-1.5 h-1.5 rounded-full" style={{ background: c }} />{estado}</span>
}

// Estado que se cambia con un clic, directamente en la tabla (sin entrar a editar): se ve como la etiqueta y se despliega al pulsarla
export function EstadoEditable({ valor, opciones, onCambio, bloqueado = false }) {
  const c = colorEstado(valor)
  const lista = valor && !opciones.includes(valor) ? [valor, ...opciones] : opciones
  return (
    <select data-estado-inline value={valor || ''} disabled={bloqueado} onChange={(e) => onCambio(e.target.value)} title="Pulsa para cambiar el estado"
      className="text-xs rounded-full px-2.5 py-1 outline-none cursor-pointer font-medium"
      style={{ background: `color-mix(in srgb, ${c} 16%, var(--panel))`, color: c, border: `1px solid color-mix(in srgb, ${c} 40%, transparent)`, maxWidth: 230 }}>
      {!valor && <option value="">Sin estado</option>}
      {lista.map((o) => <option key={o} value={o} style={{ color: 'var(--text)', background: 'var(--panel)' }}>{o}</option>)}
    </select>
  )
}

// Responsable que se cambia con un clic, directamente en la tabla (sin entrar a editar)
// Los extrabajadores solo se pueden ELEGIR al crear la cuenta: aquí no salen (si ya es el valor actual, se mantiene)
const esGrupoEx = (g) => /^extrabajadores/i.test(g.grupo)
const esGrupoModelos = (g) => /^modelos/i.test(g.grupo)   // «Modelos (ellas manejan su cuenta)»: solo en los campos «Responsable»
const normN = (t) => String(t || '').trim().toLowerCase()
export function PersonaEditable({ valor, personas: todasPersonas, extras, onCambio, esModelo = () => false }) {
  const personas = todasPersonas.filter((g) => !esGrupoEx(g))
  const todos = personas.flatMap((g) => g.items)
  return (
    <select data-responsable-inline value={valor || ''} onChange={(e) => onCambio(e.target.value)} title="Pulsa para cambiar el responsable"
      className="text-sm rounded-md px-2 py-1 outline-none cursor-pointer"
      style={{ background: 'var(--panel-alt)', color: valor ? 'var(--text)' : 'var(--text-muted)', border: '1px solid var(--border)', maxWidth: 200 }}>
      <option value="" style={{ color: 'var(--text)', background: 'var(--panel)' }}>Sin indicar</option>
      {valor && !todos.includes(valor) && <option value={valor} style={{ color: 'var(--text)', background: 'var(--panel)' }}>{esModelo(valor) ? `👩 ${valor}` : conEtiqueta(valor, extras)}</option>}
      {personas.filter((g) => g.items.length).map((g) => <optgroup key={g.grupo} label={g.grupo}>{g.items.map((n) => <option key={g.grupo + n} value={n} style={{ color: 'var(--text)', background: 'var(--panel)' }}>{/^extrabajadores/i.test(g.grupo) ? `${n} ${ETIQUETA_EXTRA}` : esGrupoModelos(g) ? `👩 ${n}` : n}</option>)}</optgroup>)}
    </select>
  )
}

// Contraseñas: ocultas por defecto, con ojo para verlas y botón de copiar
// Candado en lugar de la contraseña para quien no tiene el permiso «Ver contraseñas»
function Candado({ que = 'las contraseñas' }) {
  return <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap" style={{ color: 'var(--text-muted)' }} data-candado title={`El admin no te ha dado permiso para ver ${que}`}>🔒 No tienes permiso</span>
}

// Campo de correo con previsualización de Stock mails: al escribir las primeras letras se ve qué correo del stock se va a usar
function CampoCorreoStock({ val, onTexto, onElegir, mails, verPass }) {
  const [abierto, setAbierto] = useState(false)
  const q = String(val || '').trim().toLowerCase()
  const exacto = q ? mails.find((m) => String(m.correo || '').trim().toLowerCase() === q) : null
  const sugeridos = q && !exacto
    ? mails.filter((m) => String(m.correo || '').toLowerCase().includes(q))
        .sort((a, b) => (a.instagram ? 1 : 0) - (b.instagram ? 1 : 0) || String(a.correo).localeCompare(String(b.correo))).slice(0, 6)
    : []
  const usadoPor = (m) => (m.instagram ? `Ya asignado a @${String(m.instagram).replace(/^@+/, '')}` : 'Libre')
  return (
    <div style={{ position: 'relative' }}>
      <Input value={val} autoComplete="off" placeholder="Escribe el correo… (se busca en Stock mails)" onChange={(e) => { onTexto(e.target.value); setAbierto(true) }} onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 150)} />
      {abierto && sugeridos.length > 0 && (
        <div data-sugerencias-correo className="rounded-md overflow-hidden" style={{ position: 'absolute', zIndex: 30, left: 0, right: 0, top: '100%', marginTop: 4, background: 'var(--panel)', border: '1px solid var(--border)', boxShadow: '0 8px 24px rgba(0,0,0,.35)' }}>
          <p className="px-3 py-1.5 text-xs" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>Correos de Stock mails</p>
          {sugeridos.map((m) => (
            <button key={m.id || m.correo} type="button" onMouseDown={(e) => { e.preventDefault(); onElegir(m); setAbierto(false) }} className="w-full text-left px-3 py-2 text-sm flex flex-col gap-0.5 hover:opacity-80" style={{ background: 'transparent', color: 'var(--text)' }}>
              <span style={{ wordBreak: 'break-all' }}>{m.correo}</span>
              <span className="text-xs" style={{ color: m.instagram ? 'var(--gold)' : 'var(--success)' }}>{usadoPor(m)}{m.estado ? ` · ${m.estado}` : ''}</span>
            </button>
          ))}
        </div>
      )}
      {q && exacto && (
        <p data-correo-stock className="text-xs mt-1" style={{ color: exacto.instagram ? 'var(--gold)' : 'var(--success)' }}>
          ✓ Correo de Stock mails: {exacto.correo} · {usadoPor(exacto)}{exacto.estado ? ` · ${exacto.estado}` : ''}{exacto.contrasena ? (verPass ? '' : ' · contraseña cargada') : ' · sin contraseña en el stock'}
        </p>
      )}
      {q && !exacto && sugeridos.length === 0 && (
        <p data-correo-fuera className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Este correo no está en Stock mails.</p>
      )}
    </div>
  )
}

// Campo «IG original» con búsqueda en Stock Instagram: al escribir se ve qué cuenta comprada se va a usar
function CampoStockIG({ val, onTexto, onElegir, cuentas, usadas, verPass }) {
  const [abierto, setAbierto] = useState(false)
  const norm = (t) => String(t || '').trim().replace(/^@+/, '').toLowerCase()
  const q = norm(val)
  const exacto = q ? cuentas.find((m) => norm(m.instagram_original) === q || norm(m.instagram_actual) === q) : null
  const sugeridas = q && !exacto
    ? cuentas.filter((m) => norm(m.instagram_original).includes(q) || norm(m.instagram_actual).includes(q))
        .sort((a, b) => (estaUsada(a) ? 1 : 0) - (estaUsada(b) ? 1 : 0) || String(a.instagram_original).localeCompare(String(b.instagram_original))).slice(0, 6)
    : []
  function estaUsada(m) { return usadas.has(norm(m.instagram_original)) || (m.instagram_actual && usadas.has(norm(m.instagram_actual))) }
  const nombre = (m) => `${m.instagram_original || '—'}${m.instagram_actual && norm(m.instagram_actual) !== norm(m.instagram_original) ? ` → ahora @${String(m.instagram_actual).replace(/^@+/, '')}` : ''}`
  const estado = (m) => (estaUsada(m) ? 'Ya está en Cuentas propias' : 'Libre')
  return (
    <div style={{ position: 'relative' }}>
      <Input value={val} autoComplete="off" placeholder="Si fue comprada: escribe el Instagram original… (se busca en Stock Instagram)" onChange={(e) => { onTexto(e.target.value); setAbierto(true) }} onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 150)} />
      {abierto && sugeridas.length > 0 && (
        <div data-sugerencias-ig className="rounded-md overflow-hidden" style={{ position: 'absolute', zIndex: 30, left: 0, right: 0, top: '100%', marginTop: 4, background: 'var(--panel)', border: '1px solid var(--border)', boxShadow: '0 8px 24px rgba(0,0,0,.35)' }}>
          <p className="px-3 py-1.5 text-xs" style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>Cuentas de Stock Instagram</p>
          {sugeridas.map((m) => (
            <button key={m.id} type="button" onMouseDown={(e) => { e.preventDefault(); onElegir(m); setAbierto(false) }} className="w-full text-left px-3 py-2 text-sm flex flex-col gap-0.5 hover:opacity-80" style={{ background: 'transparent', color: 'var(--text)' }}>
              <span style={{ wordBreak: 'break-all' }}>{nombre(m)}</span>
              <span className="text-xs" style={{ color: estaUsada(m) ? 'var(--gold)' : 'var(--success)' }}>{estado(m)}{m.estado ? ` · ${m.estado}` : ''}</span>
            </button>
          ))}
        </div>
      )}
      {q && exacto && (
        <p data-ig-stock className="text-xs mt-1" style={{ color: estaUsada(exacto) ? 'var(--gold)' : 'var(--success)' }}>
          ✓ Cuenta de Stock Instagram: {nombre(exacto)} · {estado(exacto)}{exacto.estado ? ` · ${exacto.estado}` : ''}. Si ahora se llama distinto, pon el nombre actual en «Usuario»: quedará anotado como «Instagram nuevo» en Stock Instagram.
        </p>
      )}
      {q && !exacto && sugeridas.length === 0 && (
        <p data-ig-fuera className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Esta cuenta no está en Stock Instagram.</p>
      )}
    </div>
  )
}

function CeldaSecreto({ valor }) {
  const [ver, setVer] = useState(false)
  const [ok, setOk] = useState(false)
  if (vacio(valor)) return <span style={{ color: 'var(--text-muted)' }}>—</span>
  async function copiar() {
    try { await navigator.clipboard.writeText(String(valor)) } catch {
      const ta = document.createElement('textarea'); ta.value = String(valor); document.body.appendChild(ta); ta.select()
      try { document.execCommand('copy') } catch { /* sin portapapeles */ }
      document.body.removeChild(ta)
    }
    setOk(true); setTimeout(() => setOk(false), 1200)
  }
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap">
      <span className="font-mono text-xs" style={{ color: ver ? 'var(--text)' : 'var(--text-muted)', letterSpacing: ver ? 0 : 2 }}>{ver ? valor : '••••••••'}</span>
      <button type="button" onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar contraseña' : 'Ver contraseña'} title={ver ? 'Ocultar' : 'Ver'} className="text-xs px-1" style={{ color: 'var(--text-muted)' }}>{ver ? '🙈' : '👁'}</button>
      <button type="button" onClick={copiar} aria-label="Copiar contraseña" title="Copiar" className="text-xs px-1 rounded" style={{ color: ok ? 'var(--success)' : 'var(--text-muted)' }}>{ok ? '✓' : '⧉'}</button>
    </div>
  )
}

export default function TablaRegistros({ cfg, idSeccion, canEdit = true, modelos = [], modelosLista = [], personas = [], onRehabilitar, onDarDeBaja, onGuardado, onGeneralCambiado, version = 0 }) {
  const { puedeVer, nivelIG } = useAuth()
  const verificadas = useVerificadasIG()
  const verPass = idSeccion ? nivelIG(idSeccion).pass : puedeVer(PERMISO_IG_CONTRASENAS, ['admin', 'ig_manager'])   // nivel «ver con contraseñas» de este subapartado (Equipo → Permisos)
  const ver2fa = puedeVer(PERMISO_IG_2FA, ['admin', 'ig_manager', 'ig_assistant'])   // permiso adicional «Ver 2FA»
  const es2faBloq = (c) => c.k === 'dos_fa' && !ver2fa
  const [filas, setFilas] = useState([])
  const extras = useMemo(() => conjuntoExtrabajadores(personas), [personas])   // extrabajadores: siempre con su etiqueta
  // ¿Este nombre es de una MODELO (y no de alguien del equipo)? Se marca con 👩 en todos los «Responsable». Si coincide con una persona del equipo, manda la persona.
  const esModeloResp = useMemo(() => {
    const modelosN = new Set((modelosLista || []).map((m) => normN(m.stage_name)).filter(Boolean))
    const equipoN = new Set(personas.filter((g) => !esGrupoModelos(g)).flatMap((g) => g.items).map(normN))
    return (n) => { const k = normN(n); return !!k && modelosN.has(k) && !equipoN.has(k) }
  }, [modelosLista, personas])
  const rotuloResp = (n) => (esModeloResp(n) ? `👩 ${n}` : conEtiqueta(n, extras))
  const [stockMails, setStockMails] = useState([])
  const [stockIG, setStockIG] = useState([])
  const [cuentasEstado, setCuentasEstado] = useState({ cuentas: {}, bajas: {} })   // usuario IG → estado en el CRM / datos de la baja
  const [usadasIG, setUsadasIG] = useState(new Set())
  const [cargando, setCargando] = useState(true)
  const [busca, setBusca] = useState('')
  const [fEstado, setFEstado] = useState('todos')
  const [fModelo, setFModelo] = useState('todos') // nombre de modelo | 'todos' | SIN
  const [fResp, setFResp] = useState('todos')
  const ordenesValidos = (c) => ['auto', 'orden', ...(c.cols || []).map((x) => x.k)]
  const [ordenIni] = useState(() => leerOrden(cfg.tabla, ordenesValidos(cfg)))
  const [ordenK, setOrdenK] = useState(ordenIni.k)   // 'auto' = activas primero y de más antigua a más reciente · 'orden' = el orden manual (arrastrar). Lo que elijas se queda guardado hasta que lo cambies
  const [ordenDir, setOrdenDir] = useState(ordenIni.dir)
  // Solo se guarda cuando cambia el propio orden (al cambiar de apartado se carga el guardado de ese apartado, no se pisa)
  useEffect(() => { recordarOrden(cfg.tabla, ordenK, ordenDir) }, [ordenK, ordenDir]) // eslint-disable-line
  const [editId, setEditId] = useState(null)
  const [cerrando, setCerrando] = useState(false)
  const [mostrarNuevo, setMostrarNuevo] = useState(false)
  const [form, setForm] = useState({})
  const [error, setError] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [arrastrando, setArrastrando] = useState(null)
  const [sobre, setSobre] = useState(null)
  const panelRef = useRef(null)
  const formRef = useRef(null)
  const otraRef = useRef(false) // «Guardar y añadir otra»
  const [tanda, setTanda] = useState(0) // cuántas se han guardado seguidas en esta tanda
  const [anchoVista, setAnchoVista] = useState(900)

  const cols = cfg.cols.filter((c) => !c.calculado)      // todas las que se guardan (formulario)
  const colsTabla = cfg.cols.filter((c) => !c.soloForm)   // las que salen en la tabla (incluye las calculadas)
  const colPrincipal = cols.find((c) => c.principal) || cols[0]
  const nombreModelo = (id) => modelosLista.find((m) => m.id === id)?.stage_name || ''
  const valorDe = (f, k) => (k === 'estado_ig' && cfg.cols.some((c) => c.k === k && c.calculado) ? (infoIG(f).estado || '') : cols.find((c) => c.k === k)?.tipo === 'modeloSel' ? nombreModelo(f[k]) : f[k])
  const [aviso, setAviso] = useState(null)
  const colEstado = cols.find((c) => c.tipo === 'estado')?.k
  const colModelo = cfg.filtroModelo, colResp = cfg.filtroResp
  const SIN = '__sin__'
  const claveModelo = (f) => String(valorDe(f, colModelo) ?? '').trim()
  const claveResp = (f) => String(f[colResp] ?? '').trim()

  async function cargar() {
    setCargando(true)
    const { data, error: err } = await supabase.from(cfg.tabla).select('*').order('orden', { ascending: true }).limit(5000)
    if (err) setError('No se pudieron cargar los datos: ' + err.message)
    setFilas(data || [])
    setCargando(false)
  }
  useEffect(() => { setEditId(null); setMostrarNuevo(false); setBusca(''); setFEstado('todos'); setFModelo('todos'); setFResp('todos'); const o = leerOrden(cfg.tabla, ordenesValidos(cfg)); setOrdenK(o.k); setOrdenDir(o.dir); setError(null); cargar() }, [cfg.tabla]) // eslint-disable-line

  useEffect(() => { if (version) cargar() }, [version]) // eslint-disable-line

  // Correos del stock para la previsualización (solo en las secciones que lo piden)
  const pideCorreoStock = cfg.cols.some((c) => c.correoStock)
  useEffect(() => {
    if (!pideCorreoStock) return
    supabase.from('ig_stock_mails').select('id, correo, contrasena, estado, instagram').limit(5000).then(({ data }) => setStockMails(data || []))
  }, [cfg.tabla, mostrarNuevo, editId]) // eslint-disable-line
  // Estado de la cuenta de Instagram asignada (Stock mails): se mira en el General y, si se dio de baja, en Eliminadas
  const pideEstadoIG = cfg.cols.some((c) => c.tipo === 'estadoIG')
  useEffect(() => {
    if (!pideEstadoIG) return undefined
    let vivo = true
    Promise.all([
      supabase.from('instagram_accounts').select('username, estado_cuenta, status, archivada').limit(5000),
      supabase.from('ig_eliminadas').select('instagram_nuevo, instagram_original, estado, motivo, fecha_eliminacion').limit(5000),
    ]).then(([{ data: cs }, { data: es }]) => {
      if (!vivo) return
      const k = claveIG
      const cuentas = {}, bajas = {}
      ;(cs || []).forEach((a) => { const u = k(a.username); if (u) cuentas[u] = a })
      ;(es || []).forEach((e) => { [e.instagram_nuevo, e.instagram_original].forEach((t) => { const u = k(t); if (u && (!bajas[u] || String(e.fecha_eliminacion || '') > String(bajas[u].fecha_eliminacion || ''))) bajas[u] = e }) })
      setCuentasEstado({ cuentas, bajas })
    })
    return () => { vivo = false }
  }, [cfg.tabla, version]) // eslint-disable-line
  const infoIG = (f) => {
    const u = claveIG(f.instagram)
    if (!u) return { sin: 'Sin Instagram asignado' }
    const a = cuentasEstado.cuentas[u], baja = cuentasEstado.bajas[u]
    const est = a ? normalizaEstado(estadoDeCuenta(a)) : ''
    const dada = !!baja && (!a || a.archivada || ['ELIMINADA', 'PERDIDA', 'SUSPENDIDA INDEFINIDAMENTE'].includes(est))
    if (dada) return { estado: normalizaEstado(baja.estado) || 'ELIMINADA', baja: { motivo: baja.motivo, fecha: baja.fecha_eliminacion } }
    if (a) return { estado: est || '—', ...(a.archivada ? { baja: { motivo: null, fecha: null } } : {}) }
    return { sin: 'No está en el CRM' }
  }
  const pideStockIG = cfg.cols.some((c) => c.stockIG)
  useEffect(() => {
    if (!pideStockIG) return
    supabase.from('ig_stock_instagram').select('id, instagram_original, instagram_actual, correo, contrasena, contrasena_ig, dos_fa, estado').limit(5000).then(({ data }) => setStockIG(data || []))
    supabase.from(cfg.tabla).select('usuario, instagram_original').limit(5000).then(({ data }) => {
      const n = (t) => String(t || '').trim().replace(/^@+/, '').toLowerCase()
      const s = new Set(); (data || []).forEach((r) => { if (n(r.usuario)) s.add(n(r.usuario)); if (n(r.instagram_original)) s.add(n(r.instagram_original)) }); setUsadasIG(s)
    })
  }, [cfg.tabla, mostrarNuevo, editId]) // eslint-disable-line

  // Fotos de perfil (Cuentas propias y Cuentas de modelos): se buscan por usuario entre las cuentas del General.
  // La copia permanente guardada va primero; si no hay o no carga, el enlace de la última lectura; si tampoco, la inicial.
  const [fotosIG, setFotosIG] = useState({})   // usuario (sin @, en minúsculas) → { url, url2 }
  const claveUsuario = (t) => { try { return String(usuarioIG(t) || '').trim().replace(/^@+/, '').toLowerCase() } catch { return '' } }
  useEffect(() => {
    if (!cfg.foto) return undefined
    let vivo = true
    Promise.all([
      supabase.from('instagram_accounts').select('id, username, foto_url').limit(5000),
      supabase.from('ig_profile_stats').select('account_id, profile_pic_url, captured_at').order('captured_at', { ascending: false }).limit(2000),
    ]).then(([{ data: cuentas }, { data: st }]) => {
      if (!vivo) return
      const leidas = {}; (st || []).forEach((r) => { if (r.profile_pic_url && !(r.account_id in leidas)) leidas[r.account_id] = r.profile_pic_url })
      const m = {}
      ;(cuentas || []).forEach((a) => {
        const k = claveUsuario(a.username); if (!k) return
        const nueva = { url: a.foto_url || null, url2: leidas[a.id] || null }
        if (!m[k] || (!m[k].url && !m[k].url2 && (nueva.url || nueva.url2))) m[k] = nueva   // si hay dos con el mismo usuario, la que tenga foto
      })
      setFotosIG(m)
    }).catch(() => {})
    return () => { vivo = false }
  }, [cfg.tabla, cfg.foto, version]) // eslint-disable-line

  useEffect(() => {
    const el = panelRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const medir = () => setAnchoVista(Math.max(320, el.clientWidth - 2))
    medir()
    const ro = new ResizeObserver(medir); ro.observe(el)
    return () => ro.disconnect()
  }, [cargando, cfg.tabla])

  const conteos = useMemo(() => {
    const m = {}
    if (colEstado) filas.forEach((f) => { const e = f[colEstado] || 'SIN ESTADO'; m[e] = (m[e] || 0) + 1 })
    return m
  }, [filas, colEstado])

  // ¿La fila pasa los filtros activos? `omitir` salta un grupo para calcular los recuentos de ese grupo con los OTROS filtros aplicados
  const coincide = (f, omitir) => {
    if (omitir !== 'estado' && fEstado !== 'todos' && (f[colEstado] || 'SIN ESTADO') !== fEstado) return false
    if (omitir !== 'modelo' && fModelo !== 'todos' && (fModelo === SIN ? claveModelo(f) !== '' : claveModelo(f) !== fModelo)) return false
    if (omitir !== 'resp' && fResp !== 'todos' && (fResp === SIN ? claveResp(f) !== '' : claveResp(f) !== fResp)) return false
    const q = busca.trim().toLowerCase()
    if (q && !coincidePalabras(q, colsTabla.filter((c) => c.tipo !== 'secreto' && !es2faBloq(c)).map((c) => valorDe(f, c.k)))) return false
    return true
  }
  // Opciones de los botones: todas las que existen en la tabla, con el recuento de las filas que quedan según los demás filtros
  const opcionesDe = (clave, omitir) => {
    const todas = {}; const m = {}; let sin = 0, sinTodas = 0, total = 0
    filas.forEach((f) => {
      const v = clave(f); if (v) todas[v] = true; else sinTodas++
      if (!coincide(f, omitir)) return
      total++; if (v) m[v] = (m[v] || 0) + 1; else sin++
    })
    return { lista: Object.keys(todas).sort((x, y) => x.localeCompare(y, 'es')).map((v) => ({ v, count: m[v] || 0 })), sin, haySin: sinTodas > 0, total }
  }
  const opsModelo = colModelo ? opcionesDe(claveModelo, 'modelo') : null
  const opsResp = colResp ? opcionesDe(claveResp, 'resp') : null
  const conteosEstado = (() => { const m = {}; let total = 0; if (colEstado) filas.forEach((f) => { if (!coincide(f, 'estado')) return; total++; const e = f[colEstado] || 'SIN ESTADO'; m[e] = (m[e] || 0) + 1 }); return { m, total } })()

  const visibles = useMemo(() => {
    const lista = filas.filter((f) => coincide(f))
    if (ordenK === 'auto') {
      const clave = (f) => ({ estado: colEstado && !cfg.ordenSoloAntiguedad ? f[colEstado] : '', fecha: (cfg.antiguedad || []).map((k) => f[k]).find(Boolean) || f.created_at, desempate: (cfg.agruparPorFecha ? String(f[cfg.agrupar[1]] ?? '').trim().toLowerCase() + '|' : '') + String(f.orden ?? '').padStart(9, '0') })
      return lista.sort((a, b) => compararAuto(clave(a), clave(b)))
    }
    const dir = ordenDir === 'asc' ? 1 : -1
    // Desempate (misma modelo, mismo responsable…): el orden automático, o sea activas → en reposo → suspendidas y de más antigua a más reciente
    const clave = (f) => ({ estado: colEstado && !cfg.ordenSoloAntiguedad ? f[colEstado] : '', fecha: (cfg.antiguedad || []).map((k) => f[k]).find(Boolean) || f.created_at, desempate: (cfg.agruparPorFecha ? String(f[cfg.agrupar[1]] ?? '').trim().toLowerCase() + '|' : '') + String(f.orden ?? '').padStart(9, '0') })
    return lista.sort((a, b) => {
      const va = valorDe(a, ordenK), vb = valorDe(b, ordenK)
      if (vacio(va) !== vacio(vb)) return vacio(va) ? 1 : -1
      if (vacio(va)) return compararAuto(clave(a), clave(b))
      const c = cmp(typeof va === 'string' ? va.toLowerCase() : va, typeof vb === 'string' ? vb.toLowerCase() : vb)
      return c ? c * dir : compararAuto(clave(a), clave(b))
    })
  }, [filas, busca, fEstado, fModelo, fResp, ordenK, ordenDir, modelosLista]) // eslint-disable-line

  // Orden manual: solo con el orden «manual» (ascendente) y sin búsqueda ni filtro, para que la lista que se ve sea la lista completa
  const puedeArrastrar = canEdit && ordenK === 'orden' && ordenDir === 'asc' && !busca.trim() && fEstado === 'todos' && fModelo === 'todos' && fResp === 'todos' && !editId
  async function soltar(haciaId) {
    const desde = arrastrando
    setArrastrando(null); setSobre(null)
    if (!desde || desde === haciaId) return
    const { lista, cambios } = moverFila(visibles, desde, haciaId)
    if (!cambios.length) return
    setFilas((prev) => prev.map((r) => lista.find((x) => x.id === r.id) || r))   // se ve al instante
    const err = await guardarOrden(cfg.tabla, cambios)
    if (err) { setError('No se pudo guardar el orden: ' + err.message); cargar() }
  }

  function ordenarPor(k) { if (k === ordenK) setOrdenDir((d) => (d === 'asc' ? 'desc' : 'asc')); else { setOrdenK(k); setOrdenDir('asc') } }

  const formVacio = () => { const f = {}; cols.forEach((c) => { f[c.k] = cfg.nuevo?.[c.k] ?? '' }); return f }
  function nuevo() { setEditId(null); setCerrando(false); setForm(formVacio()); setError(null); setTanda(0); setMostrarNuevo(true) }
  function editar(f) {
    setMostrarNuevo(false); setCerrando(false); setError(null); setEditId(f.id)
    const x = {}; cols.forEach((c) => { x[c.k] = f[c.k] ?? '' }); setForm(x)
  }
  const cerrar = () => setCerrando(true)
  const finCierre = () => { setEditId(null); setCerrando(false); setError(null) }

  async function guardar(e) {
    e.preventDefault()
    const otra = otraRef.current && !editId && !!cfg.anadirOtra; otraRef.current = false
    // No se guardan filas vacías: hace falta al menos un dato propio de la cuenta (el estado por defecto y, en «añadir otra», la fecha y el proveedor repetidos no cuentan)
    const ignorar = new Set([...Object.keys(cfg.nuevo || {}), ...cols.filter((c) => c.tipo === 'estado').map((c) => c.k), ...(cfg.anadirOtra || [])])
    const hayDatos = cols.some((c) => !ignorar.has(c.k) && !vacio(typeof form[c.k] === 'string' ? form[c.k].trim() : form[c.k]))
    if (!hayDatos) { setError('No se puede guardar vacío: rellena al menos un dato (por ejemplo ' + (cols.filter((c) => !ignorar.has(c.k)).slice(0, 2).map((c) => c.n.toLowerCase()).join(' o ') || 'algún campo') + ').'); return }
    setError(null); setGuardando(true)
    const payload = {}
    cols.forEach((c) => { const v = typeof form[c.k] === 'string' ? form[c.k].trim() : form[c.k]; payload[c.k] = vacio(v) ? null : v })
    cols.forEach((c) => { if (esDeCompra(form, c)) payload[c.k] = null }) // cuenta comprada: no tiene creador
    const previa = editId ? { ...(filas.find((r) => r.id === editId) || {}) } : null   // copia de cómo estaba antes de guardar
    const { data: guardada, error: err } = editId
      ? await supabase.from(cfg.tabla).update(payload).eq('id', editId).select().single()
      : await supabase.from(cfg.tabla).insert([payload]).select().single()
    if (err) { setGuardando(false); setError('No se pudo guardar: ' + err.message); return }
    // Gancho opcional (Cuentas propias → General): devuelve un aviso con lo que ha hecho
    setAviso(null)
    // Cualquier dato que cambies se aplica también a la misma cuenta en los demás apartados
    if (previa && guardada && aplicaSincronia(cfg.tabla)) { try { const av = await sincronizarCuenta(supabase, HOJA_DE_TABLA[cfg.tabla], previa, guardada); if (av) setAviso(av) } catch (ex) { setAviso({ tipo: 'error', texto: 'Se guardó, pero no se pudo reflejar en los otros apartados: ' + ex.message }) } }
    // Cuenta comprada (con IG original): el usuario nuevo se anota en el Stock Instagram ANTES de crear/actualizar el General
    let avStock = null
    if (guardada && (cfg.tabla === 'ig_cuentas_propias')) { try { avStock = await anotarCompradaEnStock(supabase, guardada) } catch (ex) { avStock = { tipo: 'error', texto: 'Se guardó, pero no se pudo anotar en Stock Instagram: ' + ex.message } } if (avStock) setAviso(avStock) }
    if (onGuardado && guardada) { try { const avG = await onGuardado(guardada); setAviso(avStock && avStock.tipo === 'error' ? { tipo: 'error', texto: avStock.texto + (avG?.texto ? ' · ' + avG.texto : '') } : (avG ? { tipo: avG.tipo, texto: (avStock?.tipo === 'ok' ? 'Stock Instagram actualizado. ' : '') + avG.texto } : avStock)) } catch (ex) { setAviso({ tipo: 'error', texto: 'Se guardó, pero no se pudo actualizar el General: ' + ex.message }) } }
    setGuardando(false)
    if (editId) cerrar()
    else if (otra) {
      // Sigue abierto para la siguiente cuenta: se conservan los campos comunes (p. ej. fecha de compra y proveedor)
      const base = formVacio(); const mantener = { ...base }
      cfg.anadirOtra.forEach((k) => { mantener[k] = form[k] ?? '' })
      setForm(mantener); setTanda((n) => n + 1)
      setTimeout(() => { const el = [...(formRef.current?.querySelectorAll('input:not([type=date]):not([type=hidden])') || [])].find((i) => !i.value); el?.focus() }, 60)
    } else { setMostrarNuevo(false); setForm(formVacio()) }
    cargar()
  }

  // Cambio de estado desde la propia tabla: se ve al instante y se guarda; si falla, vuelve al valor anterior
  async function cambiarEstadoFila(f, k, nuevo, que = 'el estado') {
    const anterior = f[k]
    if (nuevo === anterior) return
    setError(null); setAviso(null)
    setFilas((prev) => prev.map((r) => (r.id === f.id ? { ...r, [k]: nuevo } : r)))
    const { data: guardada, error: err } = await supabase.from(cfg.tabla).update({ [k]: nuevo }).eq('id', f.id).select().single()
    if (err) {
      setFilas((prev) => prev.map((r) => (r.id === f.id ? { ...r, [k]: anterior } : r)))
      setError(`No se pudo cambiar ${que}: ` + err.message); return
    }
    if (guardada && aplicaSincronia(cfg.tabla)) { try { const av = await sincronizarCuenta(supabase, HOJA_DE_TABLA[cfg.tabla], { ...f, [k]: anterior }, guardada); if (av) setAviso(av) } catch (ex) { setAviso({ tipo: 'error', texto: 'Se guardó, pero no se pudo reflejar en los otros apartados: ' + ex.message }) } }
    if (onGuardado && guardada) { try { const av2 = await onGuardado(guardada); if (av2) setAviso(av2) } catch (ex) { setAviso({ tipo: 'error', texto: 'Se guardó, pero no se pudo actualizar el General: ' + ex.message }) } }
  }

  async function borrar(f) {
    const nombre = f[colPrincipal.k] || cfg.singular
    const enGeneral = !!cfg.sincroniza && !!onGuardado
    if (!confirm(`¿Eliminar «${nombre}» de ${cfg.pestana.toLowerCase()}?${enGeneral ? '\n\nTambién se eliminará esa cuenta del General.' : ''}\n\nNo se puede deshacer.`)) return
    const { error: err } = await supabase.from(cfg.tabla).delete().eq('id', f.id)
    if (err) { setError('No se pudo eliminar: ' + err.message); return }
    if (editId === f.id) finCierre()
    if (enGeneral) { try { setAviso(await borrarEnGeneral(supabase, HOJA_DE_TABLA[cfg.tabla], f)) } catch (ex) { setAviso({ tipo: 'error', texto: 'Se eliminó, pero no se pudo quitar del General: ' + ex.message }) } onGeneralCambiado && onGeneralCambiado()
    }
    cargar()
  }

  // Un campo del formulario según su tipo
  // Campos que no aplican si la cuenta es comprada (p. ej. «Creador» cuando hay «IG original»)
  const esDeCompra = (r, c) => !!c.sinSi && !vacio(typeof r[c.sinSi] === 'string' ? r[c.sinSi].trim() : r[c.sinSi])
  const campo = (c) => {
    const val = form[c.k] ?? ''
    const set = (v) => setForm((p) => ({ ...p, [c.k]: v }))
    let control
    if (esDeCompra(form, c)) control = <Input value={c.sinEtiqueta || 'No aplica'} disabled readOnly data-campo-comprada title="Es una cuenta comprada: no la ha creado nadie del equipo" />
    else if (c.tipo === 'fecha') control = <Input type="date" value={val} onChange={(e) => set(e.target.value)} />
    else if (c.tipo === 'estado') {
      const ops = cfg.estados.includes(val) || !val || (cfg.prohibidos || []).includes(String(val).toUpperCase()) ? cfg.estados : [...cfg.estados, val]
      control = <Select value={val} onChange={(e) => set(e.target.value)}><option value="">Sin estado</option>{ops.map((o) => <option key={o} value={o}>{o}</option>)}</Select>
    } else if (c.tipo === 'persona') {
      const personasForm = personas.filter((g) => (esGrupoEx(g) ? (c.k === 'creador' && !editId) : esGrupoModelos(g) ? c.k === 'responsable' : true))   // extrabajadores: solo como CREADOR al crear la cuenta; modelos: solo como RESPONSABLE
      const todos = personasForm.flatMap((g) => g.items)
      control = (
        <Select value={val} onChange={(e) => set(e.target.value)}>
          <option value="">Sin indicar</option>
          {val && !todos.includes(val) && <optgroup label="Valor actual"><option value={val}>{c.k === 'responsable' ? rotuloResp(val) : conEtiqueta(val, extras)}</option></optgroup>}
          {personasForm.filter((g) => g.items.length).map((g) => <optgroup key={g.grupo} label={g.grupo}>{g.items.map((n) => <option key={g.grupo + n} value={n}>{/^extrabajadores/i.test(g.grupo) ? `${n} ${ETIQUETA_EXTRA}` : esGrupoModelos(g) ? `👩 ${n}` : n}</option>)}</optgroup>)}
        </Select>
      )
    } else if (c.tipo === 'modeloSel') {
      control = <Select value={val} onChange={(e) => set(e.target.value)}><option value="">Sin modelo asignada</option>{modelosElegibles(modelosLista, val).sort((x, y) => String(x.stage_name).localeCompare(String(y.stage_name), 'es')).map((m) => <option key={m.id} value={m.id}>{etiquetaModelo(m.stage_name)}</option>)}</Select>
    } else if (c.tipo === 'modelo') control = <Input list="lista-modelos-ig" value={val} onChange={(e) => set(e.target.value)} placeholder="Modelo" />
    else if (c.tipo === 'largo') control = <textarea rows={2} value={val} onChange={(e) => set(e.target.value)} className="w-full px-3 py-2 rounded-md text-sm outline-none" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)', resize: 'vertical' }} />
    else if (c.stockIG) {
      const rellenar = (p, m) => {
        const hueco = (k) => vacio(p[k])
        return {
          ...p,
          ...(hueco('usuario') ? { usuario: m.instagram_actual || m.instagram_original || '' } : {}),
          ...(hueco('contrasena') && m.contrasena_ig ? { contrasena: m.contrasena_ig } : {}),
          ...(hueco('email') && m.correo ? { email: m.correo } : {}),
          ...(hueco('contrasena_email') && m.contrasena ? { contrasena_email: m.contrasena } : {}),
          ...(hueco('dos_fa') && m.dos_fa ? { dos_fa: m.dos_fa } : {}),
        }
      }
      const norm = (t) => String(t || '').trim().replace(/^@+/, '').toLowerCase()
      control = <CampoStockIG val={val} cuentas={stockIG} usadas={usadasIG} verPass={verPass}
        onTexto={(t) => setForm((p) => {
          const m = stockIG.find((x) => norm(x.instagram_original) === norm(t) || norm(x.instagram_actual) === norm(t))
          return m ? rellenar({ ...p, [c.k]: t }, m) : { ...p, [c.k]: t }
        })}
        onElegir={(m) => setForm((p) => rellenar({ ...p, [c.k]: m.instagram_original || '' }, m))} />
    }
    else if (c.correoStock) {
      control = <CampoCorreoStock val={val} mails={stockMails} verPass={verPass}
        onTexto={(t) => setForm((p) => {
          const m = stockMails.find((x) => String(x.correo || '').trim().toLowerCase() === t.trim().toLowerCase())
          return { ...p, [c.k]: t, ...(m && vacio(p.contrasena_email) && m.contrasena ? { contrasena_email: m.contrasena } : {}) }
        })}
        onElegir={(m) => setForm((p) => ({ ...p, [c.k]: m.correo, ...(m.contrasena ? { contrasena_email: m.contrasena } : {}) }))} />
    }
    else if (es2faBloq(c)) control = <div className="px-3 py-2 rounded-md text-sm" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}><Candado que="el 2FA" /></div>
    else if (c.tipo === 'secreto' && !verPass) control = <div className="px-3 py-2 rounded-md text-sm" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}><Candado /></div>
    else control = <Input value={val} onChange={(e) => set(e.target.value)} style={c.tipo === 'secreto' || c.mono ? { fontFamily: 'ui-monospace, monospace' } : undefined} />
    return (
      <div key={c.k} className={c.tipo === 'largo' || c.ancho === 2 ? 'sm:col-span-2' : ''}>
        <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>{c.n}</label>
        {control}
        {esDeCompra(form, c) ? <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>Cuenta comprada: no la ha creado nadie del equipo.</p> : c.ayuda && <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }} data-ayuda-campo>{c.ayuda}</p>}
      </div>
    )
  }
  const formulario = (
    <form ref={formRef} onSubmit={guardar} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {cols.map(campo)}
      {error && <p className="sm:col-span-2 lg:col-span-3 text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
      {!editId && cfg.anadirOtra && tanda > 0 && (
        <p className="sm:col-span-2 lg:col-span-3 text-sm" data-tanda-guardadas style={{ color: 'var(--success)' }}>
          ✓ {tanda === 1 ? 'Cuenta guardada' : `${tanda} cuentas guardadas seguidas`}. Se han mantenido {cfg.anadirOtra.map((k) => (cols.find((c) => c.k === k)?.n || k).toLowerCase()).join(' y ')} para la siguiente.
        </p>
      )}
      <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-2">
        <Button type="submit" disabled={guardando}>{guardando ? 'Guardando…' : editId ? 'Guardar cambios' : `Guardar ${cfg.singular}`}</Button>
        {!editId && cfg.anadirOtra && <Button type="submit" variant="ghost" disabled={guardando} onClick={() => { otraRef.current = true }} data-guardar-y-otra title="Guarda esta cuenta y deja el formulario abierto con la misma fecha y proveedor">＋ Guardar y añadir otra</Button>}
        <Button type="button" variant="ghost" onClick={() => (editId ? cerrar() : setMostrarNuevo(false))}>{tanda > 0 && !editId ? 'Terminar' : 'Cancelar'}</Button>
      </div>
    </form>
  )

  const celda = (f, c, ocultar) => {
    const v = f[c.k]
    if (ocultar) return null
    if (esDeCompra(f, c)) return <span className="text-xs px-2 py-0.5 rounded-full whitespace-nowrap" data-comprada title="Cuenta comprada: no la ha creado nadie del equipo" style={{ background: 'color-mix(in srgb, var(--accent) 15%, transparent)', color: 'var(--accent)' }}>{c.sinEtiqueta || 'No aplica'}</span>
    if (c.usuarioIG && v) {
      const url = urlInstagram(v)
      const cuerpoIG = <CeldaCopia completo titulo={c.n} texto={usuarioIG(v)}>{url ? <a href={url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }} title="Abrir la cuenta de Instagram"><R>{v}</R></a> : null}{esVerificadaIG(verificadas, v) && <> <InsigniaVerificada size={14} /></>}</CeldaCopia>
      if (cfg.foto && c.principal) {
        const f = fotosIG[claveUsuario(v)]
        return <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }} data-foto-ig><FotoIG url={f?.url} url2={f?.url2} nombre={claveUsuario(v) || String(v)} size={34} />{cuerpoIG}</div>
      }
      return cuerpoIG
    }
    if (c.enlaceDe && v) {
      const url = f[c.enlaceDe]
      return <CeldaCopia completo titulo={c.n} texto={v}>{url ? <a href={/^https?:\/\//i.test(url) ? url : `https://${url}`} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }} title="Abrir la cuenta"><R>{v}</R></a> : null}</CeldaCopia>
    }
    if (c.tipo === 'estadoIG') {
      const i = infoIG(f)
      return i.estado ? <Etiqueta estado={i.estado} /> : <span style={{ color: 'var(--text-muted)', fontSize: 12 }} data-estado-ig-sin>{i.sin}</span>
    }
    if (c.notaBajaIG) {
      const i = infoIG(f)
      if (i.baja) {
        const fe = i.baja.fecha ? String(i.baja.fecha).slice(0, 10).split('-').reverse().join('/') : 'sin fecha'
        const nota = `⛔ @${claveIG(f.instagram)} dada de baja (${i.estado})${i.baja.fecha || i.baja.motivo ? ` el ${fe}` : ''} · Motivo: ${i.baja.motivo || 'sin indicar'}`
        return <div data-nota-baja-ig style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>{!vacio(v) && <CeldaCopia completo={!c.w} titulo={c.n} texto={v} muted />}<span className="text-xs" style={{ color: '#f87171', whiteSpace: 'normal' }}>{nota}</span></div>
      }
    }
    let cuerpo
    if (c.tipo === 'persona') cuerpo = canEdit && c.k === 'responsable' ? <PersonaEditable valor={v} personas={personas} extras={extras} esModelo={esModeloResp} onCambio={(n) => cambiarEstadoFila(f, c.k, n, 'el responsable')} /> : <CeldaCopia completo titulo={c.n} texto={c.k === 'responsable' ? rotuloResp(v) : conEtiqueta(v, extras)} />
    else if (c.tipo === 'modeloSel') cuerpo = <CeldaCopia completo titulo={c.n} texto={etiquetaModelo(nombreModelo(v))} />
    else if (c.tipo === 'secreto') cuerpo = verPass ? <CeldaSecreto valor={v} /> : <Candado />
    else if (c.tipo === 'estado') cuerpo = canEdit && cfg.estados ? <EstadoEditable valor={v} opciones={cfg.estados} onCambio={(n) => cambiarEstadoFila(f, c.k, n)} /> : vacio(v) ? <span style={{ color: 'var(--text-muted)' }}>—</span> : <Etiqueta estado={v} />
    else if (c.tipo === 'enlace') cuerpo = <CeldaCopia completo titulo={c.n} texto={v} muted>{v ? <a href={v} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>{String(v).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a> : null}</CeldaCopia>
    else if (c.tipo === 'fecha') cuerpo = <CeldaCopia completo titulo={c.n} texto={v ? String(v).split('-').reverse().join('/') : ''} />
    else cuerpo = <CeldaCopia completo={!c.w} titulo={c.n} texto={v} muted={c.tipo === 'largo' || c.w} >{c.mono && v ? <span className="font-mono tracking-wide"><R>{v}</R></span> : null}</CeldaCopia>
    if (es2faBloq(c)) cuerpo = <Candado que="el 2FA" />
    else if (c.qrDe) cuerpo = <div className="flex items-center gap-2" style={{ minWidth: 0 }}><div style={{ minWidth: 0, flex: '1 1 auto' }}>{cuerpo}</div><QrCelda usuario={f[c.qrDe]} canEdit={canEdit} /></div>
    return cuerpo
  }
  const tdStyle = (c, i) => ({
    ...(c.w ? { width: c.w, maxWidth: c.w } : { whiteSpace: 'nowrap' }),
    ...(i === 0 ? { position: 'sticky', left: 0, zIndex: 5, background: 'var(--panel)' } : {}),
  })
  const nCols = colsTabla.length + 1
  // Stock: la fecha y el proveedor solo se muestran en la primera fila de cada compra (las siguientes quedan en blanco)
  const agrupar = !!cfg.agrupar && !busca.trim() && fEstado === 'todos' && fModelo === 'todos' && fResp === 'todos' && ['orden', ...(cfg.agruparPorFecha ? ['auto'] : []), ...(cfg.agrupar || [])].includes(ordenK)
  const mismaCompra = (a, b) => !!a && !!b && cfg.agrupar.every((k) => (a[k] ?? '') === (b[k] ?? ''))
  // «Agrupar por fecha» (Stock Instagram): una sola fecha por grupo aunque cambie el proveedor; el proveedor solo se repite si cambia dentro de esa fecha
  const jerarquico = !!cfg.agruparPorFecha && ['auto', 'orden', cfg.agrupar?.[0]].includes(ordenK)
  const ocultarClave = (f, prev, k) => {
    if (!agrupar || !prev || !cfg.agrupar?.includes(k)) return false
    if (!jerarquico) return mismaCompra(f, prev)
    const i = cfg.agrupar.indexOf(k)
    return cfg.agrupar.slice(0, i + 1).every((kk) => (f[kk] ?? '') === (prev[kk] ?? ''))
  }

  return (
    <div>
      <style>{`
        .tabla-reg tbody tr.fila-reg { transition: background-color .2s ease; }
        .tabla-reg tbody tr.fila-reg:hover > td { background: var(--panel-alt) !important; }
        .tabla-reg tbody tr.fila-reg.editando > td { background: color-mix(in srgb, var(--accent) 14%, var(--panel)) !important; }
        .tabla-reg tbody tr.sobre > td { box-shadow: inset 0 3px 0 0 var(--accent); }
        .tabla-reg tbody tr.arrastrada { opacity: .45; }
        .tabla-reg thead th { text-transform: uppercase; letter-spacing: .06em; font-size: 11px; }
      `}</style>
      <datalist id="lista-modelos-ig">{modelos.map((m) => <option key={m} value={m} />)}</datalist>

      {mostrarNuevo && !editId && (
        <Panel className="p-5 mb-5">
          <p className="text-sm mb-4 font-medium">Nueva {cfg.singular}</p>
          {formulario}
        </Panel>
      )}

      <div className="mb-3 space-y-2" data-filtros-botones>
        {opsModelo && filas.length > 0 && (
          <FiltroBotones id="modelo" titulo="Modelo" valor={fModelo} onCambio={setFModelo}
            opciones={[{ v: 'todos', n: 'Todas', count: opsModelo.total }, ...opsModelo.lista.map((o) => ({ v: o.v, n: etiquetaModelo(o.v), count: o.count, modelo: o.v })), ...(opsModelo.haySin ? [{ v: SIN, n: 'Sin modelo', count: opsModelo.sin }] : [])]} />
        )}
        {colEstado && Object.keys(conteos).length > 0 && (
          <FiltroBotones id="estado" titulo="Estado" valor={fEstado} onCambio={setFEstado}
            opciones={[{ v: 'todos', n: 'Todos', count: conteosEstado.total }, ...Object.keys(conteos).sort().map((e) => ({ v: e, n: e, count: conteosEstado.m[e] || 0, color: colorEstado(e) }))]} />
        )}
        {opsResp && filas.length > 0 && (
          <FiltroBotones id="responsable" titulo="Responsable" valor={fResp} onCambio={setFResp}
            opciones={[{ v: 'todos', n: 'Todos', count: opsResp.total }, ...opsResp.lista.map((o) => ({ v: o.v, n: esModeloResp(o.v) ? `👩 ${o.v}` : o.v, count: o.count })), ...(opsResp.haySin ? [{ v: SIN, n: 'Sin asignar', count: opsResp.sin }] : [])]} />
        )}
      </div>
      <Panel ref={panelRef} className="overflow-clip" style={{ boxShadow: '0 8px 30px rgba(0,0,0,.25)' }}>
        <div className="px-4 py-3" style={{ background: 'var(--panel-alt)', borderBottom: '1px solid var(--border)' }}>
          <div className="flex flex-wrap items-end gap-2">
            <div className="grow basis-52"><Input placeholder="🔎 Buscar en esta tabla…" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
            <div className="w-56">
              <Select value={ordenK} onChange={(e) => { setOrdenK(e.target.value); setOrdenDir('asc') }} aria-label="Ordenar por">
                <option value="auto">Estado y antigüedad (automático)</option>
                <option value="orden">Orden manual (arrastrar filas)</option>
                {colsTabla.filter((c) => c.tipo !== 'secreto' && !es2faBloq(c)).map((c) => <option key={c.k} value={c.k}>Ordenar: {c.n}</option>)}
              </Select>
            </div>
            {ordenK !== 'auto' && <button type="button" onClick={() => setOrdenDir((d) => (d === 'asc' ? 'desc' : 'asc'))} className="px-3 py-2 rounded-md text-sm whitespace-nowrap" style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}>{ordenDir === 'asc' ? '▲ A→Z' : '▼ Z→A'}</button>}
            {canEdit && !editId && !cfg.sinAnadir && <Button onClick={mostrarNuevo ? () => setMostrarNuevo(false) : nuevo}>{mostrarNuevo ? 'Cancelar' : `+ Añadir ${cfg.singular}`}</Button>}
          </div>
          <div className="flex items-center gap-2 mt-2 text-xs flex-wrap" style={{ color: 'var(--text-muted)' }}>
            <span>{visibles.length} de {filas.length}</span>
            {(busca || fEstado !== 'todos' || fModelo !== 'todos' || fResp !== 'todos' || ordenK !== 'auto') && <button type="button" className="underline" onClick={() => { setBusca(''); setFEstado('todos'); setFModelo('todos'); setFResp('todos'); setOrdenK('auto'); setOrdenDir('asc') }}>Restablecer</button>}
          </div>
        </div>
        {aviso && <p className="px-4 py-2 text-sm flex items-center gap-3" style={{ color: aviso.tipo === 'error' ? 'var(--danger)' : 'var(--success)', background: 'var(--panel-alt)', borderBottom: '1px solid var(--border)' }}><span className="flex-1">{aviso.tipo === 'error' ? '⚠️ ' : '✅ '}{aviso.texto}</span><button type="button" onClick={() => setAviso(null)} aria-label="Cerrar aviso">✕</button></p>}
        {error && !mostrarNuevo && !editId && <p className="px-4 py-2 text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}

        {cargando ? <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p> : (
          <ScrollSuperior>
            <table className="tabla-reg text-sm" style={{ width: '100%' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', background: 'var(--panel)' }}>
                  {colsTabla.map((c, i) => (
                    <th key={c.k} className={`text-left px-4 py-3 font-medium whitespace-nowrap${i === 0 ? ' col-cuenta-fija' : ''}`} style={{ color: ordenK === c.k ? 'var(--accent)' : 'var(--text-muted)', ...(i === 0 ? { position: 'sticky', left: 0, zIndex: 6, background: 'var(--panel)' } : {}) }}>
                      {c.tipo === 'secreto' || es2faBloq(c) ? c.n : <button type="button" onClick={() => ordenarPor(c.k)} className="hover:underline uppercase" title="Ordenar por esta columna">{c.n}{ordenK === c.k ? (ordenDir === 'asc' ? ' ▲' : ' ▼') : ''}</button>}
                    </th>
                  ))}
                  <th style={{ position: 'sticky', right: 0, zIndex: 6, background: 'var(--panel)', borderLeft: '1px solid var(--border)' }} />
                </tr>
              </thead>
              <BusquedaContext.Provider value={busca}><tbody>
                {visibles.length === 0 ? (
                  <tr><td colSpan={nCols} className="px-4 py-10 text-center" style={{ color: 'var(--text-muted)' }}>{filas.length ? 'Nada coincide con los filtros.' : cfg.vacio}</td></tr>
                ) : visibles.map((f, idx) => {
                  const prevF = visibles[idx - 1]
                  const continua = agrupar && (jerarquico ? !!prevF && (f[cfg.agrupar[0]] ?? '') === (prevF[cfg.agrupar[0]] ?? '') : mismaCompra(f, prevF))
                  const inicio = agrupar && idx > 0 && !continua
                  return (
                  <Fragment key={f.id}>
                    <tr className={`fila-reg${editId === f.id ? ' editando' : ''}${sobre === f.id && arrastrando && arrastrando !== f.id ? ' sobre' : ''}${arrastrando === f.id ? ' arrastrada' : ''}`}
                      onDragOver={puedeArrastrar && arrastrando ? (e) => { e.preventDefault(); if (sobre !== f.id) setSobre(f.id) } : undefined}
                      onDrop={puedeArrastrar && arrastrando ? (e) => { e.preventDefault(); soltar(f.id) } : undefined}
                      style={{ borderBottom: editId === f.id ? 'none' : '1px solid var(--border)', borderTop: inicio ? '2px solid color-mix(in srgb, var(--accent) 45%, var(--border))' : undefined, height: 54 }}>
                      {colsTabla.map((c, i) => (
                        <td key={c.k} className={`px-4 align-middle${i === 0 ? ' font-medium col-cuenta-fija' : ''}`} style={tdStyle(c, i)}>
                          {i === 0 && puedeArrastrar ? (
                            <div className="flex items-center gap-2">
                              <span draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', f.id); const tr = e.currentTarget.closest('tr'); if (tr) e.dataTransfer.setDragImage(tr, 24, 20); setArrastrando(f.id) }} onDragEnd={() => { setArrastrando(null); setSobre(null) }}
                                className="cursor-grab select-none" style={{ color: 'var(--text-muted)', fontSize: 16, lineHeight: 1 }} title="Arrastra para cambiar el orden" aria-label="Arrastrar para ordenar">⠿</span>
                              {celda(f, c, ocultarClave(f, prevF, c.k))}
                            </div>
                          ) : celda(f, c, ocultarClave(f, prevF, c.k))}
                        </td>
                      ))}
                      <td className="px-4 align-middle" style={{ position: 'sticky', right: 0, zIndex: 5, background: 'var(--panel)', borderLeft: '1px solid var(--border)' }}>
                        <div className="flex gap-3 whitespace-nowrap">
                          {canEdit && cfg.sincroniza && onDarDeBaja && <button onClick={() => onDarDeBaja(f)} className="text-xs hover:underline" style={{ color: 'var(--gold)' }} title="Pasar la cuenta a Eliminadas (eliminada, suspendida o perdida) indicando el motivo">Dar de baja</button>}
                          {canEdit && cfg.rehabilitar && onRehabilitar && <button onClick={() => onRehabilitar(f)} className="text-xs hover:underline" style={{ color: 'var(--success)' }} title="Devolver la cuenta al cuadro General">Rehabilitar</button>}
                          {canEdit && <button onClick={() => (editId === f.id ? cerrar() : editar(f))} className="text-xs hover:underline" style={{ color: 'var(--accent)' }}>{editId === f.id && !cerrando ? 'Cerrar' : 'Editar'}</button>}
                          {canEdit && <button onClick={() => borrar(f)} className="text-xs hover:underline" style={{ color: 'var(--danger)' }}>Eliminar</button>}
                        </div>
                      </td>
                    </tr>
                    {editId === f.id && (
                      <tr style={{ borderBottom: '1px solid var(--border)' }}>
                        <td colSpan={nCols} style={{ padding: 0, background: 'var(--panel-alt)' }}>
                          <div style={{ position: 'sticky', left: 0, width: anchoVista }}>
                            <Desplegable abierto={!cerrando} onCerrado={finCierre}>
                              <div className="p-5">
                                <p className="text-sm mb-4 font-medium">Editar {f[colPrincipal.k] || cfg.singular}</p>
                                {formulario}
                              </div>
                            </Desplegable>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                  )
                })}
              </tbody></BusquedaContext.Provider>
            </table>
          </ScrollSuperior>
        )}
      </Panel>
    </div>
  )
}
