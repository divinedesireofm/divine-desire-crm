// Recuerda el orden elegido en cada apartado de «Cuentas de Instagram» hasta que lo cambies (se guarda en este navegador).
// clave = 'general' o el nombre de la tabla del apartado. Si el orden guardado ya no existe (columna quitada), vuelve al automático.
const PREFIJO = 'ig_orden:'
export function leerOrden(clave, validas) {
  try {
    const v = JSON.parse(localStorage.getItem(PREFIJO + clave))
    if (v && typeof v.k === 'string' && (!validas || validas.includes(v.k))) return { k: v.k, dir: v.dir === 'desc' ? 'desc' : 'asc' }
  } catch { /* sin almacenamiento o dato corrupto: orden por defecto */ }
  return { k: 'auto', dir: 'asc' }
}
export function guardarOrden(clave, k, dir) {
  try {
    if (k === 'auto' && dir === 'asc') localStorage.removeItem(PREFIJO + clave)
    else localStorage.setItem(PREFIJO + clave, JSON.stringify({ k, dir }))
  } catch { /* si el navegador no deja guardar, simplemente no se recuerda */ }
}
