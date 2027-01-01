import { resumenReels } from '../lib/resumenReels'

// Cuadro con cuántos reels tiene una planificación: total, nuevos/ganadores, sugerentes/marca personal y de prueba.
// Sirve para el editor y para la planificación desplegada en el CRM (equipo, modelos y asistentes).
export default function ResumenReelsCaja({ dias, titulo = 'Resumen de la planificación', marca = 'data-resumen-reels' }) {
  const r = resumenReels(dias)
  if (!r.total) return null
  const dato = (k, n, etiqueta) => (
    <div className="px-3 py-2 rounded-md text-center min-w-[88px]" style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}>
      <p className="text-xl font-semibold leading-tight" data-res={k}>{n}</p>
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{etiqueta}</p>
    </div>
  )
  return (
    <div className="mb-4 p-3 rounded-md" style={{ background: 'var(--panel-alt)' }} {...{ [marca]: true }} data-resumen-reels-caja>
      <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>{titulo}</p>
      <div className="flex flex-wrap gap-2">
        {dato('total', r.total, r.total === 1 ? 'reel en total' : 'reels en total')}
        {dato('nuevos', r.nuevos, r.nuevos === 1 ? 'nuevo' : 'nuevos')}
        {dato('ganadores', r.ganadores, r.ganadores === 1 ? 'ganador' : 'ganadores')}
        {dato('sugerentes', r.sugerentes, r.sugerentes === 1 ? 'sugerente' : 'sugerentes')}
        {dato('marca_personal', r.marcaPersonal, 'marca personal')}
        {dato('prueba', r.prueba, '🧪 de prueba')}
      </div>
      {/* Todas las combinaciones: nuevo/ganador × sugerente/marca personal, y de cada una cuántos son de prueba */}
      <p className="text-xs mt-4 mb-2" style={{ color: 'var(--text-muted)' }}>Por combinación</p>
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }} data-resumen-combos>
        {r.combos.map((f) => {
          const color = f.origen === 'ganador' ? 'var(--gold, #d4af37)' : f.origen === 'nuevo' ? 'var(--accent)' : 'var(--text-muted)'
          const pct = f.total ? Math.round((f.prueba / f.total) * 100) : 0
          return (
            <div key={f.clave} className="rounded-lg p-3" style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderLeft: `4px solid ${color}`, opacity: f.total ? 1 : 0.4 }} data-combo={f.clave}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  {f.origen && <span className="text-[10px] font-semibold tracking-wide uppercase px-1.5 py-0.5 rounded" style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>{f.origen === 'nuevo' ? 'Nuevo' : 'Ganador'}</span>}
                  <p className="text-sm mt-1 truncate">{f.tipo === 'sugerente' ? 'Sugerente' : f.tipo === 'marca_personal' ? 'Marca personal' : f.etiqueta}</p>
                </div>
                <p className="text-3xl font-semibold leading-none tabular-nums" data-combo-total>{f.total}</p>
              </div>
              <div className="mt-3 h-1.5 rounded-full overflow-hidden" style={{ background: 'color-mix(in srgb, var(--text-muted) 22%, transparent)' }} title={`${f.prueba} de prueba · ${f.normales} sin prueba`}>
                <div style={{ width: `${pct}%`, height: '100%', background: color }} />
              </div>
              <div className="flex justify-between mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                <span>🧪 <strong style={{ color: 'var(--text)' }} data-combo-prueba>{f.prueba}</strong> de prueba</span>
                <span><strong style={{ color: 'var(--text)' }} data-combo-normales>{f.normales}</strong> sin prueba</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
