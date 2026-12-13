// Cálculo del multiplicador de «Views reels» (Pagos Instagram).
// Regla: cada reel se compara con la MEDIA de visitas por reel de la quincena anterior de esa misma cuenta.
//   multiplicador = visitas del reel ÷ media de la quincena anterior
// Solo hay bonificación a partir de UMBRAL_MULTIPLICADOR (x2). Por debajo sale «N/A», como en el Excel.
// La cuantía del bono NO se calcula: se escribe a mano.

export const UMBRAL_MULTIPLICADOR = 2

const r2 = (n) => Math.round(n * 100) / 100

// 8.2 → «8,2» · 2 → «2»
const conComa = (n) => String(n).replace('.', ',')

// Devuelve { ratio, texto, califica, sinMedia }.
//  · sin visitas → texto vacío
//  · sin media válida (>0) → sinMedia: true
//  · ratio ≥ umbral → «X8,2» (se recorta a 1 decimal, nunca se redondea hacia arriba) · si no → «N/A»
export function multiplicadorDe(visitas, media) {
  const v = visitas === null || visitas === undefined || visitas === '' ? null : Number(visitas)
  if (v === null || !Number.isFinite(v)) return { ratio: null, texto: '', califica: false, sinMedia: false }
  const m = Number(media)
  if (!(m > 0)) return { ratio: null, texto: '', califica: false, sinMedia: true }
  const ratio = v / m
  const califica = ratio >= UMBRAL_MULTIPLICADOR
  return { ratio, texto: califica ? 'X' + conComa(Math.floor(ratio * 10 + 1e-9) / 10) : 'N/A', califica, sinMedia: false }
}

// Media de visitas por reel de una lista de reels (solo cuentan los que tienen visitas). null si no hay ninguno.
export function mediaDe(reels) {
  const con = (reels || []).filter((r) => r && r.visitas !== null && r.visitas !== undefined && r.visitas !== '' && Number.isFinite(Number(r.visitas)))
  if (!con.length) return null
  return r2(con.reduce((s, r) => s + Number(r.visitas), 0) / con.length)
}

// «20/04/2026 A 5/5/2026» · «30/11/2026-14/12/2026» → { desde: '2026-04-20', hasta: '2026-05-05' } (null si no se entiende)
export function leerPeriodo(etiqueta) {
  const t = String(etiqueta || '')
  const f = [...t.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)].map((m) => `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`)
  return f.length >= 2 ? { desde: f[0], hasta: f[1] } : null
}

const dd = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }
export const etiquetaPeriodo = (desde, hasta) => `${dd(desde)}-${dd(hasta)}`

const mas = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

// Propuesta para el siguiente registro: empieza donde acabó el anterior (así van tus quincenas: 18/05-01/06 y 01/06-15/06) y dura 14 días.
export function proponerPeriodo(etiquetaAnterior) {
  const p = leerPeriodo(etiquetaAnterior)
  return p ? { desde: p.hasta, hasta: mas(p.hasta, 14) } : null
}

// Orden cronológico (de más antigua a más reciente) de las quincenas de una cuenta, por las fechas de su etiqueta.
// Si alguna etiqueta no tiene dos fechas legibles, se usa el orden en que se crearon.
export function compararCrono(a, b) {
  const x = leerPeriodo(a.etiqueta), y = leerPeriodo(b.etiqueta)
  if (x && y) return x.hasta.localeCompare(y.hasta) || x.desde.localeCompare(y.desde) || ((a.orden || 0) - (b.orden || 0))
  return ((a.orden || 0) - (b.orden || 0)) || String(a.created_at || '').localeCompare(String(b.created_at || ''))
}

// La quincena que va justo antes de una etiqueta (aunque se añada un periodo antiguo, la anterior es la de antes en el tiempo).
export function anteriorA(periodos, etiqueta) {
  const lista = [...(periodos || []), { etiqueta, orden: Number.MAX_SAFE_INTEGER, __nuevo: true }].sort(compararCrono)
  const i = lista.findIndex((x) => x.__nuevo)
  return i > 0 ? lista[i - 1] : null
}
