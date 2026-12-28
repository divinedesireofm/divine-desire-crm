import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { PERMISO_PAGOS_IG_CONTROL } from '../lib/navigation'
import { Panel, Button, PageHeader } from '../components/ui'
import { getProfilesByRoles } from '../lib/roles'
import { leerQr, analizarQr, NOMBRE_SLOT } from '../lib/walletQr'
import { descargarLibro, hoyArchivo } from '../lib/exportarPagosExcel'
import { multiplicadorDe, mediaDe, leerPeriodo, etiquetaPeriodo, proponerPeriodo, compararCrono, anteriorA, UMBRAL_MULTIPLICADOR } from '../lib/viewsReels'

// Pagos Instagram con la estructura de tu Excel «Contabilidad Asistentes Instagram»:
//  · una pestaña por asistente (filas quincenales: días por cuenta, pago por día, bonos, adelanto, penalización, deuda, estado…)
//  · la pestaña «Views reels» (visitas por reel y quincena, bonificación y cuantía)

const r2 = (n) => Math.round(n * 100) / 100
const lbl = { color: 'var(--text-muted)' }
const money = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtN = (n) => (n == null || n === '' ? '' : String(n))
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
const sumarDias = (fecha, n) => { const d = new Date(fecha + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d) }
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
// anchos fijos: se ve igual de ordenado con 2 cuentas que con 10
const PALETA = ['#FF9900', '#4A86E8', '#6AA84F', '#A64D79', '#E06666', '#46BDC6', '#8E7CC3', '#F1C232']
const textoSobre = (hex) => { const h = (hex || '#FF9900').replace('#', ''); const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16); const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#111' : '#fff' }
const COL_FECHA = 190
const COL_CUENTA = 200
const COLS_DINERO = [['Pago por día', 110], ['Pago por cuenta mensual', 150], ['Bonos', 120], ['Adelanto', 120], ['Penalización', 130], ['Deuda', 120], ['Notas', 260], ['Cuantía próximo pago', 160], ['Estado', 120], ['', 44]]
const ESTILO_SCROLL = `
.ig-scroll::-webkit-scrollbar{width:18px;height:18px}
.ig-scroll::-webkit-scrollbar-track{background:var(--panel-alt)}
.ig-scroll::-webkit-scrollbar-thumb{background:var(--text-muted);border-radius:8px;border:3px solid var(--panel-alt)}
.ig-scroll::-webkit-scrollbar-corner{background:var(--panel-alt)}`
const FILAS_REELS = 14   // todas las quincenas miden lo mismo: 14 filas; si hay más reels, «Ver más»
const MSG_MEDIA = 'Falta ejecutar el SQL 168 en Supabase (columna «media_anterior» de las quincenas de Views reels).'
const fmtMedia = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }))
const MSG_TABLAS = 'Faltan tablas o columnas de Pagos Instagram: ejecuta en Supabase los SQL 152, 155 y 156 (y después, si quieres tus datos, el 153).'

// Como en Excel: se puede escribir un número o una suma («75+15», «=32+12+12»). Devuelve número, null (vacío) o undefined (no válido)
function leerNumero(texto) {
  const t = String(texto ?? '').trim().replace(/^=/, '').replace(',', '.')
  if (t === '') return null
  if (!/^[0-9+\-*/().\s]+$/.test(t)) return undefined
  try { const v = Function('"use strict"; return (' + t + ')')(); return Number.isFinite(v) ? r2(v) : undefined } catch { return undefined }
}

// Celda editable: guarda al salir de ella (o al pulsar Intro)
function Celda({ valor, onGuardar, tipo = 'num', ancho = 64, className = '', align, dinero = false, negativo = false, ...rest }) {
  const [txt, setTxt] = useState(fmtN(valor))
  const [editando, setEditando] = useState(false)
  const temporizador = useRef(null)
  useEffect(() => { if (!editando) setTxt(tipo === 'date' ? valor || '' : fmtN(valor)) }, [valor, editando])
  const confirmar = () => {
    setEditando(false)
    if (tipo === 'num') {
      let v = leerNumero(txt)
      if (v === undefined) { setTxt(fmtN(valor)); return }
      if (negativo && v != null) v = v === 0 ? 0 : -Math.abs(v) // penalizaciones y deudas: siempre en negativo
      setTxt(fmtN(v))
      if ((v ?? null) !== (valor ?? null)) onGuardar(v)
    } else if (tipo === 'date') {
      const v = txt || null
      if (v !== (valor || null)) onGuardar(v)
    } else if (txt !== (valor ?? '')) onGuardar(txt)
  }
  // Campos numéricos: no admiten letras (solo cifras y un punto decimal; el «-» solo en los que son siempre negativos)
  const limpiar = (t) => {
    let v = String(t).replace(',', '.').replace(negativo ? /[^0-9.\-]/g : /[^0-9.]/g, '')
    v = (negativo && v.startsWith('-') ? '-' : '') + v.replace(/-/g, '')
    const i = v.indexOf('.'); if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '')
    return v
  }
  const input = (
    <input type={tipo === 'date' ? 'date' : 'text'} inputMode={tipo === 'num' ? 'decimal' : undefined} value={txt}
      onChange={(e) => {
        setEditando(true); setTxt(tipo === 'num' ? limpiar(e.target.value) : e.target.value)
        if (tipo === 'date') { const v = e.target.value || null; clearTimeout(temporizador.current); temporizador.current = setTimeout(() => { setEditando(false); if (v !== (valor || null)) onGuardar(v) }, 700) }
      }}
      onBlur={() => (tipo === 'date' ? undefined : confirmar())}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
      className={'rounded py-1 text-sm tabular-nums ' + (dinero ? 'px-1 flex-1 min-w-0 ' : 'px-1.5 ') + className}
      style={dinero ? { background: 'transparent', border: 'none', outline: 'none', color: negativo && Number(valor) < 0 ? 'var(--danger)' : 'var(--text)', textAlign: align } : { width: ancho, background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)', textAlign: align }} {...rest} />
  )
  if (!dinero) return input
  return (
    <div className="flex items-center rounded pl-2" style={{ width: ancho, background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
      <span className="text-sm" style={{ color: negativo ? 'var(--danger)' : 'var(--text-muted)' }}>$</span>{input}
    </div>
  )
}

export default function PagosInstagram() {
  const { puedeVer } = useAuth()
  // El admin y quien tenga «Control total» (Equipo → Permisos) ven y editan todo; cada trabajador de Instagram ve solo su propia tabla de pagos (sin poder modificarla)
  return puedeVer(PERMISO_PAGOS_IG_CONTROL, ['admin']) ? <Excel /> : <MiHoja />
}

// =====================================================================================
// Vista del trabajador: su tabla de pagos, solo lectura, con el desglose de cada pago
// =====================================================================================
function MiHoja() {
  const { profile } = useAuth()
  const [persona, setPersona] = useState(null)
  const [filas, setFilas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [msg, setMsg] = useState('')
  const [desglose, setDesglose] = useState(null)
  useEffect(() => {
    if (!profile?.id) return
    ;(async () => {
      const { data: pe, error } = await supabase.from('ig_pagos_personas').select('*').eq('profile_id', profile.id).limit(1)
      if (error) { setMsg(/ig_pagos|relation|schema cache|does not exist/i.test(error.message || '') ? 'La sección de pagos todavía no está lista. Avisa a administración.' : error.message); setCargando(false); return }
      const mia = (pe || [])[0] || null
      setPersona(mia)
      if (mia) {
        const { data: fs, error: e2 } = await supabase.from('ig_pagos_filas').select('*').eq('persona_id', mia.id).order('orden').limit(1000)
        if (e2) setMsg(e2.message); else setFilas(fs || [])
      }
      setCargando(false)
    })()
  }, [profile?.id])
  const color = (persona && persona.color) || PALETA[0]
  const visibles = useMemo(() => [...filas].filter((f) => f.fecha_pago).sort((a, b) => b.fecha_pago.localeCompare(a.fecha_pago) || b.orden - a.orden), [filas])
  const pendiente = r2(visibles.filter((f) => f.estado === 'Pendiente').reduce((t, f) => t + cuantia(f), 0))
  const cobrado = r2(visibles.filter((f) => f.estado === 'Pagado').reduce((t, f) => t + cuantia(f), 0))
  const th = { background: color, color: textoSobre(color), whiteSpace: 'normal', lineHeight: 1.25 }
  const celda = { borderBottom: '1px solid var(--border)' }
  return (
    <div>
      <style>{ESTILO_SCROLL}</style>
      <PageHeader title="Mis pagos" subtitle="Tu tabla de pagos quincenales y el desglose de cada pago." />
      {msg && <p className="text-sm mb-3 rounded px-3 py-2" style={{ background: 'color-mix(in srgb, var(--danger) 12%, transparent)', color: 'var(--danger)' }}>{msg}</p>}
      {cargando ? <p style={lbl}>Cargando…</p> : !persona ? (
        <Panel className="p-6"><p style={lbl}>Todavía no tienes tu tabla de pagos. Cuando administración la asigne a tu perfil aparecerá aquí.</p></Panel>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
            <Panel className="p-4"><p className="text-xs mb-1" style={lbl}>Pendiente de cobro</p><p className="text-xl font-display font-semibold gold-text tabular-nums" data-mi-pendiente>{money(pendiente)}</p></Panel>
            <Panel className="p-4"><p className="text-xs mb-1" style={lbl}>Cobrado en total</p><p className="text-xl font-display font-semibold tabular-nums" style={{ color: 'var(--success)' }} data-mi-cobrado>{money(cobrado)}</p></Panel>
          </div>
          <Panel className="p-0 overflow-hidden">
            <div className="ig-scroll" style={{ overflow: 'auto', maxHeight: '70vh' }}>
              <table className="text-sm w-full" style={{ borderCollapse: 'separate', borderSpacing: 0, minWidth: 980 }} data-mi-tabla>
                <thead>
                  <tr>{['Fecha de pago', 'Cuentas y días', 'Pago por día', 'Bonos', 'Adelanto', 'Penalización', 'Deuda', 'Notas', 'Total', 'Estado', ''].map((h, i) => <th key={i} className="px-3 py-2 text-xs font-medium text-left" style={{ ...th, position: 'sticky', top: 0, zIndex: 1 }}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {visibles.length === 0 && <tr><td colSpan={11} className="p-4" style={lbl}>Todavía no hay pagos registrados.</td></tr>}
                  {visibles.map((f) => {
                    const cs = normCuentas(f.cuentas).filter((c) => c.cuenta_id || c.nombre || c.dias != null)
                    return (
                      <tr key={f.id} data-mi-fila={f.id}>
                        <td className="px-3 py-2.5 whitespace-nowrap" style={celda}>{f.fecha_pago.split('-').reverse().join('/')}</td>
                        <td className="px-3 py-2.5" style={celda}>{cs.length ? cs.map((c, i) => <div key={i} className="text-xs whitespace-nowrap"><span>{c.nombre ? '@' + c.nombre : 'Cuenta'}</span> <span style={lbl}>· {Number(c.dias) || 0} días</span></div>) : <span style={lbl}>—</span>}</td>
                        <td className="px-3 py-2.5 tabular-nums" style={{ ...celda, color: 'var(--text-muted)' }}>{money(pagoPorDia(f))}</td>
                        <td className="px-3 py-2.5 tabular-nums" style={celda}>{money(Number(f.bonos) || 0)}</td>
                        <td className="px-3 py-2.5 tabular-nums" style={celda}>{money(Number(f.adelanto) || 0)}</td>
                        <td className="px-3 py-2.5 tabular-nums" style={{ ...celda, color: f.penalizacion ? 'var(--danger)' : undefined }}>{money(-Math.abs(Number(f.penalizacion) || 0))}</td>
                        <td className="px-3 py-2.5 tabular-nums" style={{ ...celda, color: f.deuda ? 'var(--danger)' : undefined }}>{money(-Math.abs(Number(f.deuda) || 0))}</td>
                        <td className="px-3 py-2.5 text-xs" style={{ ...celda, color: 'var(--text-muted)', maxWidth: 240 }}>{f.notas || ''}</td>
                        <td className="px-3 py-2.5 tabular-nums font-semibold gold-text whitespace-nowrap" style={celda} data-mi-total>{money(cuantia(f))}</td>
                        <td className="px-3 py-2.5" style={celda}><span className="text-xs px-2 py-0.5 rounded-full" style={f.estado === 'Pagado' ? { background: 'color-mix(in srgb, var(--success) 15%, transparent)', color: 'var(--success)' } : f.estado === 'Pendiente' ? { background: 'color-mix(in srgb, var(--gold) 18%, transparent)', color: 'var(--gold)' } : { color: 'var(--text-muted)' }}>{f.estado || '—'}</span></td>
                        <td className="px-3 py-2.5" style={celda}><button onClick={() => setDesglose(f)} data-mi-desglose className="text-[11px] rounded px-2 py-0.5 whitespace-nowrap" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Ver desglose</button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}
      {desglose && <DesglosePagoIG persona={persona} fila={desglose} cuentasIG={[]} color={color} onCerrar={() => setDesglose(null)} />}
    </div>
  )
}

function Excel() {
  const [personas, setPersonas] = useState([])
  const [filas, setFilas] = useState([])
  const [cargando, setCargando] = useState(true)
  const [msg, setMsg] = useState('')
  const [tab, setTab] = useState(null) // id de persona (apartado General) | 'views'
  const ultimaPersona = useRef(null) // última hoja de trabajador abierta, para volver a ella desde «General»
  const [perfiles, setPerfiles] = useState([]) // asistentes y managers de Instagram registrados en Equipo
  const [eligiendo, setEligiendo] = useState(false)
  const [cuentasIG, setCuentasIG] = useState([]) // cuentas registradas en «Cuentas de Instagram»
  const [metodos, setMetodos] = useState([]) // formas de pago de cada persona (cada una con su QR)
  const [resumenAbierto, setResumenAbierto] = useState(false) // ventana «Resumen de pagos pendientes»

  // Marca como «Pagado» las filas indicadas (con rollback si falla)
  async function marcarPagadas(ids) {
    const antes = filas
    setFilas((l) => l.map((x) => (ids.includes(x.id) ? { ...x, estado: 'Pagado' } : x)))
    const { error } = await supabase.from('ig_pagos_filas').update({ estado: 'Pagado' }).in('id', ids)
    if (error) { setFilas(antes); setMsg(error.message); return false }
    setMsg(''); return true
  }

  async function cargar() {
    const [a, b] = await Promise.all([
      supabase.from('ig_pagos_personas').select('*').order('orden').order('created_at'),
      supabase.from('ig_pagos_filas').select('*').order('orden').order('created_at').limit(5000),
    ])
    const error = a.error || b.error
    if (error) { setMsg(/ig_pagos|relation|schema cache|does not exist/i.test(error.message || '') ? MSG_TABLAS : error.message); setCargando(false); return }
    const pf = await getProfilesByRoles(['ig_assistant', 'ig_manager']).catch(() => [])
    setPerfiles(pf)
    // Las pestañas importadas del Excel se enlazan solas con el asistente registrado que se llame igual (solo si hay uno claro)
    const lista = a.data || []
    for (const pe of lista) {
      if (pe.profile_id) continue
      const n = norm(pe.nombre)
      const cand = pf.filter((x) => norm(x.full_name) === n || norm(String(x.full_name || '').split(/\s+/)[0]) === n)
      if (cand.length === 1 && !lista.some((o) => o.profile_id === cand[0].id)) {
        const { error: e2 } = await supabase.from('ig_pagos_personas').update({ profile_id: cand[0].id, nombre: cand[0].full_name }).eq('id', pe.id)
        if (!e2) { pe.profile_id = cand[0].id; pe.nombre = cand[0].full_name }
      }
    }
    const mt = await supabase.from('ig_pagos_metodos').select('*').order('orden').order('created_at')
    if (mt.error) setMsg(MSG_TABLAS); else setMetodos(mt.data || [])
    const { data: cu } = await supabase.from('instagram_accounts').select('id, username, archivada, assigned_to').order('username')
    const cuentas = (cu || []).filter((c) => !c.archivada)
    // Cuentas dadas de baja hace menos de un mes: también se pueden asignar (la baja se lee de la ficha de «Eliminadas»)
    const hace1Mes = (() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 10) })()
    let recientes = []
    try {
      const { data: el, error: eEl } = await supabase.from('ig_eliminadas').select('cuenta_id, fecha_eliminacion, estado').not('cuenta_id', 'is', null).gte('fecha_eliminacion', hace1Mes)
      if (!eEl && el?.length) {
        const bajaDe = new Map()
        el.forEach((x) => { if (!bajaDe.has(x.cuenta_id) || String(x.fecha_eliminacion) > String(bajaDe.get(x.cuenta_id).fecha_eliminacion)) bajaDe.set(x.cuenta_id, x) })
        recientes = (cu || []).filter((c) => c.archivada && bajaDe.has(c.id)).map((c) => ({ ...c, baja: String(bajaDe.get(c.id).fecha_eliminacion).slice(0, 10), bajaEstado: bajaDe.get(c.id).estado || '' }))
      }
    } catch { /* sin acceso a Eliminadas: solo las cuentas activas */ }
    setCuentasIG([...cuentas, ...recientes].sort((a, b) => String(a.username).localeCompare(String(b.username))))
    // Las cuentas escritas en el Excel se enlazan solas con la cuenta registrada que se llame igual
    const filasData = b.data || []
    await Promise.all(filasData.map(async (f) => {
      const antes = JSON.stringify(f.cuentas || [])
      const nuevas = sinVaciasFinales(normCuentas(f.cuentas)).map((c) => {
        if (c.cuenta_id) return c
        const reg = c.nombre && cuentas.find((x) => norm(x.username) === norm(c.nombre))
        return reg ? { ...c, cuenta_id: reg.id, nombre: reg.username } : c
      })
      if (JSON.stringify(nuevas) !== antes) {
        const { error: e3 } = await supabase.from('ig_pagos_filas').update({ cuentas: nuevas }).eq('id', f.id)
        if (!e3) f.cuentas = nuevas
      }
    }))
    setPersonas(lista); setFilas(filasData)
    setTab((t) => t || (a.data && a.data[0] ? a.data[0].id : 'views'))
    setCargando(false)
  }
  useEffect(() => { cargar() }, [])


  // ---------- exportar todo a Excel: General, una hoja por trabajador, formas de pago y Views reels ----------
  const [exportando, setExportando] = useState(false)
  async function traerTodo(tabla, orden) {
    const out = []
    for (let desde = 0; ; desde += 1000) {
      let q = supabase.from(tabla).select('*')
      orden.forEach((o) => { q = q.order(o) })
      const { data, error } = await q.range(desde, desde + 999)
      if (error) throw new Error(error.message)
      out.push(...(data || []))
      if (!data || data.length < 1000) break
    }
    return out
  }
  async function exportarExcel() {
    setExportando(true); setMsg('')
    try {
      const nombreDe = (p) => (p.profile_id ? (perfiles.find((x) => x.id === p.profile_id)?.full_name || p.nombre) : p.nombre) || 'Sin nombre'
      const colorDe = (p) => String(p.color || PALETA[personas.indexOf(p) % PALETA.length]).replace('#', '')
      const nombreCuenta = (c) => { const r = cuentasIG.find((x) => x.id === c.cuenta_id); return c.cuenta_id && r ? '@' + r.username : c.nombre ? '@' + String(c.nombre).replace(/^@/, '') : '' }
      const ordenadas = (lista) => lista.slice().sort((a, b) => (b.fecha_pago || '').localeCompare(a.fecha_pago || '') || (b.orden || 0) - (a.orden || 0))
      const datos = (f) => {
        const cs = normCuentas(f.cuentas)
        const dias = cs.reduce((t, c) => t + (Number(c.dias) || 0), 0)
        return { cs, dias, k: r2(pagoPorDia(f)), base: r2(dias * pagoPorDia(f)), pen: -Math.abs(Number(f.penalizacion) || 0), deu: -Math.abs(Number(f.deuda) || 0), total: cuantia(f) }
      }
      const hojas = []

      // General: todas las filas de todos los trabajadores
      const filasGen = []
      personas.forEach((p) => {
        ordenadas(filas.filter((f) => f.persona_id === p.id)).forEach((f) => {
          const d = datos(f)
          filasGen.push([nombreDe(p), f.fecha_pago || '', d.cs.map((c) => `${nombreCuenta(c) || 'Cuenta sin asignar'} (${Number(c.dias) || 0} d)`).join(', '), d.dias, d.k, Number(f.pago_cuenta) || 0, d.base, Number(f.bonos) || 0, Number(f.adelanto) || 0, d.pen, d.deu, d.total, f.estado || '', f.notas || ''])
        })
      })
      hojas.push({ nombre: 'General', color: '1F4E78', total: [6, 7, 8, 9, 10, 11],
        columnas: [{ n: 'Trabajador', ancho: 22 }, { n: 'Fecha de pago', fmt: 'fecha' }, { n: 'Cuentas y días', ancho: 48 }, { n: 'Días totales', fmt: 'int', ancho: 10 }, { n: 'Pago por día', fmt: 'money' }, { n: 'Pago por cuenta mensual', fmt: 'money' }, { n: 'Pago por días', fmt: 'money' }, { n: 'Bonos', fmt: 'money' }, { n: 'Adelanto', fmt: 'money' }, { n: 'Penalización', fmt: 'money' }, { n: 'Deuda', fmt: 'money' }, { n: 'Cuantía', fmt: 'money' }, { n: 'Estado', ancho: 12 }, { n: 'Notas', ancho: 50 }],
        filas: filasGen })

      // Una hoja por trabajador, con una pareja de columnas «Cuenta / Días» por cada cuenta, como en tu Excel
      personas.forEach((p) => {
        const fs = ordenadas(filas.filter((f) => f.persona_id === p.id))
        const maxC = Math.max(1, ...fs.map((f) => sinVaciasFinales(normCuentas(f.cuentas)).length))
        const columnas = [{ n: 'Fecha pago', fmt: 'fecha' }]
        for (let i = 1; i <= maxC; i++) columnas.push({ n: `Cuenta ${i}`, ancho: 20 }, { n: `Días ${i}`, fmt: 'int', ancho: 9 })
        columnas.push({ n: 'Pago por día', fmt: 'money' }, { n: 'Pago por cuenta mensual', fmt: 'money' }, { n: 'Bonos', fmt: 'money' }, { n: 'Adelanto', fmt: 'money' }, { n: 'Penalización', fmt: 'money' }, { n: 'Deuda', fmt: 'money' }, { n: 'Notas', ancho: 40 }, { n: 'Cuantía próximo pago', fmt: 'money' }, { n: 'Estado', ancho: 12 })
        const base = 1 + maxC * 2
        const filasP = fs.map((f) => {
          const d = datos(f)
          const fila = [f.fecha_pago || '']
          for (let i = 0; i < maxC; i++) { const c = d.cs[i]; fila.push(c ? nombreCuenta(c) : '', c && c.dias != null ? Number(c.dias) : '') }
          fila.push(d.k, Number(f.pago_cuenta) || 0, Number(f.bonos) || 0, Number(f.adelanto) || 0, d.pen, d.deu, f.notas || '', d.total, f.estado || '')
          return fila
        })
        hojas.push({ nombre: nombreDe(p), color: colorDe(p), total: [base + 2, base + 3, base + 4, base + 5, base + 7], columnas, filas: filasP })
      })

      // Formas de pago (texto; las imágenes de los QR no se incluyen)
      const filasMet = []
      personas.forEach((p) => metodos.filter((m) => m.persona_id === p.id).forEach((m) => filasMet.push([nombreDe(p), m.nombre || '', m.direccion || '', m.qr ? 'Sí' : 'No'])))
      if (filasMet.length) hojas.push({ nombre: 'Formas de pago', color: '595959', columnas: [{ n: 'Trabajador', ancho: 22 }, { n: 'Método', ancho: 24 }, { n: 'Dirección / dato', ancho: 60 }, { n: 'Tiene QR', ancho: 10 }], filas: filasMet })

      // Views reels
      const [bl, pe, re] = await Promise.all([traerTodo('ig_views_bloques', ['orden', 'created_at']), traerTodo('ig_views_periodos', ['orden', 'created_at']), traerTodo('ig_views_reels', ['n'])])
      const nombreBloque = (b) => { const c = cuentasIG.find((x) => x.id === b.instagram_account_id); return c ? '@' + c.username : '@' + String(b.nombre || 'sin asignar').replace(/^@/, '') }
      const filasV = [], filasVR = []
      bl.forEach((b) => pe.filter((x) => x.bloque_id === b.id).forEach((x) => {
        const rs = re.filter((r) => r.periodo_id === x.id).sort((a, c) => a.n - c.n)
        rs.forEach((r) => filasV.push([nombreBloque(b), x.etiqueta || '', r.n, r.visitas == null || r.visitas === '' ? '' : Number(r.visitas), (Number(x.media_anterior) > 0 ? multiplicadorDe(r.visitas, x.media_anterior).texto : r.multiplicador) || '', r.cuantia == null || r.cuantia === '' ? '' : Number(r.cuantia), Number(x.media_anterior) > 0 ? Number(x.media_anterior) : '']))
        const totalVis = rs.reduce((t, r) => t + (Number(r.visitas) || 0), 0)
        filasVR.push([nombreBloque(b), x.etiqueta || '', totalVis, rs.length, rs.length ? Math.round(totalVis / rs.length) : 0, r2(rs.reduce((t, r) => t + (Number(r.cuantia) || 0), 0))])
      }))
      if (filasVR.length) hojas.push({ nombre: 'Views resumen', color: '4A86E8', total: [2, 3, 5], columnas: [{ n: 'Cuenta', ancho: 24 }, { n: 'Quincena', ancho: 26 }, { n: 'Total visitas', fmt: 'int', ancho: 14 }, { n: 'Cantidad reels', fmt: 'int', ancho: 14 }, { n: 'Promedio por reel', fmt: 'int', ancho: 16 }, { n: 'Total bonos', fmt: 'money' }], filas: filasVR })
      if (filasV.length) hojas.push({ nombre: 'Views reels', color: '4A86E8', columnas: [{ n: 'Cuenta', ancho: 24 }, { n: 'Quincena', ancho: 26 }, { n: 'Reel', fmt: 'int', ancho: 8 }, { n: 'Visitas', fmt: 'int', ancho: 12 }, { n: 'Bonif. multiplicador', ancho: 20 }, { n: 'Cuantía', fmt: 'money' }, { n: 'Media quincena anterior', fmt: 'int', ancho: 22 }], filas: filasV })

      await descargarLibro(hojas, `Pagos-Instagram_${hoyArchivo()}.xlsx`)
    } catch (e) {
      setMsg('No se pudo exportar a Excel: ' + (e?.message || e))
    }
    setExportando(false)
  }

  const persona = personas.find((p) => p.id === tab)
  useEffect(() => { if (persona) ultimaPersona.current = persona.id }, [persona])

  const libres = perfiles.filter((x) => x.active !== false && !personas.some((p) => p.profile_id === x.id))
  async function nuevaPersona(perfilId) {
    const pf = perfiles.find((x) => x.id === perfilId); if (!pf) return
    const { data, error } = await supabase.from('ig_pagos_personas').insert({ nombre: pf.full_name, profile_id: pf.id, orden: personas.length }).select().single()
    if (error) return setMsg(error.message)
    setPersonas((l) => [...l, data]); setTab(data.id); setEligiendo(false); setMsg('')
  }

  return (
    <div>
      <style>{ESTILO_SCROLL}</style>
      <PageHeader title="Pagos Instagram" subtitle="Misma estructura que tu Excel «Contabilidad Asistentes Instagram»: una pestaña por asistente y la pestaña Views reels." action={<div className="flex gap-2 flex-wrap"><Button variant="ghost" onClick={() => setResumenAbierto(true)} disabled={cargando} data-ig-resumen-abrir style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent)' }}>💰 Resumen de pagos pendientes</Button><Button variant="ghost" onClick={exportarExcel} disabled={cargando || exportando} data-exportar-pagos-ig style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>{exportando ? '⏳ Preparando Excel…' : '⬇ Exportar todo a Excel'}</Button></div>} />
      {msg && <p className="text-sm mb-3 rounded px-3 py-2" style={{ background: 'color-mix(in srgb, var(--danger) 12%, transparent)', color: 'var(--danger)' }}>{msg}</p>}
      {cargando ? <p style={lbl}>Cargando…</p> : (
        <>
          <div className="flex flex-wrap gap-2 mb-3 items-center">
            <button data-ig-tab-general onClick={() => setTab(ultimaPersona.current || (personas[0] && personas[0].id) || null)} className="px-5 py-2 rounded-md text-sm font-semibold"
              style={tab !== 'views' ? { background: 'var(--accent)', color: '#0B1020' } : { background: 'var(--panel-alt)', color: 'var(--text)', border: '1px solid var(--border)' }}>General</button>
            <button data-ig-tab-views onClick={() => setTab('views')} className="px-5 py-2 rounded-md text-sm font-semibold"
              style={tab === 'views' ? { background: 'var(--accent)', color: '#0B1020' } : { background: 'var(--panel-alt)', color: 'var(--text)', border: '1px solid var(--border)' }}>📈 Views reels</button>
          </div>
          {tab !== 'views' && (
            <div className="flex flex-wrap gap-2 mb-4 items-center rounded-lg px-3 py-2" style={{ background: 'var(--panel)', border: '1px solid var(--border)' }} data-ig-subapartados>
              <span className="text-xs mr-1" style={lbl}>Trabajadores:</span>
            {personas.map((p) => (
              <button key={p.id} data-ig-persona-tab={p.nombre} onClick={() => setTab(p.id)} className="px-3 py-1 rounded-md text-sm font-medium"
                style={tab === p.id ? { background: 'var(--accent)', color: '#0B1020' } : { background: 'var(--panel-alt)', color: 'var(--text)', border: '1px solid var(--border)' }}><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 9, marginRight: 7, background: p.color || PALETA[personas.indexOf(p) % PALETA.length], border: '1px solid rgba(255,255,255,0.4)' }} />{p.profile_id ? (perfiles.find((x) => x.id === p.profile_id)?.full_name || p.nombre) : '⚠ ' + p.nombre}</button>
            ))}
            {eligiendo ? (
              <select autoFocus data-ig-elegir-persona defaultValue="" onChange={(e) => e.target.value && nuevaPersona(e.target.value)} onBlur={() => setEligiendo(false)} className="rounded px-2 py-1.5 text-sm" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }}>
                <option value="">{libres.length ? 'Elige un asistente registrado…' : 'No quedan asistentes sin pestaña'}</option>
                {libres.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
              </select>
            ) : <button onClick={() => setEligiendo(true)} data-ig-add-persona className="px-3 py-1.5 rounded-md text-sm" style={{ border: '1px dashed var(--border)', color: 'var(--accent)' }}>+ Asistente</button>}
            </div>
          )}
          {tab === 'views' ? <ViewsReels setMsg={setMsg} />
            : persona ? <HojaPersona key={persona.id} persona={persona} metodos={metodos.filter((m) => m.persona_id === persona.id)} setMetodos={setMetodos} cuentasIG={cuentasIG} perfiles={perfiles} personas={personas} filas={filas.filter((f) => f.persona_id === persona.id)} setPersonas={setPersonas} setFilas={setFilas} setMsg={setMsg} onBorrada={() => { setPersonas((l) => l.filter((p) => p.id !== persona.id)); setTab(null); cargar() }} />
              : <Panel className="p-6"><p style={lbl}>No hay personas todavía. Pulsa «+ Asistente» para crear la primera pestaña, o ejecuta el SQL 153 para importar tu Excel.</p></Panel>}
        </>
      )}
      {resumenAbierto && <ResumenPendientes personas={personas} filas={filas} metodos={metodos} cuentasIG={cuentasIG} onMarcar={marcarPagadas} onCerrar={() => setResumenAbierto(false)} />}
    </div>
  )
}

// =====================================================================================
// Hoja de una persona (una pestaña del Excel)
// =====================================================================================
// Cada fila tiene tantas cuentas como necesite: [{ cuenta_id, nombre, dias }]. Se descartan las vacías del final.
const normCuentas = (c) => (Array.isArray(c) ? c : []).map((x) => ({ cuenta_id: (x && x.cuenta_id) || null, nombre: (x && x.nombre) || '', dias: x && x.dias != null ? x.dias : null, ...(x && x.manual ? { manual: true } : {}) }))
const sinVaciasFinales = (l) => { const r = [...l]; while (r.length && !r[r.length - 1].cuenta_id && !r[r.length - 1].nombre && !r[r.length - 1].manual && r[r.length - 1].dias == null) r.pop(); return r }
const pagoPorDia = (f) => (Number(f.pago_cuenta) || 0) / 2 / 12
// «Cuantía próximo pago» = Σ(días de cada cuenta × pago por día) + bonos + adelanto + penalización + deuda
const cuantia = (f) => r2(normCuentas(f.cuentas).reduce((s, c) => s + (Number(c.dias) || 0), 0) * pagoPorDia(f) + (Number(f.bonos) || 0) + (Number(f.adelanto) || 0) + -Math.abs(Number(f.penalizacion) || 0) - Math.abs(Number(f.deuda) || 0))

function HojaPersona({ persona, cuentasIG, perfiles, personas, metodos, setMetodos, filas, setPersonas, setFilas, setMsg, onBorrada }) {
  async function guardarPersona(campos) {
    setPersonas((l) => l.map((p) => (p.id === persona.id ? { ...p, ...campos } : p)))
    const { error } = await supabase.from('ig_pagos_personas').update(campos).eq('id', persona.id)
    if (error) setMsg(error.message)
  }
  async function guardarFila(f, campos) {
    setFilas((l) => l.map((x) => (x.id === f.id ? { ...x, ...campos } : x)))
    const { error } = await supabase.from('ig_pagos_filas').update(campos).eq('id', f.id)
    if (error) setMsg(error.message); else setMsg('')
  }
  async function añadirFila() {
    const ult = filasOrd[0]
    const fila = {
      persona_id: persona.id,
      fecha_pago: (filasOrd.find((x) => x.fecha_pago) || {}).fecha_pago ? sumarDias(filasOrd.find((x) => x.fecha_pago).fecha_pago, 14) : null,
      cuentas: sinVaciasFinales(normCuentas(ult && ult.cuentas)).map((c) => ({ cuenta_id: c.cuenta_id, nombre: c.nombre, dias: null })),
      pago_cuenta: ult ? ult.pago_cuenta : null,
      orden: filas.length ? Math.max(...filas.map((f) => f.orden)) + 1 : 0,
    }
    const { data, error } = await supabase.from('ig_pagos_filas').insert(fila).select().single()
    if (error) return setMsg(error.message)
    setFilas((l) => [...l, data]); setMsg('')
  }
  async function borrarFila(f) {
    if (!confirm('¿Eliminar esta fila' + (f.fecha_pago ? ' del ' + f.fecha_pago.split('-').reverse().join('/') : '') + '?')) return
    const { error } = await supabase.from('ig_pagos_filas').delete().eq('id', f.id)
    if (error) return setMsg(error.message)
    setFilas((l) => l.filter((x) => x.id !== f.id))
  }
  async function borrarPersona() {
    if (!confirm(`¿Eliminar a ${persona.nombre} y sus ${filas.length} filas de pago? No se puede deshacer.`)) return
    const { error } = await supabase.from('ig_pagos_personas').delete().eq('id', persona.id)
    if (error) return setMsg(error.message)
    onBorrada()
  }
  function cambiarCuenta(f, i, campos) {
    const cs = normCuentas(f.cuentas).map((c, j) => (j === i ? { ...c, ...campos } : c))
    guardarFila(f, { cuentas: cs })
  }
  const añadirCuenta = (f) => guardarFila(f, { cuentas: [...normCuentas(f.cuentas), { cuenta_id: null, nombre: '', dias: null }] })
  function quitarCuenta(f, i) {
    const c = normCuentas(f.cuentas)[i]
    if (c.dias != null && !confirm(`Esta cuenta tiene ${c.dias} días anotados. ¿Quitarla de esta fila? La cuantía se recalcula.`)) return
    guardarFila(f, { cuentas: normCuentas(f.cuentas).filter((_, j) => j !== i) })
  }
  const asignarCuenta = (f, i, id) => { const c = cuentasIG.find((x) => x.id === id); if (c) cambiarCuenta(f, i, { cuenta_id: c.id, nombre: c.username }) }

  // De más reciente a más antigua; las filas sin fecha van al final
  const filasOrd = useMemo(() => [...filas].sort((a, b) => (a.fecha_pago && b.fecha_pago ? b.fecha_pago.localeCompare(a.fecha_pago) || b.orden - a.orden : a.fecha_pago ? -1 : b.fecha_pago ? 1 : b.orden - a.orden)), [filas])
  const [desglose, setDesglose] = useState(null) // fila cuyo desglose de pago se está viendo
  const maxCuentas = Math.max(1, ...filas.map((f) => normCuentas(f.cuentas).length))
  // barra de desplazamiento horizontal también arriba de la tabla (sincronizada con la de abajo)
  const barraArriba = useRef(null), cuerpo = useRef(null), tablaRef = useRef(null), sincro = useRef(false)
  const [anchoTabla, setAnchoTabla] = useState(1500)
  useEffect(() => {
    const medir = () => tablaRef.current && setAnchoTabla(tablaRef.current.offsetWidth)
    medir(); window.addEventListener('resize', medir); return () => window.removeEventListener('resize', medir)
  }, [filas, maxCuentas])
  const scrollDe = (origen, destino) => () => { if (sincro.current) { sincro.current = false; return } if (destino.current && destino.current.scrollLeft !== origen.current.scrollLeft) { sincro.current = true; destino.current.scrollLeft = origen.current.scrollLeft } }
  const opcionesCuenta = (f, i, c) => {
    const usadas = new Set(normCuentas(f.cuentas).filter((_, j) => j !== i).map((x) => x.cuenta_id).filter(Boolean))
    const libres = cuentasIG.filter((x) => !usadas.has(x.id))
    const mias = libres.filter((x) => !x.baja && persona.profile_id && x.assigned_to === persona.profile_id)
    const otras = libres.filter((x) => !x.baja && !mias.includes(x))
    const bajas = libres.filter((x) => x.baja)
    return (
      <>
        {c.cuenta_id && !cuentasIG.some((x) => x.id === c.cuenta_id) && <option value={c.cuenta_id}>@{String(c.nombre || '').replace(/^@/, '')} (cuenta de baja)</option>}
        {!c.cuenta_id && <option value="">{c.nombre ? '⚠ ' + c.nombre + ' (asignar)' : 'Elige cuenta…'}</option>}
        <option value="__manual__">✏️ Escribir a mano (cuenta borrada)…</option>
        {mias.length > 0 && <optgroup label="Asignadas a este asistente">{mias.map((x) => <option key={x.id} value={x.id}>@{x.username}</option>)}</optgroup>}
        {otras.length > 0 && <optgroup label="Otras cuentas registradas">{otras.map((x) => <option key={x.id} value={x.id}>@{x.username}</option>)}</optgroup>}
        {bajas.length > 0 && <optgroup label="Dadas de baja hace menos de 1 mes">{bajas.map((x) => <option key={x.id} value={x.id}>@{x.username} · baja {x.baja.split('-').reverse().join('/')}{x.bajaEstado ? ' (' + x.bajaEstado + ')' : ''}</option>)}</optgroup>}
      </>
    )
  }
  const miColor = persona.color || PALETA[Math.max(0, personas.findIndex((x) => x.id === persona.id)) % PALETA.length]
  const thc = { background: miColor, color: textoSobre(miColor), whiteSpace: 'nowrap' }
  const temporizadorColor = useRef(null)
  function cambiarColor(v) {
    setPersonas((l) => l.map((x) => (x.id === persona.id ? { ...x, color: v } : x)))
    clearTimeout(temporizadorColor.current)
    temporizadorColor.current = setTimeout(async () => { const { error } = await supabase.from('ig_pagos_personas').update({ color: v }).eq('id', persona.id); if (error) setMsg(/color/i.test(error.message) ? MSG_TABLAS : error.message) }, 500)
  }
  const th = { background: 'color-mix(in srgb, var(--text-muted) 10%, transparent)', color: 'var(--text-muted)', whiteSpace: 'nowrap' }
  const pendiente = r2(filas.filter((f) => f.estado === 'Pendiente').reduce((s, f) => s + cuantia(f), 0))
  return (
    <div className="space-y-4">
      <Panel className="p-4">
        <div className="flex flex-wrap gap-x-5 gap-y-3 items-end">
          <div>
            <label className="text-xs block mb-1" style={lbl}>Asistente de Instagram</label>
            <select value={persona.profile_id || ''} data-ig-asignar onChange={(e) => { const pf = perfiles.find((x) => x.id === e.target.value); if (pf) guardarPersona({ profile_id: pf.id, nombre: pf.full_name }) }}
              className="rounded px-2 py-1 text-sm font-medium" style={{ background: 'var(--panel-alt)', border: '1px solid ' + (persona.profile_id ? 'var(--border)' : 'var(--danger)'), color: 'var(--text)', minWidth: 190 }}>
              {!persona.profile_id && <option value="">⚠ Sin asignar ({persona.nombre})</option>}
              {perfiles.filter((x) => x.id === persona.profile_id || (x.active !== false && !personas.some((o) => o.profile_id === x.id))).map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
            </select>
          </div>
          <div><label className="text-xs block mb-1" style={lbl}>Fecha de inicio</label><Celda tipo="date" valor={persona.fecha_inicio} onGuardar={(v) => guardarPersona({ fecha_inicio: v })} ancho={140} /></div>
          <div>
            <label className="text-xs block mb-1" style={lbl}>Color de las cabeceras</label>
            <div className="flex items-center gap-2">
              <input type="color" value={miColor} data-ig-color onChange={(e) => cambiarColor(e.target.value)} style={{ width: 44, height: 32, padding: 0, border: '1px solid var(--border)', borderRadius: 6, background: 'transparent', cursor: 'pointer' }} />
              <span className="text-xs rounded px-2 py-1" style={{ background: miColor, color: textoSobre(miColor) }}>Muestra</span>
            </div>
          </div>
          <button onClick={borrarPersona} className="text-xs ml-auto" style={{ color: 'var(--danger)' }}>Eliminar persona</button>
        </div>
      </Panel>

      {desglose && <DesglosePagoIG persona={persona} fila={filas.find((x) => x.id === desglose.id) || desglose} cuentasIG={cuentasIG} color={miColor} onCerrar={() => setDesglose(null)} />}
      <FormasDePago persona={persona} metodos={metodos} setMetodos={setMetodos} setMsg={setMsg} />

      <div><Button onClick={añadirFila} data-ig-add-fila>+ Añadir fila</Button></div>

      <Panel className="p-0 overflow-hidden">
        <div ref={barraArriba} className="ig-scroll" data-ig-scroll-top onScroll={scrollDe(barraArriba, cuerpo)} style={{ overflowX: 'scroll', overflowY: 'hidden', height: 16 }}><div style={{ width: anchoTabla, height: 1 }} /></div>
        <div ref={cuerpo} className="ig-scroll" data-ig-scroll onScroll={scrollDe(cuerpo, barraArriba)} style={{ overflow: 'scroll', maxHeight: '68vh' }}>
          <table ref={tablaRef} className="text-sm" style={{ borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed', width: COL_FECHA + maxCuentas * COL_CUENTA + COLS_DINERO.reduce((a, c) => a + c[1], 0) }} data-ig-tabla>
            <colgroup>
              <col style={{ width: COL_FECHA }} />
              {Array.from({ length: maxCuentas }, (_, i) => <col key={i} style={{ width: COL_CUENTA }} />)}
              {COLS_DINERO.map((c, i) => <col key={i} style={{ width: c[1] }} />)}
            </colgroup>
            <tbody>
              {filas.length === 0 && <tr><td className="p-4" style={lbl}>Sin filas todavía. Pulsa «+ Añadir fila».</td></tr>}
              {filasOrd.map((f) => {
                const cs = normCuentas(f.cuentas)
                const est = f.estado
                const bandaC = 'color-mix(in srgb, var(--accent) 6%, transparent)'
                return [
                  <tr key={f.id + 'h'} data-ig-cabecera>
                    <td className="px-3 py-2 text-xs font-medium" style={{ ...thc, position: 'sticky', left: 0, zIndex: 2, borderTop: '4px solid var(--bg, #000)' }}>Fecha pago</td>
                    {Array.from({ length: maxCuentas }, (_, i) => {
                      const c = cs[i]
                      if (!c) return (
                        <td key={i} className="px-3 py-2" style={{ ...thc, borderTop: '4px solid var(--bg, #000)' }}>
                          {i === cs.length && <button onClick={() => añadirCuenta(f)} data-ig-add-cuenta-slot className="w-full rounded px-2 py-1.5 text-xs font-medium" style={{ border: '1px dashed currentColor', color: 'inherit' }}>＋ Añadir cuenta</button>}
                        </td>
                      )
                      return (
                        <td key={i} className="px-3 py-2" style={{ ...thc, borderTop: '4px solid var(--bg, #000)', borderLeft: '1px solid rgba(0,0,0,0.25)' }}>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] uppercase tracking-wide">Cuenta {i + 1}</span>
                            <button onClick={() => quitarCuenta(f, i)} title="Quitar esta cuenta de la fila" data-ig-quitar-cuenta className="text-xs leading-none px-1" style={{ color: 'inherit', opacity: 0.85 }}>✕</button>
                          </div>
                          {c.manual ? (
                            <div className="flex items-center gap-1 rounded px-1.5 py-1 text-xs" style={{ background: 'var(--panel-alt)', border: '1px solid var(--accent)', color: 'var(--text)' }}>
                              <span style={{ color: 'var(--accent)' }}>@</span>
                              <input defaultValue={c.nombre} key={f.id + i + 'm'} data-ig-cuenta-manual placeholder="usuario" onBlur={(e) => { const v = e.target.value.trim().replace(/^@+/, ''); if (v !== c.nombre) cambiarCuenta(f, i, { nombre: v }) }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                                className="flex-1 min-w-0 bg-transparent outline-none text-xs" style={{ color: 'var(--text)' }} />
                              <button onClick={() => cambiarCuenta(f, i, { manual: false })} title="Volver a elegir de las cuentas registradas" data-ig-cuenta-lista style={{ color: 'var(--text-muted)' }}>↩</button>
                            </div>
                          ) : (
                          <select value={c.cuenta_id || ''} data-ig-cuenta-sel onChange={(e) => (e.target.value === '__manual__' ? cambiarCuenta(f, i, { manual: true, cuenta_id: null }) : e.target.value && asignarCuenta(f, i, e.target.value))} className="rounded px-1.5 py-1 text-xs w-full"
                            style={{ background: 'var(--panel-alt)', border: '1px solid ' + (c.cuenta_id ? 'var(--border)' : 'var(--danger)'), color: 'var(--text)' }}>{opcionesCuenta(f, i, c)}</select>
                          )}
                        </td>
                      )
                    })}
                    {COLS_DINERO.map((c, i) => <td key={i} className="px-3 py-2 text-xs font-medium" style={{ ...thc, whiteSpace: 'normal', lineHeight: 1.25, verticalAlign: 'middle', borderTop: '4px solid var(--bg, #000)' }}>{c[0]}</td>)}
                  </tr>,
                  <tr key={f.id} data-ig-fila={f.id}>
                    <td className="px-3 py-2.5 align-top" style={{ position: 'sticky', left: 0, zIndex: 2, background: 'var(--panel)', borderBottom: '1px solid var(--border)' }}>
                      <Celda tipo="date" valor={f.fecha_pago} onGuardar={(v) => guardarFila(f, { fecha_pago: v })} ancho="100%" />
                      <button onClick={() => añadirCuenta(f)} data-ig-add-cuenta className="mt-2 w-full rounded px-2 py-1.5 text-xs font-medium" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent)' }}>＋ Añadir cuenta</button>
                    </td>
                    {Array.from({ length: maxCuentas }, (_, i) => (cs[i]
                      ? <td key={i} className="px-3 py-2.5" style={{ background: bandaC, borderLeft: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}><div className="flex items-center gap-2"><Celda valor={cs[i].dias} onGuardar={(v) => cambiarCuenta(f, i, { dias: v })} ancho="100%" data-ig-dias /><span className="text-xs" style={lbl}>días</span></div></td>
                      : <td key={i} style={{ borderBottom: '1px solid var(--border)' }} />))}
                    <td className="px-3 py-2.5 tabular-nums" style={{ ...lbl, borderBottom: '1px solid var(--border)' }} data-ig-pago-dia>{money(pagoPorDia(f))}</td>
                    <td className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}><Celda dinero valor={f.pago_cuenta} onGuardar={(v) => guardarFila(f, { pago_cuenta: v })} ancho="100%" data-ig-pago-cuenta /></td>
                    <td className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}><Celda dinero valor={f.bonos} onGuardar={(v) => guardarFila(f, { bonos: v })} ancho="100%" data-ig-bonos /></td>
                    <td className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}><Celda dinero valor={f.adelanto} onGuardar={(v) => guardarFila(f, { adelanto: v })} ancho="100%" data-ig-adelanto /></td>
                    <td className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}><Celda dinero negativo valor={f.penalizacion} onGuardar={(v) => guardarFila(f, { penalizacion: v })} ancho="100%" data-ig-penalizacion /></td>
                    <td className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}><Celda dinero negativo valor={f.deuda} onGuardar={(v) => guardarFila(f, { deuda: v })} ancho="100%" data-ig-deuda /></td>
                    <td className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}><Celda tipo="text" valor={f.notas} onGuardar={(v) => guardarFila(f, { notas: v })} ancho="100%" data-ig-notas /></td>
                    <td className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}>
                      <div className="tabular-nums font-semibold gold-text whitespace-nowrap" data-ig-cuantia>{money(cuantia(f))}</div>
                      <button onClick={() => setDesglose(f)} data-ig-desglose className="mt-1 text-[11px] rounded px-2 py-0.5" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Ver desglose</button>
                    </td>
                    <td className="px-3 py-2.5" style={{ borderBottom: '1px solid var(--border)' }}>
                      <select value={est} data-ig-estado onChange={(e) => guardarFila(f, { estado: e.target.value })} className="rounded px-2 py-1 text-xs w-full"
                        style={{ background: est === 'Pagado' ? 'color-mix(in srgb, var(--success) 15%, transparent)' : est === 'Pendiente' ? 'color-mix(in srgb, var(--gold) 18%, transparent)' : 'var(--panel-alt)', border: '1px solid var(--border)', color: est === 'Pagado' ? 'var(--success)' : est === 'Pendiente' ? 'var(--gold)' : 'var(--text)' }}>
                        <option value="">—</option><option value="Pendiente">Pendiente</option><option value="Pagado">Pagado</option>
                      </select>
                    </td>
                    <td className="px-2 py-2.5 text-center" style={{ borderBottom: '1px solid var(--border)' }}><button onClick={() => borrarFila(f)} title="Eliminar fila" style={{ color: 'var(--danger)' }}>✕</button></td>
                  </tr>,
                ]
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="flex items-center gap-4 flex-wrap">
        <span className="text-xs" style={lbl}>Pago por día = (pago por cuenta mensual ÷ 2) ÷ 12 · Cuantía = Σ(días × pago por día) + bonos + adelanto − penalización − deuda (siempre se restan).</span>
        {pendiente > 0 && <span className="ml-auto text-sm">Marcado «Pendiente»: <strong className="gold-text tabular-nums" data-ig-pendiente>{money(pendiente)}</strong></span>}
      </div>
    </div>
  )
}

// =====================================================================================
// Resumen de pagos pendientes: por asistente, todas sus filas marcadas «Pendiente», desglosadas, con su forma de pago
// =====================================================================================
function ResumenPendientes({ personas, filas, metodos, cuentasIG, onMarcar, onCerrar }) {
  const [confirmar, setConfirmar] = useState(null) // 'p:<personaId>' | 'f:<filaId>'
  const [trabajando, setTrabajando] = useState(false)
  const [copiado, setCopiado] = useState('')
  const [qrGrande, setQrGrande] = useState(null)
  const nombreCuenta = (c) => { const r = cuentasIG.find((x) => x.id === c.cuenta_id); return c.cuenta_id && r ? '@' + r.username : c.nombre ? '@' + c.nombre : 'Cuenta sin asignar' }
  const grupos = useMemo(() => personas.map((p) => {
    const pend = filas.filter((f) => f.persona_id === p.id && f.estado === 'Pendiente')
      .sort((a, b) => (a.fecha_pago && b.fecha_pago ? b.fecha_pago.localeCompare(a.fecha_pago) || b.orden - a.orden : a.fecha_pago ? -1 : b.fecha_pago ? 1 : b.orden - a.orden))
    return { p, pend, total: r2(pend.reduce((t, f) => t + cuantia(f), 0)), metodos: metodos.filter((m) => m.persona_id === p.id) }
  }), [personas, filas, metodos])
  const conPendiente = grupos.filter((g) => g.pend.length > 0)
  const sinPendiente = grupos.filter((g) => g.pend.length === 0)
  const totalGeneral = r2(conPendiente.reduce((t, g) => t + g.total, 0))
  const fechaTxt = (f) => (f.fecha_pago ? f.fecha_pago.split('-').reverse().join('/') : 'Sin fecha')
  const copiar = (clave, texto) => { if (navigator.clipboard) navigator.clipboard.writeText(texto); setCopiado(clave); setTimeout(() => setCopiado((c) => (c === clave ? '' : c)), 1500) }
  async function pagar(ids) { setTrabajando(true); await onMarcar(ids); setTrabajando(false); setConfirmar(null) }
  const fila2 = (etq, v, extra) => (
    <div className="flex items-baseline justify-between py-1" style={{ borderTop: '1px solid var(--border)' }}>
      <span className="text-xs">{etq}{extra && <span className="ml-2" style={lbl}>{extra}</span>}</span>
      <span className="tabular-nums text-xs" style={{ color: v < 0 ? 'var(--danger)' : 'var(--text)' }}>{money(v)}</span>
    </div>
  )
  return (
    <div onClick={onCerrar} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.75)' }} data-ig-resumen-modal>
      <div className="rounded-lg overflow-hidden flex flex-col" style={{ background: 'var(--panel)', border: '1px solid var(--border)', width: 'min(96vw, 980px)', maxHeight: '94vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 flex items-center gap-3 flex-wrap" style={{ borderBottom: '1px solid var(--border)' }}>
          <div>
            <p className="text-base font-semibold">💰 Resumen de pagos pendientes</p>
            <p className="text-xs" style={lbl}>Filas marcadas «Pendiente» de cada asistente, con su desglose y dónde pagarle.</p>
          </div>
          <div className="ml-auto text-right">
            <p className="text-xs" style={lbl}>Total pendiente ({conPendiente.length} {conPendiente.length === 1 ? 'asistente' : 'asistentes'})</p>
            <p className="text-lg font-semibold gold-text tabular-nums" data-ig-resumen-total>{money(totalGeneral)}</p>
          </div>
          <button onClick={onCerrar} title="Cerrar" data-ig-resumen-cerrar className="text-lg px-2" style={{ color: 'var(--text-muted)' }}>✕</button>
        </div>
        <div className="p-4 space-y-4 overflow-y-auto">
          {conPendiente.length === 0 && <p className="text-sm" style={lbl} data-ig-resumen-vacio>No hay pagos pendientes: ninguna fila está marcada como «Pendiente».</p>}
          {conPendiente.map(({ p, pend, total, metodos: ms }) => {
            const color = p.color || PALETA[Math.max(0, personas.indexOf(p)) % PALETA.length]
            const claveP = 'p:' + p.id
            return (
              <div key={p.id} data-ig-resumen-persona={p.nombre} className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
                <div className="px-3 py-2 flex items-center gap-3 flex-wrap" style={{ background: color, color: textoSobre(color) }}>
                  <p className="text-sm font-semibold">{p.nombre}</p>
                  <span className="text-xs opacity-90">{pend.length} {pend.length === 1 ? 'pago pendiente' : 'pagos pendientes'}</span>
                  <span className="ml-auto text-base font-semibold tabular-nums" data-ig-resumen-persona-total>{money(total)}</span>
                  {confirmar === claveP ? (
                    <span className="flex items-center gap-1.5">
                      <span className="text-xs">¿Has pagado {money(total)} a {p.nombre}?</span>
                      <button disabled={trabajando} onClick={() => pagar(pend.map((f) => f.id))} data-ig-resumen-confirmar className="rounded px-2 py-1 text-xs font-semibold" style={{ background: 'var(--panel)', color: 'var(--success)' }}>{trabajando ? '…' : 'Sí, marcar pagado'}</button>
                      <button disabled={trabajando} onClick={() => setConfirmar(null)} className="rounded px-2 py-1 text-xs" style={{ background: 'var(--panel)', color: 'var(--text)' }}>No</button>
                    </span>
                  ) : (
                    <button onClick={() => setConfirmar(claveP)} data-ig-resumen-pagar-persona className="rounded px-2.5 py-1 text-xs font-semibold" style={{ background: 'var(--panel)', color: 'var(--success)' }}>✓ Marcar todo como pagado</button>
                  )}
                </div>
                <div className="p-3 grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
                  <div className="space-y-3">
                    {pend.map((f) => {
                      const cs = normCuentas(f.cuentas).filter((c) => c.cuenta_id || c.nombre || c.dias != null)
                      const k = pagoPorDia(f)
                      const dias = cs.reduce((t, c) => t + (Number(c.dias) || 0), 0)
                      const claveF = 'f:' + f.id
                      return (
                        <div key={f.id} data-ig-resumen-fila className="rounded-md p-2.5" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-semibold">Fecha de pago {fechaTxt(f)}</span>
                            <span className="ml-auto text-sm font-semibold gold-text tabular-nums" data-ig-resumen-fila-total>{money(cuantia(f))}</span>
                          </div>
                          <p className="text-[11px] mb-1" style={lbl}>Pago por cuenta mensual {money(Number(f.pago_cuenta) || 0)} → por día {money(k)}</p>
                          {cs.length === 0 && <p className="text-xs" style={lbl}>Esta fila no tiene cuentas.</p>}
                          {cs.map((c, i) => <div key={i}>{fila2(nombreCuenta(c), r2((Number(c.dias) || 0) * k), `${Number(c.dias) || 0} días × ${money(k)}`)}</div>)}
                          {cs.length > 1 && fila2('Subtotal por cuentas', r2(dias * k), `${dias} días`)}
                          {Number(f.bonos) ? fila2('Bonos', Number(f.bonos)) : null}
                          {Number(f.adelanto) ? fila2('Adelanto', Number(f.adelanto)) : null}
                          {Number(f.penalizacion) ? fila2('Penalización', -Math.abs(Number(f.penalizacion))) : null}
                          {Number(f.deuda) ? fila2('Deuda', -Math.abs(Number(f.deuda))) : null}
                          {f.notas && <p className="text-[11px] mt-1" style={lbl}>Notas: {f.notas}</p>}
                          {pend.length > 1 && (
                            <div className="mt-2 text-right">
                              {confirmar === claveF ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="text-xs">¿Marcar este pago como pagado?</span>
                                  <button disabled={trabajando} onClick={() => pagar([f.id])} data-ig-resumen-confirmar className="rounded px-2 py-1 text-xs font-semibold" style={{ background: 'var(--accent-soft)', color: 'var(--success)' }}>{trabajando ? '…' : 'Sí'}</button>
                                  <button disabled={trabajando} onClick={() => setConfirmar(null)} className="rounded px-2 py-1 text-xs" style={{ color: 'var(--text-muted)' }}>No</button>
                                </span>
                              ) : <button onClick={() => setConfirmar(claveF)} data-ig-resumen-pagar-fila className="rounded px-2 py-1 text-[11px]" style={{ background: 'var(--accent-soft)', color: 'var(--success)' }}>✓ Solo este pago</button>}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                  <div>
                    <p className="text-xs font-semibold mb-2">Dónde pagarle</p>
                    {ms.length === 0 && <p className="text-xs rounded px-2 py-1.5" style={{ color: 'var(--danger)', border: '1px solid var(--danger)' }} data-ig-resumen-sin-metodo>⚠ Esta persona no tiene ninguna forma de pago registrada (se añade en su pestaña, en «Formas de pago»).</p>}
                    <div className="space-y-2">
                      {ms.map((m) => (
                        <div key={m.id} data-ig-resumen-metodo className="rounded-md p-2 flex gap-2" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
                          {m.qr && <button onClick={() => setQrGrande({ m, p })} title="Ampliar QR" className="rounded shrink-0" style={{ background: '#fff', padding: 2, height: 'fit-content' }}><img src={m.qr} alt="QR" style={{ width: 64, height: 64, objectFit: 'contain' }} /></button>}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold">{m.nombre || 'Forma de pago'}</p>
                            {m.direccion ? <p className="text-xs break-all" style={{ fontFamily: 'monospace', color: 'var(--text-muted)' }}>{m.direccion}</p> : <p className="text-xs" style={lbl}>Sin dirección escrita{m.qr ? ' (solo QR)' : ''}</p>}
                            {m.direccion && <button onClick={() => copiar('m' + m.id, m.direccion)} data-ig-resumen-copiar className="text-[11px] mt-0.5" style={{ color: 'var(--accent)' }}>{copiado === 'm' + m.id ? '✓ Copiada' : 'Copiar dirección'}</button>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
          {sinPendiente.length > 0 && conPendiente.length > 0 && <p className="text-xs" style={lbl}>Sin pagos pendientes: {sinPendiente.map((g) => g.p.nombre).join(', ')}.</p>}
        </div>
      </div>
      {qrGrande && (
        <div onClick={(e) => { e.stopPropagation(); setQrGrande(null) }} className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.8)' }}>
          <div className="rounded-lg p-4 text-center" style={{ background: 'var(--panel)', border: '1px solid var(--border)', maxHeight: '94vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <p className="text-sm mb-1">{qrGrande.p.nombre} · {qrGrande.m.nombre || 'Forma de pago'}</p>
            {qrGrande.m.direccion && <p className="text-xs mb-3 break-all" style={{ color: 'var(--text-muted)', maxWidth: 440, fontFamily: 'monospace' }}>{qrGrande.m.direccion}</p>}
            <img src={qrGrande.m.qr} alt="QR" style={{ width: 'min(88vw, 440px)', background: '#fff', padding: 8, borderRadius: 6 }} />
            <div className="mt-3"><Button variant="ghost" onClick={() => setQrGrande(null)}>Cerrar</Button></div>
          </div>
        </div>
      )}
    </div>
  )
}

// =====================================================================================
// Desglose del pago total de una fila (qué suma cada parte)
// =====================================================================================
function DesglosePagoIG({ persona, fila, cuentasIG, color, onCerrar }) {
  const cs = normCuentas(fila.cuentas)
  const k = pagoPorDia(fila)
  const nombreCuenta = (c) => { const r = cuentasIG.find((x) => x.id === c.cuenta_id); return c.cuenta_id && r ? '@' + r.username : c.nombre ? '@' + c.nombre : 'Cuenta sin asignar' }
  const dias = cs.reduce((t, c) => t + (Number(c.dias) || 0), 0)
  const base = r2(dias * k)
  const pen = -Math.abs(Number(fila.penalizacion) || 0), deu = -Math.abs(Number(fila.deuda) || 0)
  const fila2 = (etq, v, extra) => (
    <div className="flex items-baseline justify-between py-1.5" style={{ borderTop: '1px solid var(--border)' }}>
      <span className="text-sm">{etq}{extra && <span className="text-xs ml-2" style={lbl}>{extra}</span>}</span>
      <span className="tabular-nums text-sm" style={{ color: v < 0 ? 'var(--danger)' : 'var(--text)' }}>{money(v)}</span>
    </div>
  )
  return (
    <div onClick={onCerrar} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.75)' }} data-ig-desglose-modal>
      <div className="rounded-lg overflow-hidden" style={{ background: 'var(--panel)', border: '1px solid var(--border)', width: 'min(96vw, 520px)', maxHeight: '94vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3" style={{ background: color, color: textoSobre(color) }}>
          <p className="text-sm font-semibold">Desglose del pago · {persona.nombre}</p>
          <p className="text-xs opacity-90">{fila.fecha_pago ? 'Fecha de pago ' + fila.fecha_pago.split('-').reverse().join('/') : 'Sin fecha de pago'}{fila.estado ? ' · ' + fila.estado : ''}</p>
        </div>
        <div className="p-4">
          <p className="text-xs mb-2" style={lbl}>Pago por cuenta mensual {money(Number(fila.pago_cuenta) || 0)} → por día {money(k)} <span>((mensual ÷ 2) ÷ 12)</span></p>
          {cs.length === 0 && <p className="text-sm" style={lbl}>Esta fila no tiene cuentas.</p>}
          {cs.map((c, i) => fila2(nombreCuenta(c), r2((Number(c.dias) || 0) * k), `${Number(c.dias) || 0} días × ${money(k)}`))}
          {fila2('Subtotal por cuentas', base, `${dias} días en total`)}
          {fila2('Bonos', Number(fila.bonos) || 0)}
          {fila2('Adelanto', Number(fila.adelanto) || 0)}
          {fila2('Penalización', pen)}
          {fila2('Deuda', deu)}
          <div className="flex items-baseline justify-between pt-2 mt-1" style={{ borderTop: '2px solid var(--border)' }}>
            <span className="text-sm font-semibold">Total a pagar</span>
            <strong className="tabular-nums text-lg gold-text" data-ig-desglose-total>{money(cuantia(fila))}</strong>
          </div>
          {fila.notas && <p className="text-xs mt-3" style={lbl}>Notas: {fila.notas}</p>}
          <div className="mt-4 text-center"><Button variant="ghost" onClick={onCerrar}>Cerrar</Button></div>
        </div>
      </div>
    </div>
  )
}

// =====================================================================================
// Formas de pago de una persona
// =====================================================================================
const SUGERENCIAS_PAGO = ['USDC · ETH', 'USDC · BSC', 'USDT · BSC', 'Binance ID', 'PayPal', 'Wise', 'Transferencia bancaria', 'Bizum']
function imagenAQrIG(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file); const img = new Image()
    img.onload = () => {
      const hacer = (max, tipo, q) => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); return c.toDataURL(tipo, q) }
      let d = hacer(1000, 'image/png'); if (d.length > 450000) d = hacer(1000, 'image/jpeg', 0.92); if (d.length > 450000) d = hacer(800, 'image/jpeg', 0.88)
      URL.revokeObjectURL(url); resolve(d)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo abrir la imagen.')) }
    img.src = url
  })
}

// Formas de pago de una persona: tantas como haga falta, cada una con su dirección/ID y su QR
function FormasDePago({ persona, metodos, setMetodos, setMsg }) {
  const [grande, setGrande] = useState(null)
  async function añadir() {
    const { data, error } = await supabase.from('ig_pagos_metodos').insert({ persona_id: persona.id, nombre: '', direccion: '', qr: '', orden: metodos.length ? Math.max(...metodos.map((m) => m.orden)) + 1 : 0 }).select().single()
    if (error) return setMsg(/ig_pagos_metodos|relation|schema cache/i.test(error.message) ? MSG_TABLAS : error.message)
    setMetodos((l) => [...l, data]); setMsg('')
  }
  async function guardar(m, campos) {
    setMetodos((l) => l.map((x) => (x.id === m.id ? { ...x, ...campos } : x)))
    const { error } = await supabase.from('ig_pagos_metodos').update(campos).eq('id', m.id); if (error) setMsg(error.message)
  }
  async function borrar(m) {
    if (!confirm(`¿Eliminar la forma de pago «${m.nombre || 'sin nombre'}»${m.qr ? ' y su QR' : ''}?`)) return
    const { error } = await supabase.from('ig_pagos_metodos').delete().eq('id', m.id)
    if (error) return setMsg(error.message)
    setMetodos((l) => l.filter((x) => x.id !== m.id))
  }
  async function subirQr(m, file) {
    if (!file) return
    try {
      const dato = await imagenAQrIG(file)
      const campos = { qr: dato }
      // si el QR se puede leer, se rellena solo la dirección (y el nombre) cuando están vacíos
      const texto = await leerQr(file); const a = texto ? analizarQr(texto) : null
      if (a && a.direccion) { if (!m.direccion) campos.direccion = a.direccion; if (!m.nombre && a.slot) campos.nombre = NOMBRE_SLOT[a.slot] || '' }
      await guardar(m, campos)
    } catch (e) { setMsg(e.message) }
  }
  return (
    <Panel className="p-4" data-ig-formas>
      <div className="flex items-center gap-3 mb-3">
        <p className="text-sm font-medium">💳 Formas de pago</p>
        <button onClick={añadir} data-ig-add-metodo className="text-xs rounded px-2.5 py-1 font-medium" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent)' }}>＋ Forma de pago</button>
      </div>
      {metodos.length === 0 && <p className="text-xs" style={lbl}>Todavía no hay formas de pago. Pulsa «＋ Forma de pago» para añadir la primera (dirección o ID, y su QR).</p>}
      <datalist id="ig-sugerencias-pago">{SUGERENCIAS_PAGO.map((x) => <option key={x} value={x} />)}</datalist>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
        {metodos.map((m) => (
          <div key={m.id} data-ig-metodo className="rounded-lg p-3 flex gap-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
            <div className="shrink-0 text-center" style={{ width: 96 }}>
              {m.qr
                ? <button onClick={() => setGrande(m)} title="Ampliar QR" data-ig-qr-ver className="rounded block" style={{ background: '#fff', padding: 2 }}><img src={m.qr} alt="QR" style={{ width: 92, height: 92, objectFit: 'contain' }} /></button>
                : <label className="flex items-center justify-center rounded cursor-pointer text-xs text-center" style={{ width: 96, height: 96, border: '1px dashed var(--border)', color: 'var(--text-muted)' }}>Subir QR<input type="file" accept="image/*" className="hidden" data-ig-qr-subir onChange={(e) => { subirQr(m, e.target.files[0]); e.target.value = '' }} /></label>}
              {m.qr && (
                <div className="mt-1 flex justify-center gap-2 text-[11px]">
                  <label className="cursor-pointer" style={{ color: 'var(--accent)' }}>Cambiar<input type="file" accept="image/*" className="hidden" onChange={(e) => { subirQr(m, e.target.files[0]); e.target.value = '' }} /></label>
                  <button onClick={() => guardar(m, { qr: '' })} style={{ color: 'var(--danger)' }}>Quitar</button>
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <input list="ig-sugerencias-pago" defaultValue={m.nombre} key={m.id + 'n' + m.nombre} placeholder="Forma de pago (USDC · ETH, PayPal…)" data-ig-metodo-nombre onBlur={(e) => e.target.value.trim() !== m.nombre && guardar(m, { nombre: e.target.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="w-full rounded px-2 py-1 text-sm font-medium" style={{ background: 'var(--panel)', border: '1px solid var(--border)', color: 'var(--text)' }} />
              <input defaultValue={m.direccion} key={m.id + 'd' + m.direccion} placeholder="Dirección, ID o correo" data-ig-metodo-direccion onBlur={(e) => e.target.value.trim() !== m.direccion && guardar(m, { direccion: e.target.value.trim() })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="w-full rounded px-2 py-1 text-xs" style={{ background: 'var(--panel)', border: '1px solid var(--border)', color: 'var(--text)', fontFamily: 'monospace' }} />
              <div className="flex items-center gap-3 text-[11px]">
                {m.direccion && <button onClick={() => navigator.clipboard && navigator.clipboard.writeText(m.direccion)} style={{ color: 'var(--accent)' }}>Copiar</button>}
                <button onClick={() => borrar(m)} className="ml-auto" style={{ color: 'var(--danger)' }}>Eliminar</button>
              </div>
            </div>
          </div>
        ))}
      </div>
      {grande && (
        <div onClick={() => setGrande(null)} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.75)' }}>
          <div className="rounded-lg p-4 text-center" style={{ background: 'var(--panel)', border: '1px solid var(--border)', maxHeight: '94vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <p className="text-sm mb-1">{persona.nombre} · {grande.nombre || 'Forma de pago'}</p>
            {grande.direccion && <p className="text-xs mb-3 break-all" style={{ color: 'var(--text-muted)', maxWidth: 440, fontFamily: 'monospace' }}>{grande.direccion}</p>}
            <img src={grande.qr} alt="QR" style={{ width: 'min(88vw, 440px)', background: '#fff', padding: 8, borderRadius: 6 }} />
            <div className="mt-3"><Button variant="ghost" onClick={() => setGrande(null)}>Cerrar</Button></div>
          </div>
        </div>
      )}
    </Panel>
  )
}

// =====================================================================================
// Views reels (la hoja VIEWS REELS)
// =====================================================================================
function ViewsReels({ setMsg }) {
  const [bloques, setBloques] = useState([])
  const [sel, setSel] = useState(null)
  const [periodos, setPeriodos] = useState([])
  const [reels, setReels] = useState([])
  const [extra, setExtra] = useState({}) // periodo_id → filas visibles adicionales
  const [cargando, setCargando] = useState(true)
  const [cuentasIG, setCuentasIG] = useState([]) // cuentas registradas en «Cuentas de Instagram»
  const [abierto, setAbierto] = useState({}) // quincenas con «Ver más» abierto
  const barraArribaV = useRef(null), cuerpoV = useRef(null), sincroV = useRef(false)
  const [anchoV, setAnchoV] = useState(1)
  const [nuevo, setNuevo] = useState(null)   // ventana «Añadir nuevo registro»: { cuentaId, desde, hasta, previo, editado, error, trabajando }
  const [recien, setRecien] = useState(null)   // quincena recién creada (se resalta y se enseña)

  useEffect(() => {
    supabase.from('ig_views_bloques').select('*').order('orden').order('created_at').then(({ data, error }) => {
      if (error) setMsg(/ig_views|relation|schema cache|does not exist/i.test(error.message || '') ? MSG_TABLAS : error.message)
      ;(async () => {
        const { data: cu } = await supabase.from('instagram_accounts').select('id, username, archivada').order('username')
        const cuentas = (cu || []).filter((c) => !c.archivada)
        setCuentasIG(cuentas)
        // Los bloques importados se enlazan solos con la cuenta registrada cuyo @usuario aparece en su nombre (solo si hay una clara)
        const lista = data || []
        for (const b of lista) {
          if (b.instagram_account_id) continue
          const n = norm(b.nombre)
          const cand = cuentas.filter((c) => norm(c.username).length >= 5 && n.includes(norm(c.username)) && !lista.some((o) => o.instagram_account_id === c.id))
          const mejor = cand.sort((x, y) => norm(y.username).length - norm(x.username).length)[0]
          if (mejor && (cand.length === 1 || norm(mejor.username).length > norm(cand[1].username).length)) {
            const { error: e2 } = await supabase.from('ig_views_bloques').update({ instagram_account_id: mejor.id, nombre: mejor.username }).eq('id', b.id)
            if (!e2) { b.instagram_account_id = mejor.id; b.nombre = mejor.username }
          }
        }
        setBloques(lista); setSel((lista[0] && lista[0].id) || null); setCargando(false)
      })()
    })
  }, [])
  useEffect(() => {
    if (!sel) { setPeriodos([]); setReels([]); return }
    let vivo = true
    ;(async () => {
      const { data: ps } = await supabase.from('ig_views_periodos').select('*').eq('bloque_id', sel).order('orden').order('created_at')
      const ids = (ps || []).map((p) => p.id)
      const { data: rs } = ids.length ? await supabase.from('ig_views_reels').select('*').in('periodo_id', ids).order('n').limit(5000) : { data: [] }
      if (vivo) { setPeriodos([...(ps || [])].sort(compararCrono)); setReels(rs || []) }
    })()
    return () => { vivo = false }
  }, [sel])

  useEffect(() => {
    if (!recien) return undefined
    const t0 = setTimeout(() => { const el = document.querySelector(`[data-ig-periodo-id="${recien}"]`); if (el && el.scrollIntoView) el.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }) }, 150)
    const t1 = setTimeout(() => setRecien(null), 6000)
    return () => { clearTimeout(t0); clearTimeout(t1) }
  }, [recien, periodos])

  // barra de desplazamiento horizontal también arriba (sincronizada con la de abajo)
  useEffect(() => {
    const el = cuerpoV.current
    if (!el) return undefined
    const medir = () => setAnchoV(el.scrollWidth)
    medir()
    window.addEventListener('resize', medir)
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(medir) : null
    if (ro) { ro.observe(el); Array.from(el.children).forEach((c) => ro.observe(c)) }
    return () => { window.removeEventListener('resize', medir); if (ro) ro.disconnect() }
  }, [periodos, reels, abierto, extra, sel, cargando])
  const scrollDeV = (origen, destino) => () => { if (sincroV.current) { sincroV.current = false; return } if (destino.current && destino.current.scrollLeft !== origen.current.scrollLeft) { sincroV.current = true; destino.current.scrollLeft = origen.current.scrollLeft } }

  const bloque = bloques.find((b) => b.id === sel)
  const cuentasLibres = cuentasIG.filter((c) => !bloques.some((b) => b.instagram_account_id === c.id))
  const etiquetaBloque = (b) => { const c = cuentasIG.find((x) => x.id === b.instagram_account_id); return c ? '@' + c.username : '⚠ ' + (b.nombre || 'sin asignar') }
  async function asignarCuenta(cuentaId) {
    const c = cuentasIG.find((x) => x.id === cuentaId); if (!c) return
    setBloques((l) => l.map((b) => (b.id === sel ? { ...b, instagram_account_id: c.id, nombre: c.username } : b)))
    const { error } = await supabase.from('ig_views_bloques').update({ instagram_account_id: c.id, nombre: c.username }).eq('id', sel); if (error) setMsg(error.message)
  }
  async function borrarBloque() {
    if (!confirm(`¿Eliminar la cuenta «${bloque.nombre || 'sin nombre'}» con todas sus quincenas y reels? No se puede deshacer.`)) return
    const { error } = await supabase.from('ig_views_bloques').delete().eq('id', sel)
    if (error) return setMsg(error.message)
    const resto = bloques.filter((b) => b.id !== sel); setBloques(resto); setSel(resto[0] ? resto[0].id : null)
  }
  // Crea una quincena. La «media de la quincena anterior» se rellena sola con el promedio por reel de la última quincena de esa cuenta (se puede cambiar).
  async function insertarPeriodo(bloqueId, etiqueta, ps, rs) {
    const ultima = anteriorA(ps, etiqueta)
    const media = ultima ? mediaDe(rs.filter((r) => r.periodo_id === ultima.id)) : null
    const base = { bloque_id: bloqueId, etiqueta, orden: ps.length ? Math.max(...ps.map((p) => p.orden || 0)) + 1 : 0 }
    let { data, error } = await supabase.from('ig_views_periodos').insert(media != null ? { ...base, media_anterior: media } : base).select().single()
    if (error && /media_anterior/i.test(error.message || '')) {   // la columna todavía no existe: se crea igualmente y se avisa
      ;({ data, error } = await supabase.from('ig_views_periodos').insert(base).select().single())
      if (!error) setMsg(MSG_MEDIA)
    }
    return { data, error, media }
  }
  // Datos de la última quincena de una cuenta (para proponer las fechas y la media)
  async function cargarCuentaIG(cuentaId) {
    const b = bloques.find((x) => x.instagram_account_id === cuentaId)
    if (!b) return { bloque: null, ps: [], rs: [] }
    const { data: ps } = await supabase.from('ig_views_periodos').select('*').eq('bloque_id', b.id).order('orden').order('created_at')
    const ids = (ps || []).map((x) => x.id)
    const { data: rs } = ids.length ? await supabase.from('ig_views_reels').select('*').in('periodo_id', ids).order('n').limit(5000) : { data: [] }
    return { bloque: b, ps: [...(ps || [])].sort(compararCrono), rs: rs || [] }
  }
  function previoDe(ps, rs, etiqueta) {
    const ultima = etiqueta ? anteriorA(ps, etiqueta) : (ps.length ? ps[ps.length - 1] : null)
    return ultima ? { etiqueta: ultima.etiqueta, media: mediaDe(rs.filter((r) => r.periodo_id === ultima.id)) } : null
  }
  async function elegirCuentaNuevo(cuentaId) {
    setNuevo((n) => ({ ...n, cuentaId, previo: cuentaId ? 'cargando' : null, error: '' }))
    if (!cuentaId) return
    const { ps, rs } = await cargarCuentaIG(cuentaId)
    const previo = previoDe(ps, rs)
    setNuevo((n) => {
      if (!n || n.cuentaId !== cuentaId) return n
      const prop = !n.editado && previo ? proponerPeriodo(previo.etiqueta) : null
      return { ...n, previo, datos: { ps, rs }, ...(prop ? prop : {}) }
    })
  }
  async function abrirNuevo() {
    const cuentaId = bloque && bloque.instagram_account_id ? bloque.instagram_account_id : ''
    setNuevo({ cuentaId, desde: '', hasta: '', previo: null, editado: false, error: '', trabajando: false })
    if (cuentaId) elegirCuentaNuevo(cuentaId)
  }
  async function crearRegistro() {
    const n = nuevo; if (!n) return
    if (!n.cuentaId) return setNuevo({ ...n, error: 'Elige la cuenta.' })
    if (!n.desde || !n.hasta) return setNuevo({ ...n, error: 'Pon las dos fechas del periodo.' })
    if (n.hasta < n.desde) return setNuevo({ ...n, error: 'La fecha final no puede ser anterior a la inicial.' })
    setNuevo({ ...n, trabajando: true, error: '' })
    const etiqueta = etiquetaPeriodo(n.desde, n.hasta)
    let { bloque: b, ps, rs } = await cargarCuentaIG(n.cuentaId)
    if (ps.some((x) => { const l = leerPeriodo(x.etiqueta); return x.etiqueta === etiqueta || (l && l.desde === n.desde && l.hasta === n.hasta) })) {
      return setNuevo({ ...n, trabajando: false, error: 'Esa cuenta ya tiene un registro de ese periodo.' })
    }
    if (!b) {
      const c = cuentasIG.find((x) => x.id === n.cuentaId)
      const { data, error } = await supabase.from('ig_views_bloques').insert({ nombre: c.username, instagram_account_id: c.id, orden: bloques.length }).select().single()
      if (error) return setNuevo({ ...n, trabajando: false, error: error.message })
      b = data; setBloques((l) => [...l, data])
    }
    const { data, error } = await insertarPeriodo(b.id, etiqueta, ps, rs)
    if (error) return setNuevo({ ...n, trabajando: false, error: error.message })
    if (b.id === sel) setPeriodos((l) => [...l, data].sort(compararCrono)); else setSel(b.id)
    setRecien(data.id); setNuevo(null)
  }
  async function guardarMedia(p, v) {
    const antes = p.media_anterior
    setPeriodos((l) => l.map((x) => (x.id === p.id ? { ...x, media_anterior: v } : x)))
    const { error } = await supabase.from('ig_views_periodos').update({ media_anterior: v }).eq('id', p.id)
    if (error) { setPeriodos((l) => l.map((x) => (x.id === p.id ? { ...x, media_anterior: antes } : x))); setMsg(/media_anterior/i.test(error.message || '') ? MSG_MEDIA : error.message); return }
    setMsg('')
  }
  async function etiquetar(p, etiqueta) {
    setPeriodos((l) => l.map((x) => (x.id === p.id ? { ...x, etiqueta } : x)))
    const { error } = await supabase.from('ig_views_periodos').update({ etiqueta }).eq('id', p.id); if (error) setMsg(error.message)
  }
  async function borrarPeriodo(p) {
    if (!confirm(`¿Eliminar la quincena ${p.etiqueta || ''} con sus reels?`)) return
    const { error } = await supabase.from('ig_views_periodos').delete().eq('id', p.id)
    if (error) return setMsg(error.message)
    setPeriodos((l) => l.filter((x) => x.id !== p.id)); setReels((l) => l.filter((r) => r.periodo_id !== p.id))
  }
  async function guardarReel(p, n, actual, campos) {
    const fila = { periodo_id: p.id, n, visitas: actual ? actual.visitas : null, multiplicador: actual ? actual.multiplicador : '', cuantia: actual ? actual.cuantia : null, ...campos }
    const { data, error } = await supabase.from('ig_views_reels').upsert(fila, { onConflict: 'periodo_id,n' }).select().single()
    if (error) return setMsg(error.message)
    setMsg('')
    setReels((l) => (actual ? l.map((r) => (r.id === actual.id ? data : r)) : [...l, data]))
  }
  async function borrarReel(r) {
    const { error } = await supabase.from('ig_views_reels').delete().eq('id', r.id)
    if (error) return setMsg(error.message)
    setReels((l) => l.filter((x) => x.id !== r.id))
  }

  const pvNuevo = !nuevo ? null : nuevo.previo === 'cargando' ? 'cargando' : (nuevo.datos && nuevo.desde && nuevo.hasta ? previoDe(nuevo.datos.ps, nuevo.datos.rs, etiquetaPeriodo(nuevo.desde, nuevo.hasta)) : nuevo.previo)
  if (cargando) return <p style={lbl}>Cargando…</p>
  return (
    <div className="space-y-4">
      <Panel className="p-4">
        <div className="flex flex-wrap gap-3 items-end">
          <Button onClick={abrirNuevo} data-ig-nuevo-registro>➕ Añadir nuevo registro</Button>
          <div>
            <label className="text-xs block mb-1" style={lbl}>Cuenta</label>
            <select value={sel || ''} onChange={(e) => setSel(e.target.value)} data-ig-bloque-select className="rounded px-2 py-1.5 text-sm" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)', minWidth: 260 }}>
              {bloques.map((b) => <option key={b.id} value={b.id}>{etiquetaBloque(b)}</option>)}
            </select>
          </div>
          {bloque && !bloque.instagram_account_id && (
            <div>
              <label className="text-xs block mb-1" style={lbl}>Cuenta de Instagram registrada</label>
              <select value={bloque.instagram_account_id || ''} data-ig-asignar-cuenta onChange={(e) => asignarCuenta(e.target.value)} className="rounded px-2 py-1.5 text-sm" style={{ background: 'var(--panel-alt)', border: '1px solid ' + (bloque.instagram_account_id ? 'var(--border)' : 'var(--danger)'), color: 'var(--text)', minWidth: 230 }}>
                {!bloque.instagram_account_id && <option value="">⚠ Sin asignar ({bloque.nombre || '—'})</option>}
                {cuentasIG.filter((c) => c.id === bloque.instagram_account_id || cuentasLibres.some((l) => l.id === c.id)).map((c) => <option key={c.id} value={c.id}>@{c.username}</option>)}
              </select>
            </div>
          )}
          {bloque && <button onClick={borrarBloque} className="text-xs ml-auto" style={{ color: 'var(--danger)' }}>Eliminar cuenta</button>}
        </div>
      </Panel>
      {nuevo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }} data-ig-nuevo-modal onMouseDown={(e) => { if (e.target === e.currentTarget && !nuevo.trabajando) setNuevo(null) }}>
          <Panel className="p-5 w-full" style={{ maxWidth: 460 }}>
            <h3 className="font-semibold mb-1">Añadir nuevo registro</h3>
            <p className="text-xs mb-4" style={lbl}>Elige la cuenta y el periodo. Después apunta las visitas de cada reel: el multiplicador se calcula contra la media de la quincena anterior y la cuantía del bono la escribes tú.</p>
            <label className="text-xs block mb-1" style={lbl}>Cuenta</label>
            <select value={nuevo.cuentaId} onChange={(e) => elegirCuentaNuevo(e.target.value)} data-ig-nuevo-cuenta className="rounded px-2 py-1.5 text-sm w-full mb-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }}>
              <option value="">Elige una cuenta…</option>
              {cuentasIG.map((c) => <option key={c.id} value={c.id}>@{c.username}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-3 mb-2">
              <div><label className="text-xs block mb-1" style={lbl}>Periodo: desde</label><input type="date" value={nuevo.desde} onChange={(e) => setNuevo({ ...nuevo, desde: e.target.value, editado: true, error: '' })} data-ig-nuevo-desde className="rounded px-2 py-1.5 text-sm w-full" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }} /></div>
              <div><label className="text-xs block mb-1" style={lbl}>Periodo: hasta</label><input type="date" value={nuevo.hasta} onChange={(e) => setNuevo({ ...nuevo, hasta: e.target.value, editado: true, error: '' })} data-ig-nuevo-hasta className="rounded px-2 py-1.5 text-sm w-full" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }} /></div>
            </div>
            <p className="text-xs mb-3" style={lbl} data-ig-nuevo-previo>
              {pvNuevo === 'cargando' ? 'Mirando la quincena anterior…'
                : pvNuevo ? (pvNuevo.media != null ? <>Quincena anterior: {pvNuevo.etiqueta} · media <strong style={{ color: 'var(--text)' }}>{fmtMedia(pvNuevo.media)}</strong> visitas por reel (se pondrá sola, la podrás cambiar).</> : <>Quincena anterior: {pvNuevo.etiqueta}, pero no tiene visitas apuntadas: la media la escribirás tú.</>)
                  : nuevo.cuentaId ? 'Esta cuenta no tiene quincenas anteriores: la media la escribirás tú.' : ''}
            </p>
            {nuevo.error && <p className="text-xs mb-3" style={{ color: 'var(--danger)' }} data-ig-nuevo-error>{nuevo.error}</p>}
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={() => setNuevo(null)} disabled={nuevo.trabajando}>Cancelar</Button>
              <Button onClick={crearRegistro} disabled={nuevo.trabajando} data-ig-nuevo-crear>{nuevo.trabajando ? 'Creando…' : 'Crear registro'}</Button>
            </div>
          </Panel>
        </div>
      )}
      {!bloque ? <Panel className="p-6"><p style={lbl}>No hay cuentas todavía. Pulsa «Añadir nuevo registro» para empezar (o ejecuta el SQL 153 para importar tu Excel).</p></Panel>
        : periodos.length === 0 ? <Panel className="p-6"><p style={lbl}>Esta cuenta aún no tiene quincenas. Pulsa «Añadir nuevo registro».</p></Panel>
          : (
            <div>
            <div ref={barraArribaV} className="ig-scroll" data-ig-scroll-top-views onScroll={scrollDeV(barraArribaV, cuerpoV)} style={{ overflowX: 'scroll', overflowY: 'hidden', height: 16 }}><div style={{ width: anchoV, height: 1 }} /></div>
            <div ref={cuerpoV} className="flex gap-3 pb-3 items-stretch ig-scroll" data-ig-scroll-views onScroll={scrollDeV(cuerpoV, barraArribaV)} style={{ overflow: 'scroll', maxHeight: '78vh' }}>
              {[...periodos].reverse().map((p) => {   // de la quincena más reciente (izquierda) a la más antigua (derecha)
                const idxP = periodos.indexOf(p)   // «anterior» siempre es la anterior en el tiempo
                const rs = reels.filter((r) => r.periodo_id === p.id)
                const anterior = idxP > 0 ? periodos[idxP - 1] : null
                const sugerida = anterior ? mediaDe(reels.filter((r) => r.periodo_id === anterior.id)) : null
                const media = Number(p.media_anterior) > 0 ? Number(p.media_anterior) : null   // con media, el multiplicador se calcula solo
                const porN = Object.fromEntries(rs.map((r) => [r.n, r]))
                const maxN = Math.max(0, ...rs.map((r) => r.n))
                const abiertaP = !!abierto[p.id]
                const visibles = abiertaP ? Math.max(FILAS_REELS, maxN) + (extra[p.id] || 0) : FILAS_REELS   // todas las quincenas miden lo mismo
                const totalVis = rs.reduce((s, r) => s + (Number(r.visitas) || 0), 0)
                const cant = rs.length
                const totalBonos = r2(rs.reduce((s, r) => s + (Number(r.cuantia) || 0), 0))
                const cantBonos = media ? rs.filter((r) => multiplicadorDe(r.visitas, media).califica).length : rs.filter((r) => r.multiplicador !== '' && leerNumero(r.multiplicador) != null && /^\s*[0-9.,]+\s*$/.test(r.multiplicador)).length
                return (
                  <Panel key={p.id} className="p-3 shrink-0 flex flex-col" style={{ width: 380, ...(recien === p.id ? { outline: '2px solid var(--accent)' } : {}) }} data-ig-periodo={p.etiqueta} data-ig-periodo-id={p.id}>
                    <div className="flex items-center gap-2 mb-2">
                      <Celda tipo="text" valor={p.etiqueta} onGuardar={(v) => etiquetar(p, v.trim())} ancho={230} className="font-medium" />
                      <button onClick={() => borrarPeriodo(p)} title="Eliminar quincena" className="text-xs ml-auto" style={{ color: 'var(--danger)' }}>✕</button>
                    </div>
                    <div className="mb-2 p-2 rounded text-xs" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', minHeight: 140 }} data-ig-media-bloque>
                      <div className="flex items-center justify-between gap-2">
                        <span style={lbl}>Media de visitas de la quincena anterior</span>
                        <Celda valor={p.media_anterior} onGuardar={(v) => guardarMedia(p, v)} ancho={96} data-ig-media />
                      </div>
                      {sugerida != null && (p.media_anterior == null || Math.round(sugerida) !== Math.round(Number(p.media_anterior))) && (
                        <div className="flex items-center justify-between gap-2 mt-1.5" data-ig-media-sugerida>
                          <span style={lbl}>La quincena anterior ({anterior.etiqueta}) promedia <strong style={{ color: 'var(--text)' }}>{fmtMedia(sugerida)}</strong> por reel</span>
                          <button onClick={() => guardarMedia(p, sugerida)} className="px-2 py-0.5 rounded shrink-0" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }} data-ig-usar-media>Usar</button>
                        </div>
                      )}
                      {!media && <p className="mt-1.5" style={lbl} data-ig-sin-media>{sugerida == null ? 'Escribe la media de visitas por reel de la quincena anterior y el multiplicador de cada reel se calculará solo.' : 'Sin media, el multiplicador se escribe a mano.'}</p>}
                      {media && <p className="mt-1.5" style={lbl}>Multiplicador = visitas del reel ÷ {fmtMedia(media)} · hay bonificación desde x{UMBRAL_MULTIPLICADOR}. La cuantía se escribe a mano.</p>}
                    </div>
                    <table className="w-full text-sm" style={{ borderCollapse: 'collapse' }}>
                      <thead><tr className="text-xs text-left" style={lbl}><th className="py-1 pr-2">Reel</th><th className="pr-2">Visitas</th><th className="pr-2">Multiplicador</th><th className="pr-2">Cuantía</th><th /></tr></thead>
                      <tbody>
                        {Array.from({ length: visibles }, (_, i) => i + 1).map((n) => {
                          const r = porN[n]
                          const mu = media ? multiplicadorDe(r ? r.visitas : null, media) : null
                          return (
                            <tr key={n} style={{ borderTop: '1px solid var(--border)', ...(mu && mu.califica ? { background: 'var(--accent-soft)' } : {}) }} data-ig-fila-bono={mu && mu.califica ? '1' : undefined}>
                              <td className="py-1 pr-2 tabular-nums" style={{ color: r ? 'var(--text)' : 'var(--text-muted)' }}>{n}</td>
                              <td className="pr-2 py-0.5"><Celda valor={r ? r.visitas : null} onGuardar={(v) => guardarReel(p, n, r, { visitas: v })} ancho={84} data-ig-visitas /></td>
                              <td className="pr-2 py-0.5">
                                {mu
                                  ? <span className="tabular-nums text-sm" data-ig-mult-auto style={{ color: mu.califica ? 'var(--accent)' : 'var(--text-muted)', fontWeight: mu.califica ? 700 : 400, display: 'inline-block', width: 76, paddingLeft: 6 }}>{mu.texto || '—'}</span>
                                  : <Celda tipo="text" valor={r ? r.multiplicador : ''} onGuardar={(v) => guardarReel(p, n, r, { multiplicador: v.trim() })} ancho={76} data-ig-mult />}
                              </td>
                              <td className="pr-2 py-0.5"><Celda valor={r ? r.cuantia : null} onGuardar={(v) => guardarReel(p, n, r, { cuantia: v })} ancho={64} data-ig-cuantia-reel /></td>
                              <td>{r && <button onClick={() => borrarReel(r)} title="Quitar este reel" className="text-xs" style={{ color: 'var(--text-muted)' }}>✕</button>}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                    <div className="mt-1 flex items-center gap-3 text-xs" style={{ minHeight: 24 }}>
                      {!abiertaP && maxN >= FILAS_REELS && <button onClick={() => setAbierto((a) => ({ ...a, [p.id]: true }))} data-ig-ver-mas style={{ color: 'var(--accent)' }}>{maxN > FILAS_REELS ? `Ver más (${maxN - FILAS_REELS} reel${maxN - FILAS_REELS === 1 ? '' : 's'} más)` : 'Ver más (añadir más reels)'}</button>}
                      {abiertaP && <button onClick={() => { setAbierto((a) => ({ ...a, [p.id]: false })); setExtra((e) => ({ ...e, [p.id]: 0 })) }} data-ig-ver-menos style={{ color: 'var(--accent)' }}>Ver menos</button>}
                      {abiertaP && <button onClick={() => setExtra((e) => ({ ...e, [p.id]: (e[p.id] || 0) + 5 }))} data-ig-mas-filas style={{ color: 'var(--accent)' }}>+ 5 filas</button>}
                    </div>
                    <div className="flex-1" />
                    <div className="mt-2 pt-2 text-xs space-y-0.5" style={{ borderTop: '2px solid var(--border)' }} data-ig-resumen>
                      <div className="flex justify-between"><span style={lbl}>Total visitas</span><strong className="tabular-nums" data-ig-total-vis>{totalVis.toLocaleString('en-US')}</strong></div>
                      <div className="flex justify-between"><span style={lbl}>Cantidad reels</span><strong className="tabular-nums" data-ig-cant>{cant}</strong></div>
                      <div className="flex justify-between"><span style={lbl}>Promedio por reel</span><strong className="tabular-nums" data-ig-prom>{cant ? Math.round(totalVis / cant).toLocaleString('en-US') : 0}</strong></div>
                      <div className="flex justify-between"><span style={lbl}>Total bonos</span><strong className="tabular-nums gold-text" data-ig-total-bonos>{money(totalBonos)}</strong></div>
                      <div className="flex justify-between"><span style={lbl}>{media ? 'Reels con bonificación (x' + UMBRAL_MULTIPLICADOR + ' o más)' : 'Cantidad bonos'}</span><strong className="tabular-nums" data-ig-cant-bonos>{cantBonos}</strong></div>
                    </div>
                  </Panel>
                )
              })}
            </div>
            </div>
          )}
    </div>
  )
}
