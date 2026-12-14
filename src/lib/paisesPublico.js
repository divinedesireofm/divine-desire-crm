// Público (país / bandera) al que va dirigida una cuenta o una planificación, y cuentas de reels pedidos en una petición

export const PAISES = [
  ['US', '🇺🇸', 'EE. UU.'], ['ES', '🇪🇸', 'España'], ['MX', '🇲🇽', 'México'], ['AR', '🇦🇷', 'Argentina'],
  ['CO', '🇨🇴', 'Colombia'], ['CL', '🇨🇱', 'Chile'], ['PE', '🇵🇪', 'Perú'], ['BR', '🇧🇷', 'Brasil'],
  ['GB', '🇬🇧', 'Reino Unido'], ['CA', '🇨🇦', 'Canadá'], ['DE', '🇩🇪', 'Alemania'], ['FR', '🇫🇷', 'Francia'],
  ['IT', '🇮🇹', 'Italia'], ['PT', '🇵🇹', 'Portugal'], ['LATAM', '🌎', 'Latinoamérica'], ['INT', '🌍', 'Internacional / mixto'],
]
export const banderaDe = (c) => (c ? PAISES.find((x) => x[0] === c)?.[1] || '🏳️' : '')
export const nombrePais = (c) => (c ? PAISES.find((x) => x[0] === c)?.[2] || c : '')
export const etiquetaPais = (c) => (c ? `${banderaDe(c)} ${nombrePais(c)}` : 'Sin indicar')

// Las 4 combinaciones (origen × tipo) de una petición: [columna, origen, tipo, etiqueta corta]
export const COMBOS = [
  ['n_nuevo_sugerente', 'nuevo', 'sugerente', 'Nuevos sugerentes'],
  ['n_nuevo_marca', 'nuevo', 'marca_personal', 'Nuevos marca personal'],
  ['n_ganador_sugerente', 'ganador', 'sugerente', 'Ganadores sugerentes'],
  ['n_ganador_marca', 'ganador', 'marca_personal', 'Ganadores marca personal'],
]
export const totalPedido = (pet) => COMBOS.reduce((t, [k]) => t + (Number(pet?.[k]) || 0), 0)

// Compara lo pedido con los reels que lleva la planificación (dias). Cada combinación: pedido, hay, y si cumple.
export function compararPedido(pet, dias) {
  const reels = (dias || []).flatMap((d) => d.reels || [])
  const filas = COMBOS.map(([k, o, t, etq]) => {
    const pedido = Number(pet?.[k]) || 0
    const hay = reels.filter((r) => r.origen === o && r.tipo === t).length
    return { clave: k, etq, pedido, hay, ok: hay >= pedido, falta: Math.max(0, pedido - hay), sobra: Math.max(0, hay - pedido) }
  })
  return { filas, ok: filas.every((f) => f.ok), faltan: filas.reduce((a, f) => a + f.falta, 0), total: reels.length }
}
