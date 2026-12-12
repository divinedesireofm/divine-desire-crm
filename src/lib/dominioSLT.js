// El dominio que SLT devuelve en cada página a veces es el de la CUENTA de SLT y no el de la página: sale el mismo en todas.
// Si todas las páginas traen exactamente el mismo dominio no es un dato de la página, así que no se muestra (sería engañoso).
export function dominioCompartido(paginas) {
  const ds = (paginas || []).map((p) => String(p.active_domain || '').trim().toLowerCase()).filter(Boolean)
  if (ds.length < 2) return ''
  return ds.every((d) => d === ds[0]) ? ds[0] : ''
}
export function dominioDePagina(p, compartido) {
  const d = String(p?.active_domain || '').trim()
  return d && d.toLowerCase() !== compartido ? d : ''
}
