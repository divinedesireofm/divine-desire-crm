import { EnlacesDetectados } from '../components/TextoConLinks'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, Fragment } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { PERMISO_PLANES_BORRAR } from '../lib/navigation'
import { getProfilesByRoles } from '../lib/roles'
import { Panel, Button, Input, Select, PageHeader } from '../components/ui'
import { useSearchParams } from 'react-router-dom'
import PlanContenido from './IGPlanView'
import CopyButton from '../components/CopyButton'
import VideoReel from '../components/VideoReel'
import { subirVideo, subirImagenReel, subirEjemplo, ejemplosDe, borrarVideos, videosDe, quitarVideos, linkVideo } from '../lib/planVideos'
import EjemploAdjunto from '../components/EjemploAdjunto'
import { PALETA_MODELOS, colorAuto, esHex } from '../lib/coloresModelo'
import ImagenesReel from '../components/ImagenesReel'
import ScrollSuperior from '../components/ScrollSuperior'
import { moverReel, posicionInsercion, etiquetarOrigen, quitarOrigen, mapaMarcas, reetiquetar } from '../lib/moverReel'
import { ModelAvatar } from '../components/ModelAvatar'
import { etiquetaModelo } from '../lib/modelPhotos'
import PeticionesPlanes from '../components/PeticionesPlanes'
import FotoIG from '../components/FotoIG'
import ConNew from '../components/ConNew'
import SelectorPaises from '../components/SelectorPaises'
import { Banderas } from '../components/Banderas'
import { estadoDeCuenta, normalizaEstado } from '../lib/cuentasIGSecciones'
import { nombrePais, COMBOS, totalPedido, compararPedido, analizarPublico } from '../lib/paisesPublico'
import { Nombre } from '../components/NuevoEquipo'
import { contarReelsPorMes, nombreMes } from '../lib/contadoresReels'
import ResumenReelsCaja from '../components/ResumenReelsCaja'
import ControlEnvios from '../components/ControlEnvios'

const ORIGENES = [{ id: 'nuevo', n: 'Nuevo' }, { id: 'ganador', n: 'Ganador' }]
const TIPOS = [{ id: 'sugerente', n: 'Sugerente' }, { id: 'marca_personal', n: 'Marca personal' }]
const nOrigen = (id) => ORIGENES.find((o) => o.id === id)?.n || id || ''
const nTipo = (id) => TIPOS.find((t) => t.id === id)?.n || id || ''

const FUENTES = [{ id: 'inspiracion', n: '✨ Inspiración' }, { id: 'original', n: '💡 Idea original' }]
const esOriginal = (r) => r?.fuente === 'original'
const reelVacio = (i = 0) => ({ fuente: 'inspiracion', idea: '', origen: 'nuevo', tipo: i % 2 === 0 ? 'sugerente' : 'marca_personal', link: '', gancho: '', texto: '', edicion: '', tematica: '', prueba: false, aire_libre: false })
const estructura = (dias, porDia) => Array.from({ length: dias }, () => ({ reels: Array.from({ length: porDia }, (_, i) => reelVacio(i)) }))
const VACIA = { id: null, account_id: '', titulo: '', reglas: '', mostrar_resumen: true, estado: 'borrador', responsable_id: '', created_at: null, dias: estructura(7, 2) }

const sinArroba = (u) => String(u || '').replace(/^@/, '')
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`
const fmtTS = (ts) => (ts ? new Date(ts).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '')
// Fecha exacta de creación: «10/10/2026 23:53»
// Semana (lunes a domingo, hora local) a la que pertenece una fecha → { clave: lunes en ISO, texto: "26/10 al 01/11/2026" }
function semanaDe(ts) {
  const d = new Date(ts); if (Number.isNaN(d.getTime())) return { clave: '', texto: '' }
  const l = new Date(d.getFullYear(), d.getMonth(), d.getDate()); l.setDate(l.getDate() - ((l.getDay() + 6) % 7))
  const f = new Date(l); f.setDate(f.getDate() + 6)
  const dm = (x) => String(x.getDate()).padStart(2, '0') + '/' + String(x.getMonth() + 1).padStart(2, '0')
  return { clave: `${l.getFullYear()}-${l.getMonth()}-${l.getDate()}`, texto: `${dm(l)} al ${dm(f)}/${f.getFullYear()}` }
}
const fmtExacta = (ts) => (ts ? new Date(ts).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
const aIso = (t) => { const m = String(t || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '' }
const deIso = (i) => { const m = String(i || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : '' }
const sumaDias = (iso, n) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return ''; const d = new Date(+m[1], +m[2] - 1, +m[3] + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
// Periodo que cubre la planificación (distinto de la fecha de la planificación): «09/11/2026 al 15/11/2026»
export const textoPeriodo = (p) => (p?.periodo_desde && p?.periodo_hasta ? `${deIso(p.periodo_desde)} al ${deIso(p.periodo_hasta)}` : p?.periodo_desde ? `desde el ${deIso(p.periodo_desde)}` : p?.periodo_hasta ? `hasta el ${deIso(p.periodo_hasta)}` : '')
// Campos opcionales (solo se envían si la columna existe o si se ha escrito algo): periodo, público (bandera) y nota general
const perPayload = (e) => ({
  ...('periodo_desde' in e ? { periodo_desde: e.periodo_desde || null, periodo_hasta: e.periodo_hasta || null } : {}),
  ...(('pais' in e || e.pais) ? { pais: e.pais || null } : {}),
  ...(('nota_general' in e || e.nota_general) ? { nota_general: e.nota_general?.trim() || null } : {}),
})
const tituloHoy = () => new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })
const ESTADOS = { borrador: ['Borrador', 'var(--gold)'], proceso: ['En proceso', 'var(--gold)'], completa: ['Completa', 'var(--success)'], guardada: ['En proceso', 'var(--gold)'] }

// Qué le falta a una planificación para estar completa: cada reel necesita su origen (enlace o idea original), gancho y texto
const faltantesPlan = (dias) => {
  const out = []
  let total = 0
  ;(dias || []).forEach((d, di) => (d.reels || []).forEach((r, ri) => {
    total += 1
    const f = []
    if (r.fuente === 'original' ? !String(r.idea || '').trim() : !String(r.link || '').trim()) f.push(r.fuente === 'original' ? 'la idea' : 'el enlace')
    if (!String(r.gancho || '').trim()) f.push('el gancho')
    if (!String(r.texto || '').trim()) f.push('el texto')
    if (f.length) out.push(`Reel ${di + 1}.${ri + 1}: falta ${f.join(', ')}`)
  }))
  if (!total) out.push('No tiene ningún reel')
  return out
}
const avisoIncompleta = (falt) => `Esta planificación NO está completa:\n\n${falt.slice(0, 8).join('\n')}${falt.length > 8 ? `\n… y ${falt.length - 8} más` : ''}\n\n¿Seguro que quieres guardarla así?`

// ---- Texto listo para copiar y pegar a la chica ----
// `num` = número del reel dentro de su día: «5.1» es el primer reel del día 5, «5.2» el segundo…
function bloqueReel(r, num) {
  const l = [`${num ? '🎬 REEL ' + num + ' · ' : ''}${nOrigen(r.origen).toUpperCase()} ${nTipo(r.tipo).toUpperCase()}${esOriginal(r) ? ' · IDEA ORIGINAL' : ''}`]
  if (r.prueba) l.push('🧪 REEL DE PRUEBA')
  if (r.aire_libre) l.push('🌳 AL AIRE LIBRE')
  if (r.tematica?.trim()) l.push(`🎯 Temática: ${r.tematica.trim()}`)
  if (esOriginal(r)) { if (r.idea?.trim()) l.push(`💡 IDEA ORIGINAL: ${r.idea.trim()}`) }
  else if (r.link?.trim()) l.push(`🔗 ${r.link.trim()}`)
  if (r.video?.path) l.push(`🎞 Video del reel: ${linkVideo(r.video.path)}`)
  ;(Array.isArray(r.imagenes) ? r.imagenes : []).filter((im) => im?.path).forEach((im, i, a) => l.push(`🖼 Imagen de aclaración${a.length > 1 ? ' ' + (i + 1) : ''}: ${linkVideo(im.path)}`))
  const ejemplo = (a, de) => { if (a?.path) l.push(`📎 Ejemplo de ${de} (${a.tipo === 'video' ? 'video' : 'imagen'}): ${linkVideo(a.path)}`) }
  if (r.gancho?.trim()) l.push(`🎣 ${r.gancho.trim()}`)
  ejemplo(r.ej_gancho, 'gancho')
  if (r.texto?.trim()) l.push(`📝 ${r.texto.trim()}`)
  ejemplo(r.ej_texto, 'indicaciones')
  if (r.edicion?.trim()) l.push(`📹 Edición: ${r.edicion.trim()}`)
  ejemplo(r.ej_edicion, 'edición')
  return l.join('\n')
}
export function textoDia(d, i) {
  // Cabecera bien marcada del día y una línea fina entre reels, para que se distingan de un vistazo en Telegram
  const GRUESA = '━━━━━━━━━━━━━━━━━━━━', FINA = '┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄'
  const reels = (d.reels || []).map((r, j) => bloqueReel(r, `${i + 1}.${j + 1}`))
  return [GRUESA, `📅 DÍA ${i + 1}`, GRUESA, '', reels.join(`\n\n${FINA}\n\n`)].join('\n')
}
export function textoPlan(p, usuario) {
  const todos = (p.dias || []).flatMap((d) => d.reels || [])
  const partes = [`REELS ${sinArroba(usuario)} ${String(p.titulo || tituloHoy()).toUpperCase()}`.trim()]
  if (textoPeriodo(p)) partes.push(`📅 Planificación del ${textoPeriodo(p)}`)
  if (p.mostrar_resumen) {
    // Una línea por cada combinación que realmente haya en la planificación (origen + tipo)
    const cuenta = (o, t) => todos.filter((r) => r.origen === o && r.tipo === t).length
    const resumen = []
    const nS = cuenta('nuevo', 'sugerente'), nM = cuenta('nuevo', 'marca_personal')
    const gS = cuenta('ganador', 'sugerente'), gM = cuenta('ganador', 'marca_personal')
    if (nS) resumen.push(plural(nS, 'reel nuevo sugerente', 'reels nuevos sugerentes'))
    if (nM) resumen.push(plural(nM, 'reel nuevo marca personal', 'reels nuevos marca personal'))
    if (gS) resumen.push(plural(gS, 'reel ganador sugerente adaptado', 'reels ganadores sugerentes adaptados'))
    if (gM) resumen.push(plural(gM, 'reel ganador marca personal adaptado', 'reels ganadores marca personal adaptados'))
    const pr = todos.filter((r) => r.prueba).length
    if (pr) resumen.push(plural(pr, 'reel de prueba', 'reels de prueba'))
    const al = todos.filter((r) => r.aire_libre).length
    if (al) resumen.push(plural(al, 'reel al aire libre', 'reels al aire libre'))
    if (resumen.length) partes.push('\n' + resumen.join('\n'))
  }
  if (p.reglas?.trim()) partes.push('\n' + p.reglas.trim())
  ;(p.dias || []).forEach((d, i) => partes.push('\n\n' + textoDia(d, i)))
  return partes.join('\n') + '\n'
}

export default function IGPlans() {
  const { hasAnyRole, profile, puedeVer } = useAuth()
  const puedeBorrar = puedeVer(PERMISO_PLANES_BORRAR, ['admin', 'ig_manager'])   // se decide en Equipo → Permisos por rol
  // Asistente IG «a secas»: ve solo las planificaciones enviadas, sin poder crear ni editar nada; marca los reels subidos
  const esAsistente = hasAnyRole(['ig_assistant']) && !hasAnyRole(['admin', 'ig_manager', 'planner'])
  const [cuentas, setCuentas] = useState([])
  const [planes, setPlanes] = useState([])
  const [loading, setLoading] = useState(true)
  const [filtro, setFiltro] = useState('todas')
  const [filtroModelo, setFiltroModelo] = useState('todas') // 'todas' | id de modelo | 'sin'
  const esAdmin = hasAnyRole(['admin'])
  // Colores por modelo (models.color). Si falta la migración 164 o no se pueden leer, se usan colores automáticos
  const [colores, setColores] = useState({})
  const [coloresOk, setColoresOk] = useState(true)
  const [panelColores, setPanelColores] = useState(false)
  // Editor: vista «compacta» (cada reel plegado, se abre uno) o «clásica» (todo desplegado, el diseño de siempre). Se recuerda en este navegador
  const [vistaEd, setVistaEd] = useState(() => { try { return localStorage.getItem('ig_vista_editor') === 'clasica' ? 'clasica' : 'compacta' } catch { return 'compacta' } })
  const cambiarVistaEd = (v) => { setVistaEd(v); try { localStorage.setItem('ig_vista_editor', v) } catch { /* sin almacenamiento */ } }
  const [reelAbierto, setReelAbierto] = useState(null)
  // Altura de la cabecera fija de la tabla: la fila de la planificación abierta se ancla justo debajo de ella
  const theadRef = useRef(null)
  const [theadH, setTheadH] = useState(37)
  useEffect(() => { const h = theadRef.current?.offsetHeight; if (h && h !== theadH) setTheadH(h) })
  const [ed, setEd] = useState(null) // planificación en edición
  // Peticiones de planificación (qué se necesita planificar) y público (bandera) recordado de cada cuenta
  const [peticiones, setPeticiones] = useState([])
  const [fotosIG, setFotosIG] = useState({}) // account_id -> última foto de perfil leída (por si la cuenta aún no tiene copia propia)
  const [tablasPetOk, setTablasPetOk] = useState(true)
  const [panelPet, setPanelPet] = useState(false)
  const vinculadas = useRef(new Set())
  const faltaSql173 = useRef(false)
  const puedeGestionarPet = hasAnyRole(['admin', 'ig_manager'])
  const [nDias, setNDias] = useState(7)
  const [nPorDia, setNPorDia] = useState(2)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [vista, setVista] = useState('proceso') // proceso | planes (completas) | borradores
  const [controlAbierto, setControlAbierto] = useState(false) // «Control de envíos» (cuántas planificaciones y reels se mandan por hora/día/semana)
  const [equipo, setEquipo] = useState([])
  const [todosNombres, setTodosNombres] = useState({})
  const [toast, setToast] = useState('')
  const [envio, setEnvio] = useState(null)   // borrador a punto de enviarse: ventana con el texto para copiar y el recordatorio del nuevo flujo
  const [params] = useSearchParams()
  const [copiadoId, setCopiadoId] = useState(null)   // plan cuyo «Copiar texto» acaba de pulsarse (para enseñar «✓ Copiado»)
  const [abiertos, setAbiertos] = useState(() => new Set(params.get('ver') ? [params.get('ver')] : []))
  // Al desplegar una planificación se recuerda dónde estabas (scroll de la tabla y de la página); al plegarla se vuelve exactamente ahí.
  const posiciones = useRef({})   // id → { w: scroll de la ventana, c: [{ el, top }] de cada contenedor con scroll que rodea la fila }
  const volverA = useRef(null)
  const irA = useRef(null)   // planificación recién desplegada a la que hay que llevar la vista (cuando ya está pintada)
  const scrollersDe = (id) => {
    const out = []; let e = document.querySelector(`tr[data-plan-fila="${id}"]`)?.parentElement
    while (e && e !== document.documentElement) { if (/(auto|scroll)/.test(getComputedStyle(e).overflowY)) out.push({ el: e, top: e.scrollTop }); e = e.parentElement }
    return out
  }
  // Al desplegar, la tabla se desplaza para que el INICIO de la planificación (su fila) quede justo bajo la cabecera fija
  const irAlInicio = (id) => {
    const tr = document.querySelector(`tr[data-plan-fila="${id}"]`)
    const c = tr?.closest('div.overflow-x-auto'); if (!tr || !c) return
    const th = c.querySelector('thead')
    const delta = tr.getBoundingClientRect().top - c.getBoundingClientRect().top - (th ? th.offsetHeight : 0)
    c.scrollTo({ top: Math.max(0, c.scrollTop + delta), behavior: 'smooth' })
    c.scrollIntoView({ block: 'nearest', behavior: 'smooth' })   // y que la tabla entera se vea en la página
  }
  const alternar = (id) => {
    if (abiertos.has(id)) { volverA.current = posiciones.current[id] || null; delete posiciones.current[id] }
    else { posiciones.current[id] = { w: window.scrollY, c: scrollersDe(id) }; irA.current = id }
    setAbiertos((s0) => { const n = new Set(s0); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }
  useLayoutEffect(() => {
    if (irA.current) { const id = irA.current; irA.current = null; irAlInicio(id) }
    const v = volverA.current; if (!v) return
    volverA.current = null
    v.c.forEach(({ el, top }) => { if (el.isConnected) el.scrollTop = top })
    window.scrollTo(window.scrollX, v.w)
  }, [abiertos])
  // El navegador deja la fila anclada hasta el final de TODA la tabla; aquí se «empuja» hacia arriba cuando el final de su
  // planificación llega a la cabecera, para que se suelte y no tape a las siguientes.
  useEffect(() => {
    const c = theadRef.current?.closest('div.overflow-x-auto'); if (!c) return undefined
    let raf = 0
    const actualizar = () => {
      raf = 0
      const th = theadRef.current; if (!th) return
      const limite = th.getBoundingClientRect().bottom - 1
      document.querySelectorAll('tr.fila-plan[aria-expanded="true"]').forEach((tr) => {
        const fin = tr.closest('tbody')?.getBoundingClientRect().bottom ?? Infinity
        const empuje = Math.min(0, fin - (limite + tr.getBoundingClientRect().height))
        tr.querySelectorAll(':scope > td').forEach((td) => { td.style.transform = empuje ? `translateY(${empuje}px)` : '' })
      })
    }
    const pedir = () => { if (!raf) raf = requestAnimationFrame(actualizar) }
    c.addEventListener('scroll', pedir, { passive: true }); window.addEventListener('resize', pedir)
    actualizar()
    return () => { c.removeEventListener('scroll', pedir); window.removeEventListener('resize', pedir); if (raf) cancelAnimationFrame(raf) }
  }, [vista, loading, abiertos, theadH]) // eslint-disable-line react-hooks/exhaustive-deps
  const linkDe = (id) => `${window.location.origin}/planificaciones?ver=${id}`

  // Reels que la modelo ha marcado como hechos, por planificación (se actualiza solo cada 30 s)
  const [hechosPlan, setHechosPlan] = useState({})
  const [bajas, setBajas] = useState({})   // { cuenta_id: ficha de «Eliminadas» (estado, motivo, fecha_eliminacion) } de las cuentas dadas de baja
  const [noRealPlan, setNoRealPlan] = useState({}) // reels que la modelo marcó «No realizado» (cuentan como resueltos)
  async function cargarHechos() {
    if (!esAsistente) {
      const { data } = await supabase.from('plan_reels_hechos').select('plan_id').limit(10000)
      const m = {}; (data || []).forEach((h) => { m[h.plan_id] = (m[h.plan_id] || 0) + 1 }); setHechosPlan(m)
      const { data: nr } = await supabase.from('plan_reels_no_realizados').select('plan_id').limit(10000)
      const mn = {}; (nr || []).forEach((h) => { mn[h.plan_id] = (mn[h.plan_id] || 0) + 1 }); setNoRealPlan(mn)
    }
  }
  useEffect(() => { const t = setInterval(cargarHechos, 30000); return () => clearInterval(t) }, [])

  async function cargarPeticiones() {
    if (esAsistente) return
    const a = await supabase.from('ig_plan_peticiones').select('*').order('created_at', { ascending: false }).limit(500)
    if (a.error) { setTablasPetOk(false); return }
    supabase.from('ig_profile_stats').select('account_id, profile_pic_url, captured_at').not('profile_pic_url', 'is', null).order('captured_at', { ascending: false }).limit(2000).then(({ data: st }) => {
      const ft = {}; (st || []).forEach((r) => { if (r.profile_pic_url && !(r.account_id in ft)) ft[r.account_id] = r.profile_pic_url }); setFotosIG(ft)
    })
    setTablasPetOk(true); setPeticiones(a.data || [])
  }
  async function cargar(silencioso = false) {
    if (!silencioso) setLoading(true)
    const [{ data: c }, { data: p }, eq] = await Promise.all([
      supabase.from('instagram_accounts').select('id, username, model_id, foto_url, assigned_to, created_at, target_audience, archivada, estado_cuenta, status, models!model_id(stage_name, status)').order('username'),
      supabase.from('ig_plans').select('*').order('created_at', { ascending: false }).limit(300),
      getProfilesByRoles(['admin', 'ig_manager', 'ig_assistant', 'planner']),
    ])
    setEquipo(eq || [])
    cargarPeticiones()
    supabase.from('profiles').select('id, full_name').then(({ data: ps }) => setTodosNombres(Object.fromEntries((ps || []).map((x) => [x.id, x.full_name]))))
    // Las modelos dadas de baja (exmodelos) no salen aquí: ni sus cuentas ni sus planificaciones (no se borra nada; si se reactiva, vuelven)
    const deBaja = new Set((c || []).filter((x) => x.models?.status === 'baja').map((x) => x.id))
    setCuentas((c || []).filter((x) => !deBaja.has(x.id)))
    // Fichas de baja de las cuentas (motivo y fecha) para señalarlo en sus planificaciones; si no hay permiso para leerlas, se señala igualmente sin detalle
    Promise.resolve(supabase.from('ig_eliminadas').select('cuenta_id, estado, motivo, fecha_eliminacion').not('cuenta_id', 'is', null).order('fecha_eliminacion', { ascending: true })).then(({ data: el }) => {
      const m = {}; (el || []).forEach((x) => { m[x.cuenta_id] = x }); setBajas(m)
    }).catch(() => {})
    setPlanes((p || []).filter((x) => !deBaja.has(x.account_id)))
    supabase.from('models').select('id, color').then(({ data: cs, error }) => {
      if (error) { setColoresOk(false); return }
      setColoresOk(true); setColores(Object.fromEntries((cs || []).filter((x) => esHex(x.color)).map((x) => [x.id, x.color])))
    })
    cargarHechos()
    setLoading(false)
  }
  useEffect(() => { cargar() }, [])

  const cuenta = (id) => cuentas.find((c) => c.id === id)
  // Público de cada cuenta = la columna «Público» de Cuentas de Instagram (hasta 2 países reconocidos, como 'ES,US')
  // Público de una planificación: el que lleva guardado y, si no lo trae (planificaciones antiguas), el de su cuenta
  const paisDe = (p) => p.pais || publico[p.account_id] || ''
  // Texto del público de la cuenta que no se reconoce como país (p. ej. «Español neutro»), para mostrarlo en vez de dejarlo en blanco
  const publicoTexto = (id) => analizarPublico(cuenta(id)?.target_audience).otros.join(', ')
  const publico = useMemo(() => Object.fromEntries(cuentas.map((c) => [c.id, analizarPublico(c.target_audience).codigos.slice(0, 2).join(',')]).filter(([, v]) => v)), [cuentas])
  const usuarioDe = (id) => cuenta(id)?.username || ''
  const nombreDe = (id) => equipo.find((x) => x.id === id)?.full_name || todosNombres[id] || '—'
  const modeloDe = (accountId) => cuenta(accountId)?.model_id || 'sin'
  const colorModelo = (mid) => (!mid || mid === 'sin' ? '#7d8a99' : colores[mid] || colorAuto(mid))
  const colorDeCuenta = (accountId) => colorModelo(modeloDe(accountId))
  async function guardarColor(mid, color) {
    const previo = colores[mid]
    setColores((c) => { const n = { ...c }; if (color) n[mid] = color; else delete n[mid]; return n })
    const { data, error } = await supabase.from('models').update({ color: color || null }).eq('id', mid).select('id')
    if (error || !data?.length) {
      setColores((c) => { const n = { ...c }; if (previo) n[mid] = previo; else delete n[mid]; return n })
      setErr(error ? `No se pudo guardar el color: ${error.message}${/color/i.test(error.message) ? ' (¿falta ejecutar el SQL 164?)' : ''}` : 'No se pudo guardar el color (sin permiso).')
    }
  }
  // Estado real de una planificación guardada: «En proceso» hasta que la modelo marque TODOS sus reels como hechos; entonces pasa a «Completa»
  // (también si ya está marcada como hecha). Un borrador sigue siendo borrador.
  const estadoPlan = (p) => {
    if (!p || p.estado === 'borrador') return 'borrador'
    const total = (p.dias || []).reduce((a, d) => a + (d.reels?.length || 0), 0)
    return p.hecha_at || (total > 0 && (hechosPlan[p.id] || 0) + (noRealPlan[p.id] || 0) >= total) ? 'completa' : 'proceso'
  }
  const delFiltro = useMemo(() => planes.filter((p) => (filtro === 'todas' || p.account_id === filtro) && (filtroModelo === 'todas' || modeloDe(p.account_id) === filtroModelo)), [planes, filtro, filtroModelo, cuentas])
  // Modelos con sus planificaciones (en la pestaña que estás viendo), para el desplegable de «Modelo»
  const modelosOpc = useMemo(() => {
    const m = new Map()
    cuentas.forEach((c) => { const id = c.model_id || 'sin'; if (!m.has(id)) m.set(id, c.models?.stage_name || 'Sin modelo') })
    const cuenta0 = (p) => (esAsistente ? p.estado !== 'borrador' && p.enviado_at && estadoPlan(p) === (vista === 'planes' ? 'completa' : 'proceso') : vista === 'borradores' ? p.estado === 'borrador' : estadoPlan(p) === (vista === 'planes' ? 'completa' : 'proceso'))
    const n = {}
    planes.filter(cuenta0).forEach((p) => { const id = modeloDe(p.account_id); n[id] = (n[id] || 0) + 1 })
    return [...m.entries()].sort((a, b) => (a[0] === 'sin') - (b[0] === 'sin') || String(a[1]).localeCompare(String(b[1]), 'es')).map(([id, nombre]) => ({ id, nombre, n: n[id] || 0 }))
  }, [cuentas, planes, vista, esAsistente, hechosPlan, noRealPlan]) // eslint-disable-line
  // Solo cuentas OPERATIVAS (estado ACTIVA y no dadas de baja); las planificaciones antiguas de otras cuentas se siguen viendo
  const esOperativa = (c) => !c.archivada && normalizaEstado(estadoDeCuenta(c)) === 'ACTIVA'   // mismo estado que la columna «Estado» de Cuentas de Instagram
  const cuentasOp = cuentas.filter(esOperativa)
  // Cuenta suspendida (temporal o indefinidamente): se avisa en sus planificaciones
  const estadoSusp = (id) => { const e = normalizaEstado(estadoDeCuenta(cuenta(id))); return e === 'SUSPENDIDA' || e === 'SUSPENDIDA INDEFINIDAMENTE' ? e : '' }
  // Cuenta dada de baja (archivada): se señala en sus planificaciones, con la fecha y el motivo si se conocen
  const fmtBaja = (f) => String(f || '').slice(0, 10).split('-').reverse().join('/')
  const estaDeBaja = (id) => !!cuenta(id)?.archivada
  const AvisoSuspendida = ({ id }) => {
    if (estaDeBaja(id)) {
      const b = bajas[id]
      return <div className="rounded-lg px-3 py-2 text-sm mb-3" style={{ background: 'rgba(220,38,38,0.12)', border: '1px solid #dc2626', color: '#f87171' }} role="alert" data-aviso-baja={id}>🗑 <strong>@{sinArroba(usuarioDe(id))}</strong> fue dada de baja{b?.fecha_eliminacion ? ` el ${fmtBaja(b.fecha_eliminacion)}` : ''}{b?.estado ? ` (${String(b.estado).toLowerCase()})` : ''}{b?.motivo ? ` · Motivo: ${b.motivo}` : ''}. Esta planificación es de una cuenta que ya no se usa: no la envíes ni la sigas.</div>
    }
    const e = estadoSusp(id)
    if (!e) return null
    return <div className="rounded-lg px-3 py-2 text-sm mb-3" style={{ background: 'rgba(220,38,38,0.12)', border: '1px solid #dc2626', color: '#f87171' }} role="alert" data-aviso-suspendida={id}>⛔ <strong>@{sinArroba(usuarioDe(id))}</strong> {e === 'SUSPENDIDA' ? 'fue suspendida' : 'fue suspendida indefinidamente'}. Esta planificación es de una cuenta que ahora mismo no se puede usar: revisa su estado antes de enviarla o seguir con ella.</div>
  }
  const cuentasDelModelo = (filtroModelo === 'todas' ? cuentasOp : cuentasOp.filter((c) => (c.model_id || 'sin') === filtroModelo)).concat(filtro !== 'todas' && !cuentasOp.some((c) => c.id === filtro) && cuenta(filtro) ? [cuenta(filtro)] : [])
  // Cuentas operativas SIN planificación enviada desde hace más de 2 semanas (para avisar en las tarjetas de modelo)
  const DIAS_SIN_ENVIAR = 14
  const [avisoCerrado, setAvisoCerrado] = useState({})
  const [confirmando, setConfirmando] = useState(null)   // cuenta cuya vigencia se está guardando
  const [errVigencia, setErrVigencia] = useState('')
  // «Sigue vigente»: guarda en la última planificación enviada de la cuenta que se confirmó hoy. Empieza otras 2 semanas de margen.
  async function confirmarVigencia(x) {
    if (!x.planId) return
    setConfirmando(x.c.id); setErrVigencia('')
    const ahoraIso = new Date().toISOString()
    const { error } = await supabase.from('ig_plans').update({ vigencia_confirmada_at: ahoraIso, vigencia_confirmada_por: profile?.id || null }).eq('id', x.planId)
    setConfirmando(null)
    if (error) { setErrVigencia(/vigencia_confirmada/.test(error.message) ? 'No se pudo guardar: falta ejecutar el SQL 398 en Supabase.' : 'No se pudo guardar: ' + error.message); return }
    setPlanes((ps) => ps.map((p) => (p.id === x.planId ? { ...p, vigencia_confirmada_at: ahoraIso, vigencia_confirmada_por: profile?.id || null } : p)))
  }
  // Una ficha por cuenta operativa con la fecha de su última planificación enviada
  const infoCuentas = useMemo(() => {
    if (esAsistente) return []
    const ahora = Date.now(), DIA = 86400000
    const ultima = {}, ultimoPlan = {}
    planes.forEach((p) => { if (p.estado === 'borrador' || !p.enviado_at) return; const t = new Date(p.enviado_at).getTime(); if (!Number.isNaN(t) && (!ultima[p.account_id] || t > ultima[p.account_id])) { ultima[p.account_id] = t; ultimoPlan[p.account_id] = p } })
    return cuentas.filter(esOperativa).map((c) => {
      const u = ultima[c.id] || null
      const creada = c.created_at ? new Date(c.created_at).getTime() : null
      // «Sigue vigente»: el equipo confirma que la última planificación enviada todavía vale. Cuenta como un nuevo punto de partida de 2 semanas.
      // La confirmación va guardada en esa planificación, así que al enviar una nueva se borra sola.
      const pl = ultimoPlan[c.id] || null
      const conf = pl?.vigencia_confirmada_at ? new Date(pl.vigencia_confirmada_at).getTime() : null
      const confirmada = !!(u && conf && !Number.isNaN(conf) && conf >= u)
      const desde = u ? (confirmada ? conf : u) : creada
      return { c, nunca: !u, ultimaEnvio: u, confirmada, confirmadaEl: confirmada ? conf : null, planId: pl?.id || null, desde, dias: desde ? Math.floor((ahora - desde) / DIA) : null, mid: c.model_id || 'sin' }
    })
  }, [cuentas, planes, esAsistente]) // eslint-disable-line
  // Caja roja: cuentas que NUNCA han recibido planificación (aunque sean nuevas) + las que llevan más de 2 semanas sin recibirla
  const atrasadas = useMemo(() => infoCuentas.filter((x) => x.nunca || (x.dias != null && x.dias > DIAS_SIN_ENVIAR)).sort((a, b) => (a.nunca - b.nunca) || (b.dias ?? 0) - (a.dias ?? 0)), [infoCuentas])
  // Cuentas NUEVAS: operativas, de menos de 2 semanas y sin ninguna planificación enviada → etiqueta NEW en su foto
  const nuevasIds = useMemo(() => new Set(infoCuentas.filter((x) => x.nunca && x.dias != null && x.dias <= DIAS_SIN_ENVIAR).map((x) => x.c.id)), [infoCuentas])
  const atrasoPorModelo = useMemo(() => { const m = {}; atrasadas.forEach((x) => { (m[x.mid] ||= []).push(x) }); return m }, [atrasadas])
  const borradores = delFiltro.filter((p) => p.estado === 'borrador')
  const visibles = delFiltro.filter((p) => p.estado !== 'borrador' && (!esAsistente || p.enviado_at))
  const enProceso = visibles.filter((p) => estadoPlan(p) === 'proceso')
  const reelsPorMes = useMemo(() => contarReelsPorMes(delFiltro, hechosPlan, noRealPlan), [delFiltro, hechosPlan, noRealPlan])
  const completas = visibles.filter((p) => estadoPlan(p) === 'completa')
  // En proceso y Completas se agrupan por la semana en que se ENVIARON a la modelo (las aún sin enviar van arriba, en «Sin enviar»).
  // Los borradores no se han enviado nunca, así que siguen agrupados por la semana en que se crearon.
  const ts = (x) => { const t = new Date(x).getTime(); return Number.isNaN(t) ? 0 : t }
  const porEnvio = (arr) => [...arr].sort((a, b) => (!b.enviado_at - !a.enviado_at) || (a.enviado_at ? ts(b.enviado_at) - ts(a.enviado_at) : ts(b.created_at) - ts(a.created_at)))
  const listaVista = vista === 'borradores' ? borradores : porEnvio(vista === 'planes' ? completas : enProceso)
  // Un enlace «?ver=…» abre la pestaña donde está esa planificación (mientras no hayas cambiado de pestaña tú)
  const tocoPestana = useRef(false)
  useEffect(() => {
    const id = params.get('ver'); if (!id || tocoPestana.current) return
    const pl = planes.find((x) => x.id === id); if (!pl) return
    const e = estadoPlan(pl); setVista(e === 'borrador' ? 'borradores' : e === 'completa' ? 'planes' : 'proceso')
  }, [planes, hechosPlan, noRealPlan]) // eslint-disable-line
  const texto = useMemo(() => (ed ? textoPlan(ed, usuarioDe(ed.account_id) || 'cuenta') : ''), [ed, cuentas])
  const totalReels = (p) => (p.dias || []).reduce((a, d) => a + (d.reels?.length || 0), 0)

  // Avisos y reglas: se reutilizan los de la última planificación guardada (de la misma cuenta si la hay)
  function ultimasReglas(accountId) {
    const con = planes.filter((p) => typeof p.reglas === 'string')
    return (con.find((p) => p.account_id === accountId) || con[0])?.reglas || ''
  }
  function cambiarCuenta(id) {
    setEd((e) => {
      const sinTocar = !e.id && e.reglas === ultimasReglas(e.account_id)
      const n = { ...e, account_id: id, reglas: sinTocar ? ultimasReglas(id) : e.reglas }
      // El público se hereda de la cuenta mientras no lo hayas cambiado a mano
      if (!e.id && (e.pais || '') === (publico[e.account_id] || '') && (publico[id] || '') !== (e.pais || '')) n.pais = publico[id] || ''
      return n
    })
  }

  // ---- Autoguardado como borrador ----
  const [auto, setAuto] = useState({ estado: '', hora: '' }) // '' | pendiente | ok | error
  const baseRef = useRef('')
  const ocupadoRef = useRef(false)
  const instantanea = (e) => JSON.stringify({ a: e.account_id, t: e.titulo, r: e.reglas, m: e.mostrar_resumen, p: e.responsable_id, pd: e.periodo_desde || '', ph: e.periodo_hasta || '', pa: e.pais || '', ng: e.nota_general || '', d: quitarOrigen(e.dias) })
  const tieneContenido = (e) => e.dias.some((d) => d.reels.some((r) => r.link || r.idea || r.gancho || r.texto || r.edicion || r.tematica || r.prueba || r.aire_libre || r.video || r.imagenes?.length || ejemplosDe(r).length))
  // Una planificación nueva o que ya es borrador se autoguarda; las guardadas/enviadas no (no se les cambia el estado sin querer)
  const autoguardable = (e) => !!e && !!e.account_id && (e.id ? e.estado === 'borrador' : true)

  const pendRef = useRef(null)   // último estado que no pudo guardarse porque había otro guardado en curso
  const edRef = useRef(null)     // siempre el estado más reciente (para guardar al salir)
  const porBorrar = useRef([])   // videos que ya no se usan: se borran del almacén cuando se guarda la planificación
  const [subiendoV, setSubiendoV] = useState({})
  const autoRef = useRef(null)
  edRef.current = ed

  function limpiarPendientes() { const ps = porBorrar.current; porBorrar.current = []; if (ps.length) borrarVideos(ps) }
  const marcarParaBorrar = (dias) => { videosDe(dias).forEach((v) => porBorrar.current.push(v.path)) }

  // Escribe el contenido de una planificación. Al EDITAR una existente anota la fecha de última edición (editada_at);
  // si la columna aún no existe en Supabase (migración 163 sin ejecutar) guarda igual, sin esa fecha.
  async function escribirPlan(id, payload) {
    const hacer = (pl) => (id
      ? supabase.from('ig_plans').update(pl).eq('id', id).select().single()
      : supabase.from('ig_plans').insert([pl]).select().single())
    let pl = id ? { ...payload, editada_at: new Date().toISOString() } : { ...payload }
    let r = await hacer(pl)
    // Columnas opcionales que pueden no existir todavía en Supabase (163 editada_at, 173 nota_general / pais): se guarda igual sin ellas
    for (const col of ['editada_at', 'nota_general', 'pais']) {
      if (r.error && col in pl && new RegExp(col).test(r.error.message || '')) {
        if (col !== 'editada_at') faltaSql173.current = true
        const { [col]: _quitada, ...resto } = pl
        pl = resto; r = await hacer(pl)
      }
    }
    return r
  }
  // La planificación creada desde una petición se enlaza con ella al guardarse por primera vez
  async function vincularPeticion(e, planId) {
    if (!e.peticion_id || !planId || vinculadas.current.has(e.peticion_id)) return
    const { error } = await supabase.rpc('vincular_peticion', { p_peticion: e.peticion_id, p_plan: planId })
    if (!error) { vinculadas.current.add(e.peticion_id); cargarPeticiones() }
  }
  // Mover las marcas de hecho/editado/no realizado junto con los reels movidos (función 170 de Supabase)
  async function sondeoMarcas(e) {
    if (!e.id || !mapaMarcas(e.dias).length) return ''
    const { error } = await supabase.rpc('mover_marcas_plan', { p_plan_id: e.id, p_mapa: [] })
    if (!error) return ''
    return /could not find|schema cache|does not exist/i.test(error.message || '') ? 'Falta ejecutar el SQL 170 en Supabase para que las marcas sigan a los reels movidos. No se ha guardado.' : 'No se pueden mover las marcas de los reels: ' + error.message + '. No se ha guardado.'
  }
  async function aplicarMarcas(e, id) {
    const mapa = mapaMarcas(e.dias)
    if (!id || !mapa.length) return ''
    const { error } = await supabase.rpc('mover_marcas_plan', { p_plan_id: id, p_mapa: mapa })
    if (error) return 'La planificación se guardó, pero NO se pudieron mover las marcas de hecho/editado: ' + error.message + '. Pulsa Guardar otra vez.'
    setEd((x) => (x && x.id === id ? { ...x, dias: reetiquetar(x.dias, e.dias) } : x))
    return ''
  }
  async function autoGuardar(e) {
    if (ocupadoRef.current) { pendRef.current = e; return }
    ocupadoRef.current = true
    const errMarcas = await sondeoMarcas(e)   // si hay reels movidos, comprueba antes de guardar que las marcas se podrán mover también
    if (errMarcas) { ocupadoRef.current = false; setAuto({ estado: 'error', hora: '' }); setToast(errMarcas); setTimeout(() => setToast(''), 6000); return false }
    const payload = {
      account_id: e.account_id, titulo: e.titulo.trim() || tituloHoy(), reglas: e.reglas.trim(), mostrar_resumen: e.mostrar_resumen,
      dias: quitarOrigen(e.dias), estado: 'borrador', responsable_id: e.responsable_id || profile?.id || null, ...perPayload(e),
    }
    const { data, error } = await escribirPlan(e.id, payload)
    if (error) { ocupadoRef.current = false; setAuto({ estado: 'error', hora: '' }); return false }
    const errMover = await aplicarMarcas(e, data.id)
    await vincularPeticion(e, data.id)
    ocupadoRef.current = false
    if (errMover) { baseRef.current = ''; setAuto({ estado: 'error', hora: '' }); setToast(errMover); setTimeout(() => setToast(''), 8000); return false }   // baseRef vacío: se reintentará con el siguiente cambio
    baseRef.current = instantanea(e)
    limpiarPendientes()
    if (pendRef.current) { // había cambios nuevos mientras se guardaba: se guardan también (ya con el id)
      const n = pendRef.current
      pendRef.current = null
      if (instantanea(n) !== baseRef.current) autoGuardar({ ...n, id: n.id || data.id })
    }
    setEd((x) => (x && (x.id === e.id || (!x.id && !e.id)) ? { ...x, id: data.id, estado: 'borrador', created_at: data.created_at } : x))
    setAuto({ estado: 'ok', hora: new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) })
    setToast('✓ Borrador guardado correctamente')
    setTimeout(() => setToast(''), 3500)
    cargar(true)
    return true
  }

  useEffect(() => {
    if (!ed) return undefined
    const snap = instantanea(ed)
    if (snap === baseRef.current) return undefined
    if (!autoguardable(ed)) { if (ed.id) setAuto((a) => (a.estado === 'pendiente' ? a : { estado: 'pendiente', hora: '' })); return undefined }
    setAuto((a) => (a.estado === 'pendiente' ? a : { estado: 'pendiente', hora: '' }))
    const t = setTimeout(() => { autoGuardar(ed) }, 1500)
    return () => clearTimeout(t)
  }, [ed])

  async function volver() {
    if (ed && instantanea(ed) !== baseRef.current) {
      if (autoguardable(ed)) await autoGuardar(ed)
      else if (!confirm('Tienes cambios sin guardar en esta planificación. ¿Salir sin guardar?')) return
    }
    setEd(null)
  }

  // Si se abandona el apartado de golpe (otro menú, cambio de pestaña o cierre), se guarda el borrador al instante
  autoRef.current = autoGuardar
  useEffect(() => {
    function guardarYa() {
      const e = edRef.current
      if (e && instantanea(e) !== baseRef.current && autoguardable(e)) autoRef.current(e)
    }
    const alOcultar = () => { if (document.visibilityState === 'hidden') guardarYa() }
    document.addEventListener('visibilitychange', alOcultar)
    window.addEventListener('pagehide', guardarYa)
    window.addEventListener('beforeunload', guardarYa)
    return () => {
      document.removeEventListener('visibilitychange', alOcultar)
      window.removeEventListener('pagehide', guardarYa)
      window.removeEventListener('beforeunload', guardarYa)
      guardarYa() // al salir de esta pantalla
    }
  }, [])

  function nueva() {
    setMsg(''); setErr('')
    const acc = filtro !== 'todas' ? filtro : ((filtroModelo !== 'todas' ? cuentasDelModelo[0]?.id : null) || cuentasOp[0]?.id || '')
    const inicial = { ...VACIA, account_id: acc, titulo: tituloHoy(), reglas: ultimasReglas(acc), responsable_id: profile?.id || '', dias: estructura(7, 2), ...(publico[acc] ? { pais: publico[acc] } : {}) }
    baseRef.current = instantanea(inicial)
    setEd(inicial); setReelAbierto(null)
    setNDias(7); setNPorDia(2)
    setAuto({ estado: '', hora: '' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  // Nueva planificación a partir de una petición: cuenta, público y nota ya puestos, y los reels pedidos con su tipo (repartidos en 7 días; se pueden mover o cambiar)
  function crearDesdePeticion(pet) {
    setMsg(''); setErr('')
    const acc = pet.account_id
    const lista = COMBOS.flatMap(([k, o, t]) => Array.from({ length: Math.max(0, Math.floor(Number(pet[k]) || 0)) }, () => ({ origen: o, tipo: t })))
    const dias = Array.from({ length: 7 }, () => ({ reels: [] }))
    lista.forEach((x, i) => dias[i % 7].reels.push({ ...reelVacio(i), origen: x.origen, tipo: x.tipo }))
    const inicial = {
      ...VACIA, account_id: acc, titulo: tituloHoy(), reglas: ultimasReglas(acc), responsable_id: profile?.id || '', peticion_id: pet.id,
      dias: lista.length ? dias : estructura(7, 2), ...(publico[acc] || pet.pais ? { pais: publico[acc] || pet.pais } : {}), ...(pet.nota ? { nota_general: pet.nota } : {}),
    }
    baseRef.current = instantanea(inicial)
    setEd(inicial); setReelAbierto(null); setPanelPet(false)
    setNDias(7); setNPorDia(2)
    setAuto({ estado: '', hora: '' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function abrir(p) {
    setMsg(''); setErr('')
    const abierta = { id: p.id, account_id: p.account_id, titulo: p.titulo, reglas: p.reglas || '', mostrar_resumen: p.mostrar_resumen, estado: p.estado || 'guardada', responsable_id: p.responsable_id || '', created_at: p.created_at, ...('periodo_desde' in p ? { periodo_desde: p.periodo_desde || '', periodo_hasta: p.periodo_hasta || '' } : {}), ...('pais' in p ? { pais: p.pais || '' } : {}), ...('nota_general' in p ? { nota_general: p.nota_general || '' } : {}), dias: etiquetarOrigen(JSON.parse(JSON.stringify(p.dias || []))) }
    baseRef.current = instantanea(abierta); setAuto({ estado: '', hora: '' })
    setEd(abierta); setReelAbierto(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  // Mismo esquema (días, reels, nuevo/ganador y tipo) pero sin enlaces ni textos: punto de partida de la semana siguiente
  function duplicarEstructura(p) {
    setMsg(''); setErr('')
    setAuto({ estado: '', hora: '' })
    const copia = {
      id: null, account_id: p.account_id, titulo: tituloHoy(), reglas: ultimasReglas(p.account_id) || p.reglas || '', mostrar_resumen: p.mostrar_resumen, estado: 'borrador', responsable_id: profile?.id || '', created_at: null,
      ...((p.pais || publico[p.account_id]) ? { pais: p.pais || publico[p.account_id] } : {}),
      ...(p.periodo_hasta ? { periodo_desde: sumaDias(p.periodo_hasta, 1), periodo_hasta: sumaDias(p.periodo_hasta, 7) } : {}),
      dias: (p.dias || []).map((d) => ({ reels: (d.reels || []).map((r) => ({ fuente: r.fuente || 'inspiracion', idea: '', origen: r.origen, tipo: r.tipo, link: '', gancho: '', texto: '', edicion: '', tematica: '', prueba: false, aire_libre: false })) })),
    }
    baseRef.current = instantanea(copia)
    setEd(copia); setReelAbierto(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function crearEstructura() {
    const hayContenido = ed.dias.some((d) => d.reels.some((r) => r.link || r.idea || r.gancho || r.texto || r.edicion || r.video || r.imagenes?.length || ejemplosDe(r).length))
    if (hayContenido && !confirm('Esto reemplaza los días y reels actuales, y se pierde lo que ya has escrito. ¿Continuar?')) return
    marcarParaBorrar(ed.dias)
    setReelAbierto('0-0')
    setEd({ ...ed, dias: estructura(Math.min(Math.max(nDias, 1), 14), Math.min(Math.max(nPorDia, 1), 8)) })
  }
  const setDias = (fn) => setEd((e) => ({ ...e, dias: fn(e.dias) }))
  const setReel = (di, ri, k, v) => setDias((ds) => ds.map((d, i) => (i !== di ? d : { ...d, reels: d.reels.map((r, j) => (j === ri ? { ...r, [k]: v } : r)) })))
  const addReel = (di) => { setReelAbierto(`${di}-${ed.dias[di]?.reels.length || 0}`); anadirReel(di) }
  const anadirReel = (di) => setDias((ds) => ds.map((d, i) => (i === di ? { ...d, reels: [...d.reels, reelVacio(d.reels.length)] } : d)))
  const quitarReel = (di, ri) => {
    const v = ed.dias[di]?.reels[ri]?.video; if (v?.path) porBorrar.current.push(v.path)
    ;(ed.dias[di]?.reels[ri]?.imagenes || []).forEach((im) => porBorrar.current.push(im.path))
    ejemplosDe(ed.dias[di]?.reels[ri]).forEach((e) => porBorrar.current.push(e.path))
    setReelAbierto(null)
    setDias((ds) => ds.map((d, i) => (i === di ? { ...d, reels: d.reels.filter((_, j) => j !== ri) } : d)))
  }
  async function subirReel(di, ri, file) {
    const k = `${di}-${ri}`; setErr(''); setSubiendoV((s0) => ({ ...s0, [k]: true }))
    const res = await subirVideo(file, ed.account_id, (t) => setSubiendoV((s0) => ({ ...s0, [k]: t })))   // el texto es el progreso («Comprimiendo… 40 %»)
    setSubiendoV((s0) => ({ ...s0, [k]: false }))
    if (res.error) { setErr(res.error); return }
    const previo = edRef.current?.dias[di]?.reels[ri]?.video; if (previo?.path) porBorrar.current.push(previo.path)
    setReel(di, ri, 'video', res.video)
  }
  function quitarVideoReel(di, ri) {
    const v = ed.dias[di]?.reels[ri]?.video; if (!v?.path) return
    if (!confirm('¿Quitar el video de este reel? Se borrará del CRM al guardar.')) return
    porBorrar.current.push(v.path); setReel(di, ri, 'video', null)
  }
  async function subirImagenesReel(di, ri, files) {
    const k = `${di}-${ri}-img`; setErr(''); setSubiendoV((s0) => ({ ...s0, [k]: true }))
    const nuevas = []
    for (const f of files) {
      const res = await subirImagenReel(f, ed.account_id)
      if (res.error) { setErr(res.error); break }
      nuevas.push(res.imagen)
    }
    setSubiendoV((s0) => ({ ...s0, [k]: false }))
    if (nuevas.length) setDias((ds) => ds.map((d, i) => (i !== di ? d : { ...d, reels: d.reels.map((r, j) => (j === ri ? { ...r, imagenes: [...(r.imagenes || []), ...nuevas] } : r)) })))
  }
  function quitarImagenReel(di, ri, im) {
    if (!confirm('¿Quitar esta imagen? Se borrará del CRM al guardar.')) return
    porBorrar.current.push(im.path)
    setDias((ds) => ds.map((d, i) => (i !== di ? d : { ...d, reels: d.reels.map((r, j) => (j === ri ? { ...r, imagenes: (r.imagenes || []).filter((x) => x.path !== im.path) } : r)) })))
  }
  async function subirEjemploReel(di, ri, clave, file) {
    const k = `${di}-${ri}-${clave}`; setErr(''); setSubiendoV((s0) => ({ ...s0, [k]: true }))
    const res = await subirEjemplo(file, ed.account_id, (t) => setSubiendoV((s0) => ({ ...s0, [k]: t })))
    setSubiendoV((s0) => ({ ...s0, [k]: false }))
    if (res.error) { setErr(res.error); return }
    const previo = edRef.current?.dias[di]?.reels[ri]?.[clave]; if (previo?.path) porBorrar.current.push(previo.path)
    setReel(di, ri, clave, res.ejemplo)
  }
  function quitarEjemploReel(di, ri, clave) {
    const e = ed.dias[di]?.reels[ri]?.[clave]; if (!e?.path) return
    if (!confirm('¿Quitar este ejemplo? Se borrará del CRM al guardar.')) return
    porBorrar.current.push(e.path); setReel(di, ri, clave, null)
  }
  const ejemploProps = (di, ri, r, clave, etiqueta) => ({ clave, etiqueta, adjunto: r[clave], editable: true, subiendo: subiendoV[`${di}-${ri}-${clave}`] || false, onSubir: (f) => subirEjemploReel(di, ri, clave, f), onQuitar: () => quitarEjemploReel(di, ri, clave) })
  const addDia = () => setDias((ds) => [...ds, { reels: [reelVacio(0), reelVacio(1)] }])

  // ---- Arrastrar reels con el ratón (entre días y de orden) ----
  const [arrastre, setArrastre] = useState(null)   // { di, ri } del reel que se está arrastrando
  const [sobre, setSobre] = useState(null)         // { di, i }: dónde caería (i = posición de inserción en ese día)
  function insercionEn(e, di) {
    const cont = e.currentTarget.querySelector('[data-reels-lista]')
    const tarjetas = cont ? [...cont.querySelectorAll(':scope > [data-reel-ed]')] : []
    return posicionInsercion(tarjetas.map((t) => { const r = t.getBoundingClientRect(); return r.top + r.height / 2 }), e.clientY)
  }
  function sobreDia(e, di) {
    if (!arrastre) return
    e.preventDefault(); e.dataTransfer.dropEffect = 'move'
    const i = insercionEn(e, di)
    setSobre((s) => (s && s.di === di && s.i === i ? s : { di, i }))
  }
  function soltarEn(e, di) {
    if (!arrastre) return
    e.preventDefault()
    const desde = arrastre, i = insercionEn(e, di)
    setArrastre(null); setSobre(null)
    if (Object.values(subiendoV).some(Boolean)) { setErr('Espera a que termine la subida de archivos antes de mover reels.'); return }
    const r = moverReel(edRef.current.dias, desde, di, i)
    if (!r) return
    setErr('')
    setReelAbierto((a) => (a === `${desde.di}-${desde.ri}` ? `${r.di}-${r.ri}` : null))
    setDias(() => r.dias)
  }
  function quitarDia(di) {
    const d = ed.dias[di]
    if (d.reels.some((r) => r.link || r.idea || r.gancho || r.texto || r.edicion || r.video || r.imagenes?.length || ejemplosDe(r).length) && !confirm(`El día ${di + 1} tiene contenido${videosDe([d]).length ? ' y videos (se borrarán al guardar)' : ''}. ¿Quitarlo?`)) return
    marcarParaBorrar([d])
    setReelAbierto(null)
    setDias((ds) => ds.filter((_, i) => i !== di))
  }

  // Un solo «Guardar»: una planificación nueva o que ya es borrador se guarda en Borradores hasta que se envía;
  // una que ya estaba en proceso o enviada conserva su estado (editarla no la quita de donde está ni le quita el envío).
  async function guardar() {
    const destino = ed.id && ed.estado && ed.estado !== 'borrador' ? ed.estado : 'borrador'
    setErr(''); setMsg('')
    if (!ed.account_id) { setErr('Elige la cuenta de Instagram.'); return }
    if (ed.periodo_desde && ed.periodo_hasta && ed.periodo_hasta < ed.periodo_desde) { setErr('La fecha final del periodo no puede ser anterior a la inicial.'); return }
    if (ocupadoRef.current) { setErr('Se está autoguardando; vuelve a pulsar en un segundo.'); return }
    setGuardando(true)
    const errMarcas = await sondeoMarcas(ed)
    if (errMarcas) { setGuardando(false); setErr(errMarcas); return }
    const payload = {
      account_id: ed.account_id,
      // La planificación se identifica por su fecha exacta de creación (ya no por la semana)
      titulo: ed.titulo.trim() || tituloHoy(),
      reglas: ed.reglas.trim(), mostrar_resumen: ed.mostrar_resumen, dias: quitarOrigen(ed.dias),
      estado: destino, responsable_id: ed.responsable_id || profile?.id || null, ...perPayload(ed),
    }
    const { data, error } = await escribirPlan(ed.id, payload)
    setGuardando(false)
    if (error) { setErr(error.message.includes('does not exist') || error.message.includes('column') ? (/periodo_/.test(error.message) ? 'Falta ejecutar la migración 94 en Supabase (fechas de periodo).' : 'Falta ejecutar la migración 52b en Supabase.') : 'No se pudo guardar. Revisa que tengas acceso a esa cuenta.'); return }
    const errMover = await aplicarMarcas(ed, data.id)
    await vincularPeticion(ed, data.id)
    baseRef.current = instantanea({ ...ed, titulo: data.titulo }); setAuto({ estado: '', hora: '' })
    limpiarPendientes()
    setEd((e) => ({ ...e, id: data.id, titulo: data.titulo, estado: data.estado, created_at: data.created_at }))
    if (errMover) { setErr(errMover); cargar(); return }
    setMsg(destino === 'borrador' ? 'Guardada en Borradores. Cuando esté lista, pulsa «Enviar» en la lista para pasársela a la modelo.' : 'Guardada.')
    cargar()
  }
  // Enviar a la modelo: en cuanto se marca como enviada, ella la ve en su pantalla.
  // Desde Borradores se envía directamente: pasa a «En proceso» ya enviada (no hace falta pasarla antes).
  async function enviarPlan(p) {
    const eraBorrador = p.estado === 'borrador'
    if (eraBorrador) {
      const falt = faltantesPlan(p.dias)
      if (falt.length && !confirm(avisoIncompleta(falt).replace('¿Seguro que quieres guardarla así?', '¿Seguro que quieres enviarla así a la modelo?'))) return
    }
    const cambios = { enviado_at: new Date().toISOString(), enviado_por: profile?.id || null, ...(eraBorrador ? { estado: 'guardada' } : {}) }
    const { error } = await supabase.from('ig_plans').update(cambios).eq('id', p.id)
    if (error) { alert('No se pudo enviar la planificación.'); return }
    if (ed?.id === p.id && eraBorrador) setEd((e) => ({ ...e, estado: 'guardada' }))
    setToast(eraBorrador ? '✓ Enviada a la modelo · ya está en «En proceso»' : '✓ Enviada a la modelo'); setTimeout(() => setToast(''), 3500)
    cargar(true)
  }
  // Quitar el envío: la modelo deja de verla hasta que se vuelva a enviar. Sigue en «En proceso» (no vuelve a borrador).
  async function marcarEnviada(p, marcar) {
    if (marcar) return enviarPlan(p)
    if (!confirm('¿Quitar como enviado?\n\nLa modelo dejará de ver esta planificación hasta que la vuelvas a enviar. Seguirá en «En proceso».')) return
    const { error } = await supabase.from('ig_plans').update({ enviado_at: null, enviado_por: null }).eq('id', p.id)
    if (error) { alert('No se pudo quitar el envío.'); return }
    setToast('Envío quitado · la modelo ya no la ve. Sigue en «En proceso»'); setTimeout(() => setToast(''), 3500)
    cargar(true)
  }
  // Devolver una planificación «En proceso» a Borradores (cuando hay que cambiar muchas cosas): la modelo deja de verla
  // hasta que se vuelva a enviar desde Borradores. Lo que ya marcó la modelo (hechos / no realizados) no se borra.
  async function pasarABorrador(p) {
    const marcados = (hechosPlan[p.id] || 0) + (noRealPlan[p.id] || 0)
    const aviso = `¿Pasar «${p.titulo}» a Borradores?\n\n` +
      (p.enviado_at ? 'La modelo dejará de verla hasta que la vuelvas a enviar desde Borradores.\n' : '') +
      (marcados ? `Los ${marcados} reels que la modelo ya marcó (hechos / no realizados) se conservan.\n` : '') +
      'Sigue sin borrarse nada del contenido.'
    if (!confirm(aviso)) return
    const { error } = await supabase.from('ig_plans').update({ estado: 'borrador', enviado_at: null, enviado_por: null }).eq('id', p.id)
    if (error) { alert('No se pudo pasar a Borradores.'); return }
    if (ed?.id === p.id) setEd((e) => ({ ...e, estado: 'borrador' }))
    setToast('Pasada a Borradores · la modelo ya no la ve. Edítala y vuelve a enviarla cuando esté lista'); setTimeout(() => setToast(''), 4500)
    cargar(true)
  }
  // Planificación terminada: se borran sus videos del CRM para que no se acumulen (los enlaces y textos se conservan)
  // Cuando el equipo marca el último reel pendiente (hecho o «No realizado»), la planificación queda resuelta:
  // se ofrece darla por hecha, que es lo que borra sus videos del CRM (y deja de funcionar su link)
  const comprobandoRef = useRef(false)
  async function alCambiarMarcas(planId) {
    if (comprobandoRef.current) return
    comprobandoRef.current = true
    try { await comprobarResuelta(planId) } finally { comprobandoRef.current = false }
  }
  async function comprobarResuelta(planId) {
    await cargarHechos()
    const p = planes.find((x) => String(x.id) === String(planId))
    if (!p || p.hecha_at) return
    const total = (p.dias || []).reduce((a, d) => a + (d.reels?.length || 0), 0)
    if (!total || !videosDe(p.dias).length) return
    const [h, n] = await Promise.all([supabase.from('plan_reels_hechos').select('dia, reel').eq('plan_id', p.id), supabase.from('plan_reels_no_realizados').select('dia, reel').eq('plan_id', p.id)])
    const resueltos = new Set([...(h.data || []), ...(n.data || [])].map((x) => x.dia + ':' + x.reel))
    if (resueltos.size >= total) await marcarHecha(p)
  }
  async function marcarHecha(p) {
    const vs = videosDe(p.dias)
    const aviso = vs.length
      ? `Al marcar «${p.titulo}» como hecha se BORRARÁN del CRM ${vs.length === 1 ? 'el video' : `los ${vs.length} videos`} de esta planificación y no se podrán recuperar.\n\nLos enlaces y textos se conservan. ¿Continuar?`
      : `Esta planificación no tiene videos guardados. ¿Marcarla como hecha?`
    if (!confirm(aviso)) return
    const { error } = await supabase.from('ig_plans').update({ dias: quitarVideos(p.dias), hecha_at: new Date().toISOString(), hecha_por: profile?.id || null, hecha_auto: false }).eq('id', p.id)
    if (error) { alert(/column|hecha/.test(error.message) ? 'Falta ejecutar la migración 93 en Supabase.' : 'No se pudo marcar como hecha.'); return }
    const r = await borrarVideos(vs.map((v) => v.path))
    if (!r.ok) alert('Se marcó como hecha, pero no se pudieron borrar algunos videos del almacén: ' + r.error)
    if (ed?.id === p.id) { const sin = quitarVideos(ed.dias); baseRef.current = instantanea({ ...ed, dias: sin }); setEd((e) => ({ ...e, dias: sin })) }
    setToast(vs.length ? `✓ Marcada como hecha · ${vs.length} video${vs.length === 1 ? '' : 's'} borrado${vs.length === 1 ? '' : 's'}` : '✓ Marcada como hecha'); setTimeout(() => setToast(''), 3500)
    cargar(true)
  }
  // ---- Limpieza: borrar las planificaciones de un periodo elegido (para liberar espacio) ----
  const [limp, setLimp] = useState(null) // null = cerrado · { desde, hasta, cargando, lista, sel:{borrador,hecha,otras}, borrando, resultado }
  const isoLocal = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  const haceMeses = (n) => { const d = new Date(); d.setMonth(d.getMonth() - n); return isoLocal(d) }
  const fmtDia = (iso) => (iso ? iso.split('-').reverse().join('/') : '')
  const textoRango = (l) => (l.desde && l.hasta ? `entre el ${fmtDia(l.desde)} y el ${fmtDia(l.hasta)}` : l.hasta ? `hasta el ${fmtDia(l.hasta)}` : l.desde ? `desde el ${fmtDia(l.desde)}` : 'en cualquier fecha')
  const grupoLimpieza = (p) => (p.estado === 'borrador' ? 'borrador' : p.hecha_at ? 'hecha' : 'otras')
  const mbDe = (bytes) => (bytes >= 1048576 ? (bytes / 1048576).toFixed(bytes >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB')
  async function buscarLimpieza(desde, hasta) {
    setLimp((l) => ({ ...(l || {}), desde, hasta, cargando: true, lista: [], sel: { borrador: true, hecha: true, otras: true }, borrando: false, resultado: '' }))
    if (!desde && !hasta) { setLimp((l) => ({ ...l, cargando: false })); return }
    let q = supabase.from('ig_plans').select('id, titulo, account_id, estado, created_at, hecha_at, dias').order('created_at', { ascending: true }).limit(1000)
    if (desde) q = q.gte('created_at', new Date(desde + 'T00:00:00').toISOString())
    if (hasta) q = q.lte('created_at', new Date(hasta + 'T23:59:59.999').toISOString())
    const { data, error } = await q
    setLimp((l) => (l && l.desde === desde && l.hasta === hasta ? (error ? { ...l, cargando: false, resultado: 'No se pudieron buscar las planificaciones.' } : { ...l, cargando: false, lista: data || [] }) : l))
  }
  const abrirLimpieza = () => buscarLimpieza('', haceMeses(2))
  async function borrarAntiguas() {
    const aBorrar = limp.lista.filter((p) => limp.sel[grupoLimpieza(p)])
    if (!aBorrar.length) return
    if (!confirm(`Se van a BORRAR ${aBorrar.length} planificaciones (y sus vídeos e imágenes) creadas ${textoRango(limp)}.\n\nNo se puede deshacer. ¿Continuar?`)) return
    setLimp((l) => ({ ...l, borrando: true, resultado: '' }))
    let borradas = 0, archivos = 0, bytes = 0, fallos = 0
    for (let i = 0; i < aBorrar.length; i += 50) {
      const trozo = aBorrar.slice(i, i + 50)
      const ids = trozo.map((p) => p.id)
      const { error } = await supabase.from('ig_plans').delete().in('id', ids)
      if (error) { fallos += trozo.length; continue }
      borradas += trozo.length
      // restos de las marcas de la modelo y de los «no realizados» (si la base de datos no los borra sola)
      for (const t of ['plan_reels_hechos', 'plan_reels_editados', 'plan_reels_no_realizados']) { try { await supabase.from(t).delete().in('plan_id', ids) } catch { /* sin permiso o sin tabla: no importa */ } }
      const ficheros = trozo.flatMap((p) => videosDe(p.dias))
      const r = await borrarVideos(ficheros.map((f) => f.path))
      if (r.ok) { archivos += ficheros.length; bytes += ficheros.reduce((a, f) => a + (Number(f.size) || 0), 0) }
    }
    const texto = `✓ ${borradas} ${borradas === 1 ? 'planificación borrada' : 'planificaciones borradas'} · ${archivos} ${archivos === 1 ? 'archivo eliminado' : 'archivos eliminados'}${bytes ? ` (≈ ${mbDe(bytes)} liberados)` : ''}${fallos ? ` · ${fallos} no se pudieron borrar` : ''}`
    setLimp((l) => ({ ...l, cargando: false, lista: [], borrando: false, resultado: texto }))
    cargar(true)
  }
  async function quitarHecha(p) {
    const { error } = await supabase.from('ig_plans').update({ hecha_at: null, hecha_por: null, hecha_auto: false }).eq('id', p.id)
    if (error) { alert('No se pudo quitar la marca.'); return }
    cargar(true)
  }
  async function borrar(p) {
    if (!confirm(`¿Borrar la planificación «${p.titulo}» de @${sinArroba(usuarioDe(p.account_id))}? No se puede deshacer.`)) return
    const { error } = await supabase.from('ig_plans').delete().eq('id', p.id)
    if (error) { alert('No se pudo borrar.'); return }
    borrarVideos(videosDe(p.dias).map((v) => v.path))
    if (ed?.id === p.id) setEd(null)
    cargar()
  }

  return (
    <div>
      {envio && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }} data-ventana-envio role="dialog" aria-modal="true" onClick={() => setEnvio(null)}>
          <div className="w-full max-w-lg rounded-xl p-5 space-y-4 overflow-y-auto" style={{ background: 'var(--panel)', border: '1px solid var(--border)', maxHeight: '90vh' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <p className="font-semibold text-lg">📤 Enviar planificación de @{sinArroba(usuarioDe(envio.account_id))}</p>
              <button type="button" onClick={() => setEnvio(null)} aria-label="Cerrar" className="text-sm" style={{ color: 'var(--text-muted)' }}>✕</button>
            </div>
            <div className="rounded-lg p-3" style={{ background: 'var(--accent-soft)', border: '1px solid var(--accent)' }}>
              <p className="text-sm font-medium mb-2">1. Copia el texto y mándalo por Telegram a la modelo</p>
              <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Ya lleva los links de los reels y los de los videos, ejemplos e imágenes para que los abra en el navegador.</p>
              <CopyButton text={textoPlan(envio, usuarioDe(envio.account_id) || 'cuenta')} label="📋 Copiar texto de la planificación" variant="primary" />
            </div>
            <div className="rounded-lg p-3 text-sm space-y-1.5" style={{ border: '1px solid var(--border)' }} data-recordatorio-envio>
              <p className="font-medium">🔔 Recuerda cómo funciona ahora</p>
              <p>• La planificación se le pasa a la modelo por <strong>Telegram</strong> (el texto de arriba). Ella ya no marca nada en el CRM.</p>
              <p>• Los <strong>managers o encargados</strong> hacen el seguimiento de los reels que sube cada modelo y los marcan en el CRM como <strong>«Hecho»</strong> o <strong>«No realizado»</strong> (con su motivo), reel a reel.</p>
              <p>• Los asistentes solo consultan la planificación: ya no marcan reels como subidos.</p>
              <p>• Al resolver todos los reels, la planificación se da por hecha y sus videos se <strong>borran</strong> (los links dejan de funcionar).</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setEnvio(null)} data-envio-cancelar>Cancelar</Button>
              <Button onClick={() => { const p = envio; setEnvio(null); enviarPlan(p) }} data-envio-confirmar>Enviar planificación</Button>
            </div>
          </div>
        </div>
      )}
      {toast && (
        <div role="status" className="fixed bottom-6 right-6 z-[70] px-4 py-3 rounded-lg text-sm font-medium shadow-lg" style={{ background: 'var(--panel)', border: '1px solid var(--success)', color: 'var(--success)', boxShadow: '0 10px 30px rgba(0,0,0,.45)' }}>
          {toast}
        </div>
      )}
      <PageHeader
        title="Planificaciones de reels"
        subtitle={esAsistente ? 'Planificaciones ya enviadas a las modelos: mira qué reels hay que editar y cómo.' : 'Confecciona la planificación semanal de cada cuenta con la plantilla y copia el texto listo para enviárselo a la chica.'}
        action={esAsistente ? null : <span className="flex flex-wrap items-center gap-2">{esAdmin && <Button variant="ghost" onClick={() => setPanelColores((v) => !v)} data-colores-boton title="Elige un color para cada modelo y distingue sus planificaciones">🎨 Colores</Button>}{puedeBorrar && <Button variant="ghost" onClick={abrirLimpieza} data-limpiar-antiguas title="Borrar las planificaciones de hace más de 2 meses para liberar espacio">🧹 Limpiar antiguas</Button>}<Button variant="ghost" onClick={() => setPanelPet((v) => !v)} data-peticiones-boton title="Lo que se necesita planificar: cuentas, cuántos reels de cada tipo, público y nota" style={peticiones.some((x) => !x.plan_id) ? { background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent)' } : undefined}>📋 Peticiones{peticiones.some((x) => !x.plan_id) ? ` (${peticiones.filter((x) => !x.plan_id).length})` : ''}</Button><Button onClick={nueva} disabled={!cuentasOp.length}>Nueva planificación</Button></span>}
      />

      {!ed && panelPet && !esAsistente && (
        <PeticionesPlanes nuevas={nuevasIds} cuentas={cuentas} planes={planes} peticiones={peticiones} publico={publico} fotos={fotosIG} onCambioCuentas={() => cargar(true)} tablasOk={tablasPetOk} puedeEditar={puedeGestionarPet}
          nombreDe={nombreDe} sinArroba={sinArroba} onCrearPlan={crearDesdePeticion} onAbrirPlan={(pl) => { setPanelPet(false); abrir(pl) }} onCambio={cargarPeticiones} onCerrar={() => setPanelPet(false)} />
      )}

      {!ed && limp && (
        <Panel className="p-4 mb-4" data-limpieza style={{ borderColor: 'var(--warning, #d97706)' }}>
          <div className="flex items-start justify-between gap-3">
            <p className="font-medium">🧹 Limpiar planificaciones antiguas</p>
            <button type="button" onClick={() => setLimp(null)} aria-label="Cerrar limpieza" className="text-sm" style={{ color: 'var(--text-muted)' }}>✕</button>
          </div>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Elige el periodo (por fecha de creación) de las planificaciones que quieres borrar para liberar espacio.</p>
          <div className="flex flex-wrap items-end gap-3 mt-3">
            <div>
              <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Desde (vacío = desde el principio)</label>
              <Input type="date" value={limp.desde || ''} max={limp.hasta || isoLocal(new Date())} disabled={limp.borrando} data-limpieza-desde onChange={(e) => buscarLimpieza(e.target.value, limp.hasta || '')} />
            </div>
            <div>
              <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Hasta (incluido)</label>
              <Input type="date" value={limp.hasta || ''} min={limp.desde || undefined} max={isoLocal(new Date())} disabled={limp.borrando} data-limpieza-hasta onChange={(e) => buscarLimpieza(limp.desde || '', e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Atajos:</span>
              {[1, 2, 3, 6].map((n) => (
                <button key={n} type="button" disabled={limp.borrando} data-limpieza-atajo={n} onClick={() => buscarLimpieza('', haceMeses(n))} className="text-xs px-2 py-1 rounded-full" style={{ border: '1px solid var(--border)', color: 'var(--text)' }}>Más de {n} {n === 1 ? 'mes' : 'meses'}</button>
              ))}
            </div>
          </div>
          {limp.cargando ? <p className="text-sm mt-3" style={{ color: 'var(--text-muted)' }}>Buscando planificaciones…</p>
            : limp.resultado && !limp.lista.length ? <p className="text-sm mt-3" data-limpieza-resultado style={{ color: limp.resultado.startsWith('✓') ? 'var(--success)' : 'var(--danger)' }}>{limp.resultado}</p>
            : !limp.desde && !limp.hasta ? <p className="text-sm mt-3" style={{ color: 'var(--text-muted)' }}>Elige al menos una fecha.</p>
            : !limp.lista.length ? <p className="text-sm mt-3" data-limpieza-vacia style={{ color: 'var(--text-muted)' }}>No hay planificaciones creadas {textoRango(limp)}. No hay nada que borrar.</p>
            : (() => {
              const grupos = [['borrador', 'Borradores'], ['hecha', 'Marcadas como hechas'], ['otras', 'Otras (en proceso, sin terminar)']]
              const cuenta = (g) => limp.lista.filter((p) => grupoLimpieza(p) === g)
              const elegidas = limp.lista.filter((p) => limp.sel[grupoLimpieza(p)])
              const ficheros = elegidas.flatMap((p) => videosDe(p.dias))
              const bytes = ficheros.reduce((a, f) => a + (Number(f.size) || 0), 0)
              return (
                <div className="mt-3">
                  <p className="text-sm" data-limpieza-hay>Hay <strong>{limp.lista.length}</strong> {limp.lista.length === 1 ? 'planificación creada' : 'planificaciones creadas'} <strong>{textoRango(limp)}</strong>{limp.lista.length >= 1000 ? ' · se muestran las 1000 más antiguas; repite la limpieza para seguir' : ''}. Marca cuáles borrar:</p>
                  <div className="mt-2 space-y-1">
                    {grupos.map(([g, nombre]) => (
                      <label key={g} className="flex items-center gap-2 text-sm cursor-pointer" data-limpieza-grupo={g}>
                        <input type="checkbox" checked={!!limp.sel[g]} disabled={limp.borrando || !cuenta(g).length} onChange={(e) => setLimp((l) => ({ ...l, sel: { ...l.sel, [g]: e.target.checked } }))} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} />
                        {nombre} <strong>({cuenta(g).length})</strong>
                      </label>
                    ))}
                  </div>
                  <p className="text-sm mt-2" data-limpieza-resumen style={{ color: 'var(--text-muted)' }}>Se borrarán <strong>{elegidas.length}</strong> planificaciones{ficheros.length ? <> y <strong>{ficheros.length}</strong> {ficheros.length === 1 ? 'archivo' : 'archivos'} (vídeos e imágenes){bytes ? <> · unos <strong>{mbDe(bytes)}</strong> {'(solo cuenta lo que tiene peso registrado)'}</> : null}</> : ' (no tienen vídeos ni imágenes guardados)'}. <strong style={{ color: 'var(--danger)' }}>No se puede deshacer.</strong></p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button type="button" onClick={borrarAntiguas} disabled={limp.borrando || !elegidas.length} data-borrar-antiguas className="text-sm font-medium px-4 py-2 rounded-md" style={{ background: 'var(--danger)', color: '#fff', opacity: limp.borrando || !elegidas.length ? 0.5 : 1 }}>{limp.borrando ? 'Borrando…' : `Borrar ${elegidas.length} ${elegidas.length === 1 ? 'planificación' : 'planificaciones'}`}</button>
                    <Button variant="ghost" onClick={() => setLimp(null)} disabled={limp.borrando}>Cancelar</Button>
                  </div>
                </div>
              )
            })()}
        </Panel>
      )}

      {ed && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <Button variant="ghost" onClick={volver}>← Volver a las planificaciones</Button>
          <span className="text-xs" style={{ color: auto.estado === 'error' ? 'var(--danger)' : 'var(--text-muted)' }}>
            {auto.estado === 'pendiente' ? 'Cambios sin guardar…' : auto.estado === 'ok' ? `Borrador guardado automáticamente a las ${auto.hora}` : auto.estado === 'error' ? 'No se pudo autoguardar: guarda a mano' : (ed.id && ed.estado !== 'borrador' ? 'Las planificaciones ya guardadas o enviadas no se autoguardan: usa «Guardar»' : 'Se guarda sola como borrador mientras escribes y al salir')}
          </span>
        </div>
      )}
      {panelColores && esAdmin && (
        <Panel className="p-4 mb-4" data-panel-colores>
          <p className="text-sm font-medium mb-1">🎨 Color de cada modelo</p>
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Sus planificaciones se marcan con este color en la lista, en las tarjetas y al editar. Elige uno de la paleta o uno propio; «Automático» vuelve al color asignado por defecto.</p>
          {!coloresOk && <p className="text-xs mb-3" style={{ color: 'var(--danger)' }} data-colores-sin-sql>No se pueden leer/guardar los colores: falta ejecutar el SQL 164 en Supabase. Mientras tanto se usan colores automáticos.</p>}
          <div className="space-y-2">
            {modelosOpc.filter((m) => m.id !== 'sin').map((m) => {
              const actual = colorModelo(m.id); const propio = !!colores[m.id]
              return (
                <div key={m.id} className="flex flex-wrap items-center gap-3" data-color-modelo={m.id}>
                  <span className="text-sm" style={{ width: 150 }}><span aria-hidden="true" style={{ display: 'inline-block', width: 12, height: 12, borderRadius: '50%', background: actual, marginRight: 8, verticalAlign: -1 }} />{etiquetaModelo(m.nombre)}</span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {PALETA_MODELOS.map((c) => (
                      <button key={c} type="button" disabled={!coloresOk} onClick={() => guardarColor(m.id, c)} data-color-opcion={c} aria-label={`Color ${c}`} title={c}
                        style={{ width: 22, height: 22, borderRadius: '50%', background: c, border: actual.toLowerCase() === c ? '2px solid var(--text)' : '2px solid transparent', outline: '1px solid var(--border)', cursor: coloresOk ? 'pointer' : 'not-allowed' }} />
                    ))}
                    <ColorLibre valor={actual} disabled={!coloresOk} onElegir={(c) => guardarColor(m.id, c)} />
                  </span>
                  <button type="button" disabled={!propio || !coloresOk} onClick={() => guardarColor(m.id, null)} data-color-auto={m.id} className="text-xs underline" style={{ opacity: propio ? 1 : 0.5 }}>Automático</button>
                </div>
              )
            })}
            {modelosOpc.filter((m) => m.id !== 'sin').length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No hay modelos activas con cuentas.</p>}
          </div>
        </Panel>
      )}
      {ed && (
        <div className="grid grid-cols-1 xl:grid-cols-[1.3fr_1fr] gap-6 mb-8 items-start">
          <div>
            <Panel className="p-5 mb-4" style={{ borderTop: `4px solid ${colorDeCuenta(ed.account_id)}` }} data-editor-color={colorDeCuenta(ed.account_id)}>
              <AvisoSuspendida id={ed.account_id} />
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <p className="text-sm font-medium">{ed.id ? 'Editar planificación' : 'Nueva planificación'}</p>
                <span className="text-xs flex items-center gap-1" style={{ color: 'var(--text-muted)' }} data-vista-editor>
                  Vista de los reels:
                  {[['compacta', 'Compacta'], ['clasica', 'Clásica']].map(([id, n]) => (
                    <button key={id} type="button" onClick={() => cambiarVistaEd(id)} data-vista-ed={id} aria-pressed={vistaEd === id} className="px-2 py-0.5 rounded-full"
                      style={{ border: `1px solid ${vistaEd === id ? 'var(--accent)' : 'var(--border)'}`, color: vistaEd === id ? 'var(--accent)' : 'var(--text-muted)', background: vistaEd === id ? 'var(--accent-soft)' : 'transparent' }}>{n}</button>
                  ))}
                </span>
              </div>
              {(() => {
                const pet = peticiones.find((x) => x.id === ed.peticion_id) || (ed.id ? peticiones.find((x) => x.plan_id === ed.id) : null)
                if (!pet) return null
                const cmp = compararPedido(pet, ed.dias)
                return (
                  <div className="rounded-md p-3 mb-3" data-ed-peticion style={{ background: 'var(--panel-alt)', border: `1px solid ${cmp.ok ? 'var(--success)' : 'var(--accent)'}` }}>
                    <p className="text-xs font-semibold mb-1.5">📋 Petición: {totalPedido(pet)} reels {pet.pais ? <>· <Banderas valor={pet.pais} nombres /></> : ''}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {cmp.filas.filter((f) => f.pedido > 0 || f.hay > 0).map((f) => (
                        <span key={f.clave} data-ed-pet-combo={f.clave} data-ok={f.ok ? 'si' : 'no'} className="px-2 py-0.5 rounded-full text-xs"
                          style={{ border: `1px solid ${f.ok ? 'var(--success)' : 'var(--warning, #d97706)'}`, color: f.ok ? 'var(--success)' : 'var(--warning, #d97706)' }}>
                          {f.ok ? '✓' : '⚠'} {f.etq}: {f.hay}/{f.pedido}{f.sobra ? ` (+${f.sobra})` : ''}
                        </span>
                      ))}
                    </div>
                    {pet.nota && <p className="text-xs mt-2 whitespace-pre-wrap" data-ed-pet-nota>📝 {pet.nota}</p>}
                  </div>
                )
              })()}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Cuenta de Instagram</label>
                  <Select value={ed.account_id} onChange={(e) => cambiarCuenta(e.target.value)}>
                    <option value="">— Elegir cuenta —</option>
                    {cuentas.filter((c) => esOperativa(c) || c.id === ed.account_id).map((c) => <option key={c.id} value={c.id}>@{sinArroba(c.username)}{c.models?.stage_name ? ` · ${etiquetaModelo(c.models.stage_name)}` : ''}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Responsable</label>
                  <Select value={ed.responsable_id} onChange={(e) => setEd({ ...ed, responsable_id: e.target.value })}>
                    <option value="">— Sin responsable —</option>
                    {!equipo.some((x) => x.id === profile?.id) && profile?.id && <option value={profile.id}>{profile.full_name}</option>}
                    {equipo.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Fecha de la planificación</label>
                  <Input type="date" value={aIso(ed.titulo)} onChange={(e) => setEd({ ...ed, titulo: deIso(e.target.value) || tituloHoy() })} />
                </div>
                <div>
                  <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Público al que va dirigida {ed.pais ? <Banderas valor={ed.pais} /> : '🏳️'} <span style={{ opacity: 0.7 }}>(máx. 2 países)</span></label>
                  <SelectorPaises value={ed.pais || ''} onChange={(v) => setEd({ ...ed, pais: v })} dataAttr="plan" />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Periodo que cubre esta planificación (de qué fecha a qué fecha)</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm">Del</span>
                    <div className="w-44"><Input type="date" value={ed.periodo_desde || ''} onChange={(e) => { const d = e.target.value; setEd({ ...ed, periodo_desde: d, periodo_hasta: d && (!ed.periodo_hasta || ed.periodo_hasta < d) ? sumaDias(d, 6) : (ed.periodo_hasta || '') }) }} /></div>
                    <span className="text-sm">al</span>
                    <div className="w-44"><Input type="date" value={ed.periodo_hasta || ''} min={ed.periodo_desde || undefined} onChange={(e) => setEd({ ...ed, periodo_desde: ed.periodo_desde || '', periodo_hasta: e.target.value })} /></div>
                    {(ed.periodo_desde || ed.periodo_hasta) && <button type="button" className="text-xs underline" onClick={() => setEd({ ...ed, periodo_desde: '', periodo_hasta: '' })}>Quitar</button>}
                  </div>
                </div>
                <div className="sm:col-span-2 text-xs flex flex-wrap items-center gap-x-4 gap-y-1" style={{ color: 'var(--text-muted)' }}>
                  <span>{ed.created_at ? `Creada el ${fmtExacta(ed.created_at)}` : 'Se registra quién la crea y la hora exacta al guardar'}</span>
                  <span className="px-2 py-0.5 rounded-full" style={{ background: 'var(--panel-alt)', color: (ESTADOS[estadoPlan(planes.find((x) => x.id === ed.id) || ed)] || ESTADOS.proceso)[1] }}>{(ESTADOS[estadoPlan(planes.find((x) => x.id === ed.id) || ed)] || ESTADOS.proceso)[0]}</span>
                </div>
              </div>
              <div className="mb-3">
                <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Nota general de esta planificación (interna del equipo: no la ve la modelo ni sale en el texto copiado)</label>
                <textarea
                  value={ed.nota_general || ''} onChange={(e) => setEd({ ...ed, nota_general: e.target.value })} rows={2} data-ed-nota-general
                  placeholder="Ej.: centrarse en reels de gimnasio; evitar el baile de la semana pasada…"
                  className="w-full px-3 py-2 rounded-md text-sm outline-none resize-none"
                  style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }}
                />
                {faltaSql173.current && <p className="text-xs mt-1" style={{ color: 'var(--danger)' }} data-aviso-sql173>⚠ Falta ejecutar el SQL 173 en Supabase: la nota general y el público no se están guardando.</p>}
              </div>
              <div className="mb-3">
                <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Avisos y reglas (salen debajo del resumen; se guardan y se te proponen en tus próximas planificaciones, puedes modificarlos)</label>
                <textarea
                  value={ed.reglas} onChange={(e) => setEd({ ...ed, reglas: e.target.value })} rows={3}
                  placeholder="Escribe aquí tus avisos y reglas (opcional)"
                  className="w-full px-3 py-2 rounded-md text-sm outline-none resize-none"
                  style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }}
                />
              </div>
              <ResumenReelsCaja dias={ed.dias} marca="data-resumen-editor" />
              <label className="flex items-center gap-2 text-sm mb-4">
                <input type="checkbox" checked={ed.mostrar_resumen} onChange={(e) => setEd({ ...ed, mostrar_resumen: e.target.checked })} />
                Incluir el resumen (cuántos reels hay de cada tipo: nuevo / ganador × sugerente / marca personal), calculado solo con lo que has puesto
              </label>
              <div className="p-3 rounded-md flex flex-wrap items-end gap-3" style={{ background: 'var(--panel-alt)' }}>
                <div className="w-24">
                  <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Días</label>
                  <Input type="number" min={1} max={14} value={nDias} onChange={(e) => setNDias(Number(e.target.value) || 1)} />
                </div>
                <div className="w-32">
                  <label className="text-xs block mb-1" style={{ color: 'var(--text-muted)' }}>Reels por día</label>
                  <Input type="number" min={1} max={8} value={nPorDia} onChange={(e) => setNPorDia(Number(e.target.value) || 1)} />
                </div>
                <Button variant="ghost" onClick={crearEstructura}>Crear estructura</Button>
                <p className="text-xs flex-1 min-w-[180px]" style={{ color: 'var(--text-muted)' }}>Después puedes añadir o quitar días y reels sueltos, y cambiar cada reel a nuevo/ganador y sugerente/marca personal.</p>
              </div>
            </Panel>

            {ed.dias.map((d, di) => (
              <Panel key={di} className="p-4 mb-3" data-dia-ed={di} onDragOver={(e) => sobreDia(e, di)} onDrop={(e) => soltarEn(e, di)}
                style={arrastre && sobre?.di === di ? { outline: '2px dashed var(--accent)', outlineOffset: -2 } : undefined}>
                <div className="flex items-center justify-between mb-3">
                  <p className="text-sm font-medium">DÍA {di + 1} <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>· {plural(d.reels.length, 'reel', 'reels')}</span></p>
                  <div className="flex gap-3 text-xs">
                    <button onClick={() => addReel(di)} className="hover:underline" style={{ color: 'var(--accent)' }}>+ Añadir reel</button>
                    <button onClick={() => quitarDia(di)} className="hover:underline" style={{ color: 'var(--danger)' }}>Quitar día</button>
                  </div>
                </div>
                <div className="space-y-3" data-reels-lista>
                  {d.reels.map((r, ri) => {
                    const claveR = `${di}-${ri}`; const compacto = vistaEd === 'compacta'; const abierto = !compacto || reelAbierto === claveR
                    const nAdj = ejemplosDe(r).length + (r.video?.path ? 1 : 0) + (r.imagenes?.length || 0)
                    return (
                    <Fragment key={ri}>
                    {arrastre && sobre?.di === di && sobre.i === ri && <div className="h-1 rounded-full" style={{ background: 'var(--accent)' }} data-reel-destino />}
                    <div className="p-3 rounded-md flex gap-2" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', opacity: arrastre && arrastre.di === di && arrastre.ri === ri ? 0.4 : 1 }} data-reel-ed={claveR} data-reel-gancho={r.gancho || ''}>
                      <span draggable title="Arrastra para mover este reel a otro sitio o a otro día" aria-label="Mover reel" data-reel-asa={claveR}
                        onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', claveR) } catch { /* navegador sin datos */ } const c = e.currentTarget.closest('[data-reel-ed]'); if (c) e.dataTransfer.setDragImage(c, 24, 16); setArrastre({ di, ri }) }}
                        onDragEnd={() => { setArrastre(null); setSobre(null) }}
                        className="shrink-0 self-stretch flex items-center justify-center select-none rounded" style={{ cursor: 'grab', width: 22, color: 'var(--text-muted)', background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 16 }}>⠿</span>
                      <div className="flex-1 min-w-0">
                      {compacto && (
                        <button type="button" onClick={() => setReelAbierto(abierto ? null : claveR)} aria-expanded={abierto} data-reel-cab={claveR} className="w-full flex items-center gap-2 text-left text-sm flex-wrap">
                          <span className="text-xs" style={{ color: 'var(--accent)' }}>{abierto ? '▾' : '▸'}</span>
                          <span className="text-xs shrink-0 w-16" style={{ color: 'var(--text-muted)' }} data-num-reel={`${di + 1}.${ri + 1}`}>Reel {di + 1}.{ri + 1}</span>
                          {[
                            ['fuente', esOriginal(r) ? '💡 Idea original' : '✨ Inspiración', esOriginal(r)],
                            ['origen', nOrigen(r.origen), r.origen === 'ganador'],
                            ['tipo', nTipo(r.tipo), r.tipo === 'marca_personal'],
                          ].map(([k, texto, resaltado]) => (
                            <span key={k} data-reel-etiqueta={k} className="px-3 py-1 rounded-full text-sm font-semibold"
                              style={{ border: `1px solid ${resaltado ? 'var(--accent)' : 'var(--border)'}`, background: resaltado ? 'var(--accent-soft)' : 'var(--panel)', color: resaltado ? 'var(--accent)' : 'var(--text)' }}>{texto}</span>
                          ))}
                          {(r.prueba || r.aire_libre || nAdj > 0) && (
                            <span className="flex items-center gap-2 text-xs shrink-0" style={{ color: 'var(--text-muted)' }} data-reel-iconos>
                              {r.prueba && <span title="Reel de prueba" data-reel-icono="prueba">🧪</span>}
                              {r.aire_libre && <span title="Reel al aire libre" data-reel-icono="aire">🌳</span>}
                              {nAdj > 0 && <span title={`${nAdj} ${nAdj === 1 ? 'archivo adjunto' : 'archivos adjuntos'}`} data-reel-icono="adjuntos">📎 {nAdj}</span>}
                            </span>
                          )}
                        </button>
                      )}
                      {abierto && (<div className={compacto ? 'mt-3' : ''} data-reel-cuerpo={claveR}>
                      {!compacto && <p className="text-xs font-semibold mb-1" style={{ color: 'var(--text-muted)' }} data-num-reel={`${di + 1}.${ri + 1}`}>Reel {di + 1}.{ri + 1}</p>}
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-2">
                        <Select value={esOriginal(r) ? 'original' : 'inspiracion'} onChange={(e) => setReel(di, ri, 'fuente', e.target.value)} aria-label="Inspiración o idea original">
                          {FUENTES.map((o) => <option key={o.id} value={o.id}>{o.n}</option>)}
                        </Select>
                        <Select value={r.origen} onChange={(e) => setReel(di, ri, 'origen', e.target.value)}>
                          {ORIGENES.map((o) => <option key={o.id} value={o.id}>{o.n}</option>)}
                        </Select>
                        <Select value={r.tipo} onChange={(e) => setReel(di, ri, 'tipo', e.target.value)}>
                          {TIPOS.map((t) => <option key={t.id} value={t.id}>{t.n}</option>)}
                        </Select>
                        <Input placeholder="🎯 Temática (opcional)" value={r.tematica || ''} onChange={(e) => setReel(di, ri, 'tematica', e.target.value)} />
                      </div>
                      <label className="flex items-center gap-2 text-sm mb-2 cursor-pointer">
                        <input type="checkbox" checked={!!r.prueba} onChange={(e) => setReel(di, ri, 'prueba', e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} />
                        🧪 Reel de prueba <span className="text-xs" style={{ color: 'var(--text-muted)' }}>(opcional)</span>
                      </label>
                      <label className="flex items-center gap-2 text-sm mb-2 cursor-pointer">
                        <input type="checkbox" checked={!!r.aire_libre} onChange={(e) => setReel(di, ri, 'aire_libre', e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} data-aire-libre />
                        🌳 Reel al aire libre <span className="text-xs" style={{ color: 'var(--text-muted)' }}>(opcional)</span>
                      </label>
                      <div className="space-y-2">
                        {esOriginal(r) ? (
                          <div>
                            <textarea rows={4} placeholder="💡 Idea original: explica en qué consiste el reel, qué tiene que hacer la modelo y cómo" value={r.idea || ''} onChange={(e) => setReel(di, ri, 'idea', e.target.value)} data-idea
                              className="w-full px-3 py-2 rounded-md text-sm outline-none" style={{ background: 'var(--panel-alt)', border: '1px solid var(--gold, var(--accent))', color: 'var(--text)', resize: 'vertical' }} />
                            <EnlacesDetectados texto={r.idea} />
                          </div>
                        ) : (
                          <Input placeholder="🔗 Enlace del reel de referencia" value={r.link} onChange={(e) => setReel(di, ri, 'link', e.target.value)} />
                        )}
                        <div><Input placeholder="🎣 Gancho" value={r.gancho} onChange={(e) => setReel(di, ri, 'gancho', e.target.value)} /><EnlacesDetectados texto={r.gancho} /><EjemploAdjunto {...ejemploProps(di, ri, r, 'ej_gancho', 'gancho')} /></div>
                        <div><Input placeholder="📝 Texto / indicaciones" value={r.texto} onChange={(e) => setReel(di, ri, 'texto', e.target.value)} /><EnlacesDetectados texto={r.texto} /><EjemploAdjunto {...ejemploProps(di, ri, r, 'ej_texto', 'indicaciones')} /></div>
                        <textarea rows={2} placeholder="📹 Edición: indicaciones para editar este reel" value={r.edicion || ''} onChange={(e) => setReel(di, ri, 'edicion', e.target.value)}
                          className="w-full px-3 py-2 rounded-md text-sm outline-none" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)', resize: 'vertical' }} />
                        <EnlacesDetectados texto={r.edicion} />
                        <EjemploAdjunto {...ejemploProps(di, ri, r, 'ej_edicion', 'edición')} />
                      </div>
                      <VideoReel video={r.video} subiendo={subiendoV[`${di}-${ri}`] || false} onSubir={(f) => subirReel(di, ri, f)} onQuitar={() => quitarVideoReel(di, ri)} />
                      <ImagenesReel editable imagenes={r.imagenes || []} subiendo={!!subiendoV[`${di}-${ri}-img`]} onSubir={(fs) => subirImagenesReel(di, ri, fs)} onQuitar={(im) => quitarImagenReel(di, ri, im)} />
                      {d.reels.length > 1 && (
                        <button onClick={() => quitarReel(di, ri)} className="text-xs hover:underline mt-2" style={{ color: 'var(--danger)' }}>Quitar este reel</button>
                      )}
                      </div>)}
                      </div>
                    </div>
                    </Fragment>
                    )
                  })}
                  {arrastre && sobre?.di === di && sobre.i >= d.reels.length && d.reels.length > 0 && <div className="h-1 rounded-full" style={{ background: 'var(--accent)' }} data-reel-destino />}
                  {arrastre && d.reels.length === 0 && <div className="p-3 rounded-md text-xs text-center" style={{ border: '2px dashed var(--accent)', color: 'var(--accent)' }} data-reel-destino>Suelta aquí para poner el reel en este día</div>}
                  {d.reels.length === 0 && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Día sin reels. Añade uno.</p>}
                </div>
              </Panel>
            ))}
            <Button variant="ghost" onClick={addDia}>+ Añadir día</Button>
          </div>

          <div className="xl:sticky xl:top-4">
            <Panel className="p-4">
              <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
                <p className="text-sm font-medium">Texto para copiar</p>
                <CopyButton text={texto} label="Copiar todo" />
              </div>
              <pre className="text-sm whitespace-pre-wrap break-words rounded-md p-3 max-h-[60vh] overflow-y-auto" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', fontFamily: 'inherit' }}>{texto}</pre>
              {ed.dias.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {ed.dias.map((d, i) => <CopyButton key={i} text={textoDia(d, i)} label={`Copiar día ${i + 1}`} />)}
                </div>
              )}
              {err && <p className="text-sm mt-3" style={{ color: 'var(--danger)' }}>{err}</p>}
              {msg && <p className="text-sm mt-3" style={{ color: 'var(--success)' }}>{msg}</p>}
              <div className="flex flex-wrap gap-2 mt-4">
                <Button onClick={() => guardar()} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</Button>
                <Button variant="ghost" onClick={volver}>Cerrar</Button>
              </div>
              <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                Pulsa «Enviar» en la lista (también desde «Borradores») para enviársela a la modelo: le aparece al instante y la planificación queda en «En proceso». Si hay que cambiar algo antes de que la modelo la vea, pulsa «Quitar como enviado» (rojo): ella dejará de verla hasta que la vuelvas a enviar. Todas las planificaciones se guardan en «Borradores» hasta que las envías.
              </p>
            </Panel>
          </div>
        </div>
      )}

      {!esAsistente && reelsPorMes.length > 0 && (
        <Panel className="p-4 mb-4" data-contadores-mes>
          <p className="text-sm font-medium mb-1">Reels por mes</p>
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Cada reel cuenta en el mes en que se creó su planificación, aunque se envíe o se marque como hecho más tarde. Respeta los filtros de cuenta y modelo.</p>
          <div className="flex gap-3 flex-wrap">
            {reelsPorMes.slice(0, 6).map((m) => (
              <div key={m.mes} className="rounded-md p-3 min-w-[190px]" data-mes-reels={m.mes} style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>{nombreMes(m.mes)}</p>
                <div className="flex gap-4">
                  <div><p className="text-2xl font-semibold" data-cont-proceso style={{ color: 'var(--warning, #d97706)' }}>{m.proceso}</p><p className="text-xs" style={{ color: 'var(--text-muted)' }}>en proceso</p></div>
                  <div><p className="text-2xl font-semibold" data-cont-completados style={{ color: 'var(--success, #30a46c)' }}>{m.completados}</p><p className="text-xs" style={{ color: 'var(--text-muted)' }}>completados</p></div>
                </div>
                <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>{m.total} reels · {m.planes} {m.planes === 1 ? 'planificación' : 'planificaciones'}{m.noRealizados ? ` · ${m.noRealizados} no realizados` : ''}</p>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {controlAbierto && !esAsistente && <ControlEnvios nombreDe={nombreDe} usuarioDe={usuarioDe} onCerrar={() => setControlAbierto(false)} />}
      <Panel className="p-5">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <div className="flex gap-2 flex-wrap">
            {[['proceso', `En proceso (${enProceso.length})`], ['planes', `Completas (${completas.length})`], ...(esAsistente ? [] : [['borradores', `Borradores (${borradores.length})`]])].map(([id, label]) => (
              <button
                key={id} onClick={() => { tocoPestana.current = true; setVista(id) }} className="px-3 py-1.5 rounded-full text-sm"
                style={{ background: vista === id ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${vista === id ? 'var(--accent)' : 'var(--border)'}`, color: vista === id ? 'var(--accent)' : 'var(--text)' }}
              >{label}</button>
            ))}
            {!esAsistente && <button type="button" data-control-abrir onClick={() => setControlAbierto((v) => !v)} className="px-3 py-1.5 rounded-full text-sm" style={{ background: controlAbierto ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${controlAbierto ? 'var(--accent)' : 'var(--border)'}`, color: controlAbierto ? 'var(--accent)' : 'var(--text)' }}>📊 Control de envíos</button>}
          </div>
          <div className="min-w-[220px]">
            <Select value={filtro} onChange={(e) => setFiltro(e.target.value)} data-filtro-cuenta>
              <option value="todas">Todas las cuentas</option>
              {cuentasDelModelo.map((c) => <option key={c.id} value={c.id}>@{sinArroba(c.username)}</option>)}
            </Select>
          </div>
        </div>
        {/* Filtro por modelo: tarjetas con su foto. Pulsa una para ver solo sus planificaciones; vuelve a pulsarla (o «Todas») para quitar el filtro */}
        <div className="flex flex-wrap gap-2 mb-4" data-filtro-modelo role="tablist" aria-label="Filtrar por modelo">
          {(() => {
            const total = modelosOpc.reduce((a, m) => a + m.n, 0)
            const tarjeta = (id, nombre, n, avatar) => {
              const sel = filtroModelo === id
              return (
                <button
                  key={id} type="button" role="tab" aria-selected={sel} data-modelo-card={id} data-seleccionada={sel ? 'si' : 'no'}
                  onClick={() => { setFiltroModelo(sel && id !== 'todas' ? 'todas' : id); setFiltro('todas') }}
                  title={sel && id !== 'todas' ? 'Pulsa para quitar el filtro' : `Ver solo ${nombre}`}
                  className="flex items-center gap-2 rounded-xl text-left relative"
                  style={{ padding: '6px 12px 6px 6px', background: sel ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `2px solid ${sel ? 'var(--accent)' : 'var(--border)'}`, ...(id !== 'todas' ? { borderLeft: `7px solid ${colorModelo(id)}` } : {}), color: sel ? 'var(--accent)' : 'var(--text)', opacity: n === 0 && !sel ? 0.6 : 1, cursor: 'pointer' }}
                >
                  {avatar}
                  {(id === 'todas' ? atrasadas.length : (atrasoPorModelo[id] || []).length) > 0 && (
                    <span data-atraso-badge={id} title={`${id === 'todas' ? atrasadas.length : atrasoPorModelo[id].length} cuenta(s) que necesitan planificación (sin recibir ninguna o más de 2 semanas sin recibirla)`}
                      style={{ position: 'absolute', top: -7, right: -7, background: '#dc2626', color: '#fff', borderRadius: 999, minWidth: 22, height: 22, padding: '0 6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, boxShadow: '0 0 0 2px var(--bg, #0b0b0b)' }}>⚠ {id === 'todas' ? atrasadas.length : atrasoPorModelo[id].length}</span>
                  )}
                  <span className="leading-tight">
                    <span className="block text-sm font-medium">{etiquetaModelo(nombre)}</span>
                    <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{n} {n === 1 ? 'planificación' : 'planificaciones'}</span>
                  </span>
                </button>
              )
            }
            return (
              <>
                {tarjeta('todas', 'Todas', total, <span aria-hidden="true" style={{ width: 44, height: 44, minWidth: 44, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--accent-soft)', color: 'var(--accent)', fontSize: 18 }}>👥</span>)}
                {modelosOpc.map((m) => tarjeta(m.id, m.nombre, m.n, m.id === 'sin'
                  ? <span aria-hidden="true" style={{ width: 44, height: 44, minWidth: 44, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--panel)', border: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: 18 }}>?</span>
                  : <ModelAvatar name={m.nombre} size={44} />))}
              </>
            )
          })()}
        </div>
        {(() => {
          if (filtroModelo === 'todas') return null   // el mensaje sale al pulsar el botón de una modelo; «Todas» solo lleva la insignia con el total
          const lista = atrasoPorModelo[filtroModelo] || []
          if (!lista.length || avisoCerrado[filtroModelo]) return null
          const nombreModelo = etiquetaModelo(modelosOpc.find((m) => m.id === filtroModelo)?.nombre || '')
          const fmtDia = (t) => new Date(t).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })
          const hace = (d) => (d === 1 ? 'hace 1 día' : d < 60 ? `hace ${d} días` : `hace ${Math.floor(d / 30)} meses`)
          return (
            <div className="rounded-xl p-3 mb-4" style={{ background: 'rgba(220,38,38,0.10)', border: '1px solid #dc2626' }} data-atraso-panel role="alert">
              <div className="flex items-start justify-between gap-3 mb-2">
                <p className="text-sm font-semibold" style={{ color: '#f87171' }}>⚠ {lista.length} {lista.length === 1 ? 'cuenta necesita' : 'cuentas necesitan'} planificación · {nombreModelo}</p>
                <button type="button" onClick={() => setAvisoCerrado((v) => ({ ...v, [filtroModelo]: true }))} aria-label="Cerrar aviso" data-atraso-cerrar className="text-sm px-1" style={{ color: 'var(--text-muted)' }}>✕</button>
              </div>
              {errVigencia && <p className="text-xs mb-2" style={{ color: '#f87171' }} data-vigencia-error>{errVigencia}</p>}
              <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
                {lista.map((x) => (
                  <div key={x.c.id} className="flex items-center gap-3 rounded-lg p-2" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }} data-atraso-fila={x.c.username}>
                    <span className="shrink-0" data-atraso-foto><ConNew show={nuevasIds.has(x.c.id)}><FotoIG url={x.c.foto_url} url2={fotosIG[x.c.id]} nombre={x.c.username || '?'} size={40} /></ConNew></span>
                    <span className="min-w-0 text-sm leading-tight">
                      <span className="block font-medium truncate">@{sinArroba(x.c.username)}</span>
                      <span className="block text-xs" style={{ color: 'var(--text-muted)' }} data-atraso-resp>👤 Responsable: {x.c.assigned_to ? <Nombre id={x.c.assigned_to}>{nombreDe(x.c.assigned_to)}</Nombre> : 'sin asignar'}</span>
                      <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }} data-atraso-publico>🎯 Público: {publico[x.c.id] ? <Banderas valor={publico[x.c.id]} /> : (publicoTexto(x.c.id) || 'sin indicar')}</span>
                      <span className="block text-xs" style={{ color: '#f87171' }} data-atraso-desde>{x.nunca ? (x.dias == null ? 'Nunca ha recibido planificación' : x.dias <= DIAS_SIN_ENVIAR ? `🆕 Cuenta nueva: aún no ha recibido ninguna planificación (creada ${hace(x.dias)})` : `Nunca ha recibido planificación · cuenta creada el ${fmtDia(x.desde)} (${hace(x.dias)})`) : x.confirmada ? `⏰ Sin planificación: confirmaste el ${fmtDia(x.confirmadaEl)} que la anterior (enviada el ${fmtDia(x.ultimaEnvio)}) seguía vigente y ya han pasado otras 2 semanas (${hace(x.dias)})` : `Sin planificación desde el ${fmtDia(x.desde)} (${hace(x.dias)})`}</span>
                      {!x.nunca && x.planId && (
                        <button type="button" disabled={confirmando === x.c.id} onClick={() => confirmarVigencia(x)} data-confirmar-vigente={x.c.username} title={x.confirmada ? 'Confirma otra vez que la planificación anterior sigue valiendo: se vuelve a avisar dentro de 2 semanas' : 'Confirma que la planificación anterior de esta cuenta sigue valiendo: se vuelve a avisar dentro de 2 semanas'} className="mt-1.5 px-2.5 py-1 rounded-md text-xs font-semibold" style={{ background: 'var(--accent)', color: '#fff', opacity: confirmando === x.c.id ? 0.6 : 1 }}>
                          {confirmando === x.c.id ? 'Guardando…' : x.confirmada ? '🔁 Confirmar de nuevo que sigue vigente' : '✅ Sigue vigente la anterior'}
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )
        })()}
        {(() => {
          if (filtroModelo === 'todas' || esAsistente) return null
          const fichas = infoCuentas.filter((x) => x.mid === filtroModelo && !x.nunca && x.dias <= DIAS_SIN_ENVIAR).sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1) || String(a.c.username).localeCompare(String(b.c.username)))
          if (!fichas.length) return null
          const nombreModelo = etiquetaModelo(modelosOpc.find((m) => m.id === filtroModelo)?.nombre || '')
          const fmtDia = (t) => new Date(t).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })
          const hace = (d) => (d === 0 ? 'hoy' : d === 1 ? 'hace 1 día' : d < 60 ? `hace ${d} días` : `hace ${Math.floor(d / 30)} meses`)
          const color = () => '#34d399'   // aquí solo hay cuentas al día
          return (
            <div className="rounded-xl p-3 mb-4" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }} data-cuentas-modelo={filtroModelo}>
              <p className="text-sm font-semibold mb-2">✅ Cuentas de {nombreModelo} al día <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>· {fichas.length} · última planificación enviada a cada una</span></p>
              <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
                {fichas.map((x) => (
                  <div key={x.c.id} className="flex items-center gap-3 rounded-lg p-2" style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderLeft: `5px solid ${color(x)}` }} data-cuenta-ficha={x.c.username}>
                    <span className="shrink-0"><FotoIG url={x.c.foto_url} url2={fotosIG[x.c.id]} nombre={x.c.username || '?'} size={44} /></span>
                    <span className="min-w-0 text-sm leading-tight">
                      <span className="block font-medium truncate">@{sinArroba(x.c.username)}</span>
                      <span className="block text-xs" style={{ color: 'var(--text-muted)' }} data-ficha-resp>👤 Responsable: {x.c.assigned_to ? <Nombre id={x.c.assigned_to}>{nombreDe(x.c.assigned_to)}</Nombre> : 'sin asignar'}</span>
                      <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }} data-ficha-publico>🎯 Público: {publico[x.c.id] ? <Banderas valor={publico[x.c.id]} /> : (publicoTexto(x.c.id) || 'sin indicar')}</span>
                      <span className="block text-xs" style={{ color: color(x) }} data-ficha-envio>{x.confirmada ? `✔ Sigue vigente (confirmado el ${fmtDia(x.confirmadaEl)}, ${hace(x.dias)}) · última enviada el ${fmtDia(x.ultimaEnvio)}` : `📤 Última enviada el ${fmtDia(x.ultimaEnvio)} (${hace(x.dias)})`}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )
        })()}
        {loading ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p>
        ) : listaVista.length === 0 ? (
          <p className="text-sm text-center py-6" style={{ color: 'var(--text-muted)' }}>
            {vista === 'planes' ? 'Todavía no hay planificaciones completas. Una planificación pasa a Completas cuando todos sus reels están marcados como hechos (lo marca el equipo a mano).' : vista === 'proceso' ? (esAsistente ? 'Todavía no hay planificaciones enviadas en proceso. Cuando el equipo envíe una a la modelo, aparecerá aquí.' : 'No hay planificaciones en proceso. Envía un borrador y pasará aquí.') : 'No hay borradores. Pulsa «Nueva planificación»: se guarda aquí hasta que la envíes.'}
          </p>
        ) : (
          <ScrollSuperior altoMax="calc(100vh - 260px)">
            {/* La fila de la planificación abierta se queda fija bajo la cabecera mientras bajas por su contenido */}
            <style>{`tr.fila-plan[aria-expanded="true"] > td { position: sticky; top: ${Math.max(0, theadH - 1)}px; z-index: 2; background: var(--panel-alt); box-shadow: 0 1px 0 var(--border); }`}</style>
            <table className="w-full text-sm">
              <thead ref={theadRef} style={{ position: 'sticky', top: 0, zIndex: 3, background: 'var(--panel)' }}>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  {(vista === 'borradores' ? ['Cuenta', 'Fecha de creación', 'Última edición', 'Periodo', 'Responsable', 'Estado', 'Contenido', ''] : ['Cuenta', 'Fecha de envío', 'Fecha de creación', 'Última edición', 'Periodo', 'Responsable', 'Estado', 'Contenido', '']).map((c) => <th key={c} className="text-left px-3 py-2 font-medium whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{c}</th>)}
                </tr>
              </thead>
                {listaVista.map((p, idx, arr) => {
                  const est = ESTADOS[estadoPlan(p)] || ESTADOS.proceso
                  const claveGrupo = (x) => (vista === 'borradores' ? semanaDe(x.created_at).clave : x.enviado_at ? semanaDe(x.enviado_at).clave : 'sin-enviar')
                  const sem = vista === 'borradores' ? semanaDe(p.created_at) : p.enviado_at ? semanaDe(p.enviado_at) : { clave: 'sin-enviar', texto: '' }
                  const nuevaSemana = idx === 0 || claveGrupo(arr[idx - 1]) !== claveGrupo(p)
                  const nCols = vista === 'borradores' ? 8 : 9
                  return (
                    <tbody key={p.id}>
                    {nuevaSemana && (
                      <tr>
                        <td colSpan={nCols} className="px-3 pt-5 pb-1.5" style={{ borderTop: idx === 0 ? 'none' : '2px solid var(--accent)' }}>
                          <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--accent)' }} data-semana-grupo={sem.clave}>
                            {sem.clave === 'sin-enviar' ? 'Sin enviar (todavía no la ve la modelo)' : vista === 'borradores' ? `Semana de creación del ${sem.texto}` : `Enviadas la semana del ${sem.texto}`}
                          </span>
                        </td>
                      </tr>
                    )}
                    <tr className="fila-plan cursor-pointer" data-plan-fila={p.id} title={abiertos.has(p.id) ? 'Clic para ocultar' : 'Clic para ver la planificación'} aria-expanded={abiertos.has(p.id)}
                      style={{ borderBottom: abiertos.has(p.id) ? 'none' : '1px solid var(--border)', background: abiertos.has(p.id) ? 'var(--panel-alt)' : undefined }}
                      onClick={() => { if (window.getSelection && String(window.getSelection()).length) return; alternar(p.id) }}
                      onMouseEnter={(e) => { if (!abiertos.has(p.id)) e.currentTarget.style.background = 'var(--panel-alt)' }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = abiertos.has(p.id) ? 'var(--panel-alt)' : '' }}>
                      <td className="px-3 py-2 whitespace-nowrap" data-color-fila={colorDeCuenta(p.account_id)} style={{ borderLeft: `6px solid ${colorDeCuenta(p.account_id)}` }}><span className="text-xs mr-2" style={{ color: 'var(--accent)' }}>{abiertos.has(p.id) ? '▲' : '▼'}</span><strong>@{sinArroba(usuarioDe(p.account_id))}</strong>{!esAsistente && (paisDe(p) ? <span className="ml-1.5" title={`Público: ${nombrePais(paisDe(p))}`} data-plan-bandera><Banderas valor={paisDe(p)} sinSalto /></span> : <span className="ml-1.5" title={publicoTexto(p.account_id) ? `Público «${publicoTexto(p.account_id)}»: no se reconoce como país, edítalo en la ficha de la cuenta` : 'Esta cuenta no tiene público asignado'} data-plan-sin-bandera>🏳️</span>)}{!esAsistente && <button type="button" data-copiar-texto title="Copiar el texto de la planificación para mandarlo a la modelo" className="ml-3 px-3 py-1.5 rounded-md text-sm font-semibold align-middle" style={{ background: 'var(--accent)', color: '#fff' }} onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(textoPlan(p, usuarioDe(p.account_id))).catch(() => {}); setCopiadoId(p.id); setTimeout(() => setCopiadoId((c) => (c === p.id ? null : c)), 1300) }}>{copiadoId === p.id ? '✓ Copiado' : '📋 Copiar texto'}</button>}{estaDeBaja(p.account_id) && <span className="ml-1.5 text-[11px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(220,38,38,0.18)', color: '#f87171', border: '1px solid #dc2626' }} title={bajas[p.account_id]?.motivo ? `Dada de baja: ${bajas[p.account_id].motivo}` : 'Esta cuenta fue dada de baja'} data-badge-baja>🗑 De baja{bajas[p.account_id]?.fecha_eliminacion ? ` · ${fmtBaja(bajas[p.account_id].fecha_eliminacion)}` : ''}</span>}{!estaDeBaja(p.account_id) && estadoSusp(p.account_id) && <span className="ml-1.5 text-[11px] font-semibold px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(220,38,38,0.18)', color: '#f87171', border: '1px solid #dc2626' }} title="Esta cuenta fue suspendida" data-badge-suspendida>⛔ Suspendida</span>}{cuenta(p.account_id)?.models?.stage_name && <span className="block text-xs" style={{ color: 'var(--text-muted)', paddingLeft: 18 }} data-modelo-plan><span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: colorDeCuenta(p.account_id), marginRight: 6 }} />{etiquetaModelo(cuenta(p.account_id).models.stage_name)}</span>}</td>
                      {vista !== 'borradores' && <td className="px-3 py-2 whitespace-nowrap" data-fecha-envio>{p.enviado_at ? fmtExacta(p.enviado_at) : <span style={{ color: 'var(--text-muted)' }}>Sin enviar</span>}</td>}
                      <td className="px-3 py-2 whitespace-nowrap">{fmtExacta(p.created_at)}</td>
                      <td className="px-3 py-2 whitespace-nowrap" data-ultima-edicion={p.id}>{p.editada_at ? fmtExacta(p.editada_at) : <span style={{ color: 'var(--text-muted)' }} title={'editada_at' in p ? 'Todavía no se ha editado desde que se creó' : 'Falta ejecutar la migración 163 en Supabase'}>{'editada_at' in p ? 'Sin editar' : '—'}</span>}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{textoPeriodo(p) || <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                      <td className="px-3 py-2 whitespace-nowrap"><Nombre id={p.responsable_id || p.created_by}>{nombreDe(p.responsable_id || p.created_by)}</Nombre></td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span style={{ color: est[1] }}>{est[0]}</span>
                        {p.estado !== 'borrador' && p.enviado_at && <span className="text-xs block" style={{ color: 'var(--success)' }}>✓ Enviada · {fmtExacta(p.enviado_at)}</span>}
                        {p.estado !== 'borrador' && p.enviado_at && totalReels(p) > 0 && !esAsistente && (
                          <span className="text-xs block" data-hechos-plan={p.id} style={{ color: (hechosPlan[p.id] || 0) >= totalReels(p) ? 'var(--success)' : 'var(--text-muted)' }}>
                            {(hechosPlan[p.id] || 0) >= totalReels(p) ? '✅' : '☑'} Reels hechos por la modelo: {hechosPlan[p.id] || 0}/{totalReels(p)}
                          </span>
                        )}
                        {p.estado !== 'borrador' && p.enviado_at && (noRealPlan[p.id] || 0) > 0 && !esAsistente && (
                          <span className="text-xs block" data-no-realizados-plan={p.id} style={{ color: 'var(--warning, #d97706)' }}>🚫 No realizados: {noRealPlan[p.id]} · mira el motivo dentro</span>
                        )}
                        {p.hecha_at && <span className="text-xs block" data-plan-hecha style={{ color: 'var(--success)' }}>✓ Hecha{p.hecha_auto ? ' automáticamente' : ''} · {fmtExacta(p.hecha_at)}{p.hecha_auto ? ' · todos los reels hechos y subidos' : ' · videos borrados'}</span>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{plural((p.dias || []).length, 'día', 'días')} · {plural(totalReels(p), 'reel', 'reels')}{videosDe(p.dias).length > 0 && <span> · 🎞 {plural(videosDe(p.dias).length, 'video', 'videos')}</span>}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap cursor-default" onClick={(e) => e.stopPropagation()}>
                        <button className="text-xs underline mr-3" data-copiar-link style={{ color: 'var(--text-muted)' }} onClick={() => { navigator.clipboard.writeText(linkDe(p.id)).catch(() => {}); alert('Link copiado.') }}>🔗 Copiar link</button>
                        {p.estado === 'borrador' && !esAsistente && <button className="text-xs underline mr-3 font-medium" data-enviar-borrador style={{ color: 'var(--success)' }} onClick={() => setEnvio(p)} title="Se la envía a la modelo y pasa a «En proceso» ya enviada">Enviar</button>}
                        {esAsistente ? (
                          <button className="text-xs underline mr-3" onClick={() => alternar(p.id)}>{abiertos.has(p.id) ? 'Ocultar' : 'Ver planificación'}</button>
                        ) : (<>
                        <button className="text-xs underline mr-3" onClick={() => abrir(p)}>Abrir / editar</button>
                        {p.estado !== 'borrador' && (p.enviado_at
                          ? <button className="text-xs underline mr-3 font-medium" data-quitar-enviado style={{ color: 'var(--danger)' }} onClick={() => marcarEnviada(p, false)} title="La modelo dejará de verla hasta que la vuelvas a enviar">Quitar como enviado</button>
                          : <button className="text-xs underline mr-3 font-medium" data-enviar style={{ color: 'var(--success)' }} onClick={() => enviarPlan(p)} title="Se la envía a la modelo: le aparece al instante">Enviar</button>)}
                        {estadoPlan(p) === 'proceso' && <button className="text-xs underline mr-3" data-pasar-borrador onClick={() => pasarABorrador(p)} title="Si hay que cambiar muchas cosas: vuelve a Borradores y la modelo deja de verla hasta que la envíes de nuevo">Pasar a Borradores</button>}
                        {p.estado !== 'borrador' && (p.hecha_at
                          ? <button className="text-xs underline mr-3 font-medium" data-quitar-hecha style={{ color: 'var(--warning, #d97706)' }} onClick={() => quitarHecha(p)}>Quitar marca de hecha</button>
                          : <button className="text-xs underline mr-3" style={{ color: 'var(--success)' }} onClick={() => marcarHecha(p)}>✔ Marcar como hecha (borra los videos)</button>)}
                        <button className="text-xs underline mr-3" onClick={() => duplicarEstructura(p)}>Duplicar estructura</button>
                        {puedeBorrar && <button className="text-xs underline" style={{ color: 'var(--danger)' }} onClick={() => borrar(p)}>Borrar</button>}
                        </>)}
                      </td>
                    </tr>
                    {abiertos.has(p.id) && (
                      <tr style={{ borderBottom: '1px solid var(--border)' }}>
                        <td colSpan={nCols} className="px-3 pb-4 pt-1" style={{ borderLeft: `6px solid ${colorDeCuenta(p.account_id)}` }}>
                          <AvisoSuspendida id={p.account_id} />
                          <PlanContenido plan={p} usuario={usuarioDe(p.account_id)} linkPlan={linkDe(p.id)} paraAsistente={esAsistente} onHechos={(id) => alCambiarMarcas(id)} onNoRealizado={(id) => alCambiarMarcas(id)} />
                        </td>
                      </tr>
                    )}
                    </tbody>
                  )
                })}
            </table>
          </ScrollSuperior>
        )}
      </Panel>
    </div>
  )
}

// Selector de color libre: aplica al cerrar el selector (evento «change» nativo), no en cada movimiento del ratón
function ColorLibre({ valor, onElegir, disabled }) {
  const ref = useRef(null)
  const cb = useRef(onElegir); cb.current = onElegir
  useEffect(() => { const el = ref.current; if (!el) return undefined; const h = () => cb.current?.(el.value); el.addEventListener('change', h); return () => el.removeEventListener('change', h) }, [])
  useEffect(() => { if (ref.current) ref.current.value = valor }, [valor])
  return <input ref={ref} type="color" defaultValue={valor} disabled={disabled} data-color-libre title="Color propio" style={{ width: 28, height: 24, padding: 0, border: '1px solid var(--border)', borderRadius: 6, background: 'transparent', cursor: 'pointer' }} />
}
