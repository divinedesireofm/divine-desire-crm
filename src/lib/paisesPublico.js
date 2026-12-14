// Público (país / bandera) al que va dirigida una cuenta o una planificación, y cuentas de reels pedidos en una petición

export const PAISES = [
  ['US', '🇺🇸', 'EE. UU.'], ['ES', '🇪🇸', 'España'], ['MX', '🇲🇽', 'México'], ['AR', '🇦🇷', 'Argentina'],
  ['CO', '🇨🇴', 'Colombia'], ['CL', '🇨🇱', 'Chile'], ['PE', '🇵🇪', 'Perú'], ['BR', '🇧🇷', 'Brasil'],
  ['GB', '🇬🇧', 'Reino Unido'], ['CA', '🇨🇦', 'Canadá'], ['DE', '🇩🇪', 'Alemania'], ['FR', '🇫🇷', 'Francia'],
  ['IT', '🇮🇹', 'Italia'], ['PT', '🇵🇹', 'Portugal'], ['LATAM', '🌎', 'Latinoamérica'], ['INT', '🌍', 'Internacional / mixto'],
]
// Un «público» (de una planificación) se guarda como texto con hasta 2 códigos separados por coma, p. ej. 'ES,US'
export const partesPublico = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean)
const flagDe = (c) => PAISES.find((x) => x[0] === c)?.[1] || '🏳️'
export const banderaDe = (v) => partesPublico(v).map(flagDe).join('')
export const nombrePais = (v) => partesPublico(v).map((c) => PAISES.find((x) => x[0] === c)?.[2] || c).join(' · ')
export const etiquetaPais = (v) => (partesPublico(v).length ? partesPublico(v).map((c) => `${flagDe(c)} ${PAISES.find((x) => x[0] === c)?.[2] || c}`).join(' · ') : 'Sin indicar')

// --- Conexión con la columna «Público» de Cuentas de Instagram (instagram_accounts.target_audience, lista de textos libres) ---
// Cada texto se reconoce como país si coincide (sin mayúsculas, tildes ni puntos) con el nombre o un alias; lo demás («Español»…) se conserva tal cual como «otros».
const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
const ALIAS = {
  US: ['us', 'usa', 'eeuu', 'ee uu', 'estados unidos', 'united states', 'estadosunidos', 'ee uu '],
  ES: ['es', 'espana', 'spain', 'espanol', 'espanola', 'castellano', 'spanish'],
  MX: ['mx', 'mexico'], AR: ['ar', 'argentina'], CO: ['co', 'colombia'], CL: ['cl', 'chile'], PE: ['pe', 'peru'],
  BR: ['br', 'brasil', 'brazil'], GB: ['gb', 'uk', 'reino unido', 'united kingdom', 'inglaterra'], CA: ['ca', 'canada'],
  DE: ['de', 'alemania', 'germany'], FR: ['fr', 'francia', 'france'], IT: ['it', 'italia', 'italy'], PT: ['pt', 'portugal'],
  LATAM: ['latam', 'latinoamerica', 'latino america'], INT: ['internacional', 'mixto', 'internacional mixto', 'global'],
}
const MAPA_ALIAS = (() => { const m = {}; PAISES.forEach(([c, , n]) => { m[norm(n)] = c; m[norm(c)] = c }); Object.entries(ALIAS).forEach(([c, l]) => l.forEach((a) => { m[norm(a)] = c })); return m })()
// Distancia de edición ≤ 1 (una letra de más, de menos o cambiada): «Españo», «Espña», «Mexcio»…
const casi = (a, b) => {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0, j = 0, fallos = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue }
    if (++fallos > 1) return false
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++ }
  }
  return fallos + (a.length - i) + (b.length - j) <= 1
}
const CLAVES_LARGAS = Object.keys(MAPA_ALIAS).filter((k) => k.length >= 5 && !k.includes(' '))
const palabraAPais = (w) => {
  if (w.length >= 3 && MAPA_ALIAS[w]) return MAPA_ALIAS[w]
  if (/^espan/.test(w)) return 'ES'   // «españoles», «española», «espanol»…
  if (w.length >= 5) { const k = CLAVES_LARGAS.find((x) => casi(w, x)); if (k) return MAPA_ALIAS[k] }   // erratas de una letra
  return null
}
export const codigoDeTexto = (t) => MAPA_ALIAS[norm(t)] || null
// target_audience → { codigos: ['ES','US'] (sin repetir), otros: ['Español'] }
export function analizarPublico(lista) {
  const codigos = [], otros = []
  const trocear = (t) => (codigoDeTexto(t) ? [t] : t.split(/[,;/|.&+]|\s+y\s+|\s+e\s+/i))   // «EE. UU.» entero; «Español. Usa» o «España y USA» se separan
  ;(Array.isArray(lista) ? lista : []).flatMap((x) => String(x || '').split(',')).flatMap((x) => trocear(x.trim())).map((x) => x.trim()).filter(Boolean).forEach((t) => {
    const c = codigoDeTexto(t)
    if (c) { if (!codigos.includes(c)) codigos.push(c); return }
    // Frases como «Español castellano», «Españoles», «público USA»: se buscan palabras de país (de 3+ letras, para no confundir «es», «de», «it»…)
    const halladas = norm(t).split(' ').map(palabraAPais).filter(Boolean)
    if (halladas.length) halladas.forEach((h) => { if (!codigos.includes(h)) codigos.push(h) })
    else if (!otros.includes(t)) otros.push(t)
  })
  return { codigos, otros }
}
// Lo contrario: códigos elegidos (máx. 2) + los textos que no son país → lista para guardar en target_audience
export const aListaPublico = (codigos, otros = []) => [...codigos.map((c) => PAISES.find((x) => x[0] === c)?.[2] || c), ...otros]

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
