// Resumen de una planificación: cuántos reels hay y de qué tipo. Cuenta TODOS los reels del plan, estén rellenos o no.
export function resumenReels(dias) {
  const todos = (dias || []).flatMap((d) => d.reels || [])
  const c = (f) => todos.filter(f).length
  return {
    total: todos.length,
    nuevos: c((r) => r.origen === 'nuevo'),
    ganadores: c((r) => r.origen === 'ganador'),
    sugerentes: c((r) => r.tipo === 'sugerente'),
    marcaPersonal: c((r) => r.tipo === 'marca_personal'),
    prueba: c((r) => !!r.prueba),
  }
}
