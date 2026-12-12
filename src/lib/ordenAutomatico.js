// Orden automático de las tablas de cuentas: primero las ACTIVAS, luego las EN REPOSO, luego las SUSPENDIDAS y, dentro de cada estado,
// de la más antigua a la más reciente. El resto de estados (restringida, bloqueada, eliminada…) van después, y sin estado al final.
const PRIORIDAD = ['ACTIVA', 'EN REPOSO', 'SUSPENDIDA']
const RESTO = ['RESTRINGIDA', 'BLOQUEADA', 'ELIMINADA', 'SUSPENDIDA INDEFINIDAMENTE', 'PERDIDA']
export function rangoEstado(estado) {
  const e = String(estado || '').toUpperCase().trim()
  if (!e) return 99
  const i = PRIORIDAD.indexOf(e); if (i >= 0) return i
  const j = RESTO.indexOf(e); return 10 + (j >= 0 ? j : RESTO.length)
}
const fechaClave = (f) => { const s = String(f || '').trim(); return s ? s.slice(0, 10) : '' }   // AAAA-MM-DD; lo que no tiene fecha va al final
// Compara dos filas: { estado, fecha, desempate }
export function compararAuto(a, b) {
  const d = rangoEstado(a.estado) - rangoEstado(b.estado); if (d) return d
  const fa = fechaClave(a.fecha), fb = fechaClave(b.fecha)
  if (fa !== fb) { if (!fa) return 1; if (!fb) return -1; return fa < fb ? -1 : 1 }
  return String(a.desempate ?? '').localeCompare(String(b.desempate ?? ''), 'es', { numeric: true })
}
