import { ModelAvatar } from './ModelAvatar'

// Filtro en botones seleccionables (una fila con título + una pastilla por opción). Una sola opción activa a la vez.
// Si la opción lleva `modelo` (nombre artístico), muestra la foto de la modelo dentro de la pastilla.
// Pulsar la activa vuelve a «Todos». opciones: [{ v, n, count?, color? }] (la primera suele ser { v: 'todos', n: 'Todos' }).
export default function FiltroBotones({ titulo, opciones, valor, onCambio, id, valorTodos = 'todos' }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={titulo} data-filtro-botones={id || titulo}>
      <span className="text-[11px] uppercase tracking-wide mr-1 shrink-0" style={{ color: 'var(--text-muted)', minWidth: 96 }}>{titulo}</span>
      {opciones.map((o) => {
        const sel = valor === o.v
        const c = o.color || 'var(--accent)'
        const vacio = o.count === 0 && !sel
        return (
          <button
            key={String(o.v)} type="button" aria-pressed={sel} data-filtro-opcion={String(o.v)} onClick={() => onCambio(sel && o.v !== valorTodos ? valorTodos : o.v)}
            className={`${o.modelo ? 'pl-1 pr-3 py-1 inline-flex items-center gap-2' : 'px-2.5 py-1'} rounded-full text-xs whitespace-nowrap`}
            style={{ border: `1px solid ${sel ? c : 'var(--border)'}`, background: sel ? 'color-mix(in srgb, ' + c + ' 16%, transparent)' : 'var(--panel-alt)', color: sel ? c : (o.color || 'var(--text)'), opacity: vacio ? 0.5 : 1, fontWeight: sel ? 600 : 400, cursor: 'pointer' }}
          >
            {o.modelo && <ModelAvatar name={o.modelo} size={30} />}
            {o.n}{o.count != null && <span className="ml-1.5" style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{o.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
