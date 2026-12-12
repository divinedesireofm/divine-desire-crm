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
// Dirección real de cada página, sacada AUTOMÁTICAMENTE de lo que SLT manda (slt_pages.raw = la página tal cual la devuelve SLT).
// Orden: 1) link escrito a mano (url_publica) · 2) un campo con la URL completa · 3) un dominio propio de la página.
// Reglas del dominio: un dominio que aparece en TODAS las páginas (3 o más) es el de la cuenta de SLT, no el de la página, y se ignora;
// un dominio que solo usa una página va en la raíz (iamkellyz.com); uno que usan varias va con la ruta de la página (getmysocials.org/slug).
// ---------------------------------------------------------------------------------------------------------------------------
const CLAVES_URL = ['public_url', 'publicUrl', 'page_url', 'pageUrl', 'full_url', 'fullUrl', 'permalink', 'canonical_url', 'url', 'link', 'href']
// OJO: «active_domain» NO se usa. SLT lo manda igual en todas las páginas (en tu cuenta era siempre angelicacurvy.com) y no es el de cada web.
const CLAVES_DOMINIO = ['custom_domain', 'customDomain', 'custom_domains', 'customDomains', 'domains', 'domain', 'domain_name', 'hostname', 'host']

const textoDe = (v) => {
  if (typeof v === 'string') return v
  if (v && typeof v === 'object') return textoDe(v.domain ?? v.name ?? v.hostname ?? v.host ?? v.url ?? null)
  return null
}
export function limpiarDominio(d) {
  const t = String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/:\d+$/, '')
  return t.includes('.') && !/\s/.test(t) ? t : ''
}
const dominiosDe = (obj) => {
  const out = []
  for (const k of CLAVES_DOMINIO) {
    const v = obj?.[k]; if (v === undefined || v === null) continue
    for (const x of (Array.isArray(v) ? v : [v])) { const d = limpiarDominio(textoDe(x)); if (d && !out.includes(d)) out.push(d) }
  }
  return out
}
const urlCompletaDe = (obj) => {
  for (const k of CLAVES_URL) {
    const v = obj?.[k]
    if (typeof v === 'string' && /^https?:\/\//i.test(v.trim())) { const u = urlSegura(v.trim()); if (u && !/^https?:\/\/(www\.)?slt\.bio\/(dashboard|docs|api)/i.test(u)) return u }
  }
  return null
}
// paginas: filas de slt_pages. Devuelve Map(page_id -> { url, origen: 'manual' | 'slt' | 'dominio' } ) solo para las que se puede saber.
export function resolverUrls(paginas) {
  const lista = paginas || []
  const porPagina = new Map(lista.map((p) => [p.page_id, dominiosDe(p.raw || {})]))
  const veces = new Map()
  for (const ds of porPagina.values()) for (const d of ds) veces.set(d, (veces.get(d) || 0) + 1)
  const deLaCuenta = (d) => lista.length >= 3 && veces.get(d) === lista.length
  const elegido = new Map()
  for (const p of lista) { const d = (porPagina.get(p.page_id) || []).find((x) => !deLaCuenta(x)); if (d) elegido.set(p.page_id, d) }
  const usos = new Map()
  for (const d of elegido.values()) usos.set(d, (usos.get(d) || 0) + 1)
  const res = new Map()
  for (const p of lista) {
    const manual = urlSegura(p.url_publica)
    if (manual) { res.set(p.page_id, { url: manual, origen: 'manual' }); continue }
    const completa = p.raw ? urlCompletaDe(p.raw) : null
    if (completa && !deLaCuenta(limpiarDominio(completa))) { res.set(p.page_id, { url: completa, origen: 'slt' }); continue }
    const d = elegido.get(p.page_id)
    if (d) res.set(p.page_id, { url: 'https://' + d + (usos.get(d) > 1 && p.slug ? '/' + p.slug : ''), origen: 'dominio' })
  }
  return res
}
