// Cuenta los masivos de un periodo por tipo (formato): programados, enviados y pendientes.
// «Enviado» = el chatter lo marcó como enviado (enviado_at). El día que cuenta es el del calendario (fecha).
export function contarMasivos(rows, { desde, hasta, excluir = null } = {}) {
  const por = new Map()
  for (const r of rows || []) {
    if (!r.fecha || (desde && r.fecha < desde) || (hasta && r.fecha > hasta)) continue
    if (excluir && excluir.has(r.chatter_id)) continue
    const t = r.formato || 'Masivo'
    if (!por.has(t)) por.set(t, { tipo: t, programados: 0, enviados: 0, pendientes: 0 })
    const e = por.get(t)
    e.programados++
    if (r.enviado_at) e.enviados++; else e.pendientes++
  }
  const filas = Array.from(por.values()).sort((a, b) => b.enviados - a.enviados || b.programados - a.programados || a.tipo.localeCompare(b.tipo))
  const total = filas.reduce((a, f) => ({ programados: a.programados + f.programados, enviados: a.enviados + f.enviados, pendientes: a.pendientes + f.pendientes }), { programados: 0, enviados: 0, pendientes: 0 })
  return { filas, total }
}
