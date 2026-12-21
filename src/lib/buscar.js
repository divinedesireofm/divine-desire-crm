// Buscador por palabras: no distingue mayúsculas ni tildes, y TODAS las palabras escritas deben aparecer
// (en cualquier orden y en cualquier campo de la fila). «lily madrid» encuentra una fila con modelo Lily y nota «Madrid».
export const normaliza = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

export function palabras(q) { return normaliza(q).split(/\s+/).filter(Boolean) }

// valores: lista (o valor suelto) de cosas a mirar; los objetos/arrays se ignoran salvo que se aplanen antes
export function coincidePalabras(q, valores) {
  const ps = palabras(q)
  if (!ps.length) return true
  const texto = normaliza((Array.isArray(valores) ? valores : [valores]).filter((v) => v !== null && v !== undefined && typeof v !== 'object').join(' '))
  return ps.every((p) => texto.includes(p))
}
