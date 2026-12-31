import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Panel, Button, Input, Select } from './ui'
import { agruparEnvios, rangoRapido } from '../lib/controlEnvios'

const lbl = { color: 'var(--text-muted)' }
const LIMITE = 3000
const hhmm = (ts) => { const d = new Date(ts); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`

// Control de envíos: cuántas planificaciones y reels se mandaron por hora, día o semana, y quién los montó.
export default function ControlEnvios({ nombreDe, usuarioDe, onCerrar }) {
  const [modo, setModo] = useState('dia')
  const [quien, setQuien] = useState('monto')
  const [responsable, setResponsable] = useState('todos')
  const [rango, setRango] = useState(rangoRapido('14'))
  const [rapido, setRapido] = useState('14')
  const [planes, setPlanes] = useState(null)
  const [error, setError] = useState(null)
  const [abierta, setAbierta] = useState({})

  useEffect(() => {
    let vivo = true
    setPlanes(null); setError(null)
    ;(async () => {
      const desde = new Date(rango.desde + 'T00:00:00').toISOString(), hasta = new Date(rango.hasta + 'T23:59:59.999').toISOString()
      const { data, error: e } = await supabase.from('ig_plans').select('id, account_id, titulo, estado, enviado_at, enviado_por, responsable_id, dias')
        .not('enviado_at', 'is', null).gte('enviado_at', desde).lte('enviado_at', hasta).order('enviado_at', { ascending: false }).limit(LIMITE)
      if (!vivo) return
      if (e) { setError(e.message || 'No se pudieron leer las planificaciones.'); setPlanes([]); return }
      setPlanes(data || [])
    })()
    return () => { vivo = false }
  }, [rango.desde, rango.hasta])

  const todas = useMemo(() => agruparEnvios(planes || [], { modo, quien, desde: rango.desde, hasta: rango.hasta }), [planes, modo, quien, rango])
  const r = useMemo(() => agruparEnvios(planes || [], { modo, quien, responsable, desde: rango.desde, hasta: rango.hasta }), [planes, modo, quien, responsable, rango])
  const nombre = (id) => (id === 'sin' ? 'Sin responsable' : nombreDe(id))
  const elegirRapido = (id) => { setRapido(id); setRango(rangoRapido(id)) }

  const pill = (activo) => ({ background: activo ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${activo ? 'var(--accent)' : 'var(--border)'}`, color: activo ? 'var(--accent)' : 'var(--text)' })
  return (
    <Panel className="p-5 mb-4" data-control-envios>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div><p className="text-base font-semibold">📊 Control de envíos</p>
          <p className="text-xs mt-0.5" style={lbl}>Cuántas planificaciones y reels se mandaron en cada hora, día o semana, y quién los montó. Cada planificación cuenta en el momento de su envío.</p></div>
        <Button variant="ghost" onClick={onCerrar} data-control-cerrar>Cerrar</Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="text-xs mr-1" style={lbl}>Agrupar por</span>
        {[['hora', 'Hora'], ['dia', 'Día'], ['semana', 'Semana']].map(([id, t]) => <button key={id} type="button" data-control-modo={id} onClick={() => setModo(id)} className="px-3 py-1 rounded-full text-sm" style={pill(modo === id)}>{t}</button>)}
        <span className="text-xs ml-3 mr-1" style={lbl}>Periodo</span>
        {[['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['semana_pasada', 'Semana pasada'], ['14', '14 días'], ['30', '30 días']].map(([id, t]) => <button key={id} type="button" data-control-rapido={id} onClick={() => elegirRapido(id)} className="px-2.5 py-1 rounded-full text-xs" style={pill(rapido === id)}>{t}</button>)}
      </div>
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div><label className="text-xs block mb-1" style={lbl}>Desde</label><Input type="date" data-control-desde value={rango.desde} max={rango.hasta} onChange={(e) => { if (e.target.value) { setRapido(''); setRango({ ...rango, desde: e.target.value }) } }} /></div>
        <div><label className="text-xs block mb-1" style={lbl}>Hasta</label><Input type="date" data-control-hasta value={rango.hasta} min={rango.desde} onChange={(e) => { if (e.target.value) { setRapido(''); setRango({ ...rango, hasta: e.target.value }) } }} /></div>
        <div className="min-w-[200px]"><label className="text-xs block mb-1" style={lbl}>Responsable</label>
          <Select value={responsable} onChange={(e) => setResponsable(e.target.value)} data-control-responsable>
            <option value="todos">Todos</option>
            {todas.personas.map((p) => <option key={p.id} value={p.id}>{nombre(p.id)} ({p.planes})</option>)}
          </Select></div>
        <div className="flex gap-1.5 items-center"><span className="text-xs" style={lbl}>Responsable =</span>
          {[['monto', 'quien la montó'], ['envio', 'quien la envió']].map(([id, t]) => <button key={id} type="button" data-control-quien={id} onClick={() => { setQuien(id); setResponsable('todos') }} className="px-2.5 py-1 rounded-full text-xs" style={pill(quien === id)}>{t}</button>)}</div>
      </div>

      {error && <p className="text-sm mb-2" style={{ color: 'var(--danger)' }} data-control-error>{error}</p>}
      {planes === null ? <p className="text-sm" style={lbl}>Leyendo planificaciones…</p> : (
        <>
          <div className="grid grid-cols-3 gap-3 mb-4">
            {[['Planificaciones enviadas', r.planes, 'data-control-total-planes'], ['Reels enviados', r.reels, 'data-control-total-reels'], ['Responsables', r.personas.length, 'data-control-total-personas']].map(([t, v, a]) => (
              <div key={t} className="rounded-lg p-3" style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}><p className="text-xs" style={lbl}>{t}</p><p className="text-2xl font-semibold" {...{ [a]: '' }}>{v}</p></div>
            ))}
          </div>
          {planes.length >= LIMITE && <p className="text-xs mb-2" style={{ color: 'var(--gold)' }}>⚠ Hay más de {LIMITE} planificaciones en este periodo y solo se leen las más recientes. Acorta el periodo.</p>}

          {r.planes === 0 ? <p className="text-sm" style={lbl} data-control-vacio>No se envió ninguna planificación en este periodo{responsable !== 'todos' ? ' con ese responsable' : ''}.</p> : (
            <>
              <div className="rounded-lg overflow-hidden mb-5" style={{ border: '1px solid var(--border)' }}>
                <div className="grid text-xs px-3 py-2 font-medium" style={{ gridTemplateColumns: 'minmax(180px,1.3fr) 90px 80px minmax(200px,2fr)', background: 'var(--panel-alt)', ...lbl }}><span>{modo === 'hora' ? 'Hora' : modo === 'semana' ? 'Semana' : 'Día'}</span><span>Planific.</span><span>Reels</span><span>Responsables</span></div>
                {r.filas.map((f) => (
                  <div key={f.clave} style={{ borderTop: '1px solid var(--border)' }} data-control-fila={f.clave}>
                    <button type="button" onClick={() => setAbierta((a) => ({ ...a, [f.clave]: !a[f.clave] }))} className="grid w-full text-left px-3 py-2 text-sm items-center hover:opacity-90" style={{ gridTemplateColumns: 'minmax(180px,1.3fr) 90px 80px minmax(200px,2fr)' }}>
                      <span>{abierta[f.clave] ? '▾' : '▸'} {f.etiqueta}</span><strong data-fila-planes>{f.planes}</strong><strong data-fila-reels>{f.reels}</strong>
                      <span className="text-xs" style={lbl}>{f.porPersona.map((p) => `${nombre(p.id)}: ${plural(p.planes, 'plan', 'planes')} · ${plural(p.reels, 'reel', 'reels')}`).join('  |  ')}</span>
                    </button>
                    {abierta[f.clave] && (
                      <div className="px-3 pb-2 text-xs space-y-1" data-control-detalle>
                        {f.items.map((it) => (
                          <div key={it.id} className="flex flex-wrap gap-x-3" style={lbl}>
                            <strong style={{ color: 'var(--text)' }}>{hhmm(it.enviado_at)}</strong>
                            <span>@{String(usuarioDe(it.account_id) || '—').replace(/^@/, '')}</span>
                            <span>{it.titulo || '(sin título)'}</span>
                            <span>{plural(it.reels, 'reel', 'reels')}</span>
                            <span>montó {nombre(it.montadoPor)}{it.enviadoPor !== it.montadoPor ? ` · envió ${nombre(it.enviadoPor)}` : ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-sm font-medium mb-2">Por responsable (todo el periodo)</p>
              <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }} data-control-personas>
                {r.personas.map((p, i) => (
                  <div key={p.id} className="grid px-3 py-2 text-sm" style={{ gridTemplateColumns: 'minmax(160px,2fr) 110px 110px', borderTop: i ? '1px solid var(--border)' : 'none' }} data-control-persona={p.id}>
                    <span>{nombre(p.id)}</span><span><strong>{p.planes}</strong> <span className="text-xs" style={lbl}>planific.</span></span><span><strong>{p.reels}</strong> <span className="text-xs" style={lbl}>reels</span></span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] mt-3" style={lbl}>Los reels se cuentan como en el contador mensual (todos los de la planificación). Si una planificación se reenvía, cuenta en la hora de su último envío; si se retira el envío, deja de contarse. Las horas son las de tu navegador.</p>
            </>
          )}
        </>
      )}
    </Panel>
  )
}
