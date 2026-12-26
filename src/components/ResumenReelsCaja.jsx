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
    </div>
  )
}
