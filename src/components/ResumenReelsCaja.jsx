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
      <div className="mt-3 rounded-md overflow-hidden text-sm" style={{ border: '1px solid var(--border)', background: 'var(--panel)' }} data-resumen-combos>
        <div className="grid px-3 py-1.5 text-xs" style={{ gridTemplateColumns: 'minmax(150px,2fr) 1fr 1fr 1fr', color: 'var(--text-muted)', background: 'var(--panel-alt)' }}>
          <span>Por combinación</span><span className="text-center">Total</span><span className="text-center">🧪 De prueba</span><span className="text-center">Sin prueba</span>
        </div>
        {r.combos.map((f) => (
          <div key={f.clave} className="grid px-3 py-1.5 items-center" style={{ gridTemplateColumns: 'minmax(150px,2fr) 1fr 1fr 1fr', borderTop: '1px solid var(--border)', opacity: f.total ? 1 : 0.45 }} data-combo={f.clave}>
            <span>{f.etiqueta}</span>
            <strong className="text-center" data-combo-total>{f.total}</strong>
            <span className="text-center" data-combo-prueba>{f.prueba}</span>
            <span className="text-center" data-combo-normales>{f.normales}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
