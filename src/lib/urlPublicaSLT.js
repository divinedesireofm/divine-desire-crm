// Link público real de cada página de SLT (el que va en la bio). SLT no lo da por su API (el «active_domain» que devuelve es el mismo
// para todas las páginas), así que se guarda a mano en slt_pages.url_publica y aquí se valida y se enseña.
// Acepta "dominio.com", "dominio.com/ruta" o "https://…". Solo http/https (nunca javascript: ni otros esquemas).
export function normalizarUrl(txt) {
  const t = String(txt ?? '').trim()
  if (!t) return { ok: true, url: null }                       // vacío = quitar el link
  if (/\s/.test(t)) return { ok: false, error: 'El link no puede tener espacios.' }
  const conEsquema = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : 'https://' + t.replace(/^\/+/, '')
  let u
  try { u = new URL(conEsquema) } catch { return { ok: false, error: 'Ese link no es válido.' } }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, error: 'Solo se admiten links http o https.' }
  if (!u.hostname.includes('.')) return { ok: false, error: 'Falta el dominio (por ejemplo midominio.com).' }
  return { ok: true, url: conEsquema }
}
// Para enseñar bajo el nombre: «dominio.com/ruta» sin https:// ni «/» final
export function textoUrl(url) {
  try { const u = new URL(url); return (u.host + (u.pathname === '/' ? '' : u.pathname) + u.search).replace(/^www\./, '') } catch { return String(url || '') }
}
// Un link solo se pinta como enlace si es http/https válido
export function urlSegura(url) { const r = normalizarUrl(url); return r.ok && r.url && /^https?:\/\//i.test(r.url) ? r.url : null }
