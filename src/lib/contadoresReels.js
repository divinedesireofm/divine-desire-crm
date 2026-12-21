// Contadores de reels por mes para Planificaciones.
// Un reel cuenta en el mes de SU planificación: periodo_desde si lo tiene, si no la fecha de envío, si no la de creación.
// · Completado   = reel que la modelo marcó como hecho (o todos los no marcados «no realizado» si el plan está marcado como hecho a mano).
// · En proceso   = reel de una planificación no borrador que aún no está hecho ni marcado «No realizado».
// · No realizado = reel que la modelo marcó como «No realizado» (se enseña aparte para que cuadre el total).
export function mesDePlan(p) {
  if (p?.periodo_desde && /^\d{4}-\d{2}/.test(p.periodo_desde)) return p.periodo_desde.slice(0, 7)
  const t = new Date(p?.enviado_at || p?.created_at)
  if (Number.isNaN(t.getTime())) return null
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`
}

export function contarReelsPorMes(planes, hechos = {}, noReal = {}) {
  const meses = {}
  for (const p of planes || []) {
    if (!p || p.estado === 'borrador') continue
    const mes = mesDePlan(p); if (!mes) continue
    const total = (p.dias || []).reduce((a, d) => a + (d.reels?.length || 0), 0)
    if (!total) continue
    const nr = Math.min(noReal[p.id] || 0, total)
    let hecho = Math.min(hechos[p.id] || 0, total)
    if (p.hecha_at) hecho = Math.max(hecho, total - nr)
    const proceso = Math.max(total - hecho - nr, 0)
    const m = (meses[mes] ||= { mes, planes: 0, total: 0, proceso: 0, completados: 0, noRealizados: 0 })
    m.planes += 1; m.total += total; m.proceso += proceso; m.completados += hecho; m.noRealizados += nr
  }
  return Object.values(meses).sort((a, b) => (a.mes < b.mes ? 1 : -1))
}

export function nombreMes(ym) {
  const [y, m] = ym.split('-').map(Number)
  const s = new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}
