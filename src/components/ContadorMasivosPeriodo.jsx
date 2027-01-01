import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { getExtrabajadorIds } from '../lib/roles'
import { colorFormato } from '../lib/masivos'
import { contarMasivos } from '../lib/contarMasivos'
import ScrollSuperior from './ScrollSuperior'

const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
const sumar = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x }
const lunes = (d) => sumar(d, -((d.getDay() + 6) % 7))
const fmt = (s) => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}` }
const lbl = { color: 'var(--text-muted)' }
const inp = { background: 'var(--panel)', border: '1px solid var(--border)', color: 'var(--text)' }

function atajos() {
  const h = new Date(), ini = new Date(h.getFullYear(), h.getMonth(), 1)
  return [
    ['hoy', 'Hoy', iso(h), iso(h)],
    ['sem', 'Esta semana', iso(lunes(h)), iso(sumar(lunes(h), 6))],
    ['semp', 'Semana pasada', iso(sumar(lunes(h), -7)), iso(sumar(lunes(h), -1))],
    ['mes', 'Este mes', iso(ini), iso(new Date(h.getFullYear(), h.getMonth() + 1, 0))],
    ['mesp', 'Mes pasado', iso(new Date(h.getFullYear(), h.getMonth() - 1, 1)), iso(new Date(h.getFullYear(), h.getMonth(), 0))],
    ['7', 'Últimos 7 días', iso(sumar(h, -6)), iso(h)],
    ['30', 'Últimos 30 días', iso(sumar(h, -29)), iso(h)],
  ]
}

// Cuántos masivos hay de cada tipo en un periodo concreto elegido por el usuario (no depende del mes que se ve en el calendario)
export default function ContadorMasivosPeriodo() {
  const [desde, setDesde] = useState(() => atajos()[3][2])
  const [hasta, setHasta] = useState(() => atajos()[3][3])
  const [rows, setRows] = useState([])
  const [excluir, setExcluir] = useState(null)
  const [cargando, setCargando] = useState(false)
  const [err, setErr] = useState('')
  const valido = desde && hasta && desde <= hasta

  useEffect(() => {
    if (!valido) return
    let vivo = true
    ;(async () => {
      setCargando(true); setErr('')
      const ex = await getExtrabajadorIds().catch(() => new Set())
      const todas = []
      for (let desdeFila = 0; desdeFila < 50000; desdeFila += 1000) { // se pagina para no perder filas si el periodo es grande
        const r = await supabase.from('massive_calendar').select('id, fecha, formato, chatter_id, enviado_at').gte('fecha', desde).lte('fecha', hasta).order('fecha').range(desdeFila, desdeFila + 999)
        if (r.error) { if (vivo) setErr('No se pudo cargar el periodo: ' + r.error.message); break }
        todas.push(...(r.data || []))
        if ((r.data || []).length < 1000) break
      }
      if (!vivo) return
      setRows(todas); setExcluir(ex); setCargando(false)
    })()
    return () => { vivo = false }
  }, [desde, hasta])

  const res = useMemo(() => contarMasivos(rows, { desde, hasta, excluir }), [rows, desde, hasta, excluir])
  const dias = valido ? Math.round((new Date(hasta) - new Date(desde)) / 86400000) + 1 : 0
  const activo = atajos().find((a) => a[2] === desde && a[3] === hasta)?.[0]

  return (
    <div className="rounded-md p-3 mb-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }} data-contador-periodo>
      <p className="text-sm font-medium mb-2">📅 Masivos de un periodo concreto</p>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {atajos().map(([k, t, a, b]) => (
          <button key={k} type="button" data-periodo-atajo={k} onClick={() => { setDesde(a); setHasta(b) }} className="px-2.5 py-1 rounded-full text-xs" style={{ background: activo === k ? 'var(--accent)' : 'var(--panel)', color: activo === k ? '#000' : 'var(--text)', border: '1px solid ' + (activo === k ? 'var(--accent)' : 'var(--border)') }}>{t}</button>
        ))}
      </div>
      <div className="flex items-end gap-2 flex-wrap mb-3">
        <div><label className="text-xs block mb-1" style={lbl}>Desde</label><input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} className="rounded-md px-2 py-1.5 text-sm" style={inp} data-periodo-desde /></div>
        <div><label className="text-xs block mb-1" style={lbl}>Hasta</label><input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} className="rounded-md px-2 py-1.5 text-sm" style={inp} data-periodo-hasta /></div>
        {valido && <p className="text-xs pb-2" style={lbl}>{fmt(desde)} – {fmt(hasta)} · {dias} {dias === 1 ? 'día' : 'días'}{cargando ? ' · cargando…' : ''}</p>}
      </div>
      {!valido ? <p className="text-sm" style={{ color: 'var(--danger)' }}>Elige un periodo válido: «desde» no puede ser posterior a «hasta».</p>
        : err ? <p className="text-sm" style={{ color: 'var(--danger)' }}>{err}</p>
        : !cargando && res.filas.length === 0 ? <p className="text-sm" style={lbl} data-periodo-vacio>No hay masivos en ese periodo.</p>
        : (
          <>
            <div className="grid grid-cols-3 gap-2 mb-3">
              {[['enviados', 'enviados', 'var(--success, #30a46c)'], ['pendientes', 'pendientes de enviar', 'var(--text)'], ['programados', 'programados en total', 'var(--text)']].map(([k, t, c]) => (
                <div key={k} className="rounded-lg px-3 py-2 text-center" style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}>
                  <p className="text-2xl font-semibold leading-none tabular-nums" style={{ color: c }} data-periodo-total={k}>{res.total[k]}</p>
                  <p className="text-xs mt-1" style={lbl}>{t}</p>
                </div>))}
            </div>
            <ScrollSuperior>
              <table className="w-full text-sm" style={{ minWidth: 420 }}>
                <thead><tr className="text-xs" style={lbl}><th className="text-left py-1 pr-3 font-medium">Tipo de masivo</th><th className="px-2 py-1 font-medium text-center">Enviados</th><th className="px-2 py-1 font-medium text-center">Pendientes</th><th className="px-2 py-1 font-medium text-center">Total</th></tr></thead>
                <tbody>
                  {res.filas.map((f) => (
                    <tr key={f.tipo} style={{ borderTop: '1px solid var(--border)' }} data-periodo-tipo={f.tipo}>
                      <td className="py-1.5 pr-3"><span className="inline-flex items-center gap-2"><span style={{ width: 10, height: 10, borderRadius: 2, background: colorFormato(f.tipo), display: 'inline-block' }} />{f.tipo}</span></td>
                      <td className="px-2 py-1.5 text-center font-semibold" style={{ color: f.enviados ? 'var(--success, #30a46c)' : 'var(--text-muted)' }} data-periodo-enviados>{f.enviados}</td>
                      <td className="px-2 py-1.5 text-center" style={{ color: f.pendientes ? 'var(--text)' : 'var(--text-muted)', opacity: f.pendientes ? 1 : 0.5 }} data-periodo-pendientes>{f.pendientes || '·'}</td>
                      <td className="px-2 py-1.5 text-center" data-periodo-programados>{f.programados}</td>
                    </tr>))}
                  <tr style={{ borderTop: '2px solid var(--border)' }} className="font-semibold">
                    <td className="py-1.5 pr-3">Total del periodo</td>
                    <td className="px-2 py-1.5 text-center" style={{ color: 'var(--success, #30a46c)' }}>{res.total.enviados}</td>
                    <td className="px-2 py-1.5 text-center">{res.total.pendientes || '·'}</td>
                    <td className="px-2 py-1.5 text-center">{res.total.programados}</td>
                  </tr>
                </tbody>
              </table>
            </ScrollSuperior>
            <p className="text-[11px] mt-2" style={lbl}>Enviado = el chatter lo marcó como enviado. Cada modelo de un masivo cuenta como un envío. Se cuenta por el día del calendario y no incluye a extrabajadores.</p>
          </>)}
    </div>
  )
}
