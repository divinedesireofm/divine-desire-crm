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
    combos: combinaciones(todos),
  }
}

export const COMBOS_REEL = [
  { clave: 'nuevo_sugerente', origen: 'nuevo', tipo: 'sugerente', etiqueta: 'Nuevos sugerentes' },
  { clave: 'nuevo_marca_personal', origen: 'nuevo', tipo: 'marca_personal', etiqueta: 'Nuevos marca personal' },
  { clave: 'ganador_sugerente', origen: 'ganador', tipo: 'sugerente', etiqueta: 'Ganadores sugerentes' },
  { clave: 'ganador_marca_personal', origen: 'ganador', tipo: 'marca_personal', etiqueta: 'Ganadores marca personal' },
]

// Todas las combinaciones origen × tipo, y de cada una cuántos son de prueba y cuántos no (4 × 2 = 8 casillas).
// Si algún reel no encaja en ninguna (origen o tipo sin definir) sale aparte como «Sin clasificar».
export function combinaciones(todos) {
  const filas = COMBOS_REEL.map((k) => {
    const r = todos.filter((x) => x.origen === k.origen && x.tipo === k.tipo)
    const prueba = r.filter((x) => !!x.prueba).length
    return { ...k, total: r.length, prueba, normales: r.length - prueba }
  })
  const enCombos = filas.reduce((t, f) => t + f.total, 0)
  const resto = todos.length - enCombos
  if (resto > 0) {
    const sin = todos.filter((x) => !COMBOS_REEL.some((k) => k.origen === x.origen && k.tipo === x.tipo))
    const prueba = sin.filter((x) => !!x.prueba).length
    filas.push({ clave: 'sin_clasificar', origen: null, tipo: null, etiqueta: 'Sin clasificar', total: sin.length, prueba, normales: sin.length - prueba })
  }
  return filas
}
