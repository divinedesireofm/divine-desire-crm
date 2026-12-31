// Control de envíos de Planificaciones: cuántas planificaciones y cuántos reels se mandaron en cada hora, día o semana,
// y quién los montó. Cuenta cada planificación en el momento de su ENVÍO (enviado_at) y sus reels como el contador mensual
// (todos los reels de sus días). Las horas son las del navegador (Madrid para el equipo).
const pad = (n) => String(n).padStart(2, '0')
const isoDia = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const dm = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

export const reelsDe = (p) => (p?.dias || []).reduce((a, d) => a + (d?.reels?.length || 0), 0)
export const lunesDe = (d) => { const l = new Date(d.getFullYear(), d.getMonth(), d.getDate()); l.setDate(l.getDate() - ((l.getDay() + 6) % 7)); return l }

export function claveYEtiqueta(fecha, modo) {
  const d = new Date(fecha)
  if (modo === 'hora') return { clave: `${isoDia(d)} ${pad(d.getHours())}`, etiqueta: `${DIAS[d.getDay()].slice(0, 3)} ${dm(d)}/${d.getFullYear()} · ${pad(d.getHours())}:00–${pad(d.getHours())}:59` }
  if (modo === 'semana') {
    const l = lunesDe(d); const f = new Date(l); f.setDate(f.getDate() + 6)
    return { clave: isoDia(l), etiqueta: `Semana del ${dm(l)} al ${dm(f)}/${f.getFullYear()}` }
  }
  return { clave: isoDia(d), etiqueta: `${DIAS[d.getDay()]} ${dm(d)}/${d.getFullYear()}` }
}

// quien: 'monto' → responsable_id (si falta, quien la envió) · 'envio' → enviado_por
export const personaDe = (p, quien) => (quien === 'envio' ? (p.enviado_por || p.responsable_id) : (p.responsable_id || p.enviado_por)) || 'sin'

export function agruparEnvios(planes, { modo = 'dia', quien = 'monto', responsable = 'todos', desde, hasta } = {}) {
  const ini = desde ? new Date(desde + 'T00:00:00').getTime() : -Infinity
  const fin = hasta ? new Date(hasta + 'T23:59:59.999').getTime() : Infinity
  const filas = new Map(); const personas = new Map()
  let totPlanes = 0, totReels = 0
  for (const p of planes || []) {
    if (!p || p.estado === 'borrador' || !p.enviado_at) continue
    const t = new Date(p.enviado_at).getTime()
    if (Number.isNaN(t) || t < ini || t > fin) continue
    const quienId = personaDe(p, quien)
    if (responsable !== 'todos' && quienId !== responsable) continue
    const n = reelsDe(p)
    const { clave, etiqueta } = claveYEtiqueta(p.enviado_at, modo)
    if (!filas.has(clave)) filas.set(clave, { clave, etiqueta, planes: 0, reels: 0, porPersona: new Map(), items: [] })
    const f = filas.get(clave)
    f.planes += 1; f.reels += n
    const pp = f.porPersona.get(quienId) || { id: quienId, planes: 0, reels: 0 }; pp.planes += 1; pp.reels += n; f.porPersona.set(quienId, pp)
    f.items.push({ id: p.id, account_id: p.account_id, titulo: p.titulo || '', enviado_at: p.enviado_at, reels: n, persona: quienId, montadoPor: personaDe(p, 'monto'), enviadoPor: personaDe(p, 'envio') })
    const gl = personas.get(quienId) || { id: quienId, planes: 0, reels: 0 }; gl.planes += 1; gl.reels += n; personas.set(quienId, gl)
    totPlanes += 1; totReels += n
  }
  const lista = [...filas.values()].sort((a, b) => (a.clave < b.clave ? 1 : -1)).map((f) => ({ ...f, porPersona: [...f.porPersona.values()].sort((a, b) => b.reels - a.reels), items: f.items.sort((a, b) => (a.enviado_at < b.enviado_at ? 1 : -1)) }))
  return { filas: lista, personas: [...personas.values()].sort((a, b) => b.reels - a.reels), planes: totPlanes, reels: totReels }
}

// Atajos de rango (fechas ISO locales)
export function rangoRapido(id, hoy = new Date()) {
  const h = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  const mas = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
  if (id === 'hoy') return { desde: isoDia(h), hasta: isoDia(h) }
  if (id === 'ayer') return { desde: isoDia(mas(h, -1)), hasta: isoDia(mas(h, -1)) }
  if (id === 'semana') { const l = lunesDe(h); return { desde: isoDia(l), hasta: isoDia(mas(l, 6)) } }
  if (id === 'semana_pasada') { const l = mas(lunesDe(h), -7); return { desde: isoDia(l), hasta: isoDia(mas(l, 6)) } }
  if (id === '30') return { desde: isoDia(mas(h, -29)), hasta: isoDia(h) }
  return { desde: isoDia(mas(h, -13)), hasta: isoDia(h) }
}
export { isoDia }
