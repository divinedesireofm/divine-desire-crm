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
      <p className="text-xs mt-3 mb-1.5" style={{ color: 'var(--text-muted)' }}>Por combinación</p>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }} data-resumen-combos>
        {r.combos.map((f) => {
          const color = f.origen === 'ganador' ? 'var(--gold, #d4af37)' : f.origen === 'nuevo' ? 'var(--accent)' : 'var(--text-muted)'
          const nombre = f.origen ? `${f.origen === 'nuevo' ? 'Nuevo' : 'Ganador'} · ${f.tipo === 'sugerente' ? 'Sugerente' : 'Marca personal'}` : f.etiqueta
          return (
            <div key={f.clave} className="flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5" style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderLeft: `3px solid ${color}`, opacity: f.total ? 1 : 0.4 }} data-combo={f.clave} title={`${f.total} en total · ${f.prueba} de prueba · ${f.normales} sin prueba`}>
              <div className="min-w-0 leading-tight">
                <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{nombre}</p>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>🧪 <strong style={{ color: 'var(--text)' }} data-combo-prueba>{f.prueba}</strong> de prueba · <strong style={{ color: 'var(--text)' }} data-combo-normales>{f.normales}</strong> sin</p>
              </div>
              <p className="text-xl font-semibold leading-none tabular-nums" style={{ color }} data-combo-total>{f.total}</p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
