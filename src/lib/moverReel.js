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
