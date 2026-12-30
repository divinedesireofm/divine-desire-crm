import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Panel, Button, Select } from './ui'
import { inflowwProbar, inflowwEmpleados } from '../lib/infloww'

const lbl = { color: 'var(--text-muted)' }
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const MSG_SQL = 'Falta ejecutar el SQL 418 en Supabase (añade la columna que guarda el enlace con Infloww).'

// Ventana «Infloww»: prueba la conexión y enlaza cada empleado de Infloww con su chatter del CRM.
export default function InflowwPanel({ cuentas, onCerrar, onCambio }) {
  const [probando, setProbando] = useState(false)
  const [estado, setEstado] = useState(null)        // { ok, texto }
  const [empleados, setEmpleados] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [guardando, setGuardando] = useState(null)
  const [error, setError] = useState(null)
  const [verBajas, setVerBajas] = useState(false)

  async function probar() {
    setProbando(true); setEstado(null)
    try { const r = await inflowwProbar(); setEstado({ ok: true, texto: `Conectado con Infloww. La clave funciona y ve ${r.empleados}${r.hay_mas ? ' o más' : ''} empleados.` }) }
    catch (e) { setEstado({ ok: false, texto: e.message }) }
    setProbando(false)
  }
  async function cargar() {
    setCargando(true); setError(null)
    try { setEmpleados(await inflowwEmpleados()); setEstado((s) => s || { ok: true, texto: 'Conectado con Infloww.' }) }
    catch (e) { setError(e.message); setEstado({ ok: false, texto: e.message }) }
    setCargando(false)
  }
  useEffect(() => { cargar() }, []) // al abrir ya lee los empleados: sirve también de prueba

  const duenoDe = (empId) => cuentas.find((c) => Number(c.infloww_employee_id) === Number(empId))
  async function enlazar(emp, cuentaId) {
    setGuardando(emp.id); setError(null)
    try {
      // quita el enlace anterior de este empleado y, si se elige chatter, se lo pone (un empleado ↔ un chatter)
      let r = await supabase.from('payout_accounts').update({ infloww_employee_id: null }).eq('infloww_employee_id', emp.id)
      if (r.error) throw r.error
      if (cuentaId) { r = await supabase.from('payout_accounts').update({ infloww_employee_id: emp.id }).eq('id', cuentaId); if (r.error) throw r.error }
      await onCambio?.()
    } catch (e) { setError(/infloww_employee_id/.test(e.message || '') ? MSG_SQL : (e.message || 'No se pudo guardar el enlace.')) }
    setGuardando(null)
  }

  const visibles = useMemo(() => (empleados || []).filter((e) => verBajas || e.estado === 'Activated').sort((a, b) => a.nombre.localeCompare(b.nombre)), [empleados, verBajas])
  const bajas = (empleados || []).filter((e) => e.estado !== 'Activated').length
  const sinEnlace = cuentas.filter((c) => !c.infloww_employee_id)
  const sugerida = (emp) => {
    if (duenoDe(emp.id)) return null
    const n = norm(emp.nombre); if (!n) return null
    const c = sinEnlace.filter((x) => norm(x.nombre) === n)
    return c.length === 1 ? c[0] : null
  }

  return (
    <div onClick={onCerrar} className="fixed inset-0 z-[60] flex items-start justify-center p-4 overflow-y-auto" style={{ background: 'rgba(0,0,0,0.75)' }} data-infloww-panel>
      <div className="w-full max-w-3xl my-6" onClick={(e) => e.stopPropagation()}>
        <Panel className="p-5">
          <div className="flex items-start justify-between gap-3 mb-2">
            <div><p className="text-base font-semibold">🔗 Conexión con Infloww</p>
              <p className="text-xs mt-0.5" style={lbl}>Enlaza cada empleado de Infloww con su chatter. Después, al registrar un pago, podrás traer sus ventas y horas del periodo. Solo lee datos: no cambia nada en Infloww.</p></div>
            <Button variant="ghost" onClick={onCerrar}>Cerrar</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 my-3">
            <Button onClick={probar} disabled={probando} data-infloww-probar>{probando ? 'Probando…' : 'Probar conexión'}</Button>
            <Button variant="ghost" onClick={cargar} disabled={cargando} style={{ border: '1px solid var(--border)' }}>{cargando ? 'Leyendo…' : '↻ Releer empleados'}</Button>
            {estado && <span className="text-sm" data-infloww-estado style={{ color: estado.ok ? 'var(--success)' : 'var(--danger)' }}>{estado.ok ? '✓ ' : '⚠ '}{estado.texto}</span>}
          </div>
          {error && !estado?.texto?.includes(error) && <p className="text-sm mb-2" style={{ color: 'var(--danger)' }} data-infloww-error>{error}</p>}
          {empleados && (
            <>
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-medium">Empleados de Infloww ({visibles.length})</p>
                {bajas > 0 && <label className="text-xs flex items-center gap-1.5 cursor-pointer" style={lbl}><input type="checkbox" checked={verBajas} onChange={(e) => setVerBajas(e.target.checked)} /> Ver también desactivados/borrados ({bajas})</label>}
              </div>
              <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
                {visibles.length === 0 && <p className="p-3 text-sm" style={lbl}>Infloww no devolvió empleados activos con esta clave.</p>}
                {visibles.map((e, i) => {
                  const dueno = duenoDe(e.id); const sug = sugerida(e)
                  return (
                    <div key={e.id} className="flex flex-wrap items-center gap-3 px-3 py-2" style={{ borderTop: i ? '1px solid var(--border)' : 'none', background: dueno ? 'color-mix(in srgb, var(--accent) 6%, transparent)' : 'transparent' }} data-infloww-emp={e.id}>
                      <div className="flex-1 min-w-[160px]"><span className="text-sm font-medium">{e.nombre || '(sin nombre)'}</span><span className="text-[11px] ml-2" style={lbl}>ID {e.id}{e.estado !== 'Activated' ? ' · ' + e.estado : ''}</span></div>
                      <div className="flex items-center gap-2">
                        <Select value={dueno?.id || ''} disabled={guardando === e.id} onChange={(ev) => enlazar(e, ev.target.value)} data-infloww-sel style={{ minWidth: 190 }}>
                          <option value="">— Sin enlazar —</option>
                          {cuentas.map((c) => <option key={c.id} value={c.id} disabled={!!c.infloww_employee_id && Number(c.infloww_employee_id) !== e.id}>{c.nombre}{c.infloww_employee_id && Number(c.infloww_employee_id) !== e.id ? ' (ya enlazado)' : ''}</option>)}
                        </Select>
                        {sug && <button type="button" data-infloww-sugerida onClick={() => enlazar(e, sug.id)} disabled={guardando === e.id} className="text-xs px-2.5 py-1 rounded-full whitespace-nowrap" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>Enlazar con «{sug.nombre}»</button>}
                      </div>
                    </div>
                  )
                })}
              </div>
              {sinEnlace.length > 0 && <p className="text-xs mt-2" style={lbl}>Chatters sin enlazar: {sinEnlace.map((c) => c.nombre).join(', ')}.</p>}
              <p className="text-[11px] mt-2" style={lbl}>Infloww no manda el email de los empleados, por eso el enlace se elige a mano (o con la sugerencia cuando el nombre coincide exactamente).</p>
            </>
          )}
        </Panel>
      </div>
    </div>
  )
}
