import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { PERMISO_PAGOS_CONTROL } from '../lib/navigation'
import { useSearchParams } from 'react-router-dom'
import { useNotifications } from '../context/NotificationsContext'
import { Panel, Button, Input, Select, PageHeader } from '../components/ui'
import CopyButton from '../components/CopyButton'
import { getProfilesByRoles } from '../lib/roles'
import ManagerPayments from '../components/ManagerPayments'
import TareasPagos from '../components/TareasPagos'
import { cargarTareas } from '../lib/payTasks'
import { num, fmtNum } from '../lib/numeros'
import MoneyInput from '../components/MoneyInput'
import BonosCalculados from '../components/BonosCalculados'
import { sumarBonoAPago, restarBonoDePago } from '../lib/bonosCalculo'
import { leerQr, analizarQr, NOMBRE_SLOT } from '../lib/walletQr'
import { descargarLibro, hoyArchivo } from '../lib/exportarPagosExcel'
import { cargarDatosManagers, calcularFilasManagers, unicasTareas, registrarPagoManager, tareasSeparadas, claveFila } from '../lib/managerPagos'
import { Nombre } from '../components/NuevoEquipo'
import ScrollSuperior from '../components/ScrollSuperior'
import BarraHorizontalArriba from '../components/BarraHorizontalArriba'
import InflowwPanel from '../components/InflowwPanel'
import { inflowwVentas, inflowwHoras } from '../lib/infloww'

// ---------- utilidades ----------
const r2 = (n) => Math.round(n * 100) / 100
// colores propios para facturación bruta y neta (que no se confundan con los pagos)
// «Periodo: 26/10/26 → 08/11/26» (vacío si el pago no lo tiene)
const hh = (t) => (t ? String(t).slice(0, 5) : '')
const conHora = (f, h) => (f ? fmtF(f) + (hh(h) ? ' ' + hh(h) : '') : '')
const textoPeriodo = (p) => (p && p.periodo_desde && p.periodo_hasta ? `${conHora(p.periodo_desde, p.periodo_desde_hora)} → ${conHora(p.periodo_hasta, p.periodo_hasta_hora)}` : p && (p.periodo_desde || p.periodo_hasta) ? (p.periodo_desde ? conHora(p.periodo_desde, p.periodo_desde_hora) : conHora(p.periodo_hasta, p.periodo_hasta_hora)) : '')
// Un extra (tarea, bono…) con fecha d entra en el primer pago de esa persona que sea del mismo día o posterior, si está a no más de 14 días (un ciclo)
const CICLO_DIAS = 14
function esDeEstePago(p, d, pagos) {
  if (!d || !p.account_id || d > p.fecha || difDias(p.fecha, d) > CICLO_DIAS) return false
  // Si hay varios pagos de la misma persona el mismo día (pagos fraccionados), los extras van al primero que se creó
  const antes = (q) => q.fecha < p.fecha || (q.fecha === p.fecha && (String(q.created_at || '') < String(p.created_at || '') || (String(q.created_at || '') === String(p.created_at || '') && String(q.id) < String(p.id))))
  return !pagos.some((q) => q.account_id === p.account_id && q.id !== p.id && q.fecha >= d && antes(q))
}
const COLOR_BRUTA = '#38bdf8'
const COLOR_NETA = '#a78bfa'
const money = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(num(n)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtF = (iso) => { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y.slice(2)}` }
const hoyISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
const OF_NETO = 0.8 // OnlyFans se queda el 20 %: neta = bruta × 80 %

// Misma fórmula que el Excel: (neta × %) + bonos + adelanto + penalización + deuda
export function calcPago(p) {
  return r2(num(p.fact_neta) * num(p.pct) + num(p.bonos) + num(p.adelanto) + num(p.penalizacion) + num(p.deuda))
}

// Por defecto el periodo va de las 00:00 del primer día a las 23:59 del último
const periodoPorDefecto = (fecha) => (fecha ? { periodo_desde: sumarDias(fecha, -14), periodo_hasta: sumarDias(fecha, -1), periodo_desde_hora: '00:00', periodo_hasta_hora: '23:59' } : { periodo_desde: '', periodo_hasta: '', periodo_desde_hora: '', periodo_hasta_hora: '' })
const VACIO = { account_id: '', fecha: hoyISO(), bruta: '', neta: '', pct: '', bonos: '', adelanto: '', penalizacion: '', deuda: '', notas: '', periodo_desde: '', periodo_hasta: '', periodo_desde_hora: '', periodo_hasta_hora: '', estado: 'Pendiente', cuotasN: 2, cuotasFilas: [], adelantoOriginal: 0, selC: [] }

// ---------- calendario de cobros ----------
// Pago de nómina: un lunes sí y otro no (cada 14 días a partir del último lunes de pago registrado).
// Bonos: los días 1 y 16 de cada mes.
const aDate = (isoStr) => { const [y, m, d] = isoStr.split('-').map(Number); return new Date(y, m - 1, d) }
const aISO = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
const sumarDias = (isoStr, n) => { const d = aDate(isoStr); d.setDate(d.getDate() + n); return aISO(d) }
const difDias = (a, b) => Math.round((aDate(a) - aDate(b)) / 86400000)
const DIAS_BONO = [1, 16]
const esDiaBono = (isoStr) => DIAS_BONO.includes(Number(isoStr.slice(8, 10)))
// Fecha ancla: el último lunes con un pago de facturación real (si no hay, cualquier lunes con pago)
function anclaPagos(pagos) {
  const lunes = pagos.filter((p) => aDate(p.fecha).getDay() === 1)
  const reales = lunes.filter((p) => num(p.fact_neta) > 0).map((p) => p.fecha).sort()
  const todos = lunes.map((p) => p.fecha).sort()
  return reales.pop() || todos.pop() || null
}
const esDiaPago = (isoStr, ancla) => !!ancla && difDias(isoStr, ancla) % 14 === 0
// Los n siguientes días de pago de nómina (lunes alternos) POSTERIORES a una fecha; los días de bonos no cuentan.
function siguientesDiasPago(fecha, ancla, n) {
  const out = []
  let d = sumarDias(fecha, 1)
  for (let i = 0; i < 500 && out.length < n; i++) {
    if (ancla ? esDiaPago(d, ancla) : (aDate(d).getDay() === 1 && (out.length === 0 || difDias(d, out[out.length - 1]) >= 14))) out.push(d)
    d = sumarDias(d, 1)
  }
  return out
}
function proximoBono(desde) {
  let d = desde
  for (let i = 0; i < 40; i++) { if (esDiaBono(d)) return d; d = sumarDias(d, 1) }
  return desde
}
const NOMBRE_MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const DIAS_SEM = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

const normNombre = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\(extrabajador\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
// ¿Esta cuenta de pago ya es de esta persona? (por enlace o por nombre parecido)
function cuentaEsDe(cuenta, perfil) {
  if (cuenta.profile_id) return cuenta.profile_id === perfil.id
  const a = normNombre(cuenta.nombre), b = normNombre(perfil.full_name)
  if (!a || !b) return false
  return a === b || (a.length >= 3 && b.includes(a)) || (b.length >= 3 && a.includes(b))
}
const fmtAlta = (ts) => (ts ? new Date(ts).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '')

// Métodos de cobro: [clave, etiqueta, campo de la dirección, campo del QR]
const WALLETS = [
  ['usdc_eth', 'USDC · ETH', 'wallet_usdc_eth', 'qr_usdc_eth'],
  ['usdc_bsc', 'USDC · BSC', 'wallet_usdc_bsc', 'qr_usdc_bsc'],
  ['usdt_bsc', 'USDT · BSC', 'wallet_usdt_bsc', 'qr_usdt_bsc'],
  ['binance', 'Binance', 'wallet_binance', 'qr_binance'],
]
// Guarda la imagen del QR con buena resolución (hasta 1100 px, sin ampliar ni deformar). PNG si pesa poco; si no, JPEG de alta calidad.
function imagenAQr(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const hacer = (max, tipo, q) => {
        const k = Math.min(1, max / Math.max(img.width, img.height))
        const c = document.createElement('canvas')
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
        g.drawImage(img, 0, 0, c.width, c.height)
        return c.toDataURL(tipo, q)
      }
      let d = hacer(1100, 'image/png')
      if (d.length > 450000) d = hacer(1100, 'image/jpeg', 0.92)
      if (d.length > 450000) d = hacer(900, 'image/jpeg', 0.9)
      URL.revokeObjectURL(url)
      resolve(d)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo abrir la imagen.')) }
    img.src = url
  })
}

// Reparto por defecto de un adelanto en n cuotas con sus fechas
function cuotasPorDefecto(total, n, fechaBase, ancla, previas) {
  const fechas = siguientesDiasPago(fechaBase, ancla, n)
  const base = r2(total / n)
  return Array.from({ length: n }, (_, i) => {
    const prev = previas?.[i]
    return {
      fecha: prev?.ft ? prev.fecha : (fechas[i] || sumarDias(fechaBase, 14 * (i + 1))),
      ft: !!prev?.ft,
      monto: i === n - 1 ? r2(total - base * (n - 1)) : base,
    }
  })
}
const sumaCuotas = (filas) => r2((filas || []).reduce((t, x) => t + num(x.monto), 0))

// Selector de «en cuántas veces» + fecha y importe de cada cuota
function Fraccionador({ total, fechaBase, ancla, n, setN, filas, setFilas }) {
  const lbl = { color: 'var(--text-muted)' }
  const sel = { background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }
  useEffect(() => {
    if (!(total > 0) || !fechaBase) return
    setFilas(cuotasPorDefecto(total, n, fechaBase, ancla, filas))
  }, [total, n, fechaBase, ancla])
  const suma = sumaCuotas(filas)
  const cuadra = Math.abs(suma - r2(total)) < 0.011
  function cambiar(i, patch) { setFilas(filas.map((f, j) => (j === i ? { ...f, ...patch } : f))) }
  return (
    <div className="rounded-md p-3 mt-2" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
      <div className="flex items-center gap-2 flex-wrap text-sm mb-2">
        <span style={lbl}>Se descuenta en</span>
        <select value={n} onChange={(e) => setN(Number(e.target.value))} className="rounded px-2 py-1 text-sm" style={sel}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((k) => <option key={k} value={k}>{k} {k === 1 ? 'vez' : 'veces'}</option>)}
        </select>
        <span className="text-xs" style={lbl}>Elige la fecha de cada cobro; por defecto, los siguientes días de pago.</span>
      </div>
      <div className="grid gap-2">
        {filas.map((f, i) => (
          <div key={i} className="flex items-center gap-2 flex-wrap text-sm">
            <span className="w-16 text-xs" style={lbl}>Cuota {i + 1}/{n}</span>
            <input type="date" value={f.fecha} onChange={(e) => cambiar(i, { fecha: e.target.value, ft: true })} className="rounded px-2 py-1 text-sm" style={sel} />
            <span style={lbl}>−$</span>
            <MoneyInput raw value={f.monto} onChange={(e) => cambiar(i, { monto: e.target.value })} className="rounded px-2 py-1 text-sm w-28" style={sel} />
          </div>
        ))}
      </div>
      {!cuadra && <p className="text-xs mt-2" style={{ color: 'var(--danger)' }}>Las cuotas suman {money(suma)} y el adelanto es de {money(total)}. Ajusta los importes para que cuadren.</p>}
    </div>
  )
}

// area: 'chatting' (pagos a chatters) o 'instagram' (pagos al personal de Instagram). Misma pantalla, datos separados.
export default function Payments({ area = 'chatting' }) {
  const { puedeVer } = useAuth()
  // Control total: el admin y quien tenga ese permiso (Equipo → Permisos); el resto ve solo sus pagos
  return puedeVer(PERMISO_PAGOS_CONTROL, ['admin']) ? <PagosAdmin area={area} /> : <MisPagos />
}

// =====================================================================================
// ADMIN
// =====================================================================================
function PagosAdmin({ area = 'chatting' }) {
  const IG = area === 'instagram'
  const rolesPersonal = IG ? ['ig_assistant'] : ['chatter']
  const rolesManager = IG ? ['ig_manager'] : ['manager']
  const quien = IG ? 'persona' : 'chatter'
  const [datosMgr, setDatosMgr] = useState(null) // pagos de managers (columna «Manager»)
  const [cuentas, setCuentas] = useState([])
  const [pagos, setPagos] = useState([])
  const [perfiles, setPerfiles] = useState([])
  const [sel, setSel] = useState('todas')
  const [cargando, setCargando] = useState(true)
  const [form, setForm] = useState(null)       // formulario de pago (null = cerrado)
  const [editId, setEditId] = useState(null)
  const [cform, setCform] = useState(null)     // formulario de cuenta
  const [msg, setMsg] = useState('')
  const [edModal, setEdModal] = useState(null) // ventana para editar un pago solo de manager o solo de tareas: { tipo:'mgr', mgId, orig } | { tipo:'tar', ids }
  const [notaAbierta, setNotaAbierta] = useState(null) // notas completas de un pago (modal «Ver más»)
  const [verComoChatter, setVerComoChatter] = useState(null) // pago cuya vista de chatter se previsualiza
  const [tareasPrev, setTareasPrev] = useState(null) // mismos datos de tareas que lee el chatter
  const resumenMgr = (f) => (f ? { base: f.c.base, descuento: f.c.descuento, dias: f.c.dias, trabajados: f.c.trabajados, tareas: f.sumaT, ajuste: f.ajuste, total: f.total, desde: f.pr.desde, hasta: f.pr.hasta } : null)
  // Abre la vista previa de un pago (o, si p es null, de un pago de manager sin pago de chatter ese día: fm)
  async function abrirVistaChatter(p, fmSolo = null, grupoT = null) {
    setTareasPrev(null)
    if (grupoT) {
      const vacio = { id: 'tar-' + grupoT.pid + grupoT.fecha, account_id: null, fecha: grupoT.fecha, fact_neta: 0, pct: 0, bonos: 0, adelanto: 0, penalizacion: 0, deuda: 0, estado: grupoT.lista.every((t) => t.pagado_at) ? 'Pagado' : 'Pendiente' }
      setVerComoChatter({ p: vacio, mgr: null, tareasPend: grupoT.lista, sintetico: true, nombre: perfiles.find((x) => x.id === grupoT.pid)?.full_name })
    } else if (fmSolo) {
      const vacio = { id: 'mgr-' + fmSolo.mg.id + fmSolo.pr.pago, account_id: null, fecha: fmSolo.pr.pago, fact_neta: 0, pct: 0, bonos: 0, adelanto: 0, penalizacion: 0, deuda: 0, estado: fmSolo.p ? 'Pagado' : 'Pendiente' }
      setVerComoChatter({ p: vacio, mgr: resumenMgr(fmSolo), tareasPend: [], sintetico: true, nombre: fmSolo.mg.full_name })
    } else {
      const perfilId = cuentaDe(p.account_id)?.profile_id
      const fm = perfilId && idsManager.has(perfilId) ? mgrDeP(perfilId, p) : null
      setVerComoChatter({ p, mgr: resumenMgr(fm), tareasPend: extrasDe(p), sintetico: false, nombre: cuentaDe(p.account_id)?.nombre })
    }
    const { data } = await supabase.from('pay_task_items').select('id, titulo, monto, aplicado_en, aplicado_tipo').not('aplicado_en', 'is', null)
    setTareasPrev(data || [])
  }
  // Resumen conjunto de varios pagos de una misma persona y fecha (mismos datos que verá la persona)
  async function abrirJunto(account_id, fecha) {
    setTareasPrev(null)
    setJunto({ account_id, fecha })
    const { data } = await supabase.from('pay_task_items').select('id, titulo, monto, aplicado_en, aplicado_tipo').not('aplicado_en', 'is', null)
    setTareasPrev(data || [])
  }
  // Resumen de pagos pendientes: carga las tareas ya aplicadas (mismos datos que ve el chatter) y abre la ventana
  async function abrirResumen() {
    setResumenAbierto(true)
    if (!tareasPrev) {
      const { data } = await supabase.from('pay_task_items').select('id, titulo, monto, aplicado_en, aplicado_tipo').not('aplicado_en', 'is', null)
      setTareasPrev(data || [])
    }
  }
  const [vista, setVista] = useState('pagos')   // 'pagos' | 'bonos'
  const [bonos, setBonos] = useState([])
  const [sanciones, setSanciones] = useState([])
  const [cuotas, setCuotas] = useState([])
  const [tareas, setTareas] = useState([]) // cobros de tareas (pago por tareas)
  const [cuentasEx, setCuentasEx] = useState([]) // cuentas de extrabajadores (dados de baja en Equipo)
  const [pagosEx, setPagosEx] = useState([])
  const [selEx, setSelEx] = useState('todas')
  const creandoCuentas = useRef(false)
  const [qrGrande, setQrGrande] = useState(null) // { src, titulo }
  const [qrPagando, setQrPagando] = useState(false) // marcando como pagado desde el recuadro del QR
  const [resumenAbierto, setResumenAbierto] = useState(false) // ventana «Resumen de pagos pendientes»
  const [qrResumen, setQrResumen] = useState(null) // QR ampliado desde el resumen
  const [inflowwAbierto, setInflowwAbierto] = useState(false) // ventana «Conexión con Infloww»
  const [inflowwRes, setInflowwRes] = useState(null)           // ventas y horas traídas de Infloww para el pago que se está rellenando
  useEffect(() => { if (!form) setInflowwRes(null) }, [form])
  async function traerDeInfloww() {
    const c = cuentas.find((x) => x.id === form.account_id)
    if (!c?.infloww_employee_id) return
    if (!form.periodo_desde || !form.periodo_hasta) { setInflowwRes({ error: 'Pon primero el periodo (desde y hasta) para saber qué días pedir a Infloww.' }); return }
    const clave = [form.account_id, form.periodo_desde, form.periodo_hasta, form.periodo_desde_hora, form.periodo_hasta_hora].join('|')
    setInflowwRes({ cargando: true, clave })
    try {
      const [v, h] = await Promise.all([
        inflowwVentas([Number(c.infloww_employee_id)], form.periodo_desde, form.periodo_hasta),
        inflowwHoras(Number(c.infloww_employee_id), form.periodo_desde, form.periodo_hasta, form.periodo_desde_hora || '00:00', form.periodo_hasta_hora || '23:59'),
      ])
      setInflowwRes({ clave, ventas: v.empleados[0], horas: h, desde: form.periodo_desde, hasta: form.periodo_hasta })
    } catch (e) { setInflowwRes({ error: e.message, clave }) }
  }
  const [junto, setJunto] = useState(null) // { account_id, fecha }: resumen conjunto de los pagos de una persona en una misma fecha
  const [copiadoRes, setCopiadoRes] = useState('')
  const [qrInfo, setQrInfo] = useState(null)   // { ok, texto } resultado de leer un QR
  const [qrPend, setQrPend] = useState(null)   // { dato, direccion } dirección EVM sin red: hay que elegir

  // Cada chatter activo del equipo tiene su cuenta de pago: si falta, se crea sola y queda marcada «pendiente de editar»
  async function asegurarCuentas(actuales, todasLasCuentas = actuales) {
    if (creandoCuentas.current) return []
    creandoCuentas.current = true
    try {
      const chatters = await getProfilesByRoles(rolesPersonal, { onlyActive: true })
      const nuevos = chatters.filter((pf) => !actuales.some((c) => cuentaEsDe(c, pf)))
      if (!nuevos.length) return []
      const filas = nuevos.map((pf) => ({ nombre: todasLasCuentas.some((c) => normNombre(c.nombre) === normNombre(pf.full_name)) ? pf.full_name + (IG ? ' (IG)' : ' (chatting)') : pf.full_name, profile_id: pf.id, fecha_inicio: hoyISO(), pct_defecto: 0.15, activa: true, pendiente_editar: true, ...(IG ? { area: 'instagram' } : {}) }))
      let { data, error } = await supabase.from('payout_accounts').insert(filas).select()
      if (error) { // sin la migración 62 no existe la columna del aviso: se crean igualmente
        ;({ data, error } = await supabase.from('payout_accounts').insert(filas.map(({ pendiente_editar, ...r }) => r)).select())
      }
      return error ? [] : (data || [])
    } catch { return [] } finally { creandoCuentas.current = false }
  }

  const refrescarMgr = () => { cargarDatosManagers(rolesManager).then(setDatosMgr).catch(() => {}); cargarTareas(area).then((t) => setTareas(t.items || [])).catch(() => {}) }
  async function cargar() {
    const [{ data: c }, { data: p0 }, { data: pr }, { data: bn0 }, { data: sn }, { data: cu0 }, tk] = await Promise.all([
      supabase.from('payout_accounts').select('*').order('created_at'),
      supabase.from('chatter_payouts').select('*').order('fecha', { ascending: false }).limit(5000),
      supabase.from('profiles').select('id, full_name, extrabajador').order('full_name'),
      supabase.from('payout_bonuses').select('*').order('fecha_cobro', { ascending: false }).limit(2000),
      supabase.from('sanctions').select('id, chatter_id, motivo, monto, fecha, payout_id').order('fecha', { ascending: false }).limit(2000),
      supabase.from('payout_advance_installments').select('*').order('fecha_prevista').limit(2000),
      cargarTareas(area).catch(() => ({ items: [] })),
    ])
    setTareas(tk.items || [])
    cargarDatosManagers(rolesManager).then(setDatosMgr).catch(() => setDatosMgr(null))
    let perf = pr
    if (!perf) { // sin la migración 55 no existe la columna «extrabajador»
      const r = await supabase.from('profiles').select('id, full_name').order('full_name'); perf = r.data || []
    }
    const esEx = (cu) => {
      const pf = perf.find((x) => x.id === cu.profile_id)
      return !!pf && (pf.extrabajador === true || /\(extrabajador\)\s*$/i.test(pf.full_name || ''))
    }
    const todas = (c || []).filter((x) => (x.area || 'chatting') === area)
    const idsArea = new Set(todas.map((x) => x.id))
    const p = (p0 || []).filter((x) => idsArea.has(x.account_id))
    const exIds = new Set(todas.filter(esEx).map((x) => x.id))
    const nuevasCuentas = await asegurarCuentas(todas, c || [])
    setCuentas([...todas.filter((x) => !exIds.has(x.id)), ...nuevasCuentas]); setCuentasEx(todas.filter((x) => exIds.has(x.id)))
    setPagos((p || []).filter((x) => !exIds.has(x.account_id))); setPagosEx((p || []).filter((x) => exIds.has(x.account_id))); setPerfiles(perf); setBonos((bn0 || []).filter((x) => idsArea.has(x.account_id))); setSanciones(sn || []); setCuotas((cu0 || []).filter((x) => idsArea.has(x.account_id))); setCargando(false)
  }
  useEffect(() => { cargar() }, [])

  const cuentaDe = (id) => cuentas.find((c) => c.id === id)
  const visibles = useMemo(() => pagos.filter((p) => sel === 'todas' || p.account_id === sel), [pagos, sel])

  const resumen = useMemo(() => {
    const mes = hoyISO().slice(0, 7)
    const pagados = visibles.filter((p) => p.estado === 'Pagado')
    return {
      total: r2(pagados.reduce((s, p) => s + calcPago(p), 0)),
      mes: r2(pagados.filter((p) => p.fecha.startsWith(mes)).reduce((s, p) => s + calcPago(p), 0)),
      pendiente: r2(visibles.filter((p) => p.estado === 'Pendiente').reduce((s, p) => s + calcPago(p), 0)),
      neta: r2(visibles.reduce((s, p) => s + num(p.fact_neta), 0)),
      n: visibles.length,
    }
  }, [visibles])

  // ---------- pendientes (bonos y sanciones) de una cuenta ----------
  // Bonos: los de la cuenta con fecha de cobro ≤ fecha del pago, aún sin aplicar (o ya enlazados a este pago al editar).
  // Sanciones: las del usuario enlazado a la cuenta con fecha ≤ fecha del pago, sin aplicar (o enlazadas a este pago).
  //   Marcadas por defecto solo las posteriores al último pago de esa cuenta; las anteriores salen desmarcadas
  //   (lo normal es que ya se descontaran a mano en su día).
  function pendientesDe(accountId, fecha, pagoId) {
    const cuenta = cuentaDe(accountId)
    const ultimo = pagos.filter((p) => p.account_id === accountId && p.id !== pagoId && p.fecha < fecha).map((p) => p.fecha).sort().pop() || ''
    const b = bonos.filter((x) => x.account_id === accountId && (x.aplicado_en === pagoId && pagoId ? true : !x.aplicado_en && x.fecha_cobro <= fecha))
    const s = cuenta?.profile_id ? sanciones.filter((x) => x.chatter_id === cuenta.profile_id && ((pagoId && x.payout_id === pagoId) || (!x.payout_id && x.fecha <= fecha))) : []
    const cu = cuotas.filter((x) => x.account_id === accountId && ((pagoId && x.aplicado_en === pagoId) || (!x.aplicado_en && x.fecha_prevista <= fecha)))
    // Tareas del responsable (cuenta enlazada a su perfil) con día de pago ≤ fecha del pago, aún sin pagar (o ya enlazadas a este pago)
    const ta = cuenta?.profile_id ? tareas.filter((x) => x.responsable_id === cuenta.profile_id && ((pagoId && x.aplicado_en === pagoId) || (!x.aplicado_en && !x.pagado_at && x.fecha_pago <= fecha))) : []
    return { bonos: b, sanciones: s, cuotas: cu, tareas: ta, ultimo }
  }
  function seleccionPorDefecto(accountId, fecha) {
    const pd = pendientesDe(accountId, fecha, null)
    const selB = pd.bonos.map((x) => x.id)
    const selS = pd.sanciones.filter((x) => !pd.ultimo || x.fecha > pd.ultimo).map((x) => x.id)
    const sumB = r2(pd.bonos.filter((x) => selB.includes(x.id)).reduce((t, x) => t + num(x.monto), 0))
    const sumS = r2(pd.sanciones.filter((x) => selS.includes(x.id)).reduce((t, x) => t + num(x.monto), 0))
    const selC = pd.cuotas.map((x) => x.id)
    const sumC = r2(pd.cuotas.reduce((t, x) => t + num(x.monto), 0))
    const selT = pd.tareas.map((x) => x.id)
    const sumT = r2(pd.tareas.reduce((t, x) => t + num(x.monto), 0))
    return { selB, selS, selC, selT, bonos: sumB || '', penalizacion: sumS || '', deuda: sumC || '' }
  }

  // ---------- pago ----------
  function nuevoPago(fechaIni, cuentaId) {
    const c = cuentaId ? cuentaDe(cuentaId) : sel !== 'todas' ? cuentaDe(sel) : cuentas.find((x) => x.activa !== false) || cuentas[0]
    const fecha = fechaIni || hoyISO()
    setEditId(null)
    // Si esa persona ya tiene un pago ese mismo día (pago fraccionado), el nuevo sale sin extras marcados: los lleva el primero
    const yaHay = !!c && pagos.some((x) => x.account_id === c.id && x.fecha === fecha)
    setForm({ ...VACIO, ...periodoPorDefecto(fecha), fecha, account_id: c?.id || '', pct: c?.pct_defecto ?? 0.15, ...(c && !yaHay ? seleccionPorDefecto(c.id, fecha) : { selB: [], selS: [], selC: [], selT: [] }) })
    setVista('pagos')
  }
  function editarPago(p) {
    setEditId(p.id)
    setForm({
      account_id: p.account_id, fecha: p.fecha, bruta: p.fact_bruta != null ? fmtNum(p.fact_bruta) : '', neta: p.fact_neta != null ? fmtNum(p.fact_neta) : '', pct: p.pct ?? '',
      bonos: Math.max(0, r2(num(p.bonos) - sumTAplicadas(p.id))) ? fmtNum(Math.max(0, r2(num(p.bonos) - sumTAplicadas(p.id)))) : '', adelanto: p.adelanto ? fmtNum(p.adelanto) : '', penalizacion: Math.abs(num(p.penalizacion)) ? fmtNum(Math.abs(num(p.penalizacion))) : '', deuda: Math.abs(num(p.deuda)) ? fmtNum(Math.abs(num(p.deuda))) : '',
      notas: p.notas || '', periodo_desde: p.periodo_desde || '', periodo_hasta: p.periodo_hasta || '', periodo_desde_hora: hh(p.periodo_desde_hora) || (p.periodo_desde ? '00:00' : ''), periodo_hasta_hora: hh(p.periodo_hasta_hora) || (p.periodo_hasta ? '23:59' : ''), estado: p.estado,
      selB: bonos.filter((x) => x.aplicado_en === p.id).map((x) => x.id),
      selS: sanciones.filter((x) => x.payout_id === p.id).map((x) => x.id),
      selC: cuotas.filter((x) => x.aplicado_en === p.id).map((x) => x.id),
      selT: tareas.filter((x) => x.aplicado_en === p.id).map((x) => x.id),
      cuotasN: cuotas.filter((x) => x.origen_id === p.id).length || 2, cuotasFilas: [],
      adelantoOriginal: num(p.adelanto),
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  // Lo guardado en el pago como «bonos» incluye los cobros de tareas enlazados (para que el Total cuadre); aquí se separan para mostrarlos
  const sumTAplicadas = (pid) => r2(tareas.filter((x) => x.aplicado_en === pid && x.aplicado_tipo !== 'manager').reduce((t, x) => t + num(x.monto), 0))
  function setF(patch) { setForm((f) => ({ ...f, ...patch })) }
  function alCambiarBruta(v) { setF({ bruta: v, neta: v === '' ? '' : fmtNum(r2(num(v) * OF_NETO)) }) }
  function alCambiarNeta(v) { setF({ neta: v, bruta: v === '' ? '' : fmtNum(r2(num(v) / OF_NETO)) }) }
  function alCambiarCuenta(id) {
    const c = cuentaDe(id)
    setF({ account_id: id, pct: c?.pct_defecto ?? form.pct, ...(editId ? { selB: [], selS: [], selC: [], selT: [] } : seleccionPorDefecto(id, form.fecha)) })
  }
  function alCambiarFecha(fecha) {
    const eraDefecto = !form.periodo_desde || (form.periodo_desde === periodoPorDefecto(form.fecha).periodo_desde && form.periodo_hasta === periodoPorDefecto(form.fecha).periodo_hasta)
    setF({ fecha, ...(eraDefecto && !editId ? periodoPorDefecto(fecha) : {}), ...(editId ? {} : seleccionPorDefecto(form.account_id, fecha)) })
  }
  // Al marcar/desmarcar un bono o sanción, el importe se suma/resta del campo correspondiente
  function alternarBono(b) {
    const on = form.selB.includes(b.id)
    setF({ selB: on ? form.selB.filter((i) => i !== b.id) : [...form.selB, b.id], bonos: r2(num(form.bonos) + (on ? -1 : 1) * num(b.monto)) || '' })
  }
  function alternarSancion(x) {
    const on = form.selS.includes(x.id)
    setF({ selS: on ? form.selS.filter((i) => i !== x.id) : [...form.selS, x.id], penalizacion: r2(Math.max(0, num(form.penalizacion) + (on ? -1 : 1) * num(x.monto))) || '' })
  }

  function alternarTarea(x) {
    const on = form.selT.includes(x.id)
    setF({ selT: on ? form.selT.filter((i) => i !== x.id) : [...form.selT, x.id] }) // el pago por tareas va en su columna, no en Bonos
  }

  function alternarCuota(x) {
    const on = form.selC.includes(x.id)
    setF({ selC: on ? form.selC.filter((i) => i !== x.id) : [...form.selC, x.id], deuda: r2(Math.max(0, num(form.deuda) + (on ? -1 : 1) * num(x.monto))) || '' })
  }

  const sumTSel = (f) => r2(tareas.filter((x) => (f.selT || []).includes(x.id)).reduce((t, x) => t + num(x.monto), 0))
  const previo = form ? calcPago({ fact_neta: form.neta, pct: form.pct, bonos: r2(num(form.bonos) + sumTSel(form)), adelanto: form.adelanto, penalizacion: -Math.abs(num(form.penalizacion)), deuda: -Math.abs(num(form.deuda)) }) : 0

  async function guardarPago(e) {
    e.preventDefault()
    if (!form.account_id || !form.fecha) return
    const cambiaAdelanto = !editId ? num(form.adelanto) > 0 : num(form.adelanto) !== form.adelantoOriginal
    if (cambiaAdelanto && num(form.adelanto) > 0 && form.cuotasFilas.length && Math.abs(sumaCuotas(form.cuotasFilas) - r2(num(form.adelanto))) > 0.011) {
      setMsg('Las cuotas del adelanto no suman lo mismo que el adelanto. Ajusta los importes.'); return
    }
    if (form.periodo_desde && form.periodo_hasta && form.periodo_desde === form.periodo_hasta && form.periodo_desde_hora && form.periodo_hasta_hora && form.periodo_hasta_hora < form.periodo_desde_hora) { setMsg('En un periodo de un solo día, la hora final no puede ser anterior a la inicial.'); return }
    const payload = {
      account_id: form.account_id, fecha: form.fecha,
      fact_bruta: form.bruta === '' ? null : num(form.bruta), fact_neta: form.neta === '' ? null : num(form.neta),
      pct: form.pct === '' ? null : num(form.pct), bonos: r2(num(form.bonos) + sumTSel(form)), adelanto: num(form.adelanto),
      penalizacion: -Math.abs(num(form.penalizacion)), deuda: -Math.abs(num(form.deuda)),
      notas: form.notas.trim() || null, estado: form.estado,
      ...((form.periodo_desde || form.periodo_hasta || (editId && pagos.find((x) => x.id === editId)?.periodo_desde !== undefined)) ? { periodo_desde: form.periodo_desde || null, periodo_hasta: form.periodo_hasta || null } : {}),
      // Hora exacta del periodo (opcional). Solo se envía si se ha puesto alguna, o si esa fila ya tenía la columna (así no falla si falta el SQL 413)
      ...((form.periodo_desde_hora || form.periodo_hasta_hora || (editId && pagos.find((x) => x.id === editId)?.periodo_desde_hora !== undefined)) ? { periodo_desde_hora: form.periodo_desde ? (form.periodo_desde_hora || null) : null, periodo_hasta_hora: form.periodo_hasta ? (form.periodo_hasta_hora || null) : null } : {}),
    }
    const { data: guardado, error } = editId
      ? await supabase.from('chatter_payouts').update(payload).eq('id', editId).select().single()
      : await supabase.from('chatter_payouts').insert([payload]).select().single()
    if (error) { setMsg(/periodo_(desde|hasta)_hora/.test(error.message || '') ? 'Falta ejecutar el SQL 413 en Supabase (hora exacta del periodo del pago).' : /periodo_(desde|hasta)/.test(error.message || '') ? 'Falta ejecutar la migración 137 en Supabase (periodo del pago).' : error.code === '23505' ? 'La base de datos aún no permite dos pagos de la misma cuenta el mismo día: ejecuta el SQL 414 en Supabase.' : 'No se pudo guardar: ' + error.message); return }
    // enlaces: libera lo que antes estaba en este pago y ya no está marcado, y enlaza lo marcado
    const pid = guardado.id
    const prevB = bonos.filter((x) => x.aplicado_en === pid).map((x) => x.id)
    const prevS = sanciones.filter((x) => x.payout_id === pid).map((x) => x.id)
    const prevC = cuotas.filter((x) => x.aplicado_en === pid).map((x) => x.id)
    const quitarB = prevB.filter((i) => !form.selB.includes(i)); const quitarS = prevS.filter((i) => !form.selS.includes(i))
    const quitarC = prevC.filter((i) => !form.selC.includes(i))
    const prevT = tareas.filter((x) => x.aplicado_en === pid).map((x) => x.id)
    const quitarT = prevT.filter((i) => !(form.selT || []).includes(i))
    const ops = []
    if (quitarT.length) ops.push(supabase.from('pay_task_items').update({ aplicado_en: null, aplicado_tipo: null }).in('id', quitarT))
    if ((form.selT || []).length) ops.push(supabase.from('pay_task_items').update({ aplicado_en: pid, aplicado_tipo: 'chatter' }).in('id', form.selT))
    if (quitarC.length) ops.push(supabase.from('payout_advance_installments').update({ aplicado_en: null }).in('id', quitarC))
    if (form.selC.length) ops.push(supabase.from('payout_advance_installments').update({ aplicado_en: pid }).in('id', form.selC))
    if (quitarB.length) ops.push(supabase.from('payout_bonuses').update({ aplicado_en: null }).in('id', quitarB))
    if (quitarS.length) ops.push(supabase.from('sanctions').update({ payout_id: null }).in('id', quitarS))
    if (form.selB.length) ops.push(supabase.from('payout_bonuses').update({ aplicado_en: pid }).in('id', form.selB))
    if (form.selS.length) ops.push(supabase.from('sanctions').update({ payout_id: pid }).in('id', form.selS))
    let res = await Promise.all(ops)
    // Adelanto → se reparte en cuotas en los siguientes días de pago (solo si es nuevo o ha cambiado el importe)
    const adel = num(form.adelanto)
    const propias = cuotas.filter((x) => x.origen_id === pid)
    let avisoAdelanto = ''
    if (!editId ? adel > 0 : adel !== form.adelantoOriginal) {
      if (propias.some((x) => x.aplicado_en)) {
        avisoAdelanto = 'Ojo: alguna cuota de este adelanto ya se descontó en otro pago, así que no se ha recalculado el reparto.'
      } else {
        if (propias.length) res.push(await supabase.from('payout_advance_installments').delete().eq('origen_id', pid))
        if (adel > 0) {
          const base = form.cuotasFilas.length ? form.cuotasFilas : cuotasPorDefecto(adel, Math.min(12, Math.max(1, Math.round(num(form.cuotasN)) || 2)), form.fecha, anclaPagos(pagos), [])
          const n = base.length
          const filas = base.map((f, i) => ({ account_id: form.account_id, origen_id: pid, num: i + 1, total: n, monto: num(f.monto), fecha_prevista: f.fecha }))
          res.push(await supabase.from('payout_advance_installments').insert(filas))
        }
      }
    }
    if (avisoAdelanto) setMsg(avisoAdelanto)
    else if (res.some((r) => r.error)) setMsg('El pago se guardó, pero no se pudieron enlazar algunos bonos/sanciones: ' + res.find((r) => r.error).error.message)
    else setMsg('')
    if (form.estado === 'Pagado') await pagarElResto(guardado)
    setForm(null); setEditId(null); cargar()
  }
  async function borrarPago(p) {
    if (!confirm(`¿Eliminar el pago de ${cuentaDe(p.account_id)?.nombre} del ${fmtF(p.fecha)}?`)) return
    await supabase.from('chatter_payouts').delete().eq('id', p.id); cargar()
  }
  async function marcarPagado(p) {
    await supabase.from('chatter_payouts').update({ estado: 'Pagado' }).eq('id', p.id)
    await pagarElResto(p); cargar()
  }
  // Pago de solo tareas (sin pago de chatter ese día): lo marca como pagado y pasa de «Pendiente» a «Pagado»
  async function marcarTareasPagadas(fila) {
    const ids = fila.lista.filter((t) => !t.pagado_at).map((t) => t.id)
    if (!ids.length) return
    const r = await supabase.from('pay_task_items').update({ pagado_at: new Date().toISOString() }).in('id', ids)
    if (r.error) { setMsg('No se pudieron marcar las tareas como pagadas: ' + r.error.message); return }
    setMsg(''); cargar(); refrescarMgr()
  }
  // Pago de manager sin pago de chatter ese día: lo marca como pagado junto con las tareas que se ven en su fila
  async function marcarManagerPagado(f) {
    const r = await registrarPagoManager(f, tarMgr(f))
    if (r.error) { setMsg('No se pudo registrar el pago de manager: ' + r.error.message); return }
    setMsg(r.aviso || ''); cargar(); refrescarMgr()
  }
  // Si pagas el Total, también queda pagado lo que lo compone ese día: el pago de manager y las tareas pendientes que colgaban de esta fila
  async function pagarElResto(p) {
    try {
      const perfilId = cuentaDe(p.account_id)?.profile_id
      const fm = perfilId ? mgrDeP(perfilId, p) : null
      if (fm && !fm.p?.pagado) { const r = await registrarPagoManager(fm); if (r.error) setMsg('El pago se marcó, pero no el de manager: ' + r.error.message); else if (r.aviso) setMsg(r.aviso) }
      const pend = tareasInfo.porPago[p.id]?.pend || []
      if (pend.length) await supabase.from('pay_task_items').update({ pagado_at: new Date().toISOString() }).in('id', pend.map((t) => t.id))
      refrescarMgr()
    } catch { /* el pago principal ya está guardado */ }
  }

  // Marca como pagadas varias filas de la tabla a la vez (las mismas acciones que sus botones: pago, pago de manager y tareas sueltas)
  async function pagarFilasQr(filas, texto) {
    if (!filas.length || qrPagando) return
    if (!confirm(texto)) return
    setQrPagando(true); setMsg('')
    try {
      for (const f of filas) {
        if (f.tipo === 'pago') {
          const r = await supabase.from('chatter_payouts').update({ estado: 'Pagado' }).eq('id', f.p.id)
          if (r.error) { setMsg('No se pudo marcar el pago como pagado: ' + r.error.message); break }
          await pagarElResto(f.p)
        } else if (f.tipo === 'mgr') {
          const r = await registrarPagoManager(f.f, tarMgr(f.f))
          if (r.error) { setMsg('No se pudo registrar el pago de manager: ' + r.error.message); break }
          if (r.aviso) setMsg(r.aviso)
        } else if (f.tipo === 'tar') {
          const r = await supabase.from('pay_task_items').update({ pagado_at: new Date().toISOString() }).in('id', f.lista.filter((t) => !t.pagado_at).map((t) => t.id))
          if (r.error) { setMsg('No se pudieron marcar las tareas: ' + r.error.message); break }
        }
      }
    } finally { setQrPagando(false); cargar(); refrescarMgr() }
  }

  // ---------- cuenta ----------
  function editarCuenta(c) {
    setCform(c ? { ...c, pct_defecto: c.pct_defecto ?? 0.15, profile_id: c.profile_id || '' }
      : { nombre: '', profile_id: '', fecha_inicio: hoyISO(), pct_defecto: 0.15, wallet_usdc_eth: '', wallet_usdc_bsc: '', wallet_usdt_bsc: '', wallet_binance: '', activa: true })
  }
  // Sube la imagen de un QR: la lee, detecta moneda + red + dirección y lo coloca en su método de cobro
  function aplicarQr(slot, dato, direccion, avisoExtra = '') {
    const w = WALLETS.find(([k]) => k === slot); if (!w) return
    const [, etiqueta, dir, qr] = w
    setCform((c) => ({ ...c, [dir]: direccion, [qr]: dato }))
    setQrPend(null)
    setQrInfo({ ok: true, texto: `Detectado: ${etiqueta} · ${direccion.length > 30 ? direccion.slice(0, 14) + '…' + direccion.slice(-8) : direccion}. Ya está puesto en «Dirección ${etiqueta}».${avisoExtra}` })
  }
  async function procesarQr(file, slotElegido) {
    setMsg(''); setQrInfo(null); setQrPend(null)
    let dato
    try { dato = await imagenAQr(file) } catch (err) { return setMsg(err.message) }
    const texto = await leerQr(file)
    const a = texto ? analizarQr(texto) : null
    if (!a) {
      if (slotElegido) setCform((c) => ({ ...c, [WALLETS.find(([k]) => k === slotElegido)[3]]: dato }))
      return setQrInfo({ ok: false, texto: 'No he podido leer el código QR de la imagen' + (slotElegido ? ' (la imagen sí se ha guardado: escribe la dirección a mano).' : '. Prueba con una imagen más nítida o recortada al QR.') })
    }
    if (a.slot) return aplicarQr(a.slot, dato, a.direccion, slotElegido && slotElegido !== a.slot ? ` (era de otra red distinta a la que habías elegido: lo he movido a ${NOMBRE_SLOT[a.slot]})` : '')
    if (a.ambiguo) {
      // ¿ya hay esa misma dirección guardada en algún método? entonces es ese
      const ya = WALLETS.find(([, , dir]) => (cform[dir] || '').toLowerCase() === a.direccion.toLowerCase())
      if (ya) return aplicarQr(ya[0], dato, a.direccion)
      if (slotElegido) return aplicarQr(slotElegido, dato, a.direccion, ' (el QR solo trae la dirección, sin red ni moneda: he usado el método que elegiste)')
      setQrPend({ dato, direccion: a.direccion })
      return setQrInfo({ ok: true, texto: `Dirección detectada: ${a.direccion.slice(0, 14)}…${a.direccion.slice(-8)}. El QR no indica la red ni la moneda (son direcciones iguales en ETH y BSC): elige cuál es.` })
    }
    if (slotElegido) setCform((c) => ({ ...c, [WALLETS.find(([k]) => k === slotElegido)[3]]: dato }))
    setQrInfo({ ok: false, texto: a.aviso || 'No he podido clasificar este QR.' })
  }

  async function guardarCuenta(e) {
    e.preventDefault()
    const payload = {
      nombre: cform.nombre.trim(), profile_id: cform.profile_id || null, fecha_inicio: cform.fecha_inicio || null,
      pct_defecto: num(cform.pct_defecto), wallet_usdc_eth: cform.wallet_usdc_eth?.trim() || null, wallet_usdc_bsc: cform.wallet_usdc_bsc?.trim() || null,
      wallet_usdt_bsc: cform.wallet_usdt_bsc?.trim() || null, wallet_binance: cform.wallet_binance?.trim() || null, activa: cform.activa,
      qr_usdc_eth: cform.qr_usdc_eth || null, qr_usdc_bsc: cform.qr_usdc_bsc || null, qr_usdt_bsc: cform.qr_usdt_bsc || null, qr_binance: cform.qr_binance || null,
    }
    if (!payload.nombre) return
    payload.pendiente_editar = false
    let res = cform.id
      ? await supabase.from('payout_accounts').update(payload).eq('id', cform.id)
      : await supabase.from('payout_accounts').insert([payload])
    if (res.error && /pendiente_editar|qr_/.test(res.error.message || '')) { // aún sin migraciones 62/63
      const { pendiente_editar, qr_usdc_eth, qr_usdc_bsc, qr_usdt_bsc, qr_binance, ...resto } = payload
      res = cform.id
        ? await supabase.from('payout_accounts').update(resto).eq('id', cform.id)
        : await supabase.from('payout_accounts').insert([resto])
    }
    const { error } = res
    if (error) { setMsg('No se pudo guardar la cuenta: ' + error.message); return }
    setMsg(''); setCform(null); cargar()
  }
  async function borrarCuenta(c) {
    if (!confirm(`¿Eliminar la cuenta «${c.nombre}» y TODOS sus pagos registrados? No se puede deshacer.`)) return
    await supabase.from('payout_accounts').delete().eq('id', c.id); setSel('todas'); cargar()
  }

  // Notas del pago = lo escrito a mano + bonos aplicados + sanciones aplicadas (con su motivo)
  const notasDe = (p) => notasCompletas(p, bonos, sanciones, cuotas, pagos)

  const cuentaSel = sel !== 'todas' ? cuentaDe(sel) : null

  // ---------- columna «Manager» ----------
  // Pagos de manager (fecha exacta + importe exacto). Solo se rellena para quien es manager; para el resto la celda queda bloqueada.
  const filasMgr = useMemo(() => (datosMgr ? unicasTareas(calcularFilasManagers(datosMgr, hoyISO())) : []), [datosMgr])
  const idsManager = useMemo(() => new Set((datosMgr?.managers || []).map((m) => m.id)), [datosMgr])
  // Pago de manager de ese día; si no hay uno exacto, el de los 14 días anteriores que no pertenezca a otro pago de esa persona
  const mgrDe = (profileId, fecha) => {
    if (!profileId) return null
    const exacto = filasMgr.find((f) => f.mg.id === profileId && f.pr.pago === fecha)
    if (exacto) return exacto
    const ids = cuentas.filter((c) => c.profile_id === profileId).map((c) => c.id)
    return filasMgr.filter((f) => f.mg.id === profileId && f.pr.pago < fecha && difDias(fecha, f.pr.pago) <= CICLO_DIAS && !pagos.some((q) => ids.includes(q.account_id) && q.fecha >= f.pr.pago && q.fecha < fecha)).sort((a, b) => b.pr.pago.localeCompare(a.pr.pago))[0] || null
  }
  // Si hay varios pagos de la misma persona el mismo día, el pago de manager se cuenta solo en el primero que se creó (no se duplica)
  const primeroDelDia = (p) => !pagos.some((q) => q.account_id === p.account_id && q.id !== p.id && q.fecha === p.fecha && (String(q.created_at || '') < String(p.created_at || '') || (String(q.created_at || '') === String(p.created_at || '') && String(q.id) < String(p.id))))
  const mgrDeP = (perfilId, p) => (primeroDelDia(p) ? mgrDe(perfilId, p.fecha) : null)
  // ---------- columna «Tareas» ----------
  // Cobros de tareas por persona y día. Los de un manager salen igual que los de cualquier compañero (los que ya quedaron dentro de un pago de manager registrado no se repiten).
  const hoyS = hoyISO()
  const tablaPagosRef = useRef(null) // tabla de pagos con scroll propio (su barra horizontal también se repite arriba)
  const tareasInfo = useMemo(() => {
    const usadosMgr = new Set(filasMgr.flatMap((f) => f.tk.map((t) => t.id)))
    // Filas «Solo manager» (sin pago de chatter ese día): las tareas del manager se ven en su misma fila, en la columna Tareas, y se pagan aparte de su importe
    const tope = sumarDias(hoyS, 20)
    const visiblesMgr = filasMgr.filter((f) => (f.total > 0 || f.p) && f.pr.pago <= tope)
    // Pago de manager que ese día va dentro de un pago de chatter suyo (su fila es la del chatter)
    const conPago = new Map()
    visiblesMgr.forEach((f) => { const pp = pagos.find((x) => cuentas.some((c) => c.profile_id === f.mg.id && c.id === x.account_id) && primeroDelDia(x) && mgrDe(f.mg.id, x.fecha) === f); if (pp) conPago.set(claveFila(f), pp) })
    const porMgr = {}, redirigidas = []
    const sepAll = tareasSeparadas(visiblesMgr, tareas)
    Object.entries(sepAll).forEach(([k, l]) => {
      if (!conPago.has(k)) { porMgr[k] = l; l.forEach((t) => usadosMgr.add(t.id)); return } // fila propia del manager
      l.filter((t) => !t.pagado_at).forEach((t) => { redirigidas.push({ pp: conPago.get(k), t }); usadosMgr.add(t.id) }) // van en la columna Tareas de SU pago de chatter de ese día
    })
    const items = tareas.filter((t) => !usadosMgr.has(t.id) && !(t.aplicado_tipo === 'manager' && t.aplicado_en))
    const cuentasDe = (pid) => cuentas.filter((c) => c.profile_id === pid).map((c) => c.id)
    const porPago = {}   // payout id -> { incl: [], pend: [] }
    const sueltas = []   // sin pago de chatter al que colgarse
    const cae = (id) => (porPago[id] = porPago[id] || { incl: [], pend: [] })
    redirigidas.forEach(({ pp, t }) => cae(pp.id).pend.push(t))
    items.forEach((t) => {
      if (t.aplicado_en && t.aplicado_tipo !== 'manager') { cae(t.aplicado_en).incl.push(t); return }
      if (t.aplicado_en) return
      const ids = cuentasDe(t.responsable_id)
      if (t.pagado_at) {
        // ya cobrada aparte: si cae dentro del ciclo de un pago registrado, cuenta como incluida en ese pago
        const d = pagos.filter((x) => ids.includes(x.account_id) && x.fecha >= t.fecha_pago && difDias(x.fecha, t.fecha_pago) <= CICLO_DIAS).sort((a, b) => a.fecha.localeCompare(b.fecha))[0]
        if (d) cae(d.id).pend.push(t)
        else if (t.fecha_pago >= sumarDias(hoyS, -120)) sueltas.push(t)
        return
      }
      // un pago ya registrado ese mismo día (aunque esté Pagado) lo absorbe; si no, el siguiente pago pendiente
      const destino = pagos.filter((x) => ids.includes(x.account_id) && x.fecha >= t.fecha_pago && difDias(x.fecha, t.fecha_pago) <= CICLO_DIAS).sort((a, b) => a.fecha.localeCompare(b.fecha))[0] || pagos.filter((x) => ids.includes(x.account_id) && x.estado === 'Pendiente' && x.fecha >= t.fecha_pago).sort((a, b) => a.fecha.localeCompare(b.fecha))[0]
      if (destino) cae(destino.id).pend.push(t)
      else if (t.fecha_pago <= sumarDias(hoyS, 20)) sueltas.push(t)
    })
    return { porPago, sueltas, porMgr }
  }, [tareas, filasMgr, cuentas, pagos, hoyS])
  const tarMgr = (f) => tareasInfo.porMgr[claveFila(f)] || []
  const sumaT = (l) => r2(l.reduce((a, t) => a + num(t.monto), 0))
  // Bonos creados después de registrar el pago pero con cobro ese mismo día: cuentan ya dentro del Total
  const bonosExtraDe = (p) => (p.account_id ? bonos.filter((x) => x.account_id === p.account_id && !x.aplicado_en && esDeEstePago(p, x.fecha_cobro, pagos)) : [])
  // Todo lo extra que entra en el Total sin estar guardado en el pago: tareas del día + bonos del día
  const extrasDe = (p) => [...(tareasInfo.porPago[p.id]?.pend || []), ...bonosExtraDe(p).map((b) => ({ id: 'b' + b.id, titulo: b.nombre, monto: b.monto, esBono: true, fecha_cobro: b.fecha_cobro }))]

  // Pagos de manager y de tareas que no coinciden con ningún pago registrado de esa persona ese día: salen como fila propia
  const armarFilas = (sel, visibles) => {
    const out = visibles.map((p) => ({ tipo: 'pago', fecha: p.fecha, p }))
    const tope = sumarDias(hoyS, 20) // solo el pago de manager vigente y los ya pagados; no todo el calendario futuro
    filasMgr.forEach((f) => {
      if (!(f.total > 0 || f.p) || f.pr.pago > tope) return
      const cs = cuentas.filter((c) => c.profile_id === f.mg.id)
      if (!cs.length && sel !== 'todas') return
      if (sel !== 'todas' && !cs.some((c) => c.id === sel)) return
      const hay = pagos.some((x) => cs.some((c) => c.id === x.account_id) && mgrDe(f.mg.id, x.fecha) === f)
      if (!hay) out.push({ tipo: 'mgr', fecha: f.pr.pago, f })
    })
    const grupos = {}
    tareasInfo.sueltas.forEach((t) => {
      if (sel !== 'todas' && cuentaDe(sel)?.profile_id !== t.responsable_id) return
      const k = t.responsable_id + '|' + t.fecha_pago
      grupos[k] = grupos[k] || { tipo: 'tar', fecha: t.fecha_pago, pid: t.responsable_id, lista: [] }
      grupos[k].lista.push(t)
    })
    Object.values(grupos).forEach((g) => out.push(g))
    return out.sort((a, b) => b.fecha.localeCompare(a.fecha))
  }
  const filasBase = useMemo(() => armarFilas(sel, visibles), [visibles, filasMgr, cuentas, pagos, sel, tareasInfo])
  const lbl = { color: 'var(--text-muted)' }
  // Total que entra en cada fila de la tabla (pago + manager + extras incluidos)
  const totalFila = (fila) => {
    if (fila.tipo === 'tar') return sumaT(fila.lista)
    if (fila.tipo === 'mgr') return r2(num(fila.f.total) + sumaT(tarMgr(fila.f)))
    const p = fila.p
    const perfilId = cuentaDe(p.account_id)?.profile_id
    const fm = perfilId && idsManager.has(perfilId) ? mgrDeP(perfilId, p) : null
    return r2(calcPago(p) + (fm ? fm.total : 0) + sumaT(tareasInfo.porPago[p.id]?.pend || []) + sumaT(bonosExtraDe(p)))
  }
  // Desglose del total de una fila: pago · manager · tareas y bonos del día (la suma es igual a totalFila)
  const partesFila = (fila) => {
    if (fila.tipo === 'tar') return { pago: 0, manager: 0, extras: sumaT(fila.lista) }
    if (fila.tipo === 'mgr') return { pago: 0, manager: num(fila.f.total), extras: sumaT(tarMgr(fila.f)) }
    const p = fila.p
    const perfilId = cuentaDe(p.account_id)?.profile_id
    const fm = perfilId && idsManager.has(perfilId) ? mgrDeP(perfilId, p) : null
    return { pago: calcPago(p), manager: fm ? fm.total : 0, extras: r2(sumaT(tareasInfo.porPago[p.id]?.pend || []) + sumaT(bonosExtraDe(p))) }
  }
  // ¿esta fila ya está cobrada? (pago marcado como Pagado, pago de manager registrado o tareas ya cobradas)
  const filaPagada = (fila) => (fila.tipo === 'tar' ? fila.lista.every((t) => t.pagado_at) : fila.tipo === 'mgr' ? !!fila.f.p : fila.p.estado === 'Pagado')
  // Pagos de solo tareas: cuentan en las tarjetas de arriba (pendiente de pago, total pagado y pagado este mes)
  const resumenTar = (() => {
    const mes = hoyISO().slice(0, 7)
    let pend = 0, pag = 0, delMes = 0
    filasBase.filter((f) => f.tipo === 'tar').forEach((f) => { const v = sumaT(f.lista); if (filaPagada(f)) { pag += v; if (f.fecha.startsWith(mes)) delMes += v } else pend += v })
    return { pend: r2(pend), pag: r2(pag), mes: r2(delMes) }
  })()
  // Más reciente primero; dentro de una misma fecha, el pago de mayor importe arriba (a igualdad, se respeta el orden anterior)
  const filasTabla = (() => {
    const tot = new Map(filasBase.map((f) => [f, totalFila(f)]))
    // los pagos de una misma persona en una misma fecha quedan juntos (el grupo con más importe arriba)
    const claveP = (f) => (f.tipo === 'pago' ? f.p.account_id : null)
    const sumaGrupo = new Map()
    filasBase.forEach((f) => { const c = claveP(f); if (c) sumaGrupo.set(f.fecha + '|' + c, (sumaGrupo.get(f.fecha + '|' + c) || 0) + tot.get(f)) })
    const pesoG = (f) => { const c = claveP(f); return c ? sumaGrupo.get(f.fecha + '|' + c) : tot.get(f) }
    return [...filasBase].sort((a, b) => b.fecha.localeCompare(a.fecha) || pesoG(b) - pesoG(a) || String(claveP(a) || '').localeCompare(String(claveP(b) || '')) || String(a.p?.created_at || '').localeCompare(String(b.p?.created_at || '')) || tot.get(b) - tot.get(a))
  })()
  // ---------- exportar todo a Excel ----------
  const [exportando, setExportando] = useState(false)
  async function exportarExcel() {
    setExportando(true); setMsg('')
    try {
      const nombreP = (id) => perfiles.find((x) => x.id === id)?.full_name || ''
      const nombreC = (id) => (cuentaDe(id) || cuentasEx.find((c) => c.id === id))?.nombre || ''
      // Todos los pagos, sin filtrar por la cuenta que haya seleccionada en pantalla
      const todas = armarFilas('todas', pagos)
      const estadoDe = (f) => (filaPagada(f) ? 'Pagado' : 'Pendiente')
      const persona = (f) => (f.tipo === 'pago' ? nombreC(f.p.account_id) : f.tipo === 'mgr' ? f.f.mg.full_name : nombreP(f.pid))
      const filasPagos = todas.map((f) => {
        const pt = partesFila(f)
        if (f.tipo === 'pago') {
          const p = f.p
          const base = p.pct != null && p.fact_neta != null ? r2(num(p.fact_neta) * num(p.pct)) : null
          return [f.fecha, persona(f), p.periodo_desde ? p.periodo_desde + (hh(p.periodo_desde_hora) ? ' ' + hh(p.periodo_desde_hora) : '') : '', p.periodo_hasta ? p.periodo_hasta + (hh(p.periodo_hasta_hora) ? ' ' + hh(p.periodo_hasta_hora) : '') : '', p.fact_bruta == null ? '' : num(p.fact_bruta), p.fact_neta == null ? '' : num(p.fact_neta), p.pct == null ? '' : num(p.pct), base === null ? '' : base,
            Math.max(0, r2(num(p.bonos) - sumTAplicadas(p.id))), num(p.adelanto), num(p.penalizacion), num(p.deuda), pt.manager, pt.extras, totalFila(f), estadoDe(f), notasDe(p)]
        }
        const nota = f.tipo === 'tar' ? 'Solo tareas: ' + f.lista.map((t) => `${t.titulo} (${money(t.monto)})`).join('; ') : 'Solo pago de manager'
        return [f.fecha, persona(f), '', '', '', '', '', '', '', '', '', '', pt.manager, pt.extras, totalFila(f), estadoDe(f), nota]
      })
      const resumen = {}
      todas.forEach((f) => {
        const k = persona(f) || '—'
        const r = (resumen[k] = resumen[k] || { n: 0, neta: 0, total: 0, pagado: 0, pend: 0 })
        const v = totalFila(f)
        r.n += 1; r.total = r2(r.total + v)
        if (f.tipo === 'pago') r.neta = r2(r.neta + num(f.p.fact_neta))
        if (filaPagada(f)) r.pagado = r2(r.pagado + v); else r.pend = r2(r.pend + v)
      })
      const filasRes = Object.entries(resumen).sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([k, r]) => [k, r.n, r.neta, r.total, r.pagado, r.pend])
      const idsPersonas = new Set(cuentas.map((c) => c.profile_id).filter(Boolean))
      const hojas = [
        { nombre: 'Pagos', color: '1F4E78', total: [4, 5, 7, 8, 9, 10, 11, 12, 13, 14],
          columnas: [{ n: 'Fecha de pago', fmt: 'fecha' }, { n: IG ? 'Persona' : 'Chatter', ancho: 22 }, { n: 'Periodo desde', fmt: 'fecha' }, { n: 'Periodo hasta', fmt: 'fecha' }, { n: 'Facturación bruta', fmt: 'money' }, { n: 'Facturación neta', fmt: 'money' }, { n: '%', fmt: 'pct', ancho: 8 }, { n: 'Pago base', fmt: 'money' }, { n: 'Bonos', fmt: 'money' }, { n: 'Adelanto', fmt: 'money' }, { n: 'Sanciones', fmt: 'money' }, { n: 'Deuda', fmt: 'money' }, { n: 'Manager', fmt: 'money' }, { n: 'Tareas y bonos del día', fmt: 'money' }, { n: 'Total', fmt: 'money' }, { n: 'Estado', ancho: 12 }, { n: 'Notas', ancho: 60 }],
          filas: filasPagos },
        { nombre: 'Resumen por persona', color: '375623', total: [2, 3, 4, 5],
          columnas: [{ n: IG ? 'Persona' : 'Chatter', ancho: 24 }, { n: 'Nº de pagos', fmt: 'int', ancho: 12 }, { n: 'Facturación neta', fmt: 'money' }, { n: 'Total', fmt: 'money' }, { n: 'Pagado', fmt: 'money' }, { n: 'Pendiente', fmt: 'money' }],
          filas: filasRes },
        { nombre: 'Bonos', color: '7F6000', total: [2],
          columnas: [{ n: IG ? 'Persona' : 'Chatter', ancho: 22 }, { n: 'Bono', ancho: 34 }, { n: 'Importe', fmt: 'money' }, { n: 'Fecha de cobro', fmt: 'fecha' }, { n: 'Estado', ancho: 14 }],
          filas: bonos.slice().sort((a, b) => String(b.fecha_cobro).localeCompare(String(a.fecha_cobro))).map((b) => [nombreC(b.account_id), b.nombre || '', num(b.monto), b.fecha_cobro, b.aplicado_en ? 'Incluido en un pago' : 'Pendiente']) },
        { nombre: 'Adelantos', color: '833C0B', total: [3],
          columnas: [{ n: IG ? 'Persona' : 'Chatter', ancho: 22 }, { n: 'Cuota', ancho: 10 }, { n: 'Nota', ancho: 34 }, { n: 'Importe', fmt: 'money' }, { n: 'Fecha prevista', fmt: 'fecha' }, { n: 'Estado', ancho: 14 }],
          filas: cuotas.slice().sort((a, b) => String(b.fecha_prevista).localeCompare(String(a.fecha_prevista))).map((x) => [nombreC(x.account_id), x.total ? `${x.num}/${x.total}` : '', x.nota || '', num(x.monto), x.fecha_prevista, x.aplicado_en ? 'Descontada' : 'Pendiente']) },
        { nombre: 'Sanciones', color: '7B2C2C', total: [2],
          columnas: [{ n: IG ? 'Persona' : 'Chatter', ancho: 22 }, { n: 'Motivo', ancho: 50 }, { n: 'Importe', fmt: 'money' }, { n: 'Fecha', fmt: 'fecha' }, { n: 'Estado', ancho: 18 }],
          filas: sanciones.filter((x) => idsPersonas.has(x.chatter_id)).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).map((x) => [nombreP(x.chatter_id), x.motivo || '', num(x.monto), x.fecha, x.payout_id ? 'Descontada en un pago' : 'Sin descontar']) },
      ]
      if (pagosEx.length) {
        hojas.push({ nombre: 'Extrabajadores', color: '595959', total: [2, 3, 5, 6, 7, 8, 9],
          columnas: [{ n: 'Fecha de pago', fmt: 'fecha' }, { n: 'Persona', ancho: 22 }, { n: 'Facturación neta', fmt: 'money' }, { n: '%', fmt: 'pct', ancho: 8 }, { n: 'Pago base', fmt: 'money' }, { n: 'Bonos', fmt: 'money' }, { n: 'Adelanto', fmt: 'money' }, { n: 'Sanciones', fmt: 'money' }, { n: 'Deuda', fmt: 'money' }, { n: 'Total', fmt: 'money' }, { n: 'Estado', ancho: 12 }, { n: 'Notas', ancho: 50 }],
          filas: pagosEx.slice().sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).map((p) => [p.fecha, nombreC(p.account_id), p.fact_neta == null ? '' : num(p.fact_neta), p.pct == null ? '' : num(p.pct), p.pct != null && p.fact_neta != null ? r2(num(p.fact_neta) * num(p.pct)) : '', num(p.bonos), num(p.adelanto), num(p.penalizacion), num(p.deuda), calcPago(p), p.estado || '', notasDe(p)]) })
        hojas[hojas.length - 1].total = [2, 4, 5, 6, 7, 8, 9]
      }
      await descargarLibro(hojas, `${IG ? 'Pagos-Instagram' : 'Pagos-chatters'}_${hoyArchivo()}.xlsx`)
    } catch (e) {
      setMsg('No se pudo exportar a Excel: ' + (e?.message || e))
    }
    setExportando(false)
  }
  const totalesDia = {}
  filasTabla.forEach((f) => { const t = (totalesDia[f.fecha] = totalesDia[f.fecha] || { total: 0, pagado: 0, n: 0, nPag: 0 }); const v = totalFila(f); t.total = r2(t.total + v); if (filaPagada(f)) { t.pagado = r2(t.pagado + v); t.nPag += 1 } t.n += 1 })
  // pagos de una misma persona y fecha (varios): se marcan como grupo con una barra lateral y líneas más marcadas respecto a los demás
  const mismoPD = (a, b) => !!a && !!b && a.tipo === 'pago' && b.tipo === 'pago' && a.fecha === b.fecha && a.p.account_id === b.p.account_id
  const enGrupo = filasTabla.map((f, i) => f.tipo === 'pago' && (mismoPD(f, filasTabla[i - 1]) || mismoPD(f, filasTabla[i + 1])))
  const lineaGrupo = '1px solid color-mix(in srgb, var(--accent) 50%, var(--border))'
  const barraGrupo = 'inset 3px 0 0 var(--accent)'
  // Barra de cabecera de cada fecha: total a pagar ese día, lo ya pagado y lo que queda (primera fila de cada fecha)
  const cabeceraDia = (fila, idx) => {
    if (idx > 0 && filasTabla[idx - 1].fecha === fila.fecha) return null
    const t = totalesDia[fila.fecha]
    const pend = r2(t.total - t.pagado)
    const todo = t.n > 0 && t.nPag === t.n
    const verde = 'var(--success)'
    const col = todo ? verde : 'var(--accent)'
    const pct = t.total > 0 ? Math.min(100, Math.round((t.pagado / t.total) * 100)) : todo ? 100 : 0
    const Chip = ({ k, v, c, strong }) => <span className="inline-flex items-baseline gap-1.5 rounded-full px-3 py-1 text-xs" style={{ background: `color-mix(in srgb, ${c} 12%, transparent)`, color: c }}>{k}<strong className={`tabular-nums ${strong ? 'text-sm' : ''}`}>{v}</strong></span>
    return (
      <tr data-nube-dia data-nube-estado={todo ? 'pagado' : t.pagado > 0 ? 'parcial' : 'pendiente'}>
        <td colSpan={99} className="px-3 pt-4 pb-1.5">
          <div className="flex items-center gap-3 flex-wrap rounded-xl px-4 py-2" style={{ background: `color-mix(in srgb, ${col} 8%, var(--panel))`, border: `1px solid color-mix(in srgb, ${col} 30%, transparent)` }}>
            <span className="text-sm font-semibold" style={{ color: 'var(--text)' }}>☁ {fmtF(fila.fecha)}</span>
            <Chip k="Total a pagar" v={money(t.total)} c="var(--accent)" strong />
            {todo
              ? <Chip k="✓" v="Pagado" c={verde} strong />
              : <>
                  {t.pagado > 0 && <Chip k="Pagado" v={'−' + money(t.pagado)} c={verde} />}
                  <Chip k="Pendiente" v={money(pend)} c="var(--gold)" strong />
                </>}
            <span className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t.nPag} de {t.n} {t.n === 1 ? 'pagado' : 'pagados'}
              <span className="inline-block w-24 h-1.5 rounded-full overflow-hidden" style={{ background: 'color-mix(in srgb, var(--text-muted) 25%, transparent)' }}><span className="block h-full" style={{ width: pct + '%', background: verde }} /></span>
            </span>
          </div>
        </td>
      </tr>
    )
  }

  return (
    <div className="fechas-visibles">
      <PageHeader
        title={IG ? 'Pagos de Instagram' : 'Pagos a chatters'}
        subtitle={IG ? 'Registro de lo pagado al personal de Instagram (asistentes y managers). Mismo sistema que en chatting: pagos, calendario, bonos, adelantos, managers y tareas.' : 'Registro de lo pagado a cada chatter. Introduces la facturación de Infloww y el pago se calcula solo con la misma fórmula del Excel.'}
        action={<div className="flex flex-wrap gap-2"><Button variant="ghost" onClick={abrirResumen} disabled={cargando} data-resumen-abrir style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent)' }}>💰 Resumen de pagos pendientes</Button>{!IG && <Button variant="ghost" onClick={() => setInflowwAbierto(true)} data-infloww-abrir style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>🔗 Infloww</Button>}<Button variant="ghost" onClick={exportarExcel} disabled={cargando || exportando} data-exportar-pagos style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>{exportando ? '⏳ Preparando Excel…' : '⬇ Exportar todo a Excel'}</Button><Button onClick={() => nuevoPago()} disabled={!cuentas.length}>+ Registrar pago</Button></div>}
      />

      {msg && <p className="text-sm mb-3" style={{ color: 'var(--danger)' }}>{msg}</p>}

      <div className="flex flex-wrap gap-2 mb-4">
        {[['pagos', 'Pagos'], ['calendario', 'Calendario'], ['bonos', 'Bonos'], ['adelantos', 'Adelantos'], ['managers', 'Pago de managers'], ['tareas', 'Pago por tareas'], ['extrabajadores', 'Pagos de extrabajadores' + (pagosEx.length ? ` (${pagosEx.length})` : '')]].map(([k, t]) => (
          <button key={k} onClick={() => { if (k === 'pagos') refrescarMgr(); setVista(k) }} className="px-4 py-1.5 rounded-md text-sm font-medium"
            style={{ background: vista === k ? 'var(--accent)' : 'var(--panel-alt)', color: vista === k ? '#000' : 'var(--text)', border: '1px solid ' + (vista === k ? 'var(--accent)' : 'var(--border)') }}>{t}</button>
        ))}
      </div>

      {vista === 'tareas' ? (
        <TareasPagos onCambio={cargar} area={area} />
      ) : vista === 'managers' ? (
        <ManagerPayments roles={rolesManager} area={area} onCambio={refrescarMgr} />
      ) : vista === 'extrabajadores' ? (
        <ExtrabajadoresTab sumTAplicadas={sumTAplicadas} cuentas={cuentasEx} pagos={pagosEx} sel={selEx} setSel={setSelEx} notasDe={notasDe} />
      ) : vista === 'bonos' ? (
        <BonosTab cuentas={cuentas} bonos={bonos} pagos={pagos} onCambio={cargar} area={area} />
      ) : vista === 'adelantos' ? (
        <AdelantosTab cuentas={cuentas} cuotas={cuotas} pagos={pagos} onCambio={cargar} />
      ) : vista === 'calendario' ? (
        <CalendarioTab cuentas={cuentas} pagos={pagos} bonos={bonos} cuotas={cuotas} onRegistrar={nuevoPago} onVerPagos={(id) => { setSel(id); setVista('pagos') }} />
      ) : (<>
      {/* Resumen */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {[
          ['Total pagado', money(r2(resumen.total + resumenTar.pag)), true],
          ['Pagado este mes', money(r2(resumen.mes + resumenTar.mes))],
          ['Pendiente de pago', money(r2(resumen.pendiente + resumenTar.pend))],
          ['Facturación neta registrada', money(resumen.neta)],
        ].map(([t, v, g]) => (
          <Panel key={t} className="p-4">
            <p className="text-xs mb-1" style={lbl}>{t}</p>
            <p className={`text-xl font-display font-semibold tabular-nums ${g ? 'gold-text' : ''}`}>{v}</p>
          </Panel>
        ))}
      </div>

      {cuentas.some((c) => c.pendiente_editar) && (
        <Panel className="p-4 mb-4" style={{ borderColor: 'var(--gold)' }}>
          <p className="text-sm">
            <strong style={{ color: 'var(--gold)' }}>⚠ Pendiente de editar:</strong>{' '}
            {cuentas.filter((c) => c.pendiente_editar).map((c) => c.nombre).join(', ')}
            <span style={lbl}> · Se han dado de alta solos al entrar en activo en el equipo. Ábrelos y completa su % y sus direcciones de cobro.</span>
          </p>
        </Panel>
      )}

      {/* Selector de cuenta */}
      <div className="flex flex-wrap gap-2 mb-4">
        {[{ id: 'todas', nombre: 'Todos' }, ...cuentas].map((c) => {
          const on = sel === c.id
          return (
            <button key={c.id} onClick={() => setSel(c.id)} className="px-3 py-1.5 rounded-full text-sm"
              style={{ background: on ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, color: on ? 'var(--accent)' : 'var(--text)', opacity: c.activa === false ? 0.55 : 1 }}>
              {c.pendiente_editar && <span title="Pendiente de editar" style={{ color: 'var(--gold)' }}>⚠ </span>}{c.nombre}
            </button>
          )
        })}
      </div>

      {/* Ficha de la cuenta */}
      {cuentaSel && (
        <Panel className="p-4 mb-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <p className="font-medium">{cuentaSel.nombre}{cuentaSel.activa === false && <span className="text-xs ml-2" style={lbl}>(inactiva)</span>}</p>
              <p className="text-xs mt-1" style={lbl}>
                Inicio: {cuentaSel.fecha_inicio ? fmtF(cuentaSel.fecha_inicio) : '—'} · % habitual: {Math.round(num(cuentaSel.pct_defecto) * 100)}% ·
                Usuario del CRM: {perfiles.find((p) => p.id === cuentaSel.profile_id)?.full_name || 'sin enlazar'}
              </p>
            </div>
            <div className="flex gap-3 text-xs">
              <button onClick={() => editarCuenta(cuentaSel)} className="hover:underline" style={{ color: 'var(--accent)' }}>Editar cuenta</button>
              <button onClick={() => borrarCuenta(cuentaSel)} className="hover:underline" style={{ color: 'var(--danger)' }}>Eliminar</button>
            </div>
          </div>
          {cuentaSel.pendiente_editar && (
            <div className="mt-3 flex items-center gap-3 flex-wrap rounded-md px-3 py-2 text-sm" style={{ background: 'color-mix(in srgb, var(--gold) 14%, transparent)', border: '1px solid var(--gold)' }}>
              <span>⚠ <strong>Pendiente de editar</strong>: cuenta creada automáticamente. Revisa el % y añade sus direcciones de cobro.</span>
              <Button variant="ghost" onClick={() => editarCuenta(cuentaSel)}>Editar ahora</Button>
            </div>
          )}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {WALLETS.filter(([, , dir, qr]) => cuentaSel[dir] || cuentaSel[qr]).map(([k, etiqueta, dir, qr]) => (
              <div key={k} className="flex items-center gap-3 text-xs rounded-md px-2.5 py-2" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                {cuentaSel[qr] && (
                  <button type="button" onClick={() => setQrGrande({ src: cuentaSel[qr], titulo: `${cuentaSel.nombre} · ${etiqueta}`, cuentaId: cuentaSel.id })} title="Ampliar QR" className="shrink-0 rounded" style={{ background: '#fff', padding: 2 }}>
                    <img src={cuentaSel[qr]} alt={`QR ${etiqueta}`} style={{ width: 64, height: 64, objectFit: 'contain', display: 'block' }} />
                  </button>
                )}
                <div className="min-w-0 flex-1">
                  <span style={lbl} className="block mb-1">{etiqueta}</span>
                  {cuentaSel[dir] ? (
                    <div className="flex items-center gap-2"><code className="truncate flex-1">{cuentaSel[dir]}</code><CopyButton text={cuentaSel[dir]} label="Copiar" /></div>
                  ) : <span style={lbl}>Sin dirección escrita</span>}
                </div>
              </div>
            ))}
            {WALLETS.every(([, , dir, qr]) => !cuentaSel[dir] && !cuentaSel[qr]) && <p className="text-xs" style={lbl}>Sin direcciones guardadas.</p>}
          </div>
        </Panel>
      )}

      {/* Formulario de cuenta */}
      {cform && (
        <Panel className="p-5 mb-4">
          <p className="text-sm font-medium mb-3">{cform.id ? 'Editar cuenta' : 'Nueva cuenta de pago'}</p>
          <form onSubmit={guardarCuenta} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className="text-xs block mb-1" style={lbl}>Nombre</label><Input value={cform.nombre} onChange={(e) => setCform({ ...cform, nombre: e.target.value })} required /></div>
            <div><label className="text-xs block mb-1" style={lbl}>Usuario del CRM (para que vea sus pagos)</label>
              <Select value={cform.profile_id} onChange={(e) => setCform({ ...cform, profile_id: e.target.value })}>
                <option value="">Sin enlazar</option>
                {perfiles.filter((p) => !/\(extrabajador\)\s*$/i.test(p.full_name || '') || p.id === cform.profile_id).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </Select></div>
            <div><label className="text-xs block mb-1" style={lbl}>Fecha de inicio</label><Input type="date" value={cform.fecha_inicio || ''} onChange={(e) => setCform({ ...cform, fecha_inicio: e.target.value })} /></div>
            <div><label className="text-xs block mb-1" style={lbl}>% habitual (0.15 = 15 %)</label><Input type="number" step="0.01" value={cform.pct_defecto} onChange={(e) => setCform({ ...cform, pct_defecto: e.target.value })} /></div>
            <div className="sm:col-span-2 rounded-md p-3" style={{ background: 'var(--panel-alt)', border: '1px dashed var(--border)' }}>
              <div className="flex items-center gap-3 flex-wrap">
                <label className="text-sm px-3 py-1.5 rounded-md cursor-pointer font-medium" style={{ background: 'var(--accent)', color: '#000' }}>
                  📷 Subir QR y detectar todo
                  <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await procesarQr(f, null) }} />
                </label>
                <span className="text-xs" style={lbl}>Lee el QR y rellena solo la moneda, la red y la dirección (USDC ETH, USDC BSC, USDT BSC o Binance).</span>
              </div>
              {qrInfo && <p className="text-xs mt-2" style={{ color: qrInfo.ok ? 'var(--success)' : 'var(--gold)' }}>{qrInfo.ok ? '✓ ' : '⚠ '}{qrInfo.texto}</p>}
              {qrPend && (
                <div className="flex gap-2 flex-wrap mt-2">
                  {[['usdc_eth', 'USDC · ETH'], ['usdc_bsc', 'USDC · BSC'], ['usdt_bsc', 'USDT · BSC']].map(([k, t]) => (
                    <button key={k} type="button" onClick={() => aplicarQr(k, qrPend.dato, qrPend.direccion)} className="px-3 py-1.5 rounded-md text-sm" style={{ background: 'var(--panel)', border: '1px solid var(--accent)', color: 'var(--accent)' }}>{t}</button>))}
                </div>
              )}
            </div>
            {WALLETS.map(([k, etiqueta, dir, qr]) => (
              <div key={k}>
                <label className="text-xs block mb-1" style={lbl}>Dirección {etiqueta}</label>
                <Input value={cform[dir] || ''} onChange={(e) => setCform({ ...cform, [dir]: e.target.value })} />
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  {cform[qr] && <img src={cform[qr]} alt={`QR ${etiqueta}`} style={{ width: 72, height: 72, objectFit: 'contain', background: '#fff', borderRadius: 4, padding: 2 }} />}
                  <label className="text-xs px-2.5 py-1 rounded-md cursor-pointer" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--accent)' }}>
                    {cform[qr] ? 'Cambiar QR' : '📷 Subir imagen del QR'}
                    <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                      const f = e.target.files?.[0]; e.target.value = ''
                      if (!f) return
                      await procesarQr(f, k)
                    }} />
                  </label>
                  {cform[qr] && <button type="button" className="text-xs hover:underline" style={{ color: 'var(--danger)' }} onClick={() => setCform({ ...cform, [qr]: null })}>Quitar QR</button>}
                </div>
              </div>
            ))}
            <label className="text-sm flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={cform.activa} onChange={(e) => setCform({ ...cform, activa: e.target.checked })} /> Cuenta activa</label>
            <div className="sm:col-span-2 flex flex-wrap gap-2"><Button type="submit">Guardar cuenta</Button><Button type="button" variant="ghost" onClick={() => setCform(null)}>Cancelar</Button></div>
          </form>
        </Panel>
      )}

      {/* Formulario de pago */}
      {form && (
        <Panel className="p-5 mb-4">
          <p className="text-sm font-medium mb-3">{editId ? 'Editar pago' : 'Registrar pago'}</p>
          <form onSubmit={guardarPago}>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div><label className="text-xs block mb-1" style={lbl}>{IG ? 'Persona' : 'Chatter'}</label>
                <Select value={form.account_id} onChange={(e) => alCambiarCuenta(e.target.value)} required>
                  {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </Select></div>
              <div><label className="text-xs block mb-1" style={lbl}>Fecha del pago</label><Input type="date" value={form.fecha} onChange={(e) => alCambiarFecha(e.target.value)} required /></div>
              <div><label className="text-xs block mb-1" style={lbl}>Periodo desde (fecha y hora)</label><div className="flex gap-2"><Input data-periodo-desde type="date" value={form.periodo_desde || ''} onChange={(e) => setF({ periodo_desde: e.target.value, periodo_desde_hora: e.target.value ? (form.periodo_desde_hora || '00:00') : '' })} /><Input data-periodo-desde-hora type="time" step="60" value={form.periodo_desde_hora || ''} disabled={!form.periodo_desde} onChange={(e) => setF({ periodo_desde_hora: e.target.value })} style={{ maxWidth: 120 }} title="Hora exacta de inicio (opcional)" /></div></div>
              <div><label className="text-xs block mb-1" style={lbl}>Periodo hasta (fecha y hora)</label><div className="flex gap-2"><Input data-periodo-hasta type="date" value={form.periodo_hasta || ''} min={form.periodo_desde || undefined} onChange={(e) => setF({ periodo_hasta: e.target.value, periodo_hasta_hora: e.target.value ? (form.periodo_hasta_hora || '23:59') : '' })} /><Input data-periodo-hasta-hora type="time" step="60" value={form.periodo_hasta_hora || ''} disabled={!form.periodo_hasta} onChange={(e) => setF({ periodo_hasta_hora: e.target.value })} style={{ maxWidth: 120 }} title="Hora exacta de fin (opcional)" /></div></div>
              {!IG && (() => {
                const c = cuentas.find((x) => x.id === form.account_id)
                const claveAhora = [form.account_id, form.periodo_desde, form.periodo_hasta, form.periodo_desde_hora, form.periodo_hasta_hora].join('|')
                const R = inflowwRes
                const v = R?.ventas, hr = R?.horas
                const dinero = (n) => '$' + fmtNum(n)
                return (
                  <div className="col-span-2 lg:col-span-4 rounded-lg p-3" style={{ background: 'var(--panel-alt)', border: '1px dashed var(--border)' }} data-infloww-bloque>
                    {!c?.infloww_employee_id ? (
                      <p className="text-xs" style={lbl}>🔗 Este chatter no está enlazado con Infloww. Pulsa «🔗 Infloww» arriba para enlazarlo y poder traer sus ventas y horas del periodo.</p>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-3">
                          <Button type="button" variant="ghost" onClick={traerDeInfloww} disabled={R?.cargando} data-infloww-traer style={{ border: '1px solid var(--accent)', color: 'var(--accent)' }}>{R?.cargando ? 'Leyendo Infloww…' : '⬇ Traer ventas y horas de Infloww'}</Button>
                          <span className="text-xs" style={lbl}>Rellena la facturación del periodo con los datos de Infloww. No se guarda nada hasta que pulses «Guardar».</span>
                        </div>
                        {R?.error && <p className="text-sm mt-2" style={{ color: 'var(--danger)' }} data-infloww-error>{R.error}</p>}
                        {v && hr && (
                          <div className="mt-3 text-sm space-y-2" data-infloww-resultado>
                            {R.clave !== claveAhora && <p className="text-xs" style={{ color: 'var(--gold)' }}>⚠ El periodo o el chatter han cambiado desde esta consulta: vuelve a pulsar «Traer» para actualizar.</p>}
                            <p><strong>Ventas Infloww</strong> {fmtF(R.desde)} → {fmtF(R.hasta)} (días completos): <strong className="gold-text" data-infloww-total>{dinero(v.total)}</strong>{v.moneda && v.moneda !== 'USD' ? <span style={{ color: 'var(--danger)' }}> · moneda {v.moneda}, no dólares</span> : ''}</p>
                            <p className="text-xs" style={lbl}>PPV {dinero(v.ppv)} · Propinas {dinero(v.propinas)} · Masivos {dinero(v.masivos + v.masivos_prioritarios)} · Directos {dinero(v.directos)}</p>
                            <p><strong>Horas fichadas</strong> (periodo exacto, hora de Madrid): <strong data-infloww-horas>{fmtNum(hr.horas)} h</strong>{hr.abiertos > 0 ? <span className="text-xs" style={{ color: 'var(--gold)' }}> · incluye {hr.abiertos} turno sin cerrar (cuenta hasta ahora)</span> : ''}</p>
                            <div className="flex flex-wrap gap-2">
                              <button type="button" data-infloww-usar-bruta onClick={() => alCambiarBruta(fmtNum(v.total))} className="text-xs px-2.5 py-1 rounded-full" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Usar {dinero(v.total)} como facturación bruta</button>
                              <button type="button" data-infloww-usar-neta onClick={() => alCambiarNeta(fmtNum(v.total))} className="text-xs px-2.5 py-1 rounded-full" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Usar {dinero(v.total)} como facturación neta</button>
                              <button type="button" data-infloww-notas onClick={() => setF({ notas: ((form.notas ? form.notas + ' · ' : '') + `Infloww: ${fmtNum(hr.horas)} h fichadas`) })} className="text-xs px-2.5 py-1 rounded-full" style={{ border: '1px solid var(--border)', color: 'var(--text-muted)' }}>Anotar las horas en las notas</button>
                            </div>
                            <p className="text-[11px]" style={lbl}>Infloww no indica si su cifra es bruta o neta (depende de tu configuración de ventas): compárala con un día que conozcas antes de fiarte. Las ventas se piden por días completos; las horas usan las horas exactas del periodo.</p>
                            <details className="text-xs" style={lbl}><summary className="cursor-pointer">Ver las ventas día a día</summary>
                              <div className="mt-1 grid grid-cols-2 sm:grid-cols-4 gap-x-4">{v.dias.map((d) => <span key={d.fecha}>{fmtF(d.fecha)}: {dinero(d.total)}</span>)}</div></details>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )
              })()}
              <div><label className="text-xs block mb-1" style={lbl}>Facturación bruta ($)</label><MoneyInput value={form.bruta} onChange={(e) => alCambiarBruta(e.target.value)} /></div>
              <div><label className="text-xs block mb-1" style={lbl}>Facturación neta ($) · bruta −20 %</label><MoneyInput value={form.neta} onChange={(e) => alCambiarNeta(e.target.value)} /></div>
              <div><label className="text-xs block mb-1" style={lbl}>% para el chatter (0.15)</label><Input type="number" step="0.01" value={form.pct} onChange={(e) => setF({ pct: e.target.value })} /></div>
              <div><label className="text-xs block mb-1" style={lbl}>Bonos (+)</label><MoneyInput value={form.bonos} onChange={(e) => setF({ bonos: e.target.value })} /></div>
              <div><label className="text-xs block mb-1" style={lbl}>Adelanto pagado (+)</label><MoneyInput value={form.adelanto} onChange={(e) => setF({ adelanto: e.target.value })} />
                </div>
              <div><label className="text-xs block mb-1" style={lbl}>Sanciones (se descuenta)</label><MoneyInput value={form.penalizacion} onChange={(e) => setF({ penalizacion: e.target.value })} /></div>
              <div><label className="text-xs block mb-1" style={lbl}>Deuda a descontar (se resta)</label><MoneyInput value={form.deuda} onChange={(e) => setF({ deuda: e.target.value })} /></div>
              <div><label className="text-xs block mb-1" style={lbl}>Estado</label>
                <Select value={form.estado} onChange={(e) => setF({ estado: e.target.value })}><option>Pendiente</option><option>Pagado</option></Select>
                <p className="text-[11px] mt-1" style={lbl}>Se guarda Pendiente hasta que confirmes el pago.</p></div>
              <div className="col-span-2"><label className="text-xs block mb-1" style={lbl}>Notas</label><Input value={form.notas} onChange={(e) => setF({ notas: e.target.value })} placeholder="Notas propias (los bonos y sanciones se añaden solos)" /></div>
            </div>
            {num(form.adelanto) > 0 && (!editId || num(form.adelanto) !== form.adelantoOriginal) && (
              <Fraccionador total={num(form.adelanto)} fechaBase={form.fecha} ancla={anclaPagos(pagos)} n={Number(form.cuotasN) || 2}
                setN={(k) => setF({ cuotasN: k })} filas={form.cuotasFilas} setFilas={(f) => setF({ cuotasFilas: f })} />
            )}
            {(() => {
              const pd = pendientesDe(form.account_id, form.fecha, editId)
              if (!pd.bonos.length && !pd.sanciones.length && !pd.cuotas.length && !pd.tareas.length) return null
              return (
                <div className="mt-4 grid gap-4 lg:grid-cols-3 sm:grid-cols-2">
                  {pd.bonos.length > 0 && (
                    <div className="rounded-md p-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                      <p className="text-xs font-medium mb-2" style={{ color: 'var(--accent)' }}>Bonos que le corresponden en este pago</p>
                      {pd.bonos.map((b) => (
                        <label key={b.id} className="flex items-center gap-2 text-sm py-0.5 cursor-pointer">
                          <input type="checkbox" checked={form.selB.includes(b.id)} onChange={() => alternarBono(b)} />
                          <span className="flex-1">{b.nombre} <span className="text-xs" style={lbl}>· cobro {fmtF(b.fecha_cobro)}</span>{b.created_at && <span className="block text-[11px]" style={lbl}>Añadido el {fmtAlta(b.created_at)}</span>}</span>
                          <strong className="tabular-nums">+{money(b.monto)}</strong>
                        </label>
                      ))}
                    </div>
                  )}
                  {pd.tareas.length > 0 && (
                    <div className="rounded-md p-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                      <p className="text-xs font-medium mb-2" style={{ color: 'var(--accent)' }}>Pago por tareas (va en su columna «Tareas» y se suma al total, no a los bonos)</p>
                      {pd.tareas.map((x) => (
                        <label key={x.id} className="flex items-center gap-2 text-sm py-0.5 cursor-pointer">
                          <input type="checkbox" checked={(form.selT || []).includes(x.id)} onChange={() => alternarTarea(x)} />
                          <span className="flex-1">{x.titulo} <span className="text-xs" style={lbl}>· día de pago {fmtF(x.fecha_pago)}</span></span>
                          <strong className="tabular-nums">+{money(x.monto)}</strong>
                        </label>
                      ))}
                    </div>
                  )}
                  {pd.cuotas.length > 0 && (
                    <div className="rounded-md p-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                      <p className="text-xs font-medium mb-2" style={{ color: 'var(--gold)' }}>Cuotas de adelantos a descontar</p>
                      {pd.cuotas.map((x) => {
                        const o = pagos.find((p) => p.id === x.origen_id)
                        return (
                          <label key={x.id} className="flex items-center gap-2 text-sm py-0.5 cursor-pointer">
                            <input type="checkbox" checked={form.selC.includes(x.id)} onChange={() => alternarCuota(x)} />
                            <span className="flex-1">Cuota {x.num}/{x.total}{o ? ` del adelanto del ${fmtF(o.fecha)}` : ''} <span className="text-xs" style={lbl}>· prevista {fmtF(x.fecha_prevista)}</span></span>
                            <strong className="tabular-nums" style={{ color: 'var(--danger)' }}>−{money(x.monto)}</strong>
                          </label>
                        )
                      })}
                    </div>
                  )}
                  {pd.sanciones.length > 0 && (
                    <div className="rounded-md p-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                      <p className="text-xs font-medium mb-2" style={{ color: 'var(--danger)' }}>Sanciones a descontar</p>
                      {pd.sanciones.map((x) => (
                        <label key={x.id} className="flex items-start gap-2 text-sm py-0.5 cursor-pointer">
                          <input type="checkbox" className="mt-1" checked={form.selS.includes(x.id)} onChange={() => alternarSancion(x)} />
                          <span className="flex-1">{x.motivo} <span className="text-xs" style={lbl}>· {fmtF(x.fecha)}{pd.ultimo && x.fecha <= pd.ultimo && !editId ? ' · anterior al último pago' : ''}</span></span>
                          <strong className="tabular-nums" style={{ color: 'var(--danger)' }}>{num(x.monto) ? '−' + money(x.monto).replace('−', '') : 'sin importe'}</strong>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )
            })()}
            {(() => {
              const c = cuentaDe(form.account_id)
              return c && !c.profile_id ? <p className="text-xs mt-3" style={lbl}>Esta cuenta no está enlazada a un usuario del CRM, así que no se le pueden aplicar sanciones automáticamente. Enlázala en «Editar cuenta».</p> : null
            })()}
            <div className="flex items-center gap-3 mt-4 flex-wrap">
              <Button type="submit">{editId ? 'Guardar cambios' : 'Guardar pago'}</Button>
              <Button type="button" variant="ghost" onClick={() => { setForm(null); setEditId(null); setMsg('') }}>Cancelar</Button>
              <span className="ml-auto text-sm">Pago {IG ? 'a la persona' : 'al chatter'}: <strong className="gold-text text-base tabular-nums">{money(previo)}</strong></span>
            </div>
          </form>
        </Panel>
      )}

      {/* Tabla */}
      <Panel>
        {cargando ? <p className="p-6 text-sm" style={lbl}>Cargando…</p> : filasTabla.length === 0 ? (
          <p className="p-6 text-sm text-center" style={lbl}>No hay pagos registrados{cuentaSel ? ' para esta cuenta' : ''}.</p>
        ) : (
          <>
          <BarraHorizontalArriba destino={tablaPagosRef} revision={filasTabla.length + '|' + sel} />
          <div ref={tablaPagosRef} className="tabla-pagos-scroll" data-tabla-pagos style={{ overflow: 'scroll', maxHeight: '60vh', minHeight: 320 }}>
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10" style={{ background: 'var(--panel)' }}>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  {['Fecha', ...(sel === 'todas' ? [IG ? 'Persona' : 'Chatter'] : []), 'Bruta', 'Neta', '%', 'Pago base', 'Bonos', 'Adelanto', 'Sanciones', 'Deuda', 'Manager', 'Tareas', 'Total', 'Estado', 'Notas', ''].map((h) => (
                    <th key={h} className="px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap" style={lbl}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filasTabla.map((fila, idx) => {
                  const cabDia = cabeceraDia(fila, idx)
                  const filaEl = (() => {
                  const celda = (v) => (num(v) ? money(v) : <span style={lbl}>—</span>)
                  // la línea es algo más gruesa cuando el siguiente pago es de otra fecha
                  const sig = filasTabla[idx + 1]
                  const cambiaFecha = !!sig && sig.fecha !== fila.fecha
                  const sigRep = !!sig && sig.tipo === 'pago' && fila.tipo === 'pago' && sig.fecha === fila.fecha && sig.p.account_id === fila.p.account_id
                  const ant0 = filasTabla[idx - 1]
                  const llevaSuma = fila.tipo === 'pago' && !!ant0 && ant0.tipo === 'pago' && ant0.fecha === fila.fecha && ant0.p.account_id === fila.p.account_id && !sigRep
                  const bordeFila = llevaSuma ? '1px dashed color-mix(in srgb, var(--text-muted) 45%, transparent)' : cambiaFecha ? '3px solid color-mix(in srgb, var(--text-muted) 55%, var(--border))' : (!sigRep && enGrupo[idx + 1]) ? lineaGrupo : sigRep ? '1px dashed color-mix(in srgb, var(--text-muted) 45%, transparent)' : '1px solid var(--border)'
                  const celdaMgr = (f, enPago = false, conBoton = false) => {
                    if (!f) return <span style={lbl}>—</span>
                    return (
                      <div className="leading-tight min-w-[150px]" title={`Periodo ${fmtF(f.pr.desde)} → ${fmtF(f.pr.hasta)}`}>
                        <span className="font-semibold tabular-nums" style={{ color: 'var(--accent)' }}>{money(f.total)}</span>
                        <span className="block text-[11px]" style={lbl}>{fmtF(f.pr.desde)} → {fmtF(f.pr.hasta)}{f.sumaT ? ` · +${money(f.sumaT)} tareas` : ''}</span>
                        {conBoton && !f.p
                          ? <button type="button" onClick={() => marcarManagerPagado(f)} data-marcar-manager-pagado-celda className="mt-1 text-xs px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>✓ Marcar como pagado</button>
                          : <span className="block text-[11px]" style={{ color: f.p || enPago ? 'var(--success)' : 'var(--gold)' }}>{f.p ? '✓ pagado' : enPago ? '✓ incluido en el Total' : 'pendiente'}</span>}
                      </div>
                    )
                  }
                  const celdaTar = (info) => {
                    if (!info || (!info.incl.length && !info.pend.length)) return <span style={lbl}>—</span>
                    return (
                      <div className="leading-tight min-w-[150px]">
                        {info.pend.map((t) => <span key={t.id} className="block text-[11px]"><span className="font-semibold tabular-nums">{money(t.monto)}</span> {t.titulo} <span style={{ color: 'var(--success)' }}>· ✓ incluido en el Total</span></span>)}
                        {info.incl.map((t) => <span key={t.id} className="block text-[11px]"><span className="font-semibold tabular-nums">{money(t.monto)}</span> {t.titulo} <span style={{ color: 'var(--success)' }}>· ✓ incluido en el Total</span></span>)}
                      </div>
                    )
                  }
                  if (fila.tipo === 'tar') {
                    const pagadas = fila.lista.every((t) => t.pagado_at)
                    return (
                      <tr key={'t' + fila.pid + fila.fecha} style={{ borderBottom: bordeFila, background: 'color-mix(in srgb, var(--gold) 5%, transparent)' }}>
                        <td className="px-3 py-2.5 whitespace-nowrap">{fmtF(fila.fecha)}</td>
                        {sel === 'todas' && <td className="px-3 py-2.5 whitespace-nowrap">{perfiles.find((x) => x.id === fila.pid)?.full_name ? <Nombre id={fila.pid} n={perfiles.find((x) => x.id === fila.pid).full_name} /> : '—'}</td>}
                        {Array.from({ length: 8 }, (_, i) => <td key={i} className="px-3 py-2.5" style={lbl}>—</td>)}
                        <td className="px-3 py-2.5" style={lbl}>—</td>
                        <td className="px-3 py-2.5">
                          <div className="leading-tight min-w-[150px]">{fila.lista.map((t) => <span key={t.id} className="block text-[11px]"><span className="font-semibold tabular-nums" style={{ color: 'var(--accent)' }}>{money(t.monto)}</span> {t.titulo} <span style={{ color: t.pagado_at ? 'var(--success)' : 'var(--gold)' }}>· {t.pagado_at ? '✓ pagada' : 'pendiente de pago'}</span></span>)}</div>
                        </td>
                        <td className="px-3 py-2.5 tabular-nums font-semibold gold-text whitespace-nowrap">{money(sumaT(fila.lista))}</td>
                        <td className="px-3 py-2.5" data-estado-tareas={pagadas ? 'pagado' : 'pendiente'}>
                          {pagadas
                            ? <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'color-mix(in srgb, var(--success) 15%, transparent)', color: 'var(--success)' }}>Pagado</span>
                            : <button onClick={() => marcarTareasPagadas(fila)} title="Marcar como pagado" data-marcar-tareas-pagadas className="text-xs px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Pendiente ✓</button>}
                        </td>
                        <td className="px-3 py-2.5 text-xs" style={lbl}>—</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs"><button onClick={() => setEdModal({ tipo: 'tar', ids: fila.lista.map((t) => t.id) })} data-editar-solo-tareas className="hover:underline mr-3" style={{ color: 'var(--accent)' }}>Editar</button><button onClick={() => abrirVistaChatter(null, null, fila)} data-ver-como-chatter className="hover:underline" style={{ color: 'var(--accent)' }}>Ver</button></td>
                      </tr>
                    )
                  }
                  if (fila.tipo === 'mgr') {
                    const f = fila.f
                    return (
                      <tr key={'m' + f.mg.id + f.pr.pago} style={{ borderBottom: bordeFila, background: 'color-mix(in srgb, var(--accent) 5%, transparent)' }}>
                        <td className="px-3 py-2.5 whitespace-nowrap">{fmtF(f.pr.pago)}</td>
                        {sel === 'todas' && <td className="px-3 py-2.5 whitespace-nowrap"><Nombre id={f.mg.id} n={f.mg.full_name} /></td>}
                        {Array.from({ length: 8 }, (_, i) => <td key={i} className="px-3 py-2.5" style={lbl}>—</td>)}
                        <td className="px-3 py-2.5">{celdaMgr(f, true, true)}</td>
                        <td className="px-3 py-2.5" data-mgr-tareas>{tarMgr(f).length === 0 ? <span style={lbl}>—</span> : (
                          <div className="leading-tight min-w-[150px]">{tarMgr(f).map((t) => <span key={t.id} className="block text-[11px]"><span className="font-semibold tabular-nums" style={{ color: 'var(--accent)' }}>{money(t.monto)}</span> {t.titulo} <span style={{ color: t.pagado_at ? 'var(--success)' : 'var(--success)' }}>· {t.pagado_at ? '✓ pagada' : '✓ incluida en el Total'}</span></span>)}</div>)}</td>
                        <td className="px-3 py-2.5 tabular-nums font-semibold gold-text whitespace-nowrap">{money(totalFila(fila))}{tarMgr(f).length > 0 && <span className="block text-[11px] font-normal" style={lbl}>manager {money(f.total)} + tareas {money(sumaT(tarMgr(f)))}</span>}</td>
                        <td className="px-3 py-2.5" data-estado-manager={f.p ? 'pagado' : 'pendiente'}>
                          {f.p
                            ? <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'color-mix(in srgb, var(--success) 15%, transparent)', color: 'var(--success)' }}>Pagado</span>
                            : <button onClick={() => marcarManagerPagado(f)} title="Marcar como pagado (pago de manager y sus tareas)" data-marcar-manager-pagado className="text-xs px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Pendiente ✓</button>}
                        </td>
                        <td className="px-3 py-2.5 text-xs" style={lbl}>—</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-xs"><button onClick={() => setEdModal({ tipo: 'mgr', mgId: f.mg.id, orig: f.orig })} data-editar-solo-manager className="hover:underline mr-3" style={{ color: 'var(--accent)' }}>Editar</button><button onClick={() => abrirVistaChatter(null, f)} data-ver-como-chatter className="hover:underline" style={{ color: 'var(--accent)' }}>Ver</button></td>
                      </tr>
                    )
                  }
                  const p = fila.p
                  const ant = filasTabla[idx - 1]
                  const repetido = !!ant && ant.tipo === 'pago' && ant.fecha === fila.fecha && ant.p.account_id === p.account_id
                  const perfilId = cuentaDe(p.account_id)?.profile_id
                  const esMgr = !!perfilId && idsManager.has(perfilId)
                  const fm = esMgr ? mgrDeP(perfilId, p) : null
                  const ti = tareasInfo.porPago[p.id]
                  const bExtra = bonosExtraDe(p)
                  const tPend = r2((ti ? sumaT(ti.pend) : 0) + sumaT(bExtra))
                  return (
                    <tr key={p.id} style={{ borderBottom: bordeFila }}>
                      <td className="px-3 py-2.5 whitespace-nowrap" data-pago-repetido={repetido ? '1' : undefined} data-grupo-pagos={enGrupo[idx] ? '1' : undefined} style={enGrupo[idx] ? { boxShadow: barraGrupo } : undefined}>{repetido ? <span style={lbl} title="Otro pago de la misma persona y fecha">↳</span> : fmtF(p.fecha)}{textoPeriodo(p) && <span className="block text-[11px]" style={lbl} data-periodo-tabla>{textoPeriodo(p)}</span>}</td>
                      {sel === 'todas' && <td className="px-3 py-2.5 whitespace-nowrap">{repetido ? <span style={lbl}>↳</span> : cuentaDe(p.account_id)?.nombre}</td>}
                      <td className="px-3 py-2.5 tabular-nums">{celda(p.fact_bruta)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{celda(p.fact_neta)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{p.pct != null ? Math.round(num(p.pct) * 100) + '%' : '—'}</td>
                      <td className="px-3 py-2.5 tabular-nums" title="Facturación neta × porcentaje">{p.pct != null && p.fact_neta != null ? money(r2(num(p.fact_neta) * num(p.pct))) : <span style={lbl}>—</span>}</td>
                      <td className="px-3 py-2.5 tabular-nums">{celda(Math.max(0, r2(num(p.bonos) - sumTAplicadas(p.id))))}{bExtra.map((b) => <span key={b.id} className="block text-[11px]"><span className="font-semibold">+{money(b.monto)}</span> {b.nombre} <span style={{ color: 'var(--success)' }}>· ✓ incluido en el Total</span></span>)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{celda(p.adelanto)}</td>
                      <td className="px-3 py-2.5 tabular-nums" style={{ color: num(p.penalizacion) ? 'var(--danger)' : undefined }}>{celda(p.penalizacion)}</td>
                      <td className="px-3 py-2.5 tabular-nums" style={{ color: num(p.deuda) ? 'var(--danger)' : undefined }}>{celda(p.deuda)}</td>
                      <td className="px-3 py-2.5" style={esMgr ? undefined : { background: 'color-mix(in srgb, var(--text-muted) 8%, transparent)' }} title={esMgr ? undefined : 'Esta persona no es manager'}>
                        {esMgr ? celdaMgr(fm, true) : <span style={{ ...lbl, opacity: 0.5 }}>🔒</span>}
                      </td>
                      <td className="px-3 py-2.5">{celdaTar(ti)}</td>
                      <td className="px-3 py-2.5 tabular-nums font-semibold gold-text whitespace-nowrap" title={`Pago ${money(calcPago(p))}${fm ? ` + manager ${money(fm.total)}` : ''}${tPend ? ` + tareas ${money(tPend)}` : ''}`}>{money(r2(calcPago(p) + (fm ? fm.total : 0) + tPend))}</td>
                      <td className="px-3 py-2.5">
                        {p.estado === 'Pagado'
                          ? <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'color-mix(in srgb, var(--success) 15%, transparent)', color: 'var(--success)' }}>Pagado</span>
                          : <button onClick={() => marcarPagado(p)} title="Marcar como pagado" className="text-xs px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Pendiente ✓</button>}
                      </td>
                      <td className="px-3 py-2.5 text-xs" style={lbl}>{(() => { const n = notasDe(p); if (!n) return null; return <span className="flex items-center gap-1.5 max-w-[240px]"><span className="truncate" title={n}>{n}</span>{n.length > 34 && <button type="button" data-notas-ver-mas onClick={() => setNotaAbierta({ titulo: `${cuentaDe(p.account_id)?.nombre || ''} · ${fmtF(p.fecha)}`, texto: n })} className="whitespace-nowrap hover:underline shrink-0" style={{ color: 'var(--accent)' }}>Ver más</button>}</span> })()}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-xs">
                        <button onClick={() => abrirVistaChatter(p)} data-ver-como-chatter className="hover:underline mr-3" style={{ color: 'var(--accent)' }} title="Ver el desglose tal como lo verá el chatter">Ver</button>
                        <button onClick={() => editarPago(p)} className="hover:underline mr-3" style={{ color: 'var(--accent)' }}>Editar</button>
                        <button onClick={() => nuevoPago(p.fecha, p.account_id)} className="hover:underline mr-3" style={{ color: 'var(--accent)' }} data-otro-pago title="Añadir otro pago de esta persona en la misma fecha (pagos fraccionados)">+ Otro pago</button>
                        <button onClick={() => borrarPago(p)} style={{ color: 'var(--danger)' }}>✕</button>
                      </td>
                    </tr>
                  )
                  })()
                  // varios pagos de la misma persona y fecha: tras el último, fila con la suma de todos ellos
                  const mismo = mismoPD
                  let filaSuma = null
                  if (fila.tipo === 'pago' && mismo(filasTabla[idx - 1], fila) && !mismo(fila, filasTabla[idx + 1])) {
                    const grupo = [fila]
                    for (let j = idx - 1; j >= 0 && mismo(filasTabla[j], fila); j--) grupo.unshift(filasTabla[j])
                    const sumaG = r2(grupo.reduce((t, g) => t + totalFila(g), 0))
                    const nPag = grupo.filter((g) => g.p.estado === 'Pagado').length
                    const antesTotal = 11 + (sel === 'todas' ? 1 : 0)
                    filaSuma = (
                      <tr data-suma-mismo-dia style={{ borderBottom: filasTabla[idx + 1] && filasTabla[idx + 1].fecha !== fila.fecha ? '3px solid color-mix(in srgb, var(--text-muted) 55%, var(--border))' : filasTabla[idx + 1] ? lineaGrupo : '1px solid var(--border)', background: 'color-mix(in srgb, var(--accent) 6%, transparent)' }}>
                        <td colSpan={antesTotal} className="px-3 py-2 text-xs text-right" style={{ ...lbl, boxShadow: barraGrupo }}>
                          Suma de {grupo.length} pagos{sel === 'todas' ? ` de ${cuentaDe(fila.p.account_id)?.nombre || ''}` : ''} · {fmtF(fila.fecha)}
                        </td>
                        <td className="px-3 py-2 tabular-nums font-bold gold-text whitespace-nowrap" data-suma-mismo-dia-total title="Suma del Total de todos los pagos de esta persona en esta fecha">{money(sumaG)}</td>
                        <td colSpan={3} className="px-3 py-2 text-xs whitespace-nowrap" style={lbl}>{nPag === grupo.length ? '✓ todos pagados' : `${nPag}/${grupo.length} pagados`}<button type="button" data-resumen-junto onClick={() => abrirJunto(fila.p.account_id, fila.fecha)} className="ml-3 hover:underline" style={{ color: 'var(--accent)' }}>Ver resumen completo</button></td>
                      </tr>
                    )
                  }
                  return <Fragment key={idx + '|' + fila.fecha}>{cabDia}{filaEl}{filaSuma}</Fragment>
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Panel>
      </>)}
      {inflowwAbierto && <InflowwPanel cuentas={cuentas} onCerrar={() => setInflowwAbierto(false)} onCambio={cargar} />}
      {resumenAbierto && (() => {
        // Todo lo que queda por pagar, de todas las personas (sin depender de la cuenta seleccionada), agrupado por persona
        // Solo fechas pasadas o de hoy: lo que vence en el futuro no se muestra aquí
        const hoyRes = hoyISO()
        const pendientes = armarFilas('todas', pagos).filter((f) => f.fecha <= hoyRes && !filaPagada(f) && totalFila(f) > 0)
        const grupos = new Map()
        pendientes.forEach((f) => {
          let cuenta = null, perfilId = null
          if (f.tipo === 'pago') { cuenta = cuentaDe(f.p.account_id) || null; perfilId = cuenta?.profile_id || null }
          else { perfilId = f.tipo === 'mgr' ? f.f.mg.id : f.pid; cuenta = cuentas.find((c) => c.profile_id === perfilId) || null }
          const clave = perfilId ? 'p:' + perfilId : 'c:' + (cuenta?.id || (f.tipo === 'pago' ? f.p.account_id : '?'))
          if (!grupos.has(clave)) {
            const cs = perfilId ? cuentas.filter((c) => c.profile_id === perfilId) : (cuenta ? [cuenta] : [])
            grupos.set(clave, { clave, nombre: cs[0]?.nombre || perfiles.find((x) => x.id === perfilId)?.full_name || '(sin cuenta)', cuentas: cs, filas: [], total: 0 })
          }
          const g = grupos.get(clave); g.filas.push(f); g.total = r2(g.total + totalFila(f))
        })
        const lista = [...grupos.values()].sort((a, b) => b.total - a.total)
        const totalGeneral = r2(lista.reduce((t, g) => t + g.total, 0))
        const propsTarjeta = (f) => {
          if (f.tipo === 'tar') return { p: { id: 'tar-' + f.pid + f.fecha, account_id: null, fecha: f.fecha, fact_neta: 0, pct: 0, bonos: 0, adelanto: 0, penalizacion: 0, deuda: 0, estado: 'Pendiente' }, mgr: null, tareasPend: f.lista, sintetico: true }
          if (f.tipo === 'mgr') return { p: { id: 'mgr-' + f.f.mg.id + f.f.pr.pago, account_id: null, fecha: f.f.pr.pago, fact_neta: 0, pct: 0, bonos: 0, adelanto: 0, penalizacion: 0, deuda: 0, estado: 'Pendiente' }, mgr: resumenMgr(f.f), tareasPend: [], sintetico: true }
          const perfilId = cuentaDe(f.p.account_id)?.profile_id
          const fm = perfilId && idsManager.has(perfilId) ? mgrDeP(perfilId, f.p) : null
          return { p: f.p, mgr: resumenMgr(fm), tareasPend: extrasDe(f.p), sintetico: false }
        }
        const copiar = (clave, texto) => { if (navigator.clipboard) navigator.clipboard.writeText(texto); setCopiadoRes(clave); setTimeout(() => setCopiadoRes((c) => (c === clave ? '' : c)), 1500) }
        return (
          <div onClick={() => setResumenAbierto(false)} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.75)' }} data-resumen-modal>
            <div className="rounded-lg overflow-hidden flex flex-col" style={{ background: 'var(--panel)', border: '1px solid var(--border)', width: 'min(97vw, 1100px)', maxHeight: '94vh' }} onClick={(e) => e.stopPropagation()}>
              <div className="px-4 py-3 flex items-center gap-3 flex-wrap" style={{ borderBottom: '1px solid var(--border)' }}>
                <div>
                  <p className="text-base font-semibold">💰 Resumen de pagos pendientes</p>
                  <p className="text-xs" style={lbl}>Lo que queda por pagar a cada persona (fechas de hoy o anteriores), con su desglose y dónde pagarle.</p>
                </div>
                <div className="ml-auto text-right">
                  <p className="text-xs" style={lbl}>Total pendiente ({lista.length} {lista.length === 1 ? 'persona' : 'personas'})</p>
                  <p className="text-lg font-semibold gold-text tabular-nums" data-resumen-total>{money(totalGeneral)}</p>
                </div>
                <button onClick={() => setResumenAbierto(false)} title="Cerrar" data-resumen-cerrar className="text-lg px-2" style={lbl}>✕</button>
              </div>
              <div className="p-4 space-y-4 overflow-y-auto">
                {msg && <p className="text-sm" style={{ color: 'var(--danger)' }}>{msg}</p>}
                {lista.length === 0 && <p className="text-sm" style={lbl} data-resumen-vacio>✓ No hay pagos pendientes.</p>}
                {lista.map((g) => {
                  const wallets = g.cuentas.flatMap((c) => WALLETS.filter(([, , dir, qr]) => c[dir] || c[qr]).map(([k, etiqueta, dir, qr]) => ({ id: c.id + k, etiqueta, direccion: c[dir], qr: c[qr] })))
                  return (
                    <div key={g.clave} data-resumen-persona={g.nombre} className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
                      <div className="px-3 py-2 flex items-center gap-3 flex-wrap" style={{ background: 'var(--panel-alt)', borderBottom: '1px solid var(--border)' }}>
                        <p className="text-sm font-semibold">{g.nombre}</p>
                        <span className="text-xs" style={lbl}>{g.filas.length} {g.filas.length === 1 ? 'pago pendiente' : 'pagos pendientes'}</span>
                        <span className="ml-auto text-base font-semibold gold-text tabular-nums" data-resumen-persona-total>{money(g.total)}</span>
                        <button type="button" disabled={qrPagando} data-resumen-pagar-persona onClick={() => pagarFilasQr(g.filas, `¿Marcar como pagado TODO lo pendiente (${money(g.total)}, ${g.filas.length} ${g.filas.length === 1 ? 'pago' : 'pagos'}) a ${g.nombre}?`)}
                          className="rounded px-2.5 py-1 text-xs font-semibold" style={{ background: 'var(--accent)', color: '#000', opacity: qrPagando ? 0.6 : 1 }}>{qrPagando ? 'Guardando…' : '✓ Marcar todo como pagado'}</button>
                      </div>
                      <div className="p-3 grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))' }}>
                        <div>
                          {(() => {
                            const cnt = new Map()
                            g.filas.forEach((f) => { if (f.tipo === 'pago') { const k = f.p.account_id + '|' + f.fecha; cnt.set(k, (cnt.get(k) || 0) + 1) } })
                            return [...cnt.entries()].filter(([, n]) => n > 1).map(([k]) => {
                              const [acc, fec] = k.split('|'); const total = pagos.filter((q) => q.account_id === acc && q.fecha === fec).length
                              return <button key={k} type="button" data-resumen-junto-persona onClick={() => abrirJunto(acc, fec)} className="mb-2 mr-2 rounded px-2.5 py-1 text-xs font-semibold" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>📋 Ver resumen completo de los {total} pagos del {fmtF(fec)}</button>
                            })
                          })()}
                          {g.filas.map((f, i) => (
                            <div key={i} data-resumen-fila>
                              <TarjetaPagoChatter {...propsTarjeta(f)} bonos={bonos} sanciones={sanciones} cuotas={cuotas} tareas={tareasPrev || tareas} pagos={pagos} abiertoInicial />
                              {g.filas.length > 1 && (
                                <div className="-mt-1 mb-3 text-right">
                                  <button type="button" disabled={qrPagando} data-resumen-pagar-fila onClick={() => pagarFilasQr([f], `¿Marcar como pagado ${money(totalFila(f))} a ${g.nombre} (${fmtF(f.fecha)})?`)}
                                    className="rounded px-2.5 py-1 text-xs" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', opacity: qrPagando ? 0.6 : 1 }}>✓ Solo este pago ({fmtF(f.fecha)})</button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                        <div>
                          <p className="text-xs font-semibold mb-2">Dónde pagarle</p>
                          {wallets.length === 0 && <p className="text-xs rounded px-2 py-1.5" style={{ color: 'var(--danger)', border: '1px solid var(--danger)' }} data-resumen-sin-metodo>⚠ No tiene ninguna dirección de cobro guardada (se añade en su cuenta, al editarla).</p>}
                          <div className="space-y-2">
                            {wallets.map((w) => (
                              <div key={w.id} data-resumen-wallet className="rounded-md p-2 flex gap-2" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                                {w.qr && <button type="button" onClick={() => setQrResumen({ src: w.qr, titulo: `${g.nombre} · ${w.etiqueta}`, direccion: w.direccion, clave: g.clave, nombre: g.nombre })} title="Ampliar QR" className="rounded shrink-0" style={{ background: '#fff', padding: 2, height: 'fit-content' }}><img src={w.qr} alt={`QR ${w.etiqueta}`} style={{ width: 72, height: 72, objectFit: 'contain', display: 'block' }} /></button>}
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold">{w.etiqueta}</p>
                                  {w.direccion ? <p className="text-xs break-all" style={{ fontFamily: 'monospace', color: 'var(--text-muted)' }}>{w.direccion}</p> : <p className="text-xs" style={lbl}>Solo QR (sin dirección escrita)</p>}
                                  {w.direccion && <button type="button" data-resumen-copiar onClick={() => copiar(w.id, w.direccion)} className="text-[11px] mt-0.5" style={{ color: 'var(--accent)' }}>{copiadoRes === w.id ? '✓ Copiada' : 'Copiar dirección'}</button>}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
            {qrResumen && (
              <div onClick={(e) => { e.stopPropagation(); setQrResumen(null) }} className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.8)' }}>
                <div className="rounded-lg p-4" style={{ background: 'var(--panel)', border: '1px solid var(--border)', maxHeight: '94vh', overflowY: 'auto', maxWidth: '96vw' }} onClick={(e) => e.stopPropagation()}>
                  <p className="text-sm mb-1 text-center">{qrResumen.titulo}</p>
                  {qrResumen.direccion && <p className="text-xs mb-3 break-all text-center mx-auto" style={{ color: 'var(--text-muted)', maxWidth: 440, fontFamily: 'monospace' }}>{qrResumen.direccion}</p>}
                  <div className="flex flex-wrap gap-4 justify-center items-start">
                    <img src={qrResumen.src} alt="QR" style={{ width: 'min(88vw, 440px)', background: '#fff', padding: 8, borderRadius: 6 }} />
                    {(() => {
                      // Lo que queda por pagar a esta persona, fecha a fecha, con el botón para confirmar el pago
                      const gq = lista.find((x) => x.clave === qrResumen.clave)
                      const porF = {}
                      ;(gq ? gq.filas : []).forEach((f) => {
                        const x = (porF[f.fecha] = porF[f.fecha] || { pago: 0, manager: 0, extras: 0, total: 0, filas: [], accs: new Set() }); const pt = partesFila(f); x.filas.push(f)
                        x.pago = r2(x.pago + pt.pago); x.manager = r2(x.manager + pt.manager); x.extras = r2(x.extras + pt.extras); x.total = r2(x.total + totalFila(f)); if (f.tipo === 'pago') x.accs.add(f.p.account_id)
                      })
                      const fs = Object.keys(porF).sort()
                      const suma = r2(fs.reduce((t, d) => t + porF[d].total, 0))
                      return (
                        <div className="text-left rounded-lg p-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', minWidth: 250, maxWidth: 340, flex: '1 1 250px' }} data-resumen-qr-pendientes>
                          <p className="text-sm font-medium mb-2">💸 Lo que tienes que pagar</p>
                          {fs.length === 0 ? <p className="text-sm" style={{ color: 'var(--success)' }}>✓ No queda nada pendiente.</p> : (
                            <>
                              {fs.map((d) => {
                                const x = porF[d]; const nPag = x.filas.filter((f) => f.tipo === 'pago').length
                                const det = [x.pago > 0 && `pago ${money(x.pago)}`, x.manager > 0 && `manager ${money(x.manager)}`, x.extras > 0 && `tareas/bonos ${money(x.extras)}`].filter(Boolean)
                                return (
                                  <div key={d} className="py-1.5" style={{ borderTop: '1px solid var(--border)' }} data-resumen-qr-fecha={d}>
                                    <div className="flex items-baseline justify-between gap-3">
                                      <span className="text-sm">{fmtF(d)}{nPag > 1 && <span className="text-[11px] ml-1.5" style={lbl}>{nPag} pagos</span>}</span>
                                      <strong className="tabular-nums gold-text">{money(x.total)}</strong>
                                    </div>
                                    {det.length > 1 && <p className="text-[11px]" style={lbl}>{det.join(' · ')}</p>}
                                    <div className="flex gap-2 flex-wrap mt-1">
                                      <button type="button" data-resumen-qr-pagar-fecha={d} disabled={qrPagando} onClick={() => pagarFilasQr(x.filas, `¿Marcar como pagado ${money(x.total)} a ${qrResumen.nombre} (${fmtF(d)})?`)}
                                        className="text-xs px-2.5 py-1 rounded-full whitespace-nowrap" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', opacity: qrPagando ? 0.6 : 1 }}>{qrPagando ? 'Guardando…' : '✓ Marcar como pagado'}</button>
                                      {nPag > 1 && [...x.accs][0] && <button type="button" data-resumen-qr-junto onClick={() => abrirJunto([...x.accs][0], d)} className="text-xs px-2.5 py-1 rounded-full whitespace-nowrap" style={{ color: 'var(--accent)', border: '1px solid var(--accent)' }}>📋 Resumen completo</button>}
                                    </div>
                                  </div>
                                )
                              })}
                              <div className="flex items-baseline justify-between pt-2 mt-1" style={{ borderTop: '2px solid var(--border)' }}>
                                <span className="text-sm font-medium">Total pendiente</span><strong className="tabular-nums text-base gold-text" data-resumen-qr-total>{money(suma)}</strong>
                              </div>
                              {fs.length > 1 && (
                                <button type="button" data-resumen-qr-pagar-todo disabled={qrPagando} onClick={() => pagarFilasQr(fs.flatMap((d) => porF[d].filas), `¿Marcar como pagado TODO lo pendiente (${money(suma)}, ${fs.length} fechas) a ${qrResumen.nombre}?`)}
                                  className="mt-2 w-full text-sm px-3 py-1.5 rounded-md font-medium" style={{ background: 'var(--accent)', color: '#fff', opacity: qrPagando ? 0.6 : 1 }}>{qrPagando ? 'Guardando…' : `✓ Marcar todo como pagado (${money(suma)})`}</button>
                              )}
                            </>
                          )}
                        </div>
                      )
                    })()}
                  </div>
                  <div className="mt-3 text-center"><Button variant="ghost" onClick={() => setQrResumen(null)}>Cerrar</Button></div>
                </div>
              </div>
            )}
          </div>
        )
      })()}
      {edModal?.tipo === 'mgr' && <ManagerPayments roles={rolesManager} area={area} onCambio={refrescarMgr} modal={edModal} onCerrar={() => { setEdModal(null); cargar() }} />}
      {edModal?.tipo === 'tar' && <TareasPagos area={area} onCambio={cargar} modal={edModal} onCerrar={() => { setEdModal(null); cargar() }} />}
      {notaAbierta && (
        <div onClick={() => setNotaAbierta(null)} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }} data-notas-modal>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-xl p-5" style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}>
            <p className="text-sm font-semibold mb-2">Notas · {notaAbierta.titulo}</p>
            <ul className="text-sm space-y-1.5 max-h-[60vh] overflow-y-auto" style={{ color: 'var(--text)' }}>{notaAbierta.texto.split(' · ').map((t, i) => <li key={i}>{t}</li>)}</ul>
            <div className="mt-4 text-right"><Button variant="ghost" onClick={() => setNotaAbierta(null)}>Cerrar</Button></div>
          </div>
        </div>
      )}
      {junto && (() => {
        const delDia = pagos.filter((q) => q.account_id === junto.account_id && q.fecha === junto.fecha).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id)))
        const cu = cuentaDe(junto.account_id)
        const items = delDia.map((q) => { const pf = cu?.profile_id; const fm = pf && idsManager.has(pf) ? mgrDeP(pf, q) : null; return { p: q, mgr: resumenMgr(fm), tareasPend: extrasDe(q) } })
        return (
          <div onClick={() => setJunto(null)} className="fixed inset-0 z-[70] flex items-start justify-center p-4 overflow-y-auto" style={{ background: 'rgba(0,0,0,0.75)' }} data-junto-modal>
            <div className="w-full max-w-xl my-6" onClick={(e) => e.stopPropagation()}>
              <p className="text-sm mb-3 text-center" style={{ color: '#fff' }}>👁 Así lo verá <strong>{cu?.nombre || 'la persona'}</strong></p>
              {tareasPrev === null ? <p className="text-sm text-center" style={{ color: '#fff' }}>Cargando…</p>
                : <ResumenPagosJuntos items={items} fecha={junto.fecha} bonos={bonos} sanciones={sanciones} cuotas={cuotas} tareas={tareasPrev} pagos={pagos} abiertoInicial />}
              <div className="text-center"><Button variant="ghost" onClick={() => setJunto(null)} style={{ background: 'var(--panel)' }}>Cerrar</Button></div>
            </div>
          </div>
        )
      })()}
      {verComoChatter && (
        <div onClick={() => setVerComoChatter(null)} className="fixed inset-0 z-50 flex items-start justify-center p-4 overflow-y-auto" style={{ background: 'rgba(0,0,0,0.75)' }} data-vista-chatter>
          <div className="w-full max-w-xl my-6" onClick={(e) => e.stopPropagation()}>
            <p className="text-sm mb-3 text-center" style={{ color: '#fff' }}>👁 Así lo verá <strong>{verComoChatter.nombre || 'el chatter'}</strong>{verComoChatter.p.estado !== 'Pagado' ? ' (este pago aún está pendiente)' : ''}</p>
            <TarjetaPagoChatter p={verComoChatter.p} bonos={bonos} sanciones={sanciones} cuotas={cuotas} tareas={tareasPrev || tareas} pagos={pagos} abiertoInicial mgr={verComoChatter.mgr} tareasPend={verComoChatter.tareasPend} sintetico={verComoChatter.sintetico} />
            <div className="text-center"><Button variant="ghost" onClick={() => setVerComoChatter(null)} style={{ background: 'var(--panel)' }}>Cerrar</Button></div>
          </div>
        </div>
      )}
      {qrGrande && (
        <div onClick={() => setQrGrande(null)} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.75)' }}>
          <div className="rounded-lg p-4" style={{ background: 'var(--panel)', border: '1px solid var(--border)', maxHeight: '94vh', overflowY: 'auto', maxWidth: '96vw' }} onClick={(e) => e.stopPropagation()}>
            <p className="text-sm mb-3 text-center">{qrGrande.titulo}</p>
            <div className="flex flex-wrap gap-4 justify-center items-start">
              <img src={qrGrande.src} alt="QR" style={{ width: 'min(88vw, 440px)', background: '#fff', padding: 8, borderRadius: 6 }} />
              {qrGrande.cuentaId && (() => {
                // Lo que queda por pagar a esta persona, fecha a fecha (pago + manager + tareas y bonos de ese día)
                const porFecha = {}
                filasTabla.forEach((f) => {
                  if (filaPagada(f)) return
                  const t = totalFila(f); if (!(t > 0)) return
                  const x = (porFecha[f.fecha] = porFecha[f.fecha] || { pago: 0, manager: 0, extras: 0, total: 0, filas: [] }); const pt = partesFila(f); x.filas.push(f)
                  x.pago = r2(x.pago + pt.pago); x.manager = r2(x.manager + pt.manager); x.extras = r2(x.extras + pt.extras); x.total = r2(x.total + t)
                })
                const fechas = Object.keys(porFecha).sort()
                const suma = r2(fechas.reduce((s, d) => s + porFecha[d].total, 0))
                return (
                  <div className="text-left rounded-lg p-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', minWidth: 250, maxWidth: 340, flex: '1 1 250px' }} data-qr-pendientes>
                    <p className="text-sm font-medium mb-2">💸 Pendiente de pago</p>
                    {fechas.length === 0 ? <p className="text-sm" style={{ color: 'var(--success)' }}>✓ No tiene nada pendiente.</p> : (
                      <>
                        {fechas.map((d) => {
                          const x = porFecha[d]
                          const det = [x.pago > 0 && `pago ${money(x.pago)}`, x.manager > 0 && `manager ${money(x.manager)}`, x.extras > 0 && `tareas/bonos ${money(x.extras)}`].filter(Boolean)
                          return (
                            <div key={d} className="py-1.5" style={{ borderTop: '1px solid var(--border)' }} data-qr-fecha={d}>
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="text-sm">{fmtF(d)}</span>
                                <strong className="tabular-nums gold-text">{money(x.total)}</strong>
                              </div>
                              {det.length > 1 && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{det.join(' · ')}</p>}
                              <button type="button" data-qr-pagar-fecha={d} disabled={qrPagando} onClick={() => pagarFilasQr(x.filas, `¿Marcar como pagado ${money(x.total)} a ${qrGrande.titulo.split(' · ')[0]} (${fmtF(d)})?`)}
                                className="mt-1 text-xs px-2.5 py-1 rounded-full whitespace-nowrap" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', opacity: qrPagando ? 0.6 : 1 }}>{qrPagando ? 'Guardando…' : '✓ Marcar como pagado'}</button>
                            </div>
                          )
                        })}
                        <div className="flex items-baseline justify-between pt-2 mt-1" style={{ borderTop: '2px solid var(--border)' }}>
                          <span className="text-sm font-medium">Total pendiente</span><strong className="tabular-nums text-base gold-text" data-qr-total>{money(suma)}</strong>
                        </div>
                        {fechas.length > 1 && (
                          <button type="button" data-qr-pagar-todo disabled={qrPagando} onClick={() => pagarFilasQr(fechas.flatMap((d) => porFecha[d].filas), `¿Marcar como pagado TODO lo pendiente (${money(suma)}, ${fechas.length} fechas) a ${qrGrande.titulo.split(' · ')[0]}?`)}
                            className="mt-2 w-full text-sm px-3 py-1.5 rounded-md font-medium" style={{ background: 'var(--accent)', color: '#fff', opacity: qrPagando ? 0.6 : 1 }}>{qrPagando ? 'Guardando…' : `✓ Marcar todo como pagado (${money(suma)})`}</button>
                        )}
                      </>
                    )}
                  </div>
                )
              })()}
            </div>
            <div className="mt-3 text-center"><Button variant="ghost" onClick={() => setQrGrande(null)}>Cerrar</Button></div>
          </div>
        </div>
      )}
    </div>
  )
}

// =====================================================================================
// PAGOS DE EXTRABAJADORES: histórico de quienes se han dado de baja en Equipo (solo lectura)
// =====================================================================================
function ExtrabajadoresTab({ cuentas, pagos, sel, setSel, notasDe, sumTAplicadas = () => 0 }) {
  const lbl = { color: 'var(--text-muted)' }
  const cuentaDe = (id) => cuentas.find((c) => c.id === id)
  const lista = pagos.filter((p) => sel === 'todas' || p.account_id === sel)
  const pagado = r2(lista.filter((p) => p.estado === 'Pagado').reduce((t, p) => t + calcPago(p), 0))
  const pendiente = r2(lista.filter((p) => p.estado !== 'Pagado').reduce((t, p) => t + calcPago(p), 0))
  if (!cuentas.length) return <Panel className="p-6 text-sm text-center" style={lbl}>Aún no hay extrabajadores. Cuando elimines a un trabajador en Equipo, sus pagos quedarán guardados aquí.</Panel>
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-4">
        {[{ id: 'todas', nombre: 'Todos' }, ...cuentas].map((c) => {
          const on = sel === c.id
          return (
            <button key={c.id} onClick={() => setSel(c.id)} className="px-3 py-1.5 rounded-full text-sm"
              style={{ background: on ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, color: on ? 'var(--accent)' : 'var(--text)' }}>
              {String(c.nombre).replace(/\s*\(extrabajador\)\s*$/i, '')}
            </button>
          )
        })}
      </div>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <Panel className="p-4"><p className="text-xs mb-1" style={lbl}>Total pagado</p><p className="text-xl font-display font-semibold gold-text tabular-nums">{money(pagado)}</p></Panel>
        <Panel className="p-4"><p className="text-xs mb-1" style={lbl}>Pendiente</p><p className="text-xl font-display font-semibold tabular-nums">{money(pendiente)}</p></Panel>
      </div>
      <Panel>
        {lista.length === 0 ? <p className="p-6 text-sm text-center" style={lbl}>Sin pagos registrados.</p> : (
          <ScrollSuperior>
            <table className="w-full text-sm">
              <thead><tr style={{ borderBottom: '1px solid var(--border)' }}>
                {['Fecha', ...(sel === 'todas' ? ['Extrabajador'] : []), 'Bruta', 'Neta', '%', 'Pago base', 'Bonos', 'Adelanto', 'Sanciones', 'Deuda', 'Pago', 'Estado', 'Notas'].map((h) => (
                  <th key={h} className="px-3 py-2.5 text-left text-xs font-medium whitespace-nowrap" style={lbl}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {lista.map((p, idx) => {
                  const celda = (v) => (num(v) ? money(v) : <span style={lbl}>—</span>)
                  const sig = lista[idx + 1]
                  return (
                    <tr key={p.id} style={{ borderBottom: sig && sig.fecha !== p.fecha ? '3px solid color-mix(in srgb, var(--text-muted) 55%, var(--border))' : '1px solid var(--border)' }}>
                      <td className="px-3 py-2.5 whitespace-nowrap">{fmtF(p.fecha)}</td>
                      {sel === 'todas' && <td className="px-3 py-2.5 whitespace-nowrap">{String(cuentaDe(p.account_id)?.nombre || '').replace(/\s*\(extrabajador\)\s*$/i, '')}</td>}
                      <td className="px-3 py-2.5 tabular-nums">{celda(p.fact_bruta)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{celda(p.fact_neta)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{p.pct != null ? Math.round(num(p.pct) * 100) + '%' : '—'}</td>
                      <td className="px-3 py-2.5 tabular-nums" title="Facturación neta × porcentaje">{p.pct != null && p.fact_neta != null ? money(r2(num(p.fact_neta) * num(p.pct))) : <span style={lbl}>—</span>}</td>
                      <td className="px-3 py-2.5 tabular-nums">{celda(Math.max(0, r2(num(p.bonos) - sumTAplicadas(p.id))))}</td>
                      <td className="px-3 py-2.5 tabular-nums">{celda(p.adelanto)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{celda(p.penalizacion)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{celda(p.deuda)}</td>
                      <td className="px-3 py-2.5 tabular-nums font-semibold gold-text whitespace-nowrap">{money(calcPago(p))}</td>
                      <td className="px-3 py-2.5 text-xs">{p.estado}</td>
                      <td className="px-3 py-2.5 text-xs max-w-[320px]" style={lbl}>{notasDe(p)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </ScrollSuperior>
        )}
      </Panel>
    </div>
  )
}

// =====================================================================================
// ADELANTOS: seguimiento de las cuotas pendientes de descontar
// =====================================================================================
function AdelantosTab({ cuentas, cuotas, pagos, onCambio }) {
  const lbl = { color: 'var(--text-muted)' }
  const cuentaDe = (id) => cuentas.find((c) => c.id === id)
  const activas = cuentas.filter((c) => c.activa !== false)
  const ancla = useMemo(() => anclaPagos(pagos), [pagos])
  const [abierto, setAbierto] = useState(false)
  const [cuenta, setCuenta] = useState('')
  const [fecha, setFecha] = useState(hoyISO())
  const [monto, setMonto] = useState('')
  const [nota, setNota] = useState('')
  const [n, setN] = useState(2)
  const [filas, setFilas] = useState([])
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)

  // agrupa las cuotas por adelanto (el pago donde se entregó, o el adelanto creado a mano)
  const grupos = useMemo(() => {
    const m = {}
    cuotas.forEach((x) => { const k = x.origen_id || x.adelanto_id || x.id; (m[k] = m[k] || []).push(x) })
    return Object.entries(m).map(([clave, cs]) => {
      const o = pagos.find((p) => p.id === clave)
      const ordenadas = cs.sort((a, b) => a.num - b.num)
      return { clave, o, cs: ordenadas, total: r2(cs.reduce((t, x) => t + num(x.monto), 0)), fechaAdelanto: o?.fecha || cs[0].fecha_adelanto || cs[0].created_at?.slice(0, 10) || '', nota: cs[0].nota || '' }
    }).sort((a, b) => (b.fechaAdelanto || '').localeCompare(a.fechaAdelanto || ''))
  }, [cuotas, pagos])
  const porRecuperar = r2(cuotas.filter((x) => !x.aplicado_en).reduce((t, x) => t + num(x.monto), 0))

  async function crear(e) {
    e.preventDefault(); setError('')
    const total = num(monto)
    if (!cuenta) { setError('Elige al chatter.'); return }
    if (!(total > 0)) { setError('Indica el importe del adelanto.'); return }
    if (!filas.length || Math.abs(sumaCuotas(filas) - r2(total)) > 0.011) { setError('Las cuotas deben sumar exactamente el importe del adelanto.'); return }
    if (filas.some((f) => !f.fecha || !(num(f.monto) > 0))) { setError('Cada cuota necesita fecha e importe.'); return }
    setGuardando(true)
    const gid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : null
    const rows = [...filas].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((f, i) => ({
      account_id: cuenta, origen_id: null, adelanto_id: gid, fecha_adelanto: fecha, nota: nota.trim() || null,
      num: i + 1, total: filas.length, monto: num(f.monto), fecha_prevista: f.fecha,
    }))
    const { error: err } = await supabase.from('payout_advance_installments').insert(rows)
    setGuardando(false)
    if (err) { setError(/adelanto_id|fecha_adelanto|nota|null value|origen_id/.test(err.message || '') ? 'Falta ejecutar la migración 62 en Supabase (adelantos manuales).' : 'No se pudo guardar: ' + err.message); return }
    setMonto(''); setNota(''); setFilas([]); setN(2); setAbierto(false); onCambio()
  }
  async function cancelarPendientes(g) {
    if (!confirm('¿Cancelar las cuotas pendientes de este adelanto? Las ya descontadas se mantienen.')) return
    const q = supabase.from('payout_advance_installments').delete().is('aplicado_en', null)
    await (g.cs[0].origen_id ? q.eq('origen_id', g.cs[0].origen_id) : g.cs[0].adelanto_id ? q.eq('adelanto_id', g.cs[0].adelanto_id) : q.eq('id', g.cs[0].id))
    onCambio()
  }
  // ---- editar un adelanto junto con sus cuotas ----
  const [edit, setEdit] = useState(null) // { clave, fecha, nota, filas:[{id, monto, fecha, aplicado}], esPago }
  const [errEdit, setErrEdit] = useState('')
  // una cuota está bloqueada si ya se descontó o si en su fecha ya hay un pago de esa persona marcado como Pagado
  // Bloqueada: su fecha ya tiene un pago Pagado; o ya está descontada en un pago que ya está Pagado. Si está descontada en un pago aún pendiente, se puede editar.
  const pagoDe = (id) => pagos.find((p) => p.id === id)
  const cuotaBloqueada = (x) => (x.aplicado_en ? (pagoDe(x.aplicado_en)?.estado !== 'Pendiente') : fechaPagada(x))
  const fechaPagada = (x) => pagos.some((p) => p.account_id === x.account_id && p.fecha === x.fecha_prevista && p.estado === 'Pagado')
  const fechaPagadaDe = (accountId, f) => pagos.some((p) => p.account_id === accountId && p.fecha === f && p.estado === 'Pagado')
  function abrirEdicion(g) {
    setErrEdit('')
    setEdit({ clave: g.clave, esPago: !!g.o, fecha: g.fechaAdelanto || hoyISO(), nota: g.nota || '', filas: g.cs.map((x) => ({ id: x.id, monto: String(x.monto), fecha: x.fecha_prevista || '', aplicado: cuotaBloqueada(x), aplicadoEn: x.aplicado_en || null, montoOrig: num(x.monto), motivo: x.aplicado_en ? 'Descontada en un pago ya pagado' : 'Su fecha ya está pagada', num: x.num })) })
  }
  const setFilaEdit = (i, c) => setEdit((e) => ({ ...e, filas: e.filas.map((f, j) => (j === i ? { ...f, ...c } : f)) }))
  async function guardarEdicion(g) {
    setErrEdit('')
    if (!edit.filas.length) { setErrEdit('El adelanto necesita al menos una cuota.'); return }
    if (edit.filas.some((f) => !f.fecha || !(num(f.monto) > 0))) { setErrEdit('Cada cuota necesita fecha e importe.'); return }
    if (!edit.esPago && !edit.fecha) { setErrEdit('Indica la fecha del adelanto.'); return }
    const mala = edit.filas.find((f) => !f.aplicado && !f.aplicadoEn && fechaPagadaDe(g.cs[0].account_id, f.fecha))
    if (mala) { setErrEdit(`La fecha ${fmtF(mala.fecha)} ya está marcada como pagada: elige otra fecha para esa cuota.`); return }
    setGuardando(true)
    const T = supabase.from('payout_advance_installments')
    const base = g.cs[0]
    const comunes = { fecha_adelanto: edit.esPago ? (g.o?.fecha || edit.fecha) : edit.fecha, nota: edit.nota.trim() || null }
    // orden final: las ya descontadas primero (por su nº), después las pendientes por fecha
    const fijas = edit.filas.filter((f) => f.aplicado).sort((a, b) => a.num - b.num)
    const pend = edit.filas.filter((f) => !f.aplicado).sort((a, b) => a.fecha.localeCompare(b.fecha))
    const orden = [...fijas, ...pend]
    const total = orden.length
    const idsFinales = new Set(orden.filter((f) => f.id).map((f) => f.id))
    const borrarCs = g.cs.filter((x) => !cuotaBloqueada(x) && !idsFinales.has(x.id))
    const borrar = borrarCs.map((x) => x.id)
    // cuotas ya descontadas en un pago aún pendiente: lo que cambie hay que reflejarlo en la «Deuda» de ese pago
    const deltas = {}
    borrarCs.filter((x) => x.aplicado_en).forEach((x) => { deltas[x.aplicado_en] = r2((deltas[x.aplicado_en] || 0) - num(x.monto)) })
    orden.filter((f) => f.id && f.aplicadoEn && !f.aplicado).forEach((f) => { const d = r2(num(f.monto) - f.montoOrig); if (d) deltas[f.aplicadoEn] = r2((deltas[f.aplicadoEn] || 0) + d) })
    let res = []
    if (borrar.length) res.push(await T.delete().in('id', borrar))
    for (let i = 0; i < orden.length; i++) {
      const f = orden[i]
      if (f.id) {
        const cambios = { ...comunes, num: i + 1, total }
        if (!f.aplicado) { cambios.monto = num(f.monto); cambios.fecha_prevista = f.fecha }
        res.push(await T.update(cambios).eq('id', f.id))
      } else {
        res.push(await T.insert({ account_id: base.account_id, origen_id: base.origen_id || null, adelanto_id: base.adelanto_id || null, ...comunes, num: i + 1, total, monto: num(f.monto), fecha_prevista: f.fecha }))
      }
    }
    for (const [pid, d] of Object.entries(deltas)) {
      const pg = pagoDe(pid); if (!pg || !d) continue
      res.push(await supabase.from('chatter_payouts').update({ deuda: -Math.max(0, r2(Math.abs(num(pg.deuda)) + d)) }).eq('id', pid))
    }
    setGuardando(false)
    const fallo = res.find((r) => r && r.error)
    if (fallo) { setErrEdit(/adelanto_id|fecha_adelanto|nota|origen_id/.test(fallo.error.message || '') ? 'Falta ejecutar la migración 62 en Supabase.' : 'No se pudo guardar: ' + fallo.error.message); onCambio(); return }
    setEdit(null); onCambio()
  }
  async function cambiarFecha(x, fecha) {
    if (!fecha) return
    await supabase.from('payout_advance_installments').update({ fecha_prevista: fecha }).eq('id', x.id)
    onCambio()
  }

  return (
    <div>
      <Panel className="p-4 mb-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="text-sm" style={lbl}>Un adelanto se fracciona en cuotas con la fecha que elijas para cada una. Al registrar el pago de esa fecha, la cuota se descuenta sola en «Deuda». También se crean al guardar un pago con «Adelanto».</p>
            <p className="text-sm mt-2">Pendiente por recuperar: <strong className="gold-text tabular-nums">{money(porRecuperar)}</strong></p>
          </div>
          <Button onClick={() => { setAbierto(!abierto); setError(''); if (!cuenta && activas[0]) setCuenta(activas[0].id) }}>{abierto ? 'Cancelar' : '+ Nuevo adelanto'}</Button>
        </div>
      </Panel>

      {abierto && (
        <Panel className="p-5 mb-4">
          <p className="text-sm font-medium mb-3">Nuevo adelanto</p>
          <form onSubmit={crear}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div><label className="text-xs block mb-1" style={lbl}>Chatter</label>
                <Select value={cuenta} onChange={(e) => setCuenta(e.target.value)} required>
                  <option value="">Elegir…</option>
                  {activas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </Select></div>
              <div><label className="text-xs block mb-1" style={lbl}>Fecha del adelanto</label><Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required /></div>
              <div><label className="text-xs block mb-1" style={lbl}>Importe total ($)</label><MoneyInput value={monto} onChange={(e) => setMonto(e.target.value)} required /></div>
              <div><label className="text-xs block mb-1" style={lbl}>Motivo / nota (opcional)</label><Input value={nota} onChange={(e) => setNota(e.target.value)} /></div>
            </div>
            {num(monto) > 0
              ? <Fraccionador total={num(monto)} fechaBase={fecha} ancla={ancla} n={n} setN={setN} filas={filas} setFilas={setFilas} />
              : <p className="text-xs mt-3" style={lbl}>Escribe el importe para elegir en cuántas veces se cobra y en qué fechas.</p>}
            {error && <p className="text-sm mt-3" style={{ color: 'var(--danger)' }}>{error}</p>}
            <div className="mt-4"><Button type="submit" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar adelanto'}</Button></div>
          </form>
        </Panel>
      )}

      {grupos.length === 0 ? <Panel className="p-6 text-sm text-center" style={lbl}>Todavía no hay adelantos. Pulsa «+ Nuevo adelanto» para crear el primero.</Panel> : grupos.map((g) => {
        const pend = g.cs.filter((x) => !x.aplicado_en).length
        return (
          <Panel key={g.clave} className="p-4 mb-3">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
              <p className="text-sm"><strong>{cuentaDe(g.cs[0].account_id)?.nombre}</strong> · adelanto de <strong className="tabular-nums">{money(g.total)}</strong> {g.fechaAdelanto ? <span style={lbl}>el {fmtF(g.fechaAdelanto)}</span> : null}{g.nota ? <span style={lbl}> · {g.nota}</span> : null}</p>
              <div className="flex items-center gap-3">
                <button data-editar-adelanto onClick={() => (edit?.clave === g.clave ? setEdit(null) : abrirEdicion(g))} className="text-xs hover:underline" style={{ color: 'var(--accent)' }}>{edit?.clave === g.clave ? 'Cerrar edición' : 'Editar adelanto y cuotas'}</button>
                {pend > 0 && <button onClick={() => cancelarPendientes(g)} className="text-xs hover:underline" style={{ color: 'var(--danger)' }}>Cancelar cuotas pendientes</button>}
              </div>
            </div>
            {edit?.clave === g.clave && (
              <div data-form-editar-adelanto className="rounded-md p-3 mb-2" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                  <div><label className="text-xs block mb-1" style={lbl}>Fecha del adelanto{edit.esPago ? ' (la del pago donde se entregó)' : ''}</label>
                    <Input type="date" value={edit.fecha} disabled={edit.esPago} onChange={(e) => setEdit({ ...edit, fecha: e.target.value })} /></div>
                  <div><label className="text-xs block mb-1" style={lbl}>Motivo / nota</label><Input value={edit.nota} onChange={(e) => setEdit({ ...edit, nota: e.target.value })} /></div>
                </div>
                {edit.filas.map((f, i) => (
                  <div key={f.id || 'n' + i} className="flex items-center gap-2 py-1 flex-wrap text-sm">
                    <span className="w-16" style={lbl}>Cuota {i + 1}</span>
                    {f.aplicado
                      ? <><span className="tabular-nums w-24">−{money(f.monto)}</span><span className="text-xs" style={{ color: 'var(--success)' }}>{f.motivo || 'Ya descontada'} · no se puede cambiar</span></>
                      : <>
                          <div className="w-32"><MoneyInput value={f.monto} onChange={(e) => setFilaEdit(i, { monto: e.target.value })} /></div>
                          <input type="date" value={f.fecha} onChange={(e) => setFilaEdit(i, { fecha: e.target.value })} className="rounded px-1.5 py-1 text-xs" style={{ background: 'var(--panel)', border: '1px solid var(--border)', color: 'var(--text)' }} />
                          <button type="button" onClick={() => setEdit({ ...edit, filas: edit.filas.filter((_, j) => j !== i) })} className="text-xs hover:underline" style={{ color: 'var(--danger)' }}>Quitar</button>
                          {f.aplicadoEn && <span className="text-xs" style={lbl}>descontada en el pago del {fmtF(pagoDe(f.aplicadoEn)?.fecha)} (aún sin pagar) · se ajusta su «Deuda»</span>}
                        </>}
                  </div>
                ))}
                <div className="flex items-center justify-between flex-wrap gap-2 mt-2">
                  <button type="button" onClick={() => setEdit({ ...edit, filas: [...edit.filas, { id: null, monto: '', fecha: sumarDias(edit.filas.map((f) => f.fecha).filter(Boolean).sort().pop() || hoyISO(), 14), aplicado: false, num: 99 }] })} className="text-xs hover:underline" style={{ color: 'var(--accent)' }}>+ Añadir cuota</button>
                  <p className="text-sm">Total del adelanto: <strong className="tabular-nums gold-text">{money(r2(edit.filas.reduce((t, f) => t + num(f.monto), 0)))}</strong></p>
                </div>
                {edit.esPago && <p className="text-xs mt-2" style={lbl}>Este adelanto se entregó en un pago: si cambias el importe total, recuerda ajustar también el «Adelanto» de ese pago.</p>}
                {errEdit && <p className="text-sm mt-2" style={{ color: 'var(--danger)' }}>{errEdit}</p>}
                <div className="mt-3 flex gap-2"><Button data-guardar-edicion-adelanto onClick={() => guardarEdicion(g)} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar cambios'}</Button><Button type="button" variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button></div>
              </div>
            )}
            {g.cs.map((x) => {
              const ap = x.aplicado_en ? pagos.find((p) => p.id === x.aplicado_en) : null
              return (
                <div key={x.id} className="flex items-center gap-3 py-1.5 text-sm flex-wrap" style={{ borderTop: '1px solid var(--border)' }}>
                  <span style={lbl} className="w-16">Cuota {x.num}/{x.total}</span>
                  <span className="tabular-nums font-medium w-24">−{money(x.monto)}</span>
                  {x.aplicado_en
                    ? <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'color-mix(in srgb, var(--success) 15%, transparent)', color: 'var(--success)' }}>Descontada{ap ? ` · pago ${fmtF(ap.fecha)}` : ''}</span>
                    : <>
                        <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Pendiente</span>
                        <span className="text-xs ml-auto flex items-center gap-1" style={lbl}>prevista
                          {fechaPagada(x) && <span className="text-xs" style={{ color: 'var(--success)' }}>🔒 fecha pagada</span>}
                          <input type="date" disabled={fechaPagada(x)} value={x.fecha_prevista} onChange={(e) => { if (fechaPagadaDe(x.account_id, e.target.value)) { alert('Esa fecha ya está marcada como pagada. Elige otra.'); return } cambiarFecha(x, e.target.value) }} className="rounded px-1.5 py-0.5 text-xs" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }} />
                        </span>
                      </>}
                </div>
              )
            })}
          </Panel>
        )
      })}
    </div>
  )
}

// =====================================================================================
// CALENDARIO: próximos pagos (lunes alternos) y cobro de bonos (días 1 y 16)
// =====================================================================================
function CalendarioTab({ cuentas, pagos, bonos, cuotas, onRegistrar, onVerPagos }) {
  const hoy = hoyISO()
  const ancla = useMemo(() => anclaPagos(pagos), [pagos])
  const [mes, setMes] = useState(() => { const d = aDate(hoy); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [dia, setDia] = useState(null)
  const lbl = { color: 'var(--text-muted)' }
  const activas = cuentas.filter((c) => c.activa !== false)

  const fechasBono = useMemo(() => new Set(bonos.map((b) => b.fecha_cobro)), [bonos])
  const tipoDia = (iso) => ({ pago: esDiaPago(iso, ancla), bono: esDiaBono(iso) || fechasBono.has(iso) })

  // próximas 6 fechas con algo que hacer
  const proximas = useMemo(() => {
    const out = []
    let d = hoy
    for (let i = 0; i < 70 && out.length < 6; i++) {
      const t = { pago: esDiaPago(d, ancla), bono: esDiaBono(d) || fechasBono.has(d) }
      if (t.pago || t.bono) out.push({ fecha: d, ...t })
      d = sumarDias(d, 1)
    }
    return out
  }, [hoy, ancla, fechasBono])

  // celdas del mes (semana empieza en lunes)
  const celdas = useMemo(() => {
    const primero = new Date(mes.getFullYear(), mes.getMonth(), 1)
    const lead = (primero.getDay() + 6) % 7
    const n = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate()
    const arr = Array(lead).fill(null)
    for (let i = 1; i <= n; i++) arr.push(aISO(new Date(mes.getFullYear(), mes.getMonth(), i)))
    while (arr.length % 7) arr.push(null)
    return arr
  }, [mes])

  const pendientes = pagos.filter((p) => p.estado === 'Pendiente')
  const cuentaDe = (id) => cuentas.find((c) => c.id === id)
  const enDias = (iso) => { const n = difDias(iso, hoy); return n === 0 ? 'hoy' : n === 1 ? 'mañana' : n < 0 ? `hace ${-n} d` : `en ${n} días` }

  const det = dia ? tipoDia(dia) : null
  const pagosDia = dia ? pagos.filter((p) => p.fecha === dia) : []
  const bonosDia = dia ? bonos.filter((b) => b.fecha_cobro === dia) : []
  const cuotasDia = dia ? cuotas.filter((x) => x.fecha_prevista === dia && !x.aplicado_en) : []

  return (
    <div>
      {!ancla && <Panel className="p-4 mb-4"><p className="text-sm" style={lbl}>Todavía no hay ningún pago registrado en lunes, así que no se puede calcular el ciclo quincenal. Registra uno y el calendario se generará solo.</p></Panel>}

      {pendientes.length > 0 && (
        <Panel className="p-4 mb-4" style={{ borderColor: 'var(--accent)' }}>
          <p className="text-sm"><strong style={{ color: 'var(--accent)' }}>{pendientes.length} {pendientes.length === 1 ? 'pago pendiente' : 'pagos pendientes'}</strong> de confirmar: {money(pendientes.reduce((t, p) => t + calcPago(p), 0))} en total
            {' '}<span style={lbl}>({pendientes.slice(0, 6).map((p) => `${cuentaDe(p.account_id)?.nombre} ${fmtF(p.fecha)}`).join(' · ')}{pendientes.length > 6 ? '…' : ''})</span></p>
        </Panel>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Panel className="p-4">
          <div className="flex items-center justify-between mb-3">
            <button onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() - 1, 1))} className="px-2 py-1 rounded hover:opacity-70" aria-label="Mes anterior">←</button>
            <p className="font-medium">{NOMBRE_MES[mes.getMonth()]} {mes.getFullYear()}</p>
            <button onClick={() => setMes(new Date(mes.getFullYear(), mes.getMonth() + 1, 1))} className="px-2 py-1 rounded hover:opacity-70" aria-label="Mes siguiente">→</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs mb-1" style={lbl}>{DIAS_SEM.map((d) => <div key={d}>{d}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {celdas.map((iso, i) => {
              if (!iso) return <div key={i} />
              const t = tipoDia(iso)
              const esHoy = iso === hoy
              const on = dia === iso
              return (
                <button key={iso} onClick={() => setDia(on ? null : iso)} className="rounded-md py-2 text-sm flex flex-col items-center gap-1 min-h-[54px]"
                  style={{ background: on ? 'var(--accent-soft)' : t.pago ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : 'var(--panel-alt)', border: `1px solid ${on ? 'var(--accent)' : esHoy ? 'var(--text-muted)' : 'var(--border)'}`, fontWeight: esHoy ? 700 : 400 }}>
                  <span>{Number(iso.slice(8))}</span>
                  <span className="flex gap-1 h-2">
                    {t.pago && <span title="Pago de nómina" style={{ width: 7, height: 7, borderRadius: 4, background: 'var(--accent)' }} />}
                    {t.bono && <span title="Cobro de bonos" style={{ width: 7, height: 7, borderRadius: 4, background: 'var(--success)' }} />}
                  </span>
                </button>
              )
            })}
          </div>
          <div className="flex gap-4 mt-3 text-xs" style={lbl}>
            <span className="flex items-center gap-1.5"><span style={{ width: 7, height: 7, borderRadius: 4, background: 'var(--accent)' }} /> Pago (lunes alternos)</span>
            <span className="flex items-center gap-1.5"><span style={{ width: 7, height: 7, borderRadius: 4, background: 'var(--success)' }} /> Bonos (días 1 y 16)</span>
          </div>
          {ancla && <p className="text-[11px] mt-2" style={lbl}>Ciclo calculado desde el último lunes de pago registrado ({fmtF(ancla)}), cada 14 días.</p>}
        </Panel>

        <div className="space-y-4">
          <Panel className="p-4">
            <p className="text-sm font-medium mb-3">Próximas fechas</p>
            {proximas.length === 0 ? <p className="text-sm" style={lbl}>Sin fechas próximas.</p> : proximas.map((p) => (
              <button key={p.fecha} onClick={() => { setDia(p.fecha); setMes(new Date(aDate(p.fecha).getFullYear(), aDate(p.fecha).getMonth(), 1)) }}
                className="w-full flex items-center gap-2 py-2 text-sm text-left hover:opacity-80" style={{ borderBottom: '1px solid var(--border)' }}>
                <strong className="tabular-nums w-[72px]">{fmtF(p.fecha)}</strong>
                <span className="flex gap-1.5 flex-wrap">
                  {p.pago && <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Pago</span>}
                  {p.bono && <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: 'color-mix(in srgb, var(--success) 15%, transparent)', color: 'var(--success)' }}>Bonos</span>}
                </span>
                <span className="ml-auto text-xs" style={lbl}>{enDias(p.fecha)}</span>
              </button>
            ))}
          </Panel>

          {dia && (
            <Panel className="p-4">
              <p className="text-sm font-medium mb-1">{fmtF(dia)} · {enDias(dia)}</p>
              <p className="text-xs mb-3" style={lbl}>{[det.pago && 'Día de pago de nómina', det.bono && 'Día de cobro de bonos'].filter(Boolean).join(' · ') || 'Sin pagos previstos este día'}</p>
              {activas.map((c) => {
                const pg = pagosDia.find((p) => p.account_id === c.id)
                const bs = bonosDia.filter((b) => b.account_id === c.id)
                const cs = cuotasDia.filter((x) => x.account_id === c.id)
                if (!pg && !det.pago && !bs.length && !cs.length) return null
                return (
                  <div key={c.id} className="flex items-center gap-2 py-2 text-sm flex-wrap" style={{ borderBottom: '1px solid var(--border)' }}>
                    <span className="font-medium">{c.nombre}</span>
                    {bs.length > 0 && <span className="text-xs" style={lbl}>{bs.map((b) => `${b.nombre} +${money(b.monto)}`).join(', ')}</span>}
                    {cs.length > 0 && <span className="text-xs" style={{ color: 'var(--gold)' }}>{cs.map((x) => `cuota adelanto −${money(x.monto)}`).join(', ')}</span>}
                    <span className="ml-auto">
                      {pg ? (
                        <button onClick={() => onVerPagos(c.id)} className="text-xs px-2 py-0.5 rounded-full" style={pg.estado === 'Pagado' ? { background: 'color-mix(in srgb, var(--success) 15%, transparent)', color: 'var(--success)' } : { background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                          {pg.estado} · {money(calcPago(pg))}
                        </button>
                      ) : (det.pago || bs.length > 0) ? (
                        <button onClick={() => onRegistrar(dia, c.id)} className="text-xs hover:underline" style={{ color: 'var(--accent)' }}>Registrar pago</button>
                      ) : null}
                    </span>
                  </div>
                )
              })}
              {!det.pago && !det.bono && pagosDia.length === 0 && <p className="text-xs" style={lbl}>Elige otra fecha o registra un pago manualmente en la pestaña Pagos.</p>}
            </Panel>
          )}
        </div>
      </div>
    </div>
  )
}

// Notas del pago = notas escritas + bonos aplicados + sanciones aplicadas
// Fecha en que se concedió el adelanto al que pertenece una cuota: pago donde se entregó, o fecha guardada en el adelanto manual
function fechaConcedido(x, cuotas, pagos) {
  const k = x.origen_id || x.adelanto_id
  const dePago = k ? (pagos || []).find((y) => y.id === k)?.fecha : null
  if (dePago) return dePago
  if (x.fecha_adelanto) return x.fecha_adelanto
  const hermana = (cuotas || []).find((y) => (y.origen_id || y.adelanto_id) === k && y.fecha_adelanto)
  return hermana?.fecha_adelanto || (x.created_at ? String(x.created_at).slice(0, 10) : null)
}
// Todos los adelantos dados a una persona hasta una fecha (en pagos y creados a mano)
function adelantosDeCuenta(accountId, hasta, cuotas, pagos) {
  if (!accountId) return []
  const out = (pagos || []).filter((x) => x.account_id === accountId && num(x.adelanto) > 0 && x.fecha <= hasta).map((x) => ({ fecha: x.fecha, monto: num(x.adelanto) }))
  const m = {}
  ;(cuotas || []).filter((x) => x.account_id === accountId && !x.origen_id && x.adelanto_id).forEach((x) => { (m[x.adelanto_id] = m[x.adelanto_id] || []).push(x) })
  Object.values(m).forEach((cs) => { const f = fechaConcedido(cs[0], cuotas, pagos); if (f && f <= hasta) out.push({ fecha: f, monto: r2(cs.reduce((t, y) => t + num(y.monto), 0)) }) })
  return out.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))
}
// Fechas en que se le dieron los adelantos que se están descontando en este pago (por las cuotas enlazadas; si no las hay, por los adelantos anteriores de esa persona)
function fechasAdelanto(p, cuotas, pagos) {
  let fechas = (cuotas || []).filter((x) => x.aplicado_en === p.id).map((x) => fechaConcedido(x, cuotas, pagos)).filter(Boolean)
  if (!fechas.length && num(p.deuda) !== 0) fechas = adelantosDeCuenta(p.account_id, p.fecha, cuotas, pagos).map((x) => x.fecha)
  return [...new Set(fechas)].sort()
}
const textoFechasAdelanto = (f) => (f.length ? (f.length === 1 ? `adelanto del ${fmtF(f[0])}` : `adelantos del ${f.slice(0, 4).map(fmtF).join(', ')}`) : '')

function notasCompletas(p, bonos, sanciones, cuotas, pagos) {
  const partes = []
  if (p.notas) partes.push(p.notas)
  const b = (bonos || []).filter((x) => x.aplicado_en === p.id)
  if (b.length) partes.push('Bonos: ' + b.map((x) => `${x.nombre} (+${money(x.monto)})`).join(', '))
  const s = (sanciones || []).filter((x) => x.payout_id === p.id)
  if (s.length) partes.push('Sanciones: ' + s.map((x) => `${x.motivo}${num(x.monto) ? ` (−${money(x.monto).replace('−', '')})` : ''}`).join('; '))
  const c = (cuotas || []).filter((x) => x.aplicado_en === p.id)
  if (c.length) {
    const totalAdel = (x) => { const k = x.origen_id || x.adelanto_id || x.id; return r2((cuotas || []).filter((y) => (y.origen_id || y.adelanto_id || y.id) === k).reduce((t, y) => t + num(y.monto), 0)) }
    const fechaDe = (x) => fechaConcedido(x, cuotas, pagos)
    partes.push(c.map((x) => `Adelanto ${money(totalAdel(x))}${fechaDe(x) ? ` concedido el ${fmtF(fechaDe(x))}` : ''}${x.nota ? ` (${x.nota})` : ''} : cuota ${x.num}/${x.total} (−${money(x.monto)})`).join(' · '))
  }
  return partes.join(' · ')
}

// =====================================================================================
// BONOS: solo «con cálculo» (tú defines datos y reglas; se calcula y llega solo al cuadro general)
// =====================================================================================
function BonosTab({ cuentas, bonos, pagos, onCambio, area }) {
  return <BonosCalculados area={area || 'chatting'} cuentas={cuentas} bonos={bonos} pagos={pagos} onCambio={onCambio} />
}

// La tarjeta de un pago tal como la ve el chatter (también se usa en la vista previa del admin).
// mgr: pago de manager de ese día { base, dias, trabajados, descuento, tareas, ajuste, total, desde, hasta } · tareasPend: tareas pendientes que se pagan con él · sintetico: solo hay pago de manager (sin pago de chatter ese día)
// Premio del chatter del mes que va dentro de un bono (lo escribe el bono con cálculo en su nota: «… + 🏆 Chatter del mes $30.00»)
const premioDeBono = (b) => {
  const m = /🏆\s*([^$+]*?)\s*\$([\d,]+(?:\.\d+)?)/.exec(b?.nota || '')
  return m ? { titulo: (m[1] || 'Chatter del mes').trim() || 'Chatter del mes', monto: Number(m[2].replace(/,/g, '')) } : null
}
function BannerChatterDelMes({ bonos, p, grande = true }) {
  const lista = (bonos || []).filter((b) => b.aplicado_en === p.id).map(premioDeBono).filter(Boolean)
  const total = r2(lista.reduce((t, x) => t + x.monto, 0))
  if (!(total > 0)) return null
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg px-4 py-3 my-3" data-premio-chatter-mes style={{ background: 'color-mix(in srgb, var(--gold) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--gold) 55%, transparent)' }}>
      <span className={grande ? 'text-lg font-semibold' : 'text-sm font-semibold'}>🏆 {lista[0].titulo}<span className="block text-xs font-normal" style={{ color: 'var(--text-muted)' }}>Premio incluido en los bonos</span></span>
      <strong className={`gold-text tabular-nums ${grande ? 'text-2xl' : 'text-base'}`}>+{money(total)}</strong>
    </div>
  )
}
// Resumen conjunto de varios pagos de una misma persona y fecha: suma de cada concepto y total, con el detalle de cada pago aparte
function ResumenPagosJuntos({ items, fecha, bonos, sanciones, cuotas, tareas, pagos, abiertoInicial = false }) {
  const lbl = { color: 'var(--text-muted)' }
  const c = items.map(({ p, mgr, tareasPend }) => {
    const sumT = r2(tareas.filter((x) => x.aplicado_en === p.id && x.aplicado_tipo !== 'manager').reduce((t, x) => t + num(x.monto), 0))
    const pend = r2((tareasPend || []).reduce((t, x) => t + num(x.monto), 0))
    return { p, sumT, soloBonos: Math.max(0, r2(num(p.bonos) - sumT)), pend, base: num(p.fact_neta) * num(p.pct), mgr: num(mgr?.total), total: r2(calcPago(p) + num(mgr?.total) + pend) }
  })
  const S = (f) => r2(c.reduce((t, x) => t + f(x), 0))
  const total = S((x) => x.total)
  const nPag = items.filter((i) => i.p.estado === 'Pagado').length
  const filas = [
    ['Facturación bruta', money(S((x) => num(x.p.fact_bruta))), S((x) => num(x.p.fact_bruta)) > 0, COLOR_BRUTA],
    ['Facturación neta', money(S((x) => num(x.p.fact_neta))), true, COLOR_NETA],
    ['Pago base (neta × % de cada pago)', money(S((x) => x.base)), true],
    ['+ Bonos', money(S((x) => x.soloBonos))],
    ['+ Pago por tareas', money(S((x) => x.sumT))],
    ['+ Pagos extra (tareas/bonos del día)', money(S((x) => x.pend))],
    ['+ Adelanto', money(S((x) => num(x.p.adelanto)))],
    ['− Sanciones', money(S((x) => num(x.p.penalizacion)))],
    ['− Deuda / cuota de adelanto', money(S((x) => num(x.p.deuda)))],
    ['+ Pago de manager', money(S((x) => x.mgr)), S((x) => x.mgr) > 0],
  ]
  return (
    <div data-resumen-junto-tarjeta>
      <Panel className="p-5 mb-3">
        <div className="flex justify-between items-center mb-1">
          <strong>Resumen completo del {fmtF(fecha)} · {items.length} pagos</strong>
          <span>{nPag === items.length ? 'Todo pagado' : `${nPag}/${items.length} pagados`} · <strong className="gold-text">{money(total)}</strong></span>
        </div>
        <p className="text-xs mb-3" style={lbl}>Los {items.length} pagos de esta fecha sumados.</p>
        <div className="space-y-1.5 text-sm">
          {filas.filter(([, v, fijo]) => fijo === true || (fijo === undefined && v !== '$0.00')).map(([k, v, , color]) => (
            <div key={k} className="flex justify-between"><span style={{ color: color || 'var(--text-muted)' }}>{k}</span><strong style={color ? { color } : undefined}>{v}</strong></div>
          ))}
          <div className="flex justify-between pt-2 mt-1 text-base" style={{ borderTop: '1px solid var(--border)' }} data-junto-total><span className="font-medium">Total final de los {items.length} pagos</span><strong className="gold-text tabular-nums">{money(total)}</strong></div>
        </div>
        <div className="mt-3 pt-2 text-xs space-y-1" style={{ borderTop: '1px solid var(--border)' }}>
          {c.map((x, i) => (
            <div key={x.p.id} className="flex justify-between gap-3">
              <span style={lbl}>Pago {i + 1}{textoPeriodo(x.p) ? ` · ${textoPeriodo(x.p)}` : ''} · {x.p.estado === 'Pagado' ? 'pagado' : 'pendiente'}</span>
              <strong className="tabular-nums">{money(x.total)}</strong>
            </div>
          ))}
        </div>
      </Panel>
      <details className="mb-3" open={abiertoInicial ? undefined : false}>
        <summary className="text-sm cursor-pointer mb-2" style={{ color: 'var(--accent)' }}>Ver el desglose de cada pago por separado</summary>
        {items.map((i) => <TarjetaPagoChatter key={i.p.id} p={i.p} bonos={bonos} sanciones={sanciones} cuotas={cuotas} tareas={tareas} pagos={pagos} mgr={i.mgr} tareasPend={i.tareasPend} />)}
      </details>
    </div>
  )
}

// Botón + resumen conjunto desplegable (para la vista de la propia persona)
function ResumenJuntoToggle({ items, fecha, bonos, sanciones, cuotas, tareas, pagos }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <div className="mb-3">
      <button type="button" data-mis-pagos-junto onClick={() => setAbierto(!abierto)} className="rounded px-3 py-1.5 text-sm font-semibold" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
        📋 {abierto ? 'Ocultar' : 'Ver'} el resumen completo de los {items.length} pagos del {fmtF(fecha)}
      </button>
      {abierto && <div className="mt-3"><ResumenPagosJuntos items={items} fecha={fecha} bonos={bonos} sanciones={sanciones} cuotas={cuotas} tareas={tareas} pagos={pagos} /></div>}
    </div>
  )
}

function TarjetaPagoChatter({ p, bonos, sanciones, cuotas, tareas, pagos, abiertoInicial = false, mgr = null, tareasPend = [], sintetico = false, destacado = false }) {
  const sumT = r2(tareas.filter((x) => x.aplicado_en === p.id && x.aplicado_tipo !== 'manager').reduce((t, x) => t + num(x.monto), 0))
  const soloBonos = Math.max(0, r2(num(p.bonos) - sumT))
  const sumPend = r2(tareasPend.reduce((t, x) => t + num(x.monto), 0))
  const totalFinal = r2(calcPago(p) + num(mgr?.total) + sumPend)
  const filas = [
    ['Facturación bruta', money(p.fact_bruta), !sintetico && num(p.fact_bruta) > 0, COLOR_BRUTA],
    ['Facturación neta', money(p.fact_neta), !sintetico, COLOR_NETA],
    [`Pago base (neta × ${Math.round(num(p.pct) * 100)}%)`, money(num(p.fact_neta) * num(p.pct)), !sintetico],
    ['+ Bonos', money(soloBonos)],
    ['+ Pago por tareas', money(sumT)],
    ['+ Pagos extra (tareas/bonos del día)', money(sumPend)],
    ['+ Adelanto', money(p.adelanto)],
    ['− Sanciones', money(p.penalizacion)],
    [`− Deuda / cuota de adelanto${textoFechasAdelanto(fechasAdelanto(p, cuotas, pagos)) ? ' (' + textoFechasAdelanto(fechasAdelanto(p, cuotas, pagos)) + ')' : ''}`, money(p.deuda)],
    ['+ Pago de manager', money(mgr?.total), !!mgr],
  ]
  return (
    <Panel className="p-5 mb-3" {...(destacado ? { 'data-pago-destacado': true, style: { boxShadow: '0 0 0 2px var(--accent)' } } : {})}>
      <div className="flex justify-between items-center mb-3">
        <strong>{String(p.id).startsWith('tar-') ? 'Pago por tareas del' : sintetico ? 'Pago de manager del' : 'Pago del'} {fmtF(p.fecha)}{!sintetico && textoPeriodo(p) && <span className="block text-xs font-normal" style={{ color: 'var(--text-muted)' }} data-periodo-tarjeta>Periodo: {textoPeriodo(p)}</span>}</strong>
        <span>{p.estado === 'Pagado' ? 'Pagado' : 'Pendiente'} · <strong className="gold-text">{money(totalFinal)}</strong></span>
      </div>
      {!sintetico && <BannerChatterDelMes bonos={bonos} p={p} />}
      <div className="space-y-1.5 text-sm">
        {filas.filter(([, v, fijo]) => (fijo === true) || (fijo === undefined && v !== '$0.00')).map(([k, v, , color]) => (
          <div key={k} className="flex justify-between"><span style={{ color: color || 'var(--text-muted)' }}>{k}</span><strong style={color ? { color } : undefined}>{v}</strong></div>
        ))}
        <div className="flex justify-between pt-2 mt-1 text-base" style={{ borderTop: '1px solid var(--border)' }} data-total-final><span className="font-medium">Total final</span><strong className="gold-text tabular-nums">{money(totalFinal)}</strong></div>
      </div>
      {!sintetico && notasCompletas(p, bonos, sanciones, cuotas, pagos) && <p className="text-xs mt-3" style={{ color: 'var(--text-muted)' }}>{notasCompletas(p, bonos, sanciones, cuotas, pagos)}</p>}
      <DesglosePago p={p} bonos={bonos} sanciones={sanciones} cuotas={cuotas} tareas={tareas} pagos={pagos} abiertoInicial={abiertoInicial} mgr={mgr} tareasPend={tareasPend} sintetico={sintetico} totalFinal={totalFinal} />
    </Panel>
  )
}

// Desglose desplegable de un pago: cada concepto por separado
function DesglosePago({ p, bonos, sanciones, cuotas, tareas, pagos, abiertoInicial = false, mgr = null, tareasPend = [], sintetico = false, totalFinal = null }) {
  const [abierto, setAbierto] = useState(abiertoInicial)
  const lbl = { color: 'var(--text-muted)' }
  const grp = (x) => x.origen_id || x.adelanto_id || x.id
  const totalAdel = (x) => r2(cuotas.filter((y) => grp(y) === grp(x)).reduce((t, y) => t + num(y.monto), 0))
  const bs = bonos.filter((x) => x.aplicado_en === p.id)
  const ts = tareas.filter((x) => x.aplicado_en === p.id)
  const ss = sanciones.filter((x) => x.payout_id === p.id)
  const descontadas = cuotas.filter((x) => x.aplicado_en === p.id).sort((a, b) => a.num - b.num)
  const entregadas = cuotas.filter((x) => x.origen_id === p.id).sort((a, b) => a.num - b.num)
  const sumBs = r2(bs.reduce((t, x) => t + num(x.monto), 0) + ts.reduce((t, x) => t + num(x.monto), 0))
  const otrosBonos = r2(num(p.bonos) - sumBs)
  const otrasDeudas = r2(Math.abs(num(p.deuda)) - descontadas.reduce((t, x) => t + num(x.monto), 0))
  const fechaPagoDe = (id) => pagos.find((x) => x.id === id)?.fecha
  // Adelantos que se le dieron antes (o en este mismo pago): sirven para decir de cuándo es la deuda aunque la cuota no esté enlazada
  const adelantosPrevios = adelantosDeCuenta(p.account_id, p.fecha, cuotas, pagos)
  const textoAdelantos = adelantosPrevios.slice(0, 4).map((x) => `${money(x.monto)} el ${fmtF(x.fecha)}`).join(' · ')
  const Fila = ({ k, v, sub, color, colorK }) => (
    <div className="flex justify-between gap-3 py-1" style={{ borderBottom: '1px solid var(--border)' }}>
      <span style={colorK ? { color: colorK } : undefined}>{k}{sub && <span className="block text-[11px]" style={lbl}>{sub}</span>}</span>
      <strong className="tabular-nums whitespace-nowrap" style={color ? { color } : undefined}>{v}</strong>
    </div>
  )
  const Tit = ({ children }) => <p className="text-xs font-semibold uppercase tracking-wide mt-3 mb-1" style={{ color: 'var(--accent)' }}>{children}</p>
  return (
    <div className="mt-3">
      <button type="button" onClick={() => setAbierto((v) => !v)} className="text-xs underline" style={{ color: 'var(--accent)' }}>{abierto ? '▾ Ocultar desglose' : '▸ Ver desglose detallado'}</button>
      {abierto && (
        <div className="mt-2 rounded-md p-3 text-sm" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
          {!sintetico && <>
            <Tit>Pago base</Tit>
            {textoPeriodo(p) && <Fila k="Periodo del pago" v={textoPeriodo(p)} />}
            <Fila k={`Facturación neta × ${Math.round(num(p.pct) * 100)}%`} sub={`${money(p.fact_neta)} × ${Math.round(num(p.pct) * 100)}%`} v={money(num(p.fact_neta) * num(p.pct))} colorK={COLOR_NETA} />
          </>}
          {(bs.length > 0 || otrosBonos > 0.009) && <Tit>Bonos (+)</Tit>}
          {bs.map((x) => {
            const pr = premioDeBono(x)
            if (!pr) return <Fila key={x.id} k={x.nombre} sub={x.nota || `Cobro ${fmtF(x.fecha_cobro)}`} v={'+' + money(x.monto)} color="var(--success)" />
            const resto = r2(num(x.monto) - pr.monto)
            return (
              <Fragment key={x.id}>
                {resto > 0.009 && <Fila k={x.nombre} sub={(x.nota || '').replace(/\s*\+\s*🏆.*$/, '') || `Cobro ${fmtF(x.fecha_cobro)}`} v={'+' + money(resto)} color="var(--success)" />}
                <div className="flex items-center justify-between gap-3 rounded-md px-3 py-2.5 my-1.5" style={{ background: 'color-mix(in srgb, var(--gold) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--gold) 55%, transparent)' }} data-desglose-chatter-mes>
                  <span className="text-base font-semibold">🏆 {pr.titulo}<span className="block text-[11px] font-normal" style={lbl}>{x.nombre} · cobro {fmtF(x.fecha_cobro)}</span></span>
                  <strong className="gold-text tabular-nums text-xl whitespace-nowrap">+{money(pr.monto)}</strong>
                </div>
              </Fragment>
            )
          })}
          {otrosBonos > 0.009 && <Fila k="Otros bonos" sub="Añadidos a mano en el pago" v={'+' + money(otrosBonos)} color="var(--success)" />}
          {ts.length > 0 && <Tit>Pago por tareas (+)</Tit>}
          {ts.map((x) => <Fila key={x.id} k={x.titulo || 'Tarea'} sub="Pago por tarea" v={'+' + money(x.monto)} color="var(--success)" />)}
          {(num(p.adelanto) > 0 || entregadas.length > 0) && <Tit>Adelanto entregado (+)</Tit>}
          {num(p.adelanto) > 0 && <Fila k="Adelanto recibido" sub={`Concedido el ${fmtF(p.fecha)}`} v={'+' + money(p.adelanto)} />}
          {entregadas.map((x) => (
            <Fila key={x.id} k={`Cuota ${x.num}/${x.total} a descontar`} sub={x.aplicado_en ? `Descontada en el pago del ${fmtF(fechaPagoDe(x.aplicado_en) || x.fecha_prevista)}` : `Prevista ${fmtF(x.fecha_prevista)}`} v={money(x.monto)} />
          ))}
          {(descontadas.length > 0 || otrasDeudas > 0.009) && <Tit>Descuentos por deuda (−)</Tit>}
          {descontadas.map((x) => {
            const concedido = fechaConcedido(x, cuotas, pagos) || (adelantosPrevios.length === 1 ? adelantosPrevios[0].fecha : null)
            return <Fila key={x.id} k={concedido ? `Adelanto de ${money(totalAdel(x))} concedido el ${fmtF(concedido)}` : `Adelanto de ${money(totalAdel(x))}`} sub={`Cuota ${x.num}/${x.total}${x.nota ? ` · ${x.nota}` : ''}${!concedido && textoAdelantos ? ` · adelantos concedidos: ${textoAdelantos}` : ''}`} v={'−' + money(x.monto)} color="var(--danger)" />
          })}
          {otrasDeudas > 0.009 && <Fila k={adelantosPrevios.length ? 'Deuda por adelanto' : 'Otras deudas'} sub={adelantosPrevios.length ? `Adelanto concedido: ${textoAdelantos}` : undefined} v={'−' + money(otrasDeudas)} color="var(--danger)" />}
          {(ss.length > 0 || num(p.penalizacion) !== 0) && <Tit>Sanciones (−)</Tit>}
          {ss.map((x) => <Fila key={x.id} k={x.motivo || 'Sanción'} sub={x.fecha ? fmtF(x.fecha) : undefined} v={num(x.monto) ? '−' + money(Math.abs(num(x.monto))) : '—'} color="var(--danger)" />)}
          {ss.length === 0 && num(p.penalizacion) !== 0 && <Fila k="Sanciones" v={'−' + money(Math.abs(num(p.penalizacion)))} color="var(--danger)" />}
          {tareasPend.length > 0 && <Tit>Pagos extra incluidos en el total (+)</Tit>}
          {tareasPend.map((x) => <Fila key={x.id} k={x.titulo || 'Tarea'} sub={x.esBono ? `Bono · cobro ${fmtF(x.fecha_cobro)}` : x.fecha_pago ? `Pago por tarea · día de pago ${fmtF(x.fecha_pago)}` : 'Pago por tarea'} v={'+' + money(x.monto)} color="var(--success)" />)}
          {mgr && <Tit>Pago de manager (+)</Tit>}
          {mgr && mgr.desde && <Fila k="Periodo" v={`${fmtF(mgr.desde)} → ${fmtF(mgr.hasta)}`} />}
          {mgr && <Fila k="Sueldo del periodo" v={money(mgr.base)} />}
          {mgr && num(mgr.descuento) > 0 && <Fila k="Días no trabajados" sub={mgr.dias ? `${mgr.trabajados} de ${mgr.dias} días trabajados` : undefined} v={'−' + money(mgr.descuento)} color="var(--danger)" />}
          {mgr && num(mgr.tareas) > 0 && <Fila k="Pago por tareas" v={'+' + money(mgr.tareas)} color="var(--success)" />}
          {mgr && num(mgr.ajuste) !== 0 && <Fila k="Ajuste" v={(num(mgr.ajuste) > 0 ? '+' : '−') + money(Math.abs(num(mgr.ajuste)))} />}
          {mgr && <Fila k="Total pago de manager" v={money(mgr.total)} />}
          <div className="flex justify-between pt-3 mt-1"><span className="font-medium">Total final</span><strong className="gold-text tabular-nums text-base">{money(totalFinal ?? calcPago(p))}</strong></div>
          {p.notas && <p className="text-xs mt-2" style={lbl}>Nota: {p.notas}</p>}
        </div>
      )}
    </div>
  )
}

// =====================================================================================
// CHATTER / MANAGER: solo ve sus propios pagos
// =====================================================================================
function MisPagos() {
  const { profile } = useAuth()
  const [params] = useSearchParams()
  const nt = useNotifications()
  const pagoAbrir = params.get('pago') // viene del aviso "Te han enviado tu pago"
  const [perMgr, setPerMgr] = useState([]) // mis pagos de manager (sueldo), ya registrados
  const [filas, setFilas] = useState(null)
  const [bonos, setBonos] = useState([])
  const [sanciones, setSanciones] = useState([])
  const [cuotas, setCuotas] = useState([])
  const [tareas, setTareas] = useState([])
  useEffect(() => {
    Promise.all([
      supabase.from('chatter_payouts').select('*').order('fecha', { ascending: false }),
      supabase.from('payout_bonuses').select('*'),
      supabase.from('sanctions').select('id, motivo, monto, fecha, payout_id').not('payout_id', 'is', null),
      supabase.from('payout_advance_installments').select('*'),
      supabase.from('pay_task_items').select('id, titulo, monto, aplicado_en, aplicado_tipo').not('aplicado_en', 'is', null),
      supabase.from('manager_pay_periods').select('*').limit(2000),
    ]).then(([{ data: p }, { data: b }, { data: s }, { data: c }, { data: t }, pm]) => { setFilas(p || []); setBonos(b || []); setSanciones(s || []); setCuotas(c || []); setTareas(t || []); setPerMgr(pm?.error ? [] : (pm?.data || [])) })
  }, [])
  // Si se llega desde el aviso: marca el aviso como leído y lleva la vista hasta ese pago
  useEffect(() => {
    if (!pagoAbrir || filas === null) return
    nt?.marcarLeidas?.(['pago:' + pagoAbrir])
    const t = setTimeout(() => { document.querySelector('[data-pago-destacado]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, 250)
    return () => clearTimeout(t)
  }, [pagoAbrir, filas === null]) // eslint-disable-line react-hooks/exhaustive-deps
  // Pago de manager registrado como un resumen listo para mostrar
  const mgrDeFila = (x) => {
    const desde = x.periodo_desde, hasta = x.periodo_hasta
    const dias = desde && hasta ? difDias(hasta, desde) + 1 : 0
    return { base: num(x.importe_base), descuento: num(x.descuento), dias, trabajados: dias - num(x.dias_descontados), tareas: num(x.importe_tareas), ajuste: num(x.ajuste), total: num(x.importe_pagado), desde, hasta }
  }
  const fechaMgr = (x) => x.fecha_pago_real || x.fecha_pago
  const mios = perMgr.filter((x) => !x.manager_id || x.manager_id === profile?.id)
  // pago de manager que le toca a un pago: el del mismo día o, si no, el de los 14 días anteriores que no sea de otro pago
  const mgrDelPago = (p) => mios.find((y) => fechaMgr(y) === p.fecha) || mios.filter((y) => fechaMgr(y) < p.fecha && difDias(p.fecha, fechaMgr(y)) <= CICLO_DIAS && !(filas || []).some((q) => q.id !== p.id && q.fecha >= fechaMgr(y) && q.fecha < p.fecha)).sort((a, b) => String(fechaMgr(b)).localeCompare(String(fechaMgr(a))))[0]
  const soloMgr = mios.filter((x) => !(filas || []).some((p) => mgrDelPago(p) === x))
  const primeroDia = (p) => !(filas || []).some((q) => q.id !== p.id && q.fecha === p.fecha && (String(q.created_at || '') < String(p.created_at || '') || (String(q.created_at || '') === String(p.created_at || '') && String(q.id) < String(p.id))))
  const lista = [...(filas || []).map((p) => ({ k: p.id, fecha: p.fecha, p, mgr: (() => { const x = primeroDia(p) ? mgrDelPago(p) : null; return x ? mgrDeFila(x) : null })() })),
    ...soloMgr.map((x) => ({ k: 'm' + x.id, fecha: fechaMgr(x), mgr: mgrDeFila(x), p: { id: 'mgr-' + x.id, fecha: fechaMgr(x), fact_neta: 0, pct: 0, bonos: 0, adelanto: 0, penalizacion: 0, deuda: 0, estado: 'Pagado' }, sintetico: true }))]
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))
  // bonos creados después del pago con cobro ese mismo día: ya cuentan dentro del total
  const extrasBonos = (p) => (p.account_id ? bonos.filter((x) => x.account_id === p.account_id && !x.aplicado_en && esDeEstePago(p, x.fecha_cobro, filas || [])).map((b) => ({ id: 'b' + b.id, titulo: b.nombre, monto: b.monto, esBono: true, fecha_cobro: b.fecha_cobro })) : [])
  const total = r2((filas || []).filter((p) => p.estado === 'Pagado').reduce((s, p) => s + calcPago(p) + extrasBonos(p).reduce((t, x) => t + num(x.monto), 0), 0) + mios.reduce((s, x) => s + num(x.importe_pagado), 0))
  return (
    <div>
      <PageHeader title="Mis pagos" subtitle="El detalle de lo que has cobrado en cada pago." />
      {filas === null ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p>
        : lista.length === 0 ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Todavía no tienes pagos registrados.</p>
        : (
          <>
            <Panel className="p-4 mb-4 inline-block min-w-[220px]">
              <p className="text-xs mb-1" style={{ color: 'var(--text-muted)' }}>Total cobrado</p>
              <p className="text-xl font-display font-semibold gold-text tabular-nums">{money(total)}</p>
            </Panel>
            {lista.map((it, ix) => {
              const delDia = it.sintetico ? [] : lista.filter((x) => !x.sintetico && x.fecha === it.fecha).sort((a, b) => String(a.p.created_at || '').localeCompare(String(b.p.created_at || '')) || String(a.p.id).localeCompare(String(b.p.id)))
              const primeroGrupo = delDia.length > 1 && lista.findIndex((x) => !x.sintetico && x.fecha === it.fecha) === ix
              return (
                <Fragment key={it.k}>
                  {primeroGrupo && <ResumenJuntoToggle fecha={it.fecha} bonos={bonos} sanciones={sanciones} cuotas={cuotas} tareas={tareas} pagos={filas} items={delDia.map((x) => ({ p: x.p, mgr: x.mgr, tareasPend: extrasBonos(x.p) }))} />}
                  <TarjetaPagoChatter destacado={!!pagoAbrir && String(it.p.id) === String(pagoAbrir)} abiertoInicial={!!pagoAbrir && String(it.p.id) === String(pagoAbrir)} p={it.p} bonos={bonos} sanciones={sanciones} cuotas={cuotas} tareas={tareas} pagos={filas} mgr={it.mgr} tareasPend={it.sintetico ? [] : extrasBonos(it.p)} sintetico={!!it.sintetico} />
                </Fragment>
              )
            })}
          </>
        )}
    </div>
  )
}
