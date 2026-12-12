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

// ---------------------------------------------------------------------------------------------------------------------------
// Link real de cada página, en este orden:
//   1) el que se escriba a mano en el Detalle (slt_pages.url_publica)
//   2) el «Link bio» de la cuenta de Instagram asignada a esa página (instagram_accounts.bio_link): es el link que de verdad va en la bio
//   3) un campo con la URL completa, si algún día SLT lo manda (hoy no lo manda)
// NO se usa el dominio que devuelve SLT (custom_domain / active_domain): en esta cuenta es un dominio que ya no está en uso.
// ---------------------------------------------------------------------------------------------------------------------------
const CLAVES_URL = ['public_url', 'publicUrl', 'page_url', 'pageUrl', 'full_url', 'fullUrl', 'permalink', 'canonical_url', 'url', 'link', 'href']
const urlCompletaDe = (obj) => {
  for (const k of CLAVES_URL) {
    const v = obj?.[k]
    if (typeof v === 'string' && /^https?:\/\//i.test(v.trim())) { const u = urlSegura(v.trim()); if (u && !/^https?:\/\/(www\.)?slt\.bio\/(dashboard|docs|api)/i.test(u)) return u }
  }
  return null
}
// paginas: filas de slt_pages · cuentas: filas de instagram_accounts (con bio_link).
// Devuelve Map(page_id -> { url, origen: 'manual' | 'cuenta' | 'slt', cuenta? }) solo para las páginas de las que se puede saber.
export function resolverUrls(paginas, cuentas = []) {
  const porCuenta = new Map((cuentas || []).map((c) => [c.id, c]))
  const res = new Map()
  for (const p of paginas || []) {
    const manual = urlSegura(p.url_publica)
    if (manual) { res.set(p.page_id, { url: manual, origen: 'manual' }); continue }
    const c = p.account_id ? porCuenta.get(p.account_id) : null
    const deCuenta = c?.bio_link ? urlSegura(normalizarUrl(c.bio_link).url) : null
    if (deCuenta) { res.set(p.page_id, { url: deCuenta, origen: 'cuenta', cuenta: c.username }); continue }
    const completa = p.raw ? urlCompletaDe(p.raw) : null
    if (completa) res.set(p.page_id, { url: completa, origen: 'slt' })
  }
  return res
}
