import { sincronizarCuenta } from '../lib/sincronizarCuenta'
import CuentasHuerfanas from '../components/CuentasHuerfanas'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { getProfilesByRoles } from '../lib/roles'
import { Panel, Button, Input, Select, Td, PageHeader } from '../components/ui'
import CeldaCopia from '../components/CeldaCopia'
import SelectorPaises from '../components/SelectorPaises'
import { Banderas } from '../components/Banderas'
import { analizarPublico, aListaPublico, nombrePais } from '../lib/paisesPublico'
import ScrollSuperior from '../components/ScrollSuperior'
import Desplegable from '../components/Desplegable'
import ZeroAccounts from './ZeroAccounts'
import IGProfileMetrics from './IGProfileMetrics'
import SltLinks from './SltLinks'
import TablaRegistros, { Etiqueta, EstadoEditable, colorEstado } from '../components/TablaRegistros'
import FiltroBotones from '../components/FiltroBotones'
import { useOrdenPestanas } from '../lib/ordenPestanas'
import ModalMotivo, { hoyLocal } from '../components/ModalMotivo'
import { coincidePalabras } from '../lib/buscar'
import { BusquedaContext, R } from '../components/Resaltar'
import { SECCIONES, ORDEN_SECCIONES, ESTADOS_CUENTA, ESTADOS_GENERAL, estadoDeCuenta, normalizaEstado } from '../lib/cuentasIGSecciones'
import QrCelda from '../components/QrCelda'
import { PERMISO_IG_2FA, PERMISO_IG_HISTORIAL, PERMISO_IG_CONTRASENAS, permisoSeccionIG, PERMISO_IG_EDITAR, PERMISO_IG_BAJA, PERMISO_IG_ORDENAR, PERMISO_IG_EXPORTAR } from '../lib/navigation'
import { urlInstagram, usuarioIG } from '../lib/instagramLink'
import InsigniaVerificada from '../components/InsigniaVerificada'
import { useVerificadasIG, esVerificadaIG } from '../lib/verificadasIG'
import HistorialIG from '../components/HistorialIG'
import ExportarCuentasIG from '../components/ExportarCuentasIG'
import FotoIG from '../components/FotoIG'
import ConNew from '../components/ConNew'
import { moverFila, guardarOrden } from '../lib/ordenManual'
import { compararAuto } from '../lib/ordenAutomatico'
import { leerOrden, guardarOrden as recordarOrden } from '../lib/ordenGuardado'
import { copiarFotosIG, releerFotosIG } from '../lib/fotosIG'
import { etiquetaModelo, modelosElegibles, esExmodelo } from '../lib/modelPhotos'
import { useEsNuevoEquipo, EtiquetaNew } from '../components/NuevoEquipo'

// Columnas: k = clave de orden, n = cabecera. Todo se ve completo salvo 2FA, Observaciones y Restricciones, que se abrevian (con «ver más») si son largas: `w` es su ancho máximo.
const COLS = [
  { k: 'cuenta', n: 'Cuenta actual' }, { k: 'seguidores', n: 'Seguidores' }, { k: 'modelo', n: 'Modelo' }, { k: 'estado', n: 'Estado' },
  { k: 'responsable', n: 'Responsable' }, { k: 'publico', n: 'Público' }, { k: 'original', n: 'IG original' },
  { k: 'correo', n: 'Correo' }, { k: 'dosfa', n: '2FA', w: 200 },
  { k: 'asignacion', n: 'Asignación' }, { k: 'dias', n: 'Días' }, { k: 'obs', n: 'Observaciones', w: 260 },
  { k: 'restr', n: 'Restricciones', w: 260 }, { k: 'acc', n: '' },
]
const ORDENABLES = [{ k: 'auto', n: 'Estado y antigüedad (automático)' }, { k: 'manual', n: 'Orden manual (arrastrar)' }, ...COLS.filter((c) => c.k !== 'acc')]
const vacio = (v) => v === null || v === undefined || v === ''


const EMPTY_FORM = {
  original_username: '',
  email: '',
  profile_link: '',
  username: '',
  model_id: '',
  target_audience: '',
  bio_link: '',
  status: 'calentando',
  assigned_to: '',
  resp_modelo: '',   // id de la modelo cuando ELLA maneja la cuenta (en vez de un asistente)
  two_fa_code: '',
  assigned_at: '',
  observations: '',
  restrictions: '',
}

// Cuenta NUEVA: lleva menos de un mes (desde la fecha de asignación/creación; si no hay, desde que se añadió al CRM)
function esCuentaNueva(a) {
  const f = a?.assigned_at || a?.created_at
  if (!f) return false
  const ini = new Date(String(f).length <= 10 ? `${f}T00:00:00` : f)
  if (Number.isNaN(ini.getTime())) return false
  const limite = new Date(ini); limite.setMonth(limite.getMonth() + 1)
  return limite.getTime() > Date.now() && ini.getTime() <= Date.now() + 86400000
}
function diasTranscurridos(fecha) {
  if (!fecha) return '—'
  const dias = Math.floor((Date.now() - new Date(fecha).getTime()) / 86400000)
  return dias >= 0 ? dias : '—'
}

// Texto que se edita en la propia celda (Observaciones / Restricciones): pulsa ✎, escribe y Enter (o sal de la casilla) para guardar; Esc cancela
function TextoEditable({ valor, titulo, canEdit, onGuardar }) {
  const [editando, setEditando] = useState(false)
  const [borrador, setBorrador] = useState('')
  const hecho = useRef(false)
  if (!canEdit) return <CeldaCopia titulo={titulo} texto={valor} muted />
  const abrir = () => { hecho.current = false; setBorrador(valor || ''); setEditando(true) }
  const cerrar = (guardar) => {
    if (hecho.current) return
    hecho.current = true; setEditando(false)
    if (guardar && borrador.trim() !== String(valor || '').trim()) onGuardar(borrador.trim())
  }
  if (editando) {
    return (
      <input autoFocus value={borrador} onChange={(e) => setBorrador(e.target.value)} data-texto-inline={titulo} placeholder={titulo}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); cerrar(true) } else if (e.key === 'Escape') { e.preventDefault(); cerrar(false) } }}
        onBlur={() => cerrar(true)}
        className="text-sm rounded-md px-2 py-1 outline-none" style={{ background: 'var(--panel-alt)', color: 'var(--text)', border: '1px solid var(--accent)', width: 230, maxWidth: '100%' }} />
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
      {valor ? <span className="min-w-0 flex-1"><CeldaCopia titulo={titulo} texto={valor} muted /></span> : null}
      <button type="button" onClick={abrir} data-editar-texto={titulo} title={valor ? `Editar ${titulo.toLowerCase()}` : `Añadir ${titulo.toLowerCase()}`} aria-label={`Editar ${titulo}`}
        className="shrink-0 text-xs rounded px-1.5 py-0.5" style={{ color: 'var(--accent)', border: '1px dashed var(--border)' }}>{valor ? '✎' : '+ Añadir'}</button>
    </span>
  )
}

// Público de la cuenta: solo banderas (el nombre sale al pasar el ratón). Lo que no sea un país de la lista se muestra como texto.
function CeldaPublico({ lista }) {
  const { codigos, otros } = analizarPublico(lista)
  if (!codigos.length && !otros.length) return <span style={{ color: 'var(--text-muted)' }}>—</span>
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap" title={[nombrePais(codigos), ...otros].filter(Boolean).join(' · ')} data-publico-celda>
      {codigos.length > 0 && <Banderas valor={codigos} />}
      {otros.length > 0 && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{otros.join(', ')}</span>}
    </span>
  )
}

export default function InstagramAccounts() {
  const { hasAnyRole, puedeVer, puedeTab, nivelIG } = useAuth()
  const esNuevoEq = useEsNuevoEquipo()   // responsable con menos de un mes en el CRM → etiqueta NEW
  const verificadas = useVerificadasIG()
  const ver2fa = puedeVer(PERMISO_IG_2FA, ['admin', 'ig_manager', 'ig_assistant'])
  const canDelete = hasAnyRole(['admin', 'ig_manager'])
  // Acciones del apartado General: se ajustan desde Equipo → Permisos → Cuentas de Instagram
  // Si en Equipo → Permisos se ha marcado el nivel «gestión total» (o se ha quitado) del General, manda sobre las tres acciones; si no, valen las de siempre
  const nivelGeneral = nivelIG('general')
  const gestionGeneral = nivelGeneral.gestMarcada != null
  const canEdit = gestionGeneral ? nivelGeneral.gestion : puedeVer(PERMISO_IG_EDITAR, ['admin', 'ig_manager', 'ig_assistant'])
  const canBaja = gestionGeneral ? nivelGeneral.gestion : puedeVer(PERMISO_IG_BAJA, ['admin', 'ig_manager'])
  const canOrdenar = gestionGeneral ? nivelGeneral.gestion : puedeVer(PERMISO_IG_ORDENAR, ['admin', 'ig_manager'])
  const verExportar = puedeVer(PERMISO_IG_EXPORTAR, ['admin', 'ig_manager', 'ig_assistant'])
  const [params, setParams] = useSearchParams()
  // Eliminadas, Stock mails, Cuentas propias y Stock Instagram llevan credenciales: solo admin y manager de Instagram
  const verSecciones = hasAnyRole(['admin', 'ig_manager'])
  // Qué apartados ve cada rol: se ajusta desde Equipo → Permisos (por defecto, admin y Manager de Instagram)
  const seccionesVisibles = ORDEN_SECCIONES.filter((id) => puedeVer(permisoSeccionIG(id), ['admin', 'ig_manager']))
  const tabParam = params.get('tab')
  const verGeneral = puedeTab('/instagram', 'general')
  const verMetricas = puedeTab('/instagram', 'metricas')   // Equipo → Permisos → Cuentas de Instagram → Métricas de perfil
  const verCero = puedeTab('/instagram', 'cero')
  const verEnlaces = puedeTab('/instagram', 'enlaces')   // Enlaces de SLT (antes era un apartado suelto del menú)
  const ordenTabs = useOrdenPestanas('instagram', [...(verGeneral ? [['cuentas', 'General']] : []), ...seccionesVisibles.map((id) => [id, SECCIONES[id].pestana]), ...(verMetricas ? [['metricas', 'Métricas de perfil']] : []), ...(verCero ? [['cero', 'Cuentas de cero']] : []), ...(verEnlaces ? [['enlaces', 'Enlaces de SLT']] : [])])
  const disponibles = [...(verGeneral ? ['cuentas'] : []), ...seccionesVisibles, ...(verMetricas ? ['metricas'] : []), ...(verCero ? ['cero'] : []), ...(verEnlaces ? ['enlaces'] : [])]
  const tab = disponibles.includes(tabParam) ? tabParam : (disponibles[0] || 'cuentas')   // si no se puede ver General, se abre la primera pestaña permitida
  const [accounts, setAccounts] = useState([])
  const [models, setModels] = useState([])
  const [assistants, setAssistants] = useState([])
  const [creadores, setCreadores] = useState([]) // opciones del campo «Creador» de Cuentas propias
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [origenes, setOrigenes] = useState({})   // «IG original» automático: cuenta comprada -> su original · propia · de la modelo
  const origenDe = (a) => origenes[a.id]?.origen || a.original_username || ''
  const esTextoFijo = (a) => origenes[a.id]?.tipo === 'propia' || origenes[a.id]?.tipo === 'modelo'
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [error, setError] = useState(null)
  const [seguidores, setSeguidores] = useState({}) // account_id -> última lectura de seguidores
  const [fotos, setFotos] = useState({}) // account_id -> foto de perfil de Instagram
  const [recup, setRecup] = useState(null) // recuperación de fotos: { fase:'copiando'|'releer'|'releyendo'|'fin', ... }
  const [ordenIni] = useState(() => leerOrden('general', ORDENABLES.map((c) => c.k)))
  const [ordenK, setOrdenK] = useState(ordenIni.k)   // por defecto: activas primero, luego en reposo y suspendidas, de más antigua a más reciente. «manual» = el orden que pones tú arrastrando. Lo que elijas se queda guardado hasta que lo cambies
  const [ordenDir, setOrdenDir] = useState(ordenIni.dir)
  useEffect(() => { recordarOrden('general', ordenK, ordenDir) }, [ordenK, ordenDir])
  const [fModelo, setFModelo] = useState('todos')
  const [fEstado, setFEstado] = useState('todos')
  const [fResp, setFResp] = useState('todos')
  const [busca, setBusca] = useState('')
  const [arrastrando, setArrastrando] = useState(null)
  const [sobre, setSobre] = useState(null)
  const [bajaFila, setBajaFila] = useState(null)   // fila de Cuentas propias / de modelos que se va a dar de baja
  const [bajaDe, setBajaDe] = useState(null)         // cuenta que se va a dar de baja (eliminada/suspendida)
  const [rehabDe, setRehabDe] = useState(null)        // fila de Eliminadas que se va a rehabilitar
  const [modalErr, setModalErr] = useState(null)
  const [trabajando, setTrabajando] = useState(false)
  const [versionElim, setVersionElim] = useState(0)
  const [cerrando, setCerrando] = useState(false)   // la ventana de edición se está plegando
  const panelRef = useRef(null)
  const [anchoVista, setAnchoVista] = useState(900)

  // Valor de cada columna para ordenar
  function valorDe(a, k) {
    switch (k) {
      case 'manual': return a.orden != null ? Number(a.orden) : null
      case 'cuenta': return (a.username || '').toLowerCase()
      case 'modelo': return a.models?.stage_name ? a.models.stage_name.toLowerCase() : null
      case 'estado': return ESTADOS_CUENTA.indexOf(estadoDeCuenta(a))
      case 'responsable': return a.profiles?.full_name ? a.profiles.full_name.toLowerCase() : null
      case 'seguidores': return seguidores[a.id] != null ? Number(seguidores[a.id]) : null
      case 'original': return origenDe(a) ? origenDe(a).toLowerCase() : null
      case 'correo': return a.email ? a.email.toLowerCase() : null
      case 'dosfa': return ver2fa ? (a.two_fa_code || null) : null
      case 'publico': return (a.target_audience || []).join(', ').toLowerCase() || null
      case 'asignacion': return a.assigned_at || null
      case 'dias': return a.assigned_at ? Number(diasTranscurridos(a.assigned_at)) : null
      case 'obs': return a.observations ? a.observations.toLowerCase() : null
      case 'restr': return a.restrictions ? a.restrictions.toLowerCase() : null
      default: return null
    }
  }
  const cmp = (x, y) => (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true }))

  // ¿La cuenta pasa los filtros activos? `omitir` salta uno de los grupos: así los recuentos de cada fila de botones
  // se calculan con los OTROS filtros ya aplicados (si eliges a Ana, los responsables solo cuentan las cuentas de Ana).
  const respValor = (a) => (a.responsable_modelo_id ? 'm:' + a.responsable_modelo_id : (a.assigned_to || ''))
  const nombreModeloResp = (id) => etiquetaModelo(models.find((m) => m.id === id)?.stage_name) || 'Modelo'
  const modelosOrdenadas = (actual) => modelosElegibles(models, actual).sort((x, y) => String(x.stage_name).localeCompare(String(y.stage_name), 'es'))
  const coincide = (a, omitir) => {
    const q = busca.trim().toLowerCase()
    if (omitir !== 'modelo' && fModelo !== 'todos' && (fModelo === 'sin' ? a.model_id : a.model_id !== fModelo)) return false
    if (omitir !== 'estado' && fEstado !== 'todos' && estadoDeCuenta(a) !== fEstado) return false
    if (omitir !== 'resp' && fResp !== 'todos' && (fResp === 'sin' ? respValor(a) : respValor(a) !== fResp)) return false
    if (q && !coincidePalabras(q, [a.username, origenDe(a), a.email, a.models?.stage_name, a.profiles?.full_name, a.observations, a.restrictions, a.models ? null : a.model_id ? null : 'sin modelo'])) return false
    return true
  }
  const contar = (omitir, clave) => { const m = {}; let total = 0; accounts.forEach((a) => { if (!coincide(a, omitir)) return; total++; const k = clave(a); m[k] = (m[k] || 0) + 1 }); return { m, total } }
  const visibles = useMemo(() => {
    const lista = accounts.filter((a) => coincide(a))
    if (ordenK === 'auto') return lista.sort((p, q2) => compararAuto({ estado: estadoDeCuenta(p), fecha: p.assigned_at || p.created_at, desempate: p.username }, { estado: estadoDeCuenta(q2), fecha: q2.assigned_at || q2.created_at, desempate: q2.username }))
    if (ordenK === 'manual') return lista.sort((p, q2) => (Number(p.orden ?? 1e15) - Number(q2.orden ?? 1e15)) || cmp(valorDe(p, 'cuenta'), valorDe(q2, 'cuenta')))
    const dir = ordenDir === 'asc' ? 1 : -1
    return lista.sort((p, q2) => {
      const vp = valorDe(p, ordenK), vq = valorDe(q2, ordenK)
      // Lo que no tiene valor (sin modelo, sin responsable…) va siempre al final, ordenes como ordenes
      if (vacio(vp) !== vacio(vq)) return vacio(vp) ? 1 : -1
      if (!vacio(vp)) { const c = cmp(vp, vq); if (c) return c * dir }
      // Desempate: el orden automático (activas → en reposo → suspendidas, y de más antigua a más reciente)
      return compararAuto({ estado: estadoDeCuenta(p), fecha: p.assigned_at || p.created_at, desempate: p.username }, { estado: estadoDeCuenta(q2), fecha: q2.assigned_at || q2.created_at, desempate: q2.username })
    })
  }, [accounts, seguidores, ordenK, ordenDir, fModelo, fEstado, fResp, busca]) // eslint-disable-line
  const hayFiltros = fModelo !== 'todos' || fEstado !== 'todos' || fResp !== 'todos' || busca.trim() !== ''
  // Arrastrar filas: solo con el orden manual y sin filtros (así lo que ves es la lista completa)
  const puedeArrastrar = canOrdenar && ordenK === 'manual' && !busca.trim() && fModelo === 'todos' && fEstado === 'todos' && fResp === 'todos' && !editingId
  async function soltar(haciaId) {
    const desde = arrastrando
    setArrastrando(null); setSobre(null)
    if (!desde || desde === haciaId) return
    const { lista, cambios } = moverFila(visibles, desde, haciaId)
    if (!cambios.length) return
    setAccounts((prev) => prev.map((r) => lista.find((x) => x.id === r.id) ? { ...r, orden: lista.find((x) => x.id === r.id).orden } : r))
    const err = await guardarOrden('instagram_accounts', cambios)
    if (err) { setError('No se pudo guardar el orden: ' + err.message); load() }
  }
  function ordenarPor(k) { if (k === ordenK) setOrdenDir((d) => (d === 'asc' ? 'desc' : 'asc')); else { setOrdenK(k); setOrdenDir('asc') } }

  // «Creador» (Cuentas propias): asistentes y extrabajadores de Instagram. Las cuentas de las modelos van en «Cuentas de modelos».
  async function cargarCreadores(profs, mods) {
    const limpia = (n) => String(n || '').replace(/\s*\(extrabajador\)\s*$/i, '').trim()
    let ex = []
    try {
      const { data: ur } = await supabase.from('user_roles').select('user_id').in('role', ['ig_assistant', 'ig_manager'])
      const ids = Array.from(new Set((ur || []).map((r) => r.user_id)))
      if (ids.length) {
        const { data: pr, error: e2 } = await supabase.from('profiles').select('id, full_name, extrabajador').in('id', ids).eq('extrabajador', true)
        if (!e2) ex = (pr || []).map((x) => limpia(x.full_name)).filter(Boolean)
      }
    } catch { /* sin extrabajadores */ }
    const uniq = (a) => Array.from(new Set(a)).sort((x, y) => x.localeCompare(y, 'es'))
    setCreadores([
      { grupo: 'Equipo de Instagram', items: uniq(profs.map((x) => limpia(x.full_name)).filter(Boolean)) },
      { grupo: 'Extrabajadores de Instagram', items: uniq(ex) },
      { grupo: 'Modelos (ellas manejan su cuenta)', items: uniq(modelosElegibles(mods || []).map((m) => m.stage_name).filter(Boolean)) },   // solo para el campo «Responsable»
    ])
  }

  async function load() {
    setLoading(true)
    const [{ data: accEmb, error: errEmb }, { data: mods }, profs] = await Promise.all([
      supabase.from('instagram_accounts').select('*, models!model_id(stage_name), profiles(full_name)').eq('archivada', false).order('created_at', { ascending: false }),
      supabase.from('models').select('id, stage_name'),
      getProfilesByRoles(['ig_assistant', 'ig_manager', 'admin']),   // el admin y el manager también pueden ser creador o responsable
    ])
    let acc = accEmb
    if (errEmb) {
      // La consulta con modelo y responsable incluidos ha fallado (p. ej. relaciones ambiguas entre tablas): se reintenta simple y se
      // completan los nombres aquí, para que la lista nunca salga vacía sin explicación.
      const { data: plano, error: errPlano } = await supabase.from('instagram_accounts').select('*').eq('archivada', false).order('created_at', { ascending: false })
      if (errPlano) setError('No se pudieron cargar las cuentas: ' + errPlano.message)
      else {
        setError('Aviso: la consulta completa falló (' + errEmb.message + '). Se muestran las cuentas con los nombres completados aquí; avisa para corregirlo en la base de datos.')
        acc = (plano || []).map((x) => ({ ...x, models: (mods || []).find((m) => m.id === x.model_id) ? { stage_name: (mods || []).find((m) => m.id === x.model_id).stage_name } : null, profiles: (profs || []).find((p) => p.id === x.assigned_to) ? { full_name: (profs || []).find((p) => p.id === x.assigned_to).full_name } : null }))
      }
    }
    setAccounts(acc || [])
    supabase.rpc('ig_origenes').then(({ data: og, error: eo }) => {
      if (eo || !Array.isArray(og)) return   // sin la migración 117 se sigue viendo lo escrito a mano
      const m = {}; og.forEach((r) => { if (r.origen) m[r.cuenta_id] = { origen: r.origen, tipo: r.tipo } }); setOrigenes(m)
    })
    supabase.from('ig_profile_stats').select('account_id, followers, profile_pic_url, captured_at').order('captured_at', { ascending: false }).limit(2000).then(({ data: st }) => {
      const m = {}, ft = {}
      ;(st || []).forEach((r) => { if (!(r.account_id in m)) m[r.account_id] = r.followers; if (r.profile_pic_url && !(r.account_id in ft)) ft[r.account_id] = r.profile_pic_url })
      setSeguidores(m); setFotos(ft)
    })
    setModels(mods || [])
    setAssistants(profs)
    cargarCreadores(profs, mods || [])
    setLoading(false)
  }

  useEffect(() => { load() }, [])
  const sinCopia = accounts.filter((a) => !a.foto_url)
  async function recuperarFotos() {
    setRecup({ fase: 'copiando' })
    try {
      const res = await copiarFotosIG(sinCopia.map((a) => a.id))
      const bien = res.filter((r) => r.ok).length
      const pendientes = res.filter((r) => !r.ok)
      await load()
      setRecup(pendientes.length ? { fase: 'releer', bien, pendientes } : { fase: 'fin', bien, texto: `Listo: ${bien} fotos guardadas de forma permanente. No se ha gastado ningún crédito.` })
    } catch (e) { setRecup({ fase: 'fin', error: e.message || String(e) }) }
  }
  async function releerPendientes() {
    const ids = recup.pendientes.map((p) => p.account_id)
    setRecup({ ...recup, fase: 'releyendo' })
    try {
      const r = await releerFotosIG(ids)
      await load()
      setRecup({ fase: 'fin', texto: `Releídas ${r.ok} de ${ids.length} cuentas.` + (r.errores.length ? ' No se pudieron leer: ' + r.errores.join(' · ') : ' Sus fotos ya están guardadas de forma permanente.') })
    } catch (e) { setRecup({ fase: 'fin', error: e.message || String(e) }) }
  }
  // Al volver al cuadro General se recargan los datos, así se ve lo que se haya cambiado en los otros apartados
  const primeraVez = useRef(true)
  useEffect(() => { if (primeraVez.current) { primeraVez.current = false; return } if (tab === 'cuentas') load() }, [tab]) // eslint-disable-line
  // La ventana de edición se ajusta al ancho visible de la tabla (aunque la tabla sea más ancha y tenga scroll)
  useEffect(() => {
    const el = panelRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const medir = () => setAnchoVista(Math.max(320, el.clientWidth - 2))
    medir()
    const ro = new ResizeObserver(medir); ro.observe(el)
    return () => ro.disconnect()
  }, [loading, tab])

  function startCreate() {
    setEditingId(null); setCerrando(false)
    setForm(EMPTY_FORM)
    setShowForm(true)
  }

  function startEdit(a) {
    setShowForm(false); setCerrando(false)
    setEditingId(a.id)
    setForm({
      original_username: a.original_username || '',
      email: a.email || '',
      profile_link: a.profile_link || '',
      username: a.username || '',
      model_id: a.model_id || '',
      target_audience: (a.target_audience || []).join(', '),
      bio_link: a.bio_link || '',
      status: a.status || 'calentando',
      estado_cuenta: estadoDeCuenta(a) || 'ACTIVA',
      assigned_to: a.assigned_to || '',
      resp_modelo: a.responsable_modelo_id || '',
      two_fa_code: a.two_fa_code || '',
      assigned_at: a.assigned_at || '',
      observations: a.observations || '',
      restrictions: a.restrictions || '',
    })
  }
  const cerrarEdicion = () => setCerrando(true)          // se pliega con animación y luego se quita
  const finEdicion = () => { setEditingId(null); setCerrando(false); setError(null) }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    const payload = {
      original_username: form.original_username || null,
      email: form.email || null,
      profile_link: urlInstagram(form.username) || null,   // el enlace se crea solo a partir del usuario
      username: usuarioIG(form.username) || form.username,
      model_id: form.model_id || null,
      target_audience: form.target_audience
        ? form.target_audience.split(',').map((s) => s.trim()).filter(Boolean)
        : null,
      bio_link: form.bio_link || null,
      status: form.status,
      estado_cuenta: form.estado_cuenta,
      assigned_to: form.resp_modelo ? null : (form.assigned_to || null),   // si la lleva la modelo, no hay asistente (y no cuenta en incentivos ni pagos de asistentes)
      // solo se envía si hace falta: así sigue funcionando aunque aún no se haya ejecutado el SQL 381
      ...((form.resp_modelo || accounts.find((x) => x.id === editingId)?.responsable_modelo_id) ? { responsable_modelo_id: form.resp_modelo || null } : {}),
      two_fa_code: form.two_fa_code || null,
      assigned_at: form.assigned_at || null,
      observations: form.observations || null,
      restrictions: form.restrictions || null,
    }

    const filaAntes = editingId ? { ...(accounts.find((x) => x.id === editingId) || {}) } : null   // cómo estaba antes de guardar
    const { error } = editingId
      ? await supabase.from('instagram_accounts').update(payload).eq('id', editingId)
      : await supabase.from('instagram_accounts').insert([payload])

    if (error) {
      setError('No se pudo guardar. Comprueba que el usuario no esté ya registrado.')
      return
    }
    if (editingId) {
      // lo editado en General se refleja también en Cuentas propias / Cuentas de modelos
      const antes = filaAntes && filaAntes.id ? filaAntes : null
      if (antes) sincronizarCuenta(supabase, 'general', { ...antes, original_username: origenDe(antes) || antes.original_username || null }, { ...antes, ...payload, original_username: origenDe(antes) || payload.original_username || antes.original_username || null }).catch(() => {})
      if (antes) reflejarEnTablas(antes, { estado: form.estado_cuenta, modelo_id: form.model_id || null, responsable: nombreResponsable(form.resp_modelo || null, form.resp_modelo ? '' : form.assigned_to) })
      cerrarEdicion()
    } else { setShowForm(false); setForm(EMPTY_FORM) }
    load()
  }

  const fmt = (f) => String(f || '').split('-').reverse().join('/')

  // Contraseñas (Instagram y correo) que la cuenta tiene en Cuentas propias / Cuentas de modelos, para guardarlas en su ficha de Eliminadas.
  // Se leen ANTES de dar de baja, por si al archivar la cuenta esas filas se quitan de su hoja.
  async function credencialesDe(cuentaId, usuario) {
    for (const t of ['ig_cuentas_propias', 'ig_cuentas_modelos']) {
      let data = null
      if (cuentaId) ({ data } = await supabase.from(t).select('contrasena, contrasena_email').eq('cuenta_id', cuentaId).limit(1))
      if (!data?.length && usuario) ({ data } = await supabase.from(t).select('contrasena, contrasena_email').ilike('usuario', String(usuario).replace(/[\\%_]/g, '\\$&')).limit(1))
      const r = data?.[0]
      if (r && (r.contrasena || r.contrasena_email)) return { contrasena: r.contrasena || null, contrasena_email: r.contrasena_email || null }
    }
    return {}
  }
  // Inserta la ficha en Eliminadas. Si faltan migraciones (hojas_previas = 125, contraseñas = 393), la guarda sin esas columnas en vez de fallar.
  async function insertarEliminada(ficha) {
    let f = { ...ficha }
    for (let i = 0; i < 3; i++) {
      const r = await supabase.from('ig_eliminadas').insert([f]).select('id').single()
      if (!r.error) return r
      const m = r.error.message || ''
      if (/hojas_previas/.test(m) && 'hojas_previas' in f) { delete f.hojas_previas; continue }
      if (/contrasena/.test(m) && ('contrasena' in f || 'contrasena_email' in f)) { delete f.contrasena; delete f.contrasena_email; continue }
      return r
    }
    return supabase.from('ig_eliminadas').insert([f]).select('id').single()
  }

  // General → Eliminadas: la cuenta NO se borra (conserva planificaciones, reels y métricas), se guarda una ficha en Eliminadas y se oculta del General
  async function bajaCuenta(a, { tipo, motivo, fecha }) {
    const obs = [a.observations, a.restrictions ? `Restricciones: ${a.restrictions}` : null].filter(Boolean).join(' · ') || null
    const ficha = {
      cuenta_id: a.id, estado: tipo, motivo, fecha_eliminacion: fecha,
      instagram_nuevo: a.username, instagram_original: origenDe(a) || null, correo: a.email || null, link: urlInstagram(a.username) || null,
      modelo: a.models?.stage_name || null, idioma: (a.target_audience || []).join(', ') || null, link_bio: a.bio_link || null,
      asistente: a.profiles?.full_name || null, dos_fa: a.two_fa_code || null, fecha_asignacion: a.assigned_at || null, observaciones: obs,
      ...(await credencialesDe(a.id, a.username)),
    }
    const { data: ins, error: e1 } = await insertarEliminada(ficha)
    if (e1) return 'No se pudo guardar en Eliminadas: ' + e1.message
    const { error: e2 } = await supabase.from('instagram_accounts').update({ archivada: true }).eq('id', a.id)
    if (e2) { await supabase.from('ig_eliminadas').delete().eq('id', ins.id); return 'No se pudo quitar del General: ' + e2.message }
    return null
  }
  async function darDeBaja(datos) {
    const a = bajaDe
    setTrabajando(true); setModalErr(null)
    const err = await bajaCuenta(a, datos)
    if (err) { setTrabajando(false); setModalErr(err); return }
    setTrabajando(false); setBajaDe(null)
    if (editingId === a.id) finEdicion()
    setVersionElim((v) => v + 1)
    load()
  }

  // Cuentas propias / Cuentas de modelos → Eliminadas. Si la cuenta está en General se da de baja esa misma (como desde General);
  // si no está, se guarda la ficha en Eliminadas con los datos de la fila y la fila pasa al estado elegido.
  async function darDeBajaFila({ tipo, motivo, fecha }) {
    const { f, esModelos } = bajaFila
    setTrabajando(true); setModalErr(null)
    try {
      const usuario = usuarioIG(f.usuario)
      let cuenta = null
      if (f.cuenta_id) { const { data } = await supabase.from('instagram_accounts').select('*, models!model_id(stage_name), profiles(full_name)').eq('id', f.cuenta_id).maybeSingle(); cuenta = data }
      if (!cuenta && usuario) {
        const { data: cand } = await supabase.from('instagram_accounts').select('*, models!model_id(stage_name), profiles(full_name)').ilike('username', usuario)
        cuenta = (cand || []).find((c) => String(c.username).trim().toLowerCase() === usuario.toLowerCase()) || null
      }
      if (cuenta?.archivada) throw new Error(`@${usuario} ya está dada de baja (mírala en Eliminadas).`)
      if (cuenta) {
        const err = await bajaCuenta(cuenta, { tipo, motivo, fecha })
        if (err) throw new Error(err)
      } else {
        if (!usuario) throw new Error('Esta fila no tiene usuario de Instagram.')
        const mod = models.find((m) => m.id === f.modelo_id)
        const ficha = {
          estado: tipo, motivo, fecha_eliminacion: fecha, instagram_nuevo: usuario, instagram_original: f.instagram_original || null, correo: f.email || null,
          link: urlInstagram(usuario) || null, modelo: mod?.stage_name || null, asistente: String(f.responsable || (esModelos || String(f.instagram_original || '').trim() ? '' : f.creador) || '').replace(/\s*\(extrabajador\)\s*$/i, '') || null,
          dos_fa: f.dos_fa || null, fecha_asignacion: f.fecha_creacion || null,
          contrasena: f.contrasena || null, contrasena_email: f.contrasena_email || null,
          hojas_previas: { [esModelos ? 'modelos' : 'propias']: [f] },   // lo que tenía la fila, para devolverlo si se rehabilita
        }
        const { error: e1 } = await insertarEliminada(ficha)
        if (e1) throw new Error('No se pudo guardar en Eliminadas: ' + e1.message)
        await supabase.from(esModelos ? 'ig_cuentas_modelos' : 'ig_cuentas_propias').delete().eq('id', f.id)
        // En Stock Instagram la línea se conserva y se marca ELIMINADA. Se busca por nombre EXACTO y se actualiza por id:
        // un ilike con el nombre a pelo trata «_» y «%» como comodines (muchos usuarios llevan «_») y marcaba otras cuentas del mismo lote.
        {
          const nm = (t) => String(t || '').trim().replace(/^@+/, '').toLowerCase()
          const u = nm(usuario)
          if (u) {
            const { data: cand } = await supabase.from('ig_stock_instagram').select('id, instagram_actual, instagram_original').or(`instagram_actual.ilike.%${u.replace(/[,()]/g, '')}%,instagram_original.ilike.%${u.replace(/[,()]/g, '')}%`).limit(50)
            const exactas = (cand || []).filter((r) => (nm(r.instagram_actual) ? nm(r.instagram_actual) === u : nm(r.instagram_original) === u))
            for (const r of exactas) await supabase.from('ig_stock_instagram').update({ estado: 'ELIMINADA' }).eq('id', r.id)
          }
        }
      }
      setBajaFila(null); setVersionElim((v) => v + 1)
    } catch (ex) { setModalErr(ex.message) }
    setTrabajando(false)
  }

  // Eliminadas → General (pidiendo el motivo). Si la ficha viene de una cuenta del CRM se reactiva esa misma; si viene del Excel se crea de nuevo en General.
  async function rehabilitar({ motivo, fecha }) {
    const f = rehabDe
    setTrabajando(true); setModalErr(null)
    const nota = `Eliminada/suspendida${f.fecha_eliminacion ? ' el ' + fmt(f.fecha_eliminacion) : ''}${f.motivo ? ': ' + f.motivo : ''} · Rehabilitada el ${fmt(fecha)}: ${motivo}`
    const sumar = (previo) => [previo, nota].filter(Boolean).join('\n')
    let ok = false, nuevaCta = null
    if (f.cuenta_id) {
      const { data: cta } = await supabase.from('instagram_accounts').select('id, observations').eq('id', f.cuenta_id).maybeSingle()
      if (cta) {
        const { error: e } = await supabase.from('instagram_accounts').update({ archivada: false, status: 'activa', estado_cuenta: 'ACTIVA', observations: sumar(cta.observations) }).eq('id', cta.id)
        if (e) { setTrabajando(false); setModalErr('No se pudo rehabilitar: ' + e.message); return }
        ok = true
      }
    }
    if (!ok) {
      const usuario = (f.instagram_nuevo || f.instagram_original || '').trim()
      if (!usuario) { setTrabajando(false); setModalErr('Esta ficha no tiene usuario de Instagram. Edítala y pon el «Instagram nuevo» antes de rehabilitarla.'); return }
      const mod = models.find((m) => String(m.stage_name || '').trim().toLowerCase() === String(f.modelo || '').trim().toLowerCase())
      const asis = assistants.find((x) => String(x.full_name || '').trim().toLowerCase() === String(f.asistente || '').trim().toLowerCase())
      const { data: nc, error: e } = await supabase.from('instagram_accounts').insert([{
        username: usuario, original_username: (['Propia', 'De la modelo'].includes(f.instagram_original) ? null : f.instagram_original) || null, email: f.correo || null, profile_link: urlInstagram(usuario) || null,
        model_id: mod?.id || null, assigned_to: asis?.id || null, target_audience: f.idioma ? f.idioma.split(',').map((x) => x.trim()).filter(Boolean) : null,
        bio_link: f.link_bio || null, status: 'activa', estado_cuenta: 'ACTIVA', two_fa_code: f.dos_fa || null, assigned_at: f.fecha_asignacion || null,
        observations: sumar(f.observaciones), archivada: false,
      }]).select('id').single()
      nuevaCta = nc
      if (e) { setTrabajando(false); setModalErr(/duplicate|unique/i.test(e.message) ? `Ya existe en General una cuenta con el usuario «${usuario}». Cambia el «Instagram nuevo» de esta ficha o revisa la cuenta del General.` : 'No se pudo rehabilitar: ' + e.message); return }
    }
    if (!ok && nuevaCta?.id) await supabase.rpc('ig_restaurar_hojas', { p_ficha: f.id, p_cuenta: nuevaCta.id })   // devuelve a Cuentas propias / de modelos lo que se quitó al dar de baja
    await supabase.from('ig_eliminadas').delete().eq('id', f.id)
    setTrabajando(false); setRehabDe(null)
    setVersionElim((v) => v + 1)
    load()
  }

  // Cuentas propias → General: al asignar una modelo, la cuenta aparece en el cuadro General (o se actualiza si ya estaba)
  async function sincronizarPropia(f, esModelos = false) {
    if (!f.modelo_id) return null
    const est = String(f.estado || '').toUpperCase()
    if (est.startsWith('ELIMIN')) return { tipo: 'ok', texto: 'Guardada. No se añade al General porque está marcada como ELIMINADA.' }
    const usuario = usuarioIG(f.usuario)
    if (!usuario) return { tipo: 'error', texto: 'Para añadirla al General hace falta el usuario de Instagram.' }
    const mod = models.find((m) => m.id === f.modelo_id)
    const estadoCuenta = normalizaEstado(est) || 'ACTIVA'
    const status = est.startsWith('ACTIV') ? 'activa' : est.startsWith('SUSP') ? 'suspendida' : est.startsWith('BLOQ') ? 'baneada' : est.startsWith('RESTR') ? 'en_revision' : est.includes('REPOSO') ? 'en_pausa' : 'activa'
    const creador = String(f.responsable || (esModelos || String(f.instagram_original || '').trim() ? '' : f.creador) || '').trim().toLowerCase().replace(/\s*\(extrabajador\)\s*$/, '')   // en Cuentas de modelos, el responsable
    const asis = assistants.find((x) => String(x.full_name || '').trim().toLowerCase().replace(/\s*\(extrabajador\)\s*$/, '') === creador)
    // Si el responsable es una MODELO (ella maneja la cuenta), se guarda como responsable-modelo y no como asistente
    const modResp = !asis && f.responsable ? models.find((m) => String(m.stage_name || '').trim().toLowerCase() === String(f.responsable).trim().toLowerCase()) : null

    let cuenta = null
    if (f.cuenta_id) { const { data } = await supabase.from('instagram_accounts').select('*').eq('id', f.cuenta_id).maybeSingle(); cuenta = data }
    if (!cuenta) {
      const { data: cand } = await supabase.from('instagram_accounts').select('*').ilike('username', usuario)
      cuenta = (cand || []).find((c) => String(c.username).trim().toLowerCase() === usuario.toLowerCase()) || null
    }
    if (cuenta?.archivada) return { tipo: 'error', texto: `@${usuario} está dada de baja (en Eliminadas). Se guardó la cuenta propia, pero no se añadió al General: rehabilítala desde Eliminadas.` }

    let texto
    if (cuenta) {
      const cambios = { model_id: f.modelo_id, estado_cuenta: estadoCuenta }
      if (f.responsable && asis) { cambios.assigned_to = asis.id; if (cuenta.responsable_modelo_id) cambios.responsable_modelo_id = null }
      else if (modResp) { cambios.assigned_to = null; cambios.responsable_modelo_id = modResp.id }
      if (!cuenta.email && f.email) cambios.email = f.email
      if (!cuenta.original_username && String(f.instagram_original || '').trim() && !['Propia', 'De la modelo'].includes(f.instagram_original)) cambios.original_username = String(f.instagram_original).trim()
      if (!cuenta.profile_link) cambios.profile_link = urlInstagram(usuario)
      if (!cuenta.two_fa_code && f.dos_fa) cambios.two_fa_code = f.dos_fa
      if (!cuenta.assigned_at && f.fecha_creacion) cambios.assigned_at = f.fecha_creacion
      const { error } = await supabase.from('instagram_accounts').update(cambios).eq('id', cuenta.id)
      if (error) throw error
      texto = `@${usuario} ya estaba en el General: se ha asignado a ${mod?.stage_name || 'la modelo'}.`
    } else {
      const { data: nueva, error } = await supabase.from('instagram_accounts').insert([{
        username: usuario, original_username: (['Propia', 'De la modelo'].includes(f.instagram_original) ? null : String(f.instagram_original || '').trim()) || null, model_id: f.modelo_id, status, estado_cuenta: estadoCuenta, email: f.email || null, profile_link: urlInstagram(usuario) || null, two_fa_code: f.dos_fa || null,
        assigned_at: f.fecha_creacion || null, assigned_to: asis?.id || null, ...(modResp ? { responsable_modelo_id: modResp.id } : {}), archivada: false,
      }]).select('id').single()
      if (error) throw error
      cuenta = nueva
      texto = `@${usuario} se ha añadido al cuadro General con ${mod?.stage_name || 'la modelo'}.`
    }
    if (f.cuenta_id !== cuenta.id) await supabase.from(esModelos ? 'ig_cuentas_modelos' : 'ig_cuentas_propias').update({ cuenta_id: cuenta.id }).eq('id', f.id)
    load()
    return { tipo: 'ok', texto }
  }

  // Lo que se cambia en General se refleja también en Cuentas propias y Cuentas de modelos (se busca la fila por su vínculo con la cuenta
  // y, si no lo tiene, por el usuario de Instagram). Si no hay fila en esas tablas no pasa nada.
  async function reflejarEnTablas(a, campos) {
    const u = usuarioIG(a?.username)
    if (!a || !u || !Object.keys(campos).length) return
    const lit = u.replace(/[\\%_]/g, '\\$&')
    for (const tabla of ['ig_cuentas_propias', 'ig_cuentas_modelos']) {
      try {
        const { data: hechas, error: e1 } = await supabase.from(tabla).update(campos).eq('cuenta_id', a.id).select('id')
        if (!e1 && hechas && hechas.length) continue
        await supabase.from(tabla).update(campos).or(`usuario.ilike.${lit},usuario.ilike.@${lit}`).select('id')
      } catch { /* esa tabla no tiene la fila o la columna: se sigue con la otra */ }
    }
  }
  // Nombre que se muestra como responsable en esas tablas: la modelo (si la lleva ella), el asistente o vacío
  const nombreResponsable = (modeloRespId, asistenteId) => {
    if (modeloRespId) return models.find((m) => m.id === modeloRespId)?.stage_name || null
    const p = assistants.find((x) => x.id === asistenteId)
    return p ? String(p.full_name || '').replace(/\s*\(extrabajador\)\s*$/i, '').trim() : null
  }

  // Estado de la cuenta cambiado desde la tabla General, sin abrir la edición (se mantiene también el estado antiguo «status»)
  async function cambiarEstadoCuenta(a0, nuevo) {
    const a = { ...a0, original_username: origenDe(a0) || a0.original_username || null }   // copia de cómo estaba antes de cambiar
    if (!nuevo || nuevo === estadoDeCuenta(a)) return
    const status = nuevo === 'ACTIVA' ? (['activa', 'calentando'].includes(a.status) ? a.status : 'activa')
      : nuevo === 'SUSPENDIDA' ? 'suspendida' : nuevo === 'BLOQUEADA' ? 'baneada' : nuevo === 'RESTRINGIDA' ? 'en_revision' : nuevo === 'EN REPOSO' ? 'en_pausa' : a.status
    setError(null)
    setAccounts((prev) => prev.map((x) => (x.id === a.id ? { ...x, estado_cuenta: nuevo, status } : x)))
    const { error: err } = await supabase.from('instagram_accounts').update({ estado_cuenta: nuevo, status }).eq('id', a.id)
    if (err) { setError('No se pudo cambiar el estado: ' + err.message); load(); return }
    reflejarEnTablas(a, { estado: nuevo })
    sincronizarCuenta(supabase, 'general', a, { ...a, estado_cuenta: nuevo }).catch(() => {})
  }

  // Modelo, observaciones y restricciones cambiados desde la tabla General, sin abrir la edición
  async function cambiarModelo(a0, nuevoId) {
    const a = { ...a0, original_username: origenDe(a0) || a0.original_username || null }
    if ((nuevoId || '') === (a.model_id || '')) return
    const m = models.find((x) => x.id === nuevoId)
    setError(null)
    setAccounts((prev) => prev.map((x) => (x.id === a.id ? { ...x, model_id: nuevoId || null, models: m ? { ...(x.models || {}), stage_name: m.stage_name } : null } : x)))
    const { error: err } = await supabase.from('instagram_accounts').update({ model_id: nuevoId || null }).eq('id', a.id)
    if (err) { setError('No se pudo cambiar la modelo: ' + err.message); load(); return }
    reflejarEnTablas(a, { modelo_id: nuevoId || null })
    sincronizarCuenta(supabase, 'general', a, { ...a, model_id: nuevoId || null }).catch(() => {})
  }
  async function guardarTexto(a0, campo, texto) {
    const a = { ...a0, original_username: origenDe(a0) || a0.original_username || null }
    const valor = texto || null
    setError(null)
    setAccounts((prev) => prev.map((x) => (x.id === a.id ? { ...x, [campo]: valor } : x)))
    const { error: err } = await supabase.from('instagram_accounts').update({ [campo]: valor }).eq('id', a.id)
    if (err) { setError(`No se pudo guardar ${campo === 'observations' ? 'las observaciones' : 'las restricciones'}: ` + err.message); load(); return }
    sincronizarCuenta(supabase, 'general', a, { ...a, [campo]: valor }).catch(() => {})
  }

  // Responsable cambiado desde la tabla General, sin abrir la edición
  async function cambiarResponsable(a, valor) {
    if (valor === respValor(a)) return
    const esModelo = valor.startsWith('m:')
    const nuevoId = esModelo ? '' : valor
    const persona = assistants.find((x) => x.id === nuevoId)
    setError(null)
    setAccounts((prev) => prev.map((x) => (x.id === a.id ? { ...x, assigned_to: nuevoId || null, responsable_modelo_id: esModelo ? valor.slice(2) : null, profiles: persona ? { full_name: persona.full_name } : null } : x)))
    const cambios = { assigned_to: nuevoId || null }
    if (esModelo || a.responsable_modelo_id) cambios.responsable_modelo_id = esModelo ? valor.slice(2) : null
    const { error: err } = await supabase.from('instagram_accounts').update(cambios).eq('id', a.id)
    if (err) { setError(esModelo && /responsable_modelo_id/.test(err.message || '') ? 'Falta ejecutar el SQL del lote 381 en Supabase para poder asignar a una modelo.' : 'No se pudo cambiar el responsable: ' + err.message); load(); return }
    reflejarEnTablas(a, { responsable: nombreResponsable(esModelo ? valor.slice(2) : null, nuevoId) })
  }

  const pestanas = (
    <div className="flex flex-wrap gap-2 mb-5">
      {ordenTabs.items.map(([id, label]) => (
        <button
          key={id}
          {...ordenTabs.dragProps(id)}
          onClick={() => setParams(id === 'cuentas' ? {} : { tab: id })}
          className="px-3 py-1.5 rounded-full text-sm"
          style={{
            background: tab === id ? 'var(--accent-soft)' : 'var(--panel-alt)',
            border: `1px solid ${tab === id ? 'var(--accent)' : 'var(--border)'}`,
            color: tab === id ? 'var(--accent)' : 'var(--text)',
            ...ordenTabs.estilo(id),
          }}
        >
          {label}
        </button>
      ))}
      <div className="ml-auto flex flex-wrap items-start gap-2">
        {tab === 'cuentas' && nivelGeneral.gestion && <CuentasHuerfanas accounts={accounts} onCambiado={load} />}
        {verExportar && <ExportarCuentasIG accounts={accounts} seguidores={seguidores} models={models} verPass={Object.fromEntries(ORDEN_SECCIONES.map((id) => [id, nivelIG(id).pass]))} ver2fa={ver2fa} incluirSecciones={seccionesVisibles} origenDe={origenDe} personas={creadores} />}
        {puedeVer(PERMISO_IG_HISTORIAL, ['admin', 'ig_manager']) && <HistorialIG onRestaurado={() => { setVersionElim((v) => v + 1); load() }} />}
      </div>
    </div>
  )

  if (SECCIONES[tab]) {
    return (
      <div>
        <PageHeader title="Cuentas de Instagram" subtitle={SECCIONES[tab].subtitulo} />
        {pestanas}
        <TablaRegistros cfg={SECCIONES[tab]} idSeccion={tab} canEdit={nivelIG(tab).gestion} modelos={models.map((m) => m.stage_name).filter(Boolean)} personas={creadores} modelosLista={models} onGuardado={SECCIONES[tab].sincroniza ? (f) => sincronizarPropia(f, tab === 'modelos') : undefined} onGeneralCambiado={load} version={versionElim} onDarDeBaja={(f) => { setModalErr(null); setBajaFila({ f, esModelos: tab === 'modelos' }) }} onRehabilitar={(f) => { setModalErr(null); setRehabDe(f) }} />
        {bajaFila && (
          <ModalMotivo titulo={`Dar de baja @${usuarioIG(bajaFila.f.usuario)}`} descripcion="La cuenta pasa al apartado «Eliminadas» con el motivo y la fecha, y se quita del cuadro General. No se borra nada: se puede rehabilitar desde Eliminadas."
            tipos={[{ v: 'ELIMINADA', n: 'Eliminada' }, { v: 'SUSPENDIDA INDEFINIDAMENTE', n: 'Suspendida indefinidamente' }, { v: 'PERDIDA', n: 'Perdida' }]} etiquetaTipo="¿Eliminada, suspendida indefinidamente o perdida?" etiquetaMotivo="Motivo" etiquetaFecha="Fecha" textoBoton="Pasar a Eliminadas"
            error={modalErr} trabajando={trabajando} onConfirmar={darDeBajaFila} onCancelar={() => setBajaFila(null)} />
        )}
        {rehabDe && (
          <ModalMotivo titulo={`Rehabilitar @${rehabDe.instagram_nuevo || rehabDe.instagram_original || ''}`} descripcion="La cuenta volverá al cuadro General como activa. Queda anotado el motivo de la baja y el de la rehabilitación en sus observaciones." etiquetaMotivo="Motivo de la rehabilitación" etiquetaFecha="Fecha de rehabilitación" textoBoton="Rehabilitar cuenta" error={modalErr} trabajando={trabajando} onConfirmar={rehabilitar} onCancelar={() => setRehabDe(null)} />
        )}
      </div>
    )
  }

  if (tab === 'metricas') {
    return (
      <div>
        <PageHeader title="Cuentas de Instagram" subtitle="Métricas reales de cada perfil (seguidores, publicaciones, interacción) leídas con ScrapeCreators." />
        {pestanas}
        <IGProfileMetrics />
      </div>
    )
  }

  if (tab === 'cero') {
    return (
      <div>
        <PageHeader title="Cuentas de Instagram" subtitle="Cuentas de cero: seguimiento especial de las cuentas recién creadas, en fase de calentamiento." />
        {pestanas}
        <ZeroAccounts embebido />
      </div>
    )
  }

  if (tab === 'enlaces') {
    return (
      <div>
        <PageHeader title="Cuentas de Instagram" subtitle="Enlaces de SLT: vistas y clicks de cada página, con la cuenta de Instagram a la que pertenece." />
        {pestanas}
        <SltLinks embebido />
      </div>
    )
  }

  // Campos del formulario (sirven para «Añadir cuenta» y para la ventana que se despliega bajo la fila al editar)
  const C = ({ t, children, cls = '' }) => (
    <div className={cls}><label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>{t}</label>{children}</div>
  )
  const formulario = (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {C({ t: '@ usuario actual', children: <Input placeholder="@usuario actual" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required /> })}
      {C({ t: 'Modelo', children: (
        <Select value={form.model_id} onChange={(e) => setForm({ ...form, model_id: e.target.value })}>
          <option value="">Sin modelo asignado</option>
          {modelosElegibles(models, form.model_id).map((m) => <option key={m.id} value={m.id}>{etiquetaModelo(m.stage_name)}</option>)}
        </Select>) })}
      {C({ t: 'Estado', children: (
        <Select value={form.estado_cuenta} onChange={(e) => setForm({ ...form, estado_cuenta: e.target.value })}>
          {(ESTADOS_GENERAL.includes(form.estado_cuenta) ? ESTADOS_GENERAL : [form.estado_cuenta, ...ESTADOS_GENERAL]).map((st) => <option key={st} value={st}>{st}</option>)}
        </Select>) })}
      {C({ t: 'Responsable', children: (
        <Select data-form-responsable value={form.resp_modelo ? 'm:' + form.resp_modelo : form.assigned_to} onChange={(e) => { const v = e.target.value; setForm({ ...form, assigned_to: v.startsWith('m:') ? '' : v, resp_modelo: v.startsWith('m:') ? v.slice(2) : '' }) }}>
          <option value="">Sin responsable asignado</option>
          <optgroup label="Asistentes / equipo">{assistants.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</optgroup>
          <optgroup label="Modelos (ellas manejan su cuenta)">{modelosOrdenadas(form.resp_modelo).map((m) => <option key={m.id} value={'m:' + m.id}>{etiquetaModelo(m.stage_name)}</option>)}</optgroup>
        </Select>) })}
      {C({ t: 'Instagram original (se rellena solo)', children: origenes[editingId]
        ? <Input value={origenes[editingId].origen} disabled readOnly title="Se calcula solo: cuenta comprada -> su Instagram original · creada por nosotros -> Propia · de una modelo -> De la modelo" />
        : <Input placeholder="Instagram original" value={form.original_username} onChange={(e) => setForm({ ...form, original_username: e.target.value })} /> })}
      {C({ t: 'Correo de la cuenta', children: <Input placeholder="Correo de la cuenta" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /> })}
      {C({ t: 'Código 2FA y foto del QR', children: !ver2fa ? <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }} data-candado title="El admin no te ha dado permiso para ver el 2FA">🔒 No tienes permiso</span> : <div className="flex items-center gap-3"><div style={{ flex: 1 }}><Input placeholder="Código 2FA" value={form.two_fa_code} onChange={(e) => setForm({ ...form, two_fa_code: e.target.value })} /></div><QrCelda usuario={form.username} canEdit={canEdit} /></div> })}
      {C({ t: 'Link bio', children: <Input placeholder="Link bio" value={form.bio_link} onChange={(e) => setForm({ ...form, bio_link: e.target.value })} /> })}
      {C({ t: 'Público objetivo (máx. 2 países)', children: (() => { const an = analizarPublico((form.target_audience || '').split(',')); return <SelectorPaises value={an.codigos.slice(0, 2).join(',')} onChange={(v) => setForm({ ...form, target_audience: aListaPublico(v ? v.split(',') : [], an.otros).join(', ') })} dataAttr="cuenta-form" /> })() })}
      {C({ t: 'Fecha de creación/asignación', children: <Input type="date" value={form.assigned_at} onChange={(e) => setForm({ ...form, assigned_at: e.target.value })} /> })}
      {C({ t: 'Observaciones', cls: 'lg:col-span-1', children: <Input placeholder="Observaciones" value={form.observations} onChange={(e) => setForm({ ...form, observations: e.target.value })} /> })}
      {C({ t: 'Restricciones', children: <Input placeholder="Restricciones" value={form.restrictions} onChange={(e) => setForm({ ...form, restrictions: e.target.value })} /> })}
      {error && <p className="sm:col-span-2 lg:col-span-3 text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
      <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-2">
        <Button type="submit">{editingId ? 'Guardar cambios' : 'Guardar cuenta'}</Button>
        <Button type="button" variant="ghost" onClick={() => (editingId ? cerrarEdicion() : setShowForm(false))}>Cancelar</Button>
      </div>
    </form>
  )
  const fila = { whiteSpace: 'nowrap' }
  const corta = (c) => ({ width: c.w, maxWidth: c.w })

  return (
    <div>
      <style>{`
        .tabla-ig tbody tr.fila-ig { transition: background-color .2s ease; }
        .tabla-ig tbody tr.fila-ig:hover > td { background: var(--panel-alt) !important; }
        .tabla-ig tbody tr.fila-ig.editando > td { background: color-mix(in srgb, var(--accent) 14%, var(--panel)) !important; }
        .tabla-ig tbody tr.sobre > td { box-shadow: inset 0 3px 0 0 var(--accent); }
        .tabla-ig tbody tr.arrastrada { opacity: .45; }
        .tabla-ig thead th { text-transform: uppercase; letter-spacing: .06em; font-size: 11px; }
      `}</style>
      <PageHeader
        title="Cuentas de Instagram"
        subtitle="Ficha completa de cada cuenta: origen, credenciales, responsable y estado. Las cuentas se añaden desde Cuentas propias, Cuentas de modelos o Stock Instagram y aparecen aquí solas."
        action={hasAnyRole(['admin', 'ig_manager', 'manager']) && sinCopia.length > 0 ? <Button variant="ghost" data-recuperar-fotos disabled={recup?.fase === 'copiando' || recup?.fase === 'releyendo'} onClick={recuperarFotos} style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }} title="Guarda la foto de estas cuentas de forma permanente para que no vuelvan a desaparecer">{recup?.fase === 'copiando' ? '⏳ Guardando fotos…' : `🖼 Recuperar fotos (${sinCopia.length})`}</Button> : null}
      />
      {recup && (
        <div className="rounded-lg px-4 py-3 mb-4 text-sm" data-recuperar-estado style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}>
          {recup.error && <p style={{ color: 'var(--danger)' }}>No se pudieron recuperar las fotos: {recup.error}</p>}
          {recup.texto && <p>{recup.texto}</p>}
          {(recup.fase === 'releer' || recup.fase === 'releyendo') && (
            <div>
              <p>{recup.bien ? `Se han guardado ${recup.bien} fotos sin gastar créditos. ` : ''}<strong>{recup.pendientes.length} cuentas</strong> no se pueden recuperar sin volver a leer su perfil (el enlace de la foto caducó o nunca se leyó): costaría unos <strong>{recup.pendientes.length} créditos</strong> de ScrapeCreators (1 por cuenta, sin reels).</p>
              <ul className="text-xs mt-2 space-y-0.5" style={{ color: 'var(--text-muted)' }}>{recup.pendientes.map((p) => <li key={p.account_id}>@{p.username}: {p.motivo}</li>)}</ul>
              <div className="flex gap-2 mt-3">
                <Button data-releer-fotos disabled={recup.fase === 'releyendo'} onClick={releerPendientes}>{recup.fase === 'releyendo' ? '⏳ Leyendo…' : `Leer perfiles (${recup.pendientes.length} créditos)`}</Button>
                <Button variant="ghost" disabled={recup.fase === 'releyendo'} onClick={() => setRecup(null)}>Ahora no</Button>
              </div>
            </div>
          )}
          {recup.fase === 'fin' && <button className="text-xs mt-2 underline" style={{ color: 'var(--text-muted)' }} onClick={() => setRecup(null)}>Cerrar</button>}
        </div>
      )}

      {pestanas}
      {error && !showForm && !editingId && <p className="text-sm mb-3" style={{ color: 'var(--danger)' }}>{error}</p>}

      {showForm && !editingId && (
        <Panel className="p-5 mb-5">
          <p className="text-sm mb-4 font-medium">Nueva cuenta</p>
          {formulario}
        </Panel>
      )}

      {bajaDe && (
        <ModalMotivo titulo={`Dar de baja @${bajaDe.username}`} descripcion="La cuenta pasa al apartado «Eliminadas» con el motivo y la fecha. No se borra nada: conserva sus planificaciones, reels y métricas, y se puede rehabilitar desde Eliminadas."
          tipos={[{ v: 'ELIMINADA', n: 'Eliminada' }, { v: 'SUSPENDIDA INDEFINIDAMENTE', n: 'Suspendida indefinidamente' }, { v: 'PERDIDA', n: 'Perdida' }]} etiquetaTipo="¿Eliminada, suspendida indefinidamente o perdida?" etiquetaMotivo="Motivo" etiquetaFecha="Fecha" textoBoton="Pasar a Eliminadas"
          error={modalErr} trabajando={trabajando} onConfirmar={darDeBaja} onCancelar={() => setBajaDe(null)} />
      )}

      {(() => {
        const cM = contar('modelo', (a) => a.model_id || '_sin'), cE = contar('estado', (a) => estadoDeCuenta(a)), cR = contar('resp', (a) => respValor(a) || '_sin')
        return (
          <div className="mb-3 space-y-2" data-filtros-botones>
            <FiltroBotones id="modelo" titulo="Modelo" valor={fModelo} onCambio={setFModelo}
              opciones={[{ v: 'todos', n: 'Todas', count: cM.total }, ...models.filter((m) => !esExmodelo(m.stage_name) || cM.m[m.id] || fModelo === m.id).sort((x, y) => String(x.stage_name).localeCompare(String(y.stage_name), 'es')).map((m) => ({ v: m.id, n: etiquetaModelo(m.stage_name), count: cM.m[m.id] || 0, modelo: m.stage_name })), { v: 'sin', n: 'Sin modelo', count: cM.m._sin || 0 }]} />
            <FiltroBotones id="estado" titulo="Estado" valor={fEstado} onCambio={setFEstado}
              opciones={[{ v: 'todos', n: 'Todos', count: cE.total }, ...ESTADOS_GENERAL.map((st) => ({ v: st, n: st, count: cE.m[st] || 0, color: colorEstado(st) }))]} />
            <FiltroBotones id="responsable" titulo="Responsable" valor={fResp} onCambio={setFResp}
              opciones={[{ v: 'todos', n: 'Todos', count: cR.total }, ...assistants.map((x) => ({ v: x.id, n: x.full_name, count: cR.m[x.id] || 0 })), ...models.slice().sort((x, y) => String(x.stage_name).localeCompare(String(y.stage_name), 'es')).filter((m) => cR.m['m:' + m.id] || fResp === 'm:' + m.id).map((m) => ({ v: 'm:' + m.id, n: '👩 ' + etiquetaModelo(m.stage_name), count: cR.m['m:' + m.id] || 0 })), { v: 'sin', n: 'Sin asignar', count: cR.m._sin || 0 }]} />
          </div>
        )
      })()}
      <Panel ref={panelRef} className="overflow-clip" style={{ boxShadow: '0 8px 30px rgba(0,0,0,.25)' }}>
        {/* Filtros y orden, integrados en la propia tabla para que esta quede arriba */}
        <div className="px-4 py-3" style={{ background: 'var(--panel-alt)', borderBottom: '1px solid var(--border)' }}>
          <div className="flex flex-wrap items-end gap-2">
            <div className="grow basis-52">
              <Input placeholder="🔎 Buscar cuenta, correo, texto…" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
            <div className="flex gap-1.5">
              <div className="w-56">
                <Select value={ordenK} onChange={(e) => { setOrdenK(e.target.value); setOrdenDir('asc') }} aria-label="Ordenar por">
                  {ORDENABLES.map((c) => <option key={c.k} value={c.k}>Ordenar: {c.n}</option>)}
                </Select>
              </div>
              {ordenK !== 'manual' && ordenK !== 'auto' && <button type="button" onClick={() => setOrdenDir((d) => (d === 'asc' ? 'desc' : 'asc'))} title={ordenDir === 'asc' ? 'Ascendente (A→Z, menor a mayor)' : 'Descendente (Z→A, mayor a menor)'}
                className="px-3 rounded-md text-sm whitespace-nowrap" style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}>{ordenDir === 'asc' ? '▲ A→Z' : '▼ Z→A'}</button>}
            </div>
          </div>
          <div className="flex items-center gap-3 mt-2 text-xs flex-wrap" style={{ color: 'var(--text-muted)' }}>
            <span>{visibles.length} de {accounts.length} cuentas · orden: {ORDENABLES.find((c) => c.k === ordenK)?.n}{ordenK !== 'manual' && ordenK !== 'auto' ? ` (${ordenDir === 'asc' ? 'ascendente' : 'descendente'})` : ''}{puedeArrastrar ? ' · arrastra ⠿ para mover una cuenta' : ordenK === 'manual' && canDelete ? ' · quita los filtros para poder arrastrar' : ''}</span>
            {(hayFiltros || ordenK !== 'auto' || ordenDir !== 'asc') && (
              <button type="button" className="underline" onClick={() => { setFModelo('todos'); setFEstado('todos'); setFResp('todos'); setBusca(''); setOrdenK('auto'); setOrdenDir('asc') }}>Restablecer</button>
            )}
          </div>
        </div>

        {loading ? (
          <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p>
        ) : (
          <ScrollSuperior>
            <table className="tabla-ig text-sm" style={{ width: '100%' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', background: 'var(--panel)' }}>
                  {COLS.map((c, i) => (
                    <th key={c.k} className={`text-left px-4 py-3 font-medium whitespace-nowrap${i === 0 ? ' col-cuenta-fija' : ''}`}
                      style={{ color: ordenK === c.k ? 'var(--accent)' : 'var(--text-muted)', ...(i === 0 ? { position: 'sticky', left: 0, zIndex: 6, background: 'var(--panel)' } : {}), ...(c.k === 'acc' ? { position: 'sticky', right: 0, zIndex: 6, background: 'var(--panel)', borderLeft: '1px solid var(--border)' } : {}) }}>
                      {c.k === 'acc' ? '' : (
                        <button type="button" onClick={() => ordenarPor(c.k)} className="hover:underline uppercase" title="Ordenar por esta columna">
                          {c.n}{ordenK === c.k ? (ordenDir === 'asc' ? ' ▲' : ' ▼') : ''}
                        </button>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <BusquedaContext.Provider value={busca}><tbody>
                {visibles.length === 0 ? (
                  <tr><td colSpan={COLS.length} className="px-4 py-10 text-center" style={{ color: 'var(--text-muted)' }}>{accounts.length ? 'Ninguna cuenta coincide con los filtros.' : 'Todavía no hay cuentas.'}</td></tr>
                ) : visibles.map((a, idx) => {
                  // línea gruesa entre cuentas de distinta modelo (con el orden manual o por modelo)
                  const cambiaModelo = idx > 0 && (ordenK === 'manual' || ordenK === 'modelo') && (a.model_id || null) !== (visibles[idx - 1].model_id || null)
                  return (
                  <Fragment key={a.id}>
                    <tr className={`fila-ig${editingId === a.id ? ' editando' : ''}${sobre === a.id && arrastrando && arrastrando !== a.id ? ' sobre' : ''}${arrastrando === a.id ? ' arrastrada' : ''}`}
                      onDragOver={puedeArrastrar && arrastrando ? (e) => { e.preventDefault(); if (sobre !== a.id) setSobre(a.id) } : undefined}
                      onDrop={puedeArrastrar && arrastrando ? (e) => { e.preventDefault(); soltar(a.id) } : undefined}
                      style={{ borderBottom: editingId === a.id ? 'none' : '1px solid var(--border)', borderTop: cambiaModelo ? '4px solid color-mix(in srgb, var(--accent) 55%, var(--border))' : undefined, height: 62 }}>
                      <td className="px-4 align-middle col-cuenta-fija" style={{ position: 'sticky', left: 0, zIndex: 5, background: 'var(--panel)', ...fila }}>
                        <div className="flex items-center">
                        {puedeArrastrar && (
                          <span draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', a.id); const tr = e.currentTarget.closest('tr'); if (tr) e.dataTransfer.setDragImage(tr, 24, 20); setArrastrando(a.id) }} onDragEnd={() => { setArrastrando(null); setSobre(null) }}
                            className="cursor-grab select-none mr-2 align-middle" style={{ color: 'var(--text-muted)', fontSize: 18, lineHeight: 1 }} title="Arrastra para cambiar el orden" aria-label="Arrastrar para ordenar">⠿</span>
                        )}
                        <CeldaCopia completo titulo="Cuenta actual" texto={`@${a.username}`}>
                          <span className="inline-flex items-center gap-2.5 align-middle font-medium">
                            <ConNew show={esCuentaNueva(a)}><FotoIG url={a.foto_url} url2={fotos[a.id]} nombre={a.username} size={38} /></ConNew>
                            <a href={urlInstagram(a.username)} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }} title="Abrir la cuenta de Instagram">@<R>{a.username}</R></a>{(a.verificada || esVerificadaIG(verificadas, a.username)) && <InsigniaVerificada size={16} />}
                          </span>
                        </CeldaCopia>
                        </div>
                      </td>
                      <td className="px-4 align-middle tabular-nums" style={fila}><CeldaCopia completo titulo="Seguidores" texto={seguidores[a.id] != null ? Number(seguidores[a.id]).toLocaleString('es-ES') : ''} /></td>
                      <td className="px-4 align-middle" style={fila}>{canEdit ? (
                        <select data-modelo-inline value={a.model_id || ''} onChange={(e) => cambiarModelo(a, e.target.value)} title="Pulsa para cambiar la modelo" className="text-sm rounded-md px-2 py-1 outline-none cursor-pointer" style={{ background: 'var(--panel-alt)', color: a.model_id ? 'var(--text)' : 'var(--text-muted)', border: '1px solid var(--border)', maxWidth: 170 }}>
                          <option value="" style={{ color: 'var(--text)', background: 'var(--panel)' }}>Sin modelo</option>
                          {a.model_id && !models.some((x) => x.id === a.model_id) && <option value={a.model_id} style={{ color: 'var(--text)', background: 'var(--panel)' }}>{etiquetaModelo(a.models?.stage_name) || 'Modelo actual'}</option>}
                          {modelosElegibles(models, a.model_id).map((x) => <option key={x.id} value={x.id} style={{ color: 'var(--text)', background: 'var(--panel)' }}>{etiquetaModelo(x.stage_name)}</option>)}
                        </select>
                      ) : <CeldaCopia completo titulo="Modelo" texto={etiquetaModelo(a.models?.stage_name)} />}</td>
                      <td className="px-4 align-middle" style={fila}>{canEdit ? <EstadoEditable valor={estadoDeCuenta(a)} opciones={ESTADOS_GENERAL} onCambio={(n) => cambiarEstadoCuenta(a, n)} /> : <CeldaCopia completo titulo="Estado" texto={estadoDeCuenta(a)}><Etiqueta estado={estadoDeCuenta(a)} /></CeldaCopia>}</td>
                      <td className="px-4 align-middle" style={fila}>{canEdit ? (
                        <select data-responsable-inline value={respValor(a)} onChange={(e) => cambiarResponsable(a, e.target.value)} title="Pulsa para cambiar el responsable" className="text-sm rounded-md px-2 py-1 outline-none cursor-pointer" style={{ background: 'var(--panel-alt)', color: respValor(a) ? 'var(--text)' : 'var(--text-muted)', border: '1px solid var(--border)', maxWidth: 200 }}>
                          <option value="" style={{ color: 'var(--text)', background: 'var(--panel)' }}>Sin responsable</option>
                          {a.assigned_to && !assistants.some((x) => x.id === a.assigned_to) && <option value={a.assigned_to} style={{ color: 'var(--text)', background: 'var(--panel)' }}>{a.profiles?.full_name || 'Responsable actual'}</option>}
                          <optgroup label="Asistentes / equipo">{assistants.map((x) => <option key={x.id} value={x.id} style={{ color: 'var(--text)', background: 'var(--panel)' }}>{x.full_name}</option>)}</optgroup>
                          <optgroup label="Modelos (ellas manejan su cuenta)">{modelosOrdenadas(a.responsable_modelo_id).map((m) => <option key={m.id} value={'m:' + m.id} style={{ color: 'var(--text)', background: 'var(--panel)' }}>👩 {etiquetaModelo(m.stage_name)}</option>)}</optgroup>
                        </select>
                      ) : <CeldaCopia completo titulo="Responsable" texto={a.responsable_modelo_id ? nombreModeloResp(a.responsable_modelo_id) + ' (modelo)' : a.profiles?.full_name} />}{a.assigned_to && !a.responsable_modelo_id && esNuevoEq(a.assigned_to, a.profiles?.full_name) && <EtiquetaNew />}</td>
                      <td className="px-4 align-middle" style={fila}><CeldaPublico lista={a.target_audience} /></td>
                      <td className="px-4 align-middle" style={fila}>
                        {esTextoFijo(a)
                          ? <span data-origen={origenes[a.id].tipo} className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap" style={{ background: origenes[a.id].tipo === 'propia' ? 'color-mix(in srgb, var(--success) 16%, transparent)' : 'color-mix(in srgb, var(--gold) 16%, transparent)', color: origenes[a.id].tipo === 'propia' ? 'var(--success)' : 'var(--gold)' }} title={origenes[a.id].tipo === 'propia' ? 'Cuenta creada por nosotros desde cero' : 'Cuenta que trae la modelo'}>{origenes[a.id].origen}</span>
                          : <CeldaCopia completo titulo="IG original" texto={origenDe(a)}>{origenDe(a) && /^[\w.@]+$/.test(origenDe(a)) ? <a href={urlInstagram(origenDe(a))} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }} title="Abrir el Instagram original"><R>{origenDe(a)}</R></a> : null}</CeldaCopia>}
                      </td>
                      <td className="px-4 align-middle" style={fila}><CeldaCopia completo titulo="Correo" texto={a.email} muted /></td>
                      <td className="px-4 align-middle" style={corta(COLS[8])}>{!ver2fa ? <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap" style={{ color: 'var(--text-muted)' }} data-candado title="El admin no te ha dado permiso para ver el 2FA">🔒 No tienes permiso</span> : <div className="flex items-center gap-2" style={{ minWidth: 0 }}><div style={{ minWidth: 0, flex: '1 1 auto' }}><CeldaCopia titulo="2FA" texto={a.two_fa_code} muted><span className="font-mono tracking-wide">{a.two_fa_code}</span></CeldaCopia></div><QrCelda usuario={a.username} canEdit={canEdit} /></div>}</td>
                      <td className="px-4 align-middle" style={fila}><CeldaCopia completo titulo="Asignación" texto={a.assigned_at} /></td>
                      <td className="px-4 align-middle" style={fila}><CeldaCopia completo titulo="Días" texto={a.assigned_at ? String(diasTranscurridos(a.assigned_at)) : ''} /></td>
                      <td className="px-4 align-middle" style={corta(COLS[11])}><TextoEditable titulo="Observaciones" valor={a.observations} canEdit={canEdit} onGuardar={(t) => guardarTexto(a, 'observations', t)} /></td>
                      <td className="px-4 align-middle" style={corta(COLS[12])}><TextoEditable titulo="Restricciones" valor={a.restrictions} canEdit={canEdit} onGuardar={(t) => guardarTexto(a, 'restrictions', t)} /></td>
                      <td className="px-4 align-middle" style={{ position: 'sticky', right: 0, zIndex: 5, background: 'var(--panel)', borderLeft: '1px solid var(--border)' }}>
                        <div className="flex gap-3 whitespace-nowrap">
                          {canEdit && (
                            <button onClick={() => (editingId === a.id ? cerrarEdicion() : startEdit(a))} className="text-xs hover:underline" style={{ color: 'var(--accent)' }}>
                              {editingId === a.id && !cerrando ? 'Cerrar' : 'Editar'}
                            </button>
                          )}
                          {canBaja && verSecciones && (
                            <button onClick={() => { setModalErr(null); setBajaDe(a) }} className="text-xs hover:underline" style={{ color: 'var(--gold)' }} title="Pasar a Eliminadas (eliminada, suspendida o perdida) indicando el motivo">
                              Dar de baja
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {editingId === a.id && (
                      <tr style={{ borderBottom: '1px solid var(--border)' }}>
                        <td colSpan={COLS.length} style={{ padding: 0, background: 'var(--panel-alt)' }}>
                          <div style={{ position: 'sticky', left: 0, width: anchoVista }}>
                            <Desplegable abierto={!cerrando} onCerrado={finEdicion}>
                              <div className="p-5">
                                <p className="text-sm mb-4 font-medium">Editar @{a.username}</p>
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
