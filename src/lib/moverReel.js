// Mover un reel dentro de una planificación (entre días y de orden). `i` es la posición de inserción
// contando los reels del día destino ANTES de sacar el que se mueve (0 = el primero, n = al final).
// Devuelve { dias, di, ri } con el nuevo sitio del reel, o null si no cambia nada.
export function moverReel(dias, desde, haciaDi, i) {
  const o = dias?.[desde.di]?.reels?.[desde.ri]
  if (!o || !dias[haciaDi]) return null
  const mismo = desde.di === haciaDi
  const n = dias[haciaDi].reels.length
  let pos = Math.max(0, Math.min(i, n))
  if (mismo && (pos === desde.ri || pos === desde.ri + 1)) return null
  if (mismo && desde.ri < pos) pos -= 1
  const nuevo = dias.map((d, k) => {
    if (k !== desde.di && k !== haciaDi) return d
    let reels = d.reels
    if (k === desde.di) reels = reels.filter((_, j) => j !== desde.ri)
    if (k === haciaDi) reels = [...reels.slice(0, pos), o, ...reels.slice(pos)]
    return { ...d, reels }
  })
  return { dias: nuevo, di: haciaDi, ri: pos }
}

// Posición de inserción según la altura del ratón: antes del primer reel cuyo centro queda por debajo.
export function posicionInsercion(centros, y) {
  const k = centros.findIndex((c) => y < c)
  return k === -1 ? centros.length : k
}

// ---- Seguimiento de las marcas (hecho / editado / No realizado) ----
// Esas marcas se guardan por posición (día, reel). Para que sigan al reel, al abrir una planificación cada reel recuerda
// su posición de origen en `_o` (solo en pantalla: se quita antes de guardar). Al guardar se calcula qué posición pasa a cuál.
export const etiquetarOrigen = (dias) => (dias || []).map((d, di) => ({ ...d, reels: (d.reels || []).map((r, ri) => ({ ...r, _o: [di, ri] })) }))
export const quitarOrigen = (dias) => (dias || []).map((d) => ({ ...d, reels: (d.reels || []).map(({ _o, ...r }) => r) }))
// Reels que ya existían y ahora están en otra posición: [{ d0, r0, d1, r1 }]
export function mapaMarcas(dias) {
  const m = []
  ;(dias || []).forEach((d, di) => (d.reels || []).forEach((r, ri) => {
    if (r._o && (r._o[0] !== di || r._o[1] !== ri)) m.push({ d0: r._o[0], r0: r._o[1], d1: di, r1: ri })
  }))
  return m
}
// Tras guardar `guardado`, cada reel de `actual` pasa a tener como origen la posición en la que quedó guardado
export function reetiquetar(actual, guardado) {
  const nuevo = new Map()
  ;(guardado || []).forEach((d, di) => (d.reels || []).forEach((r, ri) => { if (r._o) nuevo.set(r._o.join(':'), [di, ri]) }))
  return (actual || []).map((d) => ({ ...d, reels: (d.reels || []).map((r) => (r._o && nuevo.has(r._o.join(':')) ? { ...r, _o: nuevo.get(r._o.join(':')) } : r)) }))
}
