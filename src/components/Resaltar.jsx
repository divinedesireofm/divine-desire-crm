import { createContext, useContext } from 'react'
import { normaliza, palabras } from '../lib/buscar'

// Las tablas envuelven su <tbody> en <BusquedaContext.Provider value={textoBuscado}>; cualquier texto marcado con <R> se resalta solo.
export const BusquedaContext = createContext('')

// Devuelve el texto con las palabras buscadas en <mark>. No distingue mayúsculas ni tildes y respeta el texto original tal cual.
export function resaltar(texto, q) {
  const t = texto == null ? '' : String(texto)
  const ps = palabras(q)
  if (!t || !ps.length) return t
  // texto normalizado carácter a carácter, recordando de qué carácter original viene cada uno (la normalización puede cambiar la longitud)
  let n = ''; const origen = []
  for (let i = 0; i < t.length; i++) { const c = normaliza(t[i]); for (let k = 0; k < c.length; k++) { n += c[k]; origen.push(i) } }
  const marcado = new Array(t.length).fill(false)
  for (const p of ps) {
    let desde = 0
    for (;;) {
      const i = n.indexOf(p, desde); if (i < 0) break
      for (let k = i; k < i + p.length; k++) marcado[origen[k]] = true
      desde = i + p.length
    }
  }
  if (!marcado.some(Boolean)) return t
  const partes = []; let i = 0
  while (i < t.length) {
    let j = i; while (j < t.length && marcado[j] === marcado[i]) j++
    const trozo = t.slice(i, j)
    partes.push(marcado[i] ? <mark key={i} data-resaltado style={{ background: 'rgba(250, 204, 21, 0.6)', color: 'inherit', borderRadius: 2, padding: '0 1px' }}>{trozo}</mark> : trozo)
    i = j
  }
  return partes
}

// <R>texto</R>: el texto, con las palabras del buscador de su tabla resaltadas (si no hay buscador, sale tal cual)
export function R({ children }) {
  const q = useContext(BusquedaContext)
  if (typeof children === 'string' || typeof children === 'number') return <>{resaltar(children, q)}</>
  return <>{children}</>
}
