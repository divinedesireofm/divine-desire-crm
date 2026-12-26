// Sincronización entre apartados: cuando cambias un dato de una cuenta en un apartado (General, Cuentas propias, Cuentas de modelos,
// Stock Instagram, Stock mails o Eliminadas), el MISMO cambio se aplica a la misma cuenta en los demás apartados.
// - Solo se copian los datos que HAS CAMBIADO en este guardado (guardar otro dato nunca pisa lo que otra hoja tenga).
// - La cuenta se identifica por su usuario de Instagram exacto (sin @ y sin mayúsculas). En Stock también por el Instagram original.
// - Si en una hoja salen varias filas que podrían ser la misma cuenta y no se puede saber cuál, NO se toca ninguna (se avisa).
const norm = (t) => String(t ?? '').trim().replace(/^@+/, '').toLowerCase()
const vacioV = (v) => v == null || String(v).trim() === ''
const igual = (a, b) => String(a ?? '').trim() === String(b ?? '').trim()
const esc = (t) => String(t).replace(/[\\%_]/g, '\\$&')

// Dónde vive cada dato en cada hoja
export const HOJAS = {
  general:     { tabla: 'instagram_accounts', etiqueta: 'General', nombres: ['username'], orig: 'original_username' },
  propias:     { tabla: 'ig_cuentas_propias', etiqueta: 'Cuentas propias', nombres: ['usuario'], orig: 'instagram_original' },
  modelos:     { tabla: 'ig_cuentas_modelos', etiqueta: 'Cuentas de modelos', nombres: ['usuario'], orig: null },
  stock_ig:    { tabla: 'ig_stock_instagram', etiqueta: 'Stock Instagram', nombres: ['instagram_actual', 'instagram_original'], orig: 'instagram_original' },
  eliminadas:  { tabla: 'ig_eliminadas', etiqueta: 'Eliminadas', nombres: ['instagram_nuevo'], orig: 'instagram_original' },
  stock_mails: { tabla: 'ig_stock_mails', etiqueta: 'Stock mails', nombres: ['instagram'], orig: null },
}
export const HOJA_DE_TABLA = Object.fromEntries(Object.entries(HOJAS).map(([k, h]) => [h.tabla, k]))

export const CAMPOS = {
  nombre:     { general: 'username', propias: 'usuario', modelos: 'usuario', stock_ig: 'instagram_actual', eliminadas: 'instagram_nuevo', stock_mails: 'instagram' },
  correo:     { general: 'email', propias: 'email', modelos: 'email', stock_ig: 'correo', eliminadas: 'correo' },
  pass_email: { propias: 'contrasena_email', modelos: 'contrasena_email', stock_ig: 'contrasena', eliminadas: 'contrasena_email', stock_mails: 'contrasena' },
  pass_ig:    { propias: 'contrasena', modelos: 'contrasena', stock_ig: 'contrasena_ig', eliminadas: 'contrasena' },
  dos_fa:     { general: 'two_fa_code', propias: 'dos_fa', modelos: 'dos_fa', stock_ig: 'dos_fa', eliminadas: 'dos_fa' },
  estado:     { general: 'estado_cuenta', propias: 'estado', modelos: 'estado', stock_ig: 'estado' },
  modelo:     { general: 'model_id', propias: 'modelo_id', modelos: 'modelo_id' },
  fecha:      { general: 'assigned_at', propias: 'fecha_creacion', modelos: 'fecha_creacion', eliminadas: 'fecha_asignacion' },
  obs:        { general: 'observations', modelos: 'observaciones', eliminadas: 'observaciones' },
}
// El estado «vacío» no se propaga (no tiene sentido borrar el estado de las demás hojas)
const NO_BORRAR = new Set(['estado', 'nombre'])

export const aplicaSincronia = (tabla) => !!HOJA_DE_TABLA[tabla]

function nombresDe(hojaKey, ...filas) {
  const h = HOJAS[hojaKey]; const out = new Set()
  for (const f of filas) if (f) for (const c of h.nombres) { const n = norm(f[c]); if (n) out.add(n) }
  return out
}

// ¿Esta fila de la hoja destino es la cuenta buscada?
function coincide(destKey, fila, nombres) {
  const h = HOJAS[destKey]
  if (destKey === 'stock_ig') {
    const a = norm(fila.instagram_actual)
    return a ? nombres.has(a) : nombres.has(norm(fila.instagram_original))
  }
  return h.nombres.some((c) => nombres.has(norm(fila[c])))
}

async function buscarFilas(supabase, destKey, nombres) {
  const h = HOJAS[destKey]; const vistos = new Map()
  for (const n of nombres) for (const c of h.nombres) {
    const { data, error } = await supabase.from(h.tabla).select('*').ilike(c, `%${esc(n)}%`).limit(50)
    if (error) throw new Error(`${h.etiqueta}: ${error.message}`)
    for (const f of data || []) if (coincide(destKey, f, nombres)) vistos.set(f.id, f)
  }
  return [...vistos.values()]
}

const limpiaNombre = (t) => String(t ?? '').trim().replace(/^@+/, '')
const ORDEN = ['propias', 'modelos', 'eliminadas', 'stock_ig', 'stock_mails', 'general']

async function filasPorCuentaId(supabase, destKey, id) {
  const h = HOJAS[destKey]
  const col = destKey === 'general' ? 'id' : 'cuenta_id'
  const { data, error } = await supabase.from(h.tabla).select('*').eq(col, id).limit(5)
  if (error) return null   // la tabla/columna no existe: se busca por nombre
  return (data || []).filter((f) => f[col] === id)
}

// origen: clave de hoja ('general', 'propias', …) · previa/nueva: la fila antes y después de guardar (con los nombres de columna de ESA hoja)
export async function sincronizarCuenta(supabase, origen, previa, nueva, { omitir = [] } = {}) {
  if (!HOJAS[origen] || !previa || !nueva) return null
  // 1) qué datos han cambiado (en términos canónicos)
  const cambios = {}
  for (const [campo, mapa] of Object.entries(CAMPOS)) {
    const col = mapa[origen]; if (!col) continue
    if (igual(campo === 'nombre' ? limpiaNombre(previa[col]) : previa[col], campo === 'nombre' ? limpiaNombre(nueva[col]) : nueva[col])) continue
    if (vacioV(nueva[col]) && NO_BORRAR.has(campo)) continue
    cambios[campo] = vacioV(nueva[col]) ? null : (campo === 'nombre' ? limpiaNombre(nueva[col]) : nueva[col])
  }
  if (!Object.keys(cambios).length) return null
  // 2) a qué cuenta pertenece: por su nombre ANTERIOR (si lo está renombrando) y su Instagram original
  const h0 = HOJAS[origen]
  const nombres = nombresDe(origen, previa)
  if (h0.orig && norm(previa[h0.orig])) nombres.add(norm(previa[h0.orig]))
  if (!nombres.size) for (const n of nombresDe(origen, nueva)) nombres.add(n)
  if (!nombres.size) return null
  const origVal = h0.orig ? norm(nueva[h0.orig] ?? previa[h0.orig]) : ''
  const hechas = []; const dudas = []; const fallos = []; const noEsta = []
  const cuentaIds = new Set()
  if (origen === 'general' && previa.id) cuentaIds.add(previa.id)
  if ((origen === 'propias' || origen === 'modelos') && (nueva.cuenta_id || previa.cuenta_id)) cuentaIds.add(nueva.cuenta_id || previa.cuenta_id)
  for (const destKey of ORDEN) {
    if (destKey === origen || omitir.includes(destKey)) continue
    const campos = Object.entries(cambios).filter(([c]) => CAMPOS[c][destKey])
    if (!campos.length) continue
    let filas = null
    // a) por el vínculo con la cuenta del General (exacto)
    if ((destKey === 'general' || destKey === 'propias' || destKey === 'modelos') && cuentaIds.size === 1) {
      const cid = [...cuentaIds][0]
      if (destKey === 'general' && origen !== 'general') { const f = await filasPorCuentaId(supabase, 'general', cid); if (f && f.length === 1) filas = f }
      if (destKey !== 'general' && origen === 'general') { const f = await filasPorCuentaId(supabase, destKey, cid); if (f && f.length) filas = f }
    }
    // b) por nombre exacto
    if (!filas || !filas.length) {
      try { filas = await buscarFilas(supabase, destKey, nombres) } catch (ex) { fallos.push(ex.message); continue }
      if (filas.length > 1 && origVal && HOJAS[destKey].orig) filas = filas.filter((f) => norm(f[HOJAS[destKey].orig]) === origVal)
    }
    if (!filas.length) { noEsta.push(HOJAS[destKey].etiqueta); continue }
    if (filas.length > 1) { dudas.push(HOJAS[destKey].etiqueta); continue }
    const fila = filas[0]
    if ((destKey === 'propias' || destKey === 'modelos') && fila.cuenta_id) cuentaIds.add(fila.cuenta_id)
    const payload = {}
    for (const [c, v] of campos) { const col = CAMPOS[c][destKey]; if (!igual(c === 'nombre' ? limpiaNombre(fila[col]) : fila[col], v)) payload[col] = v }
    if (!Object.keys(payload).length) { continue }
    let { error } = await supabase.from(HOJAS[destKey].tabla).update(payload).eq('id', fila.id)
    if (error && Object.keys(payload).length > 1) {   // alguna columna puede no existir todavía (SQL pendiente): se prueba dato a dato
      let ok = 0
      for (const [col, v] of Object.entries(payload)) { const r = await supabase.from(HOJAS[destKey].tabla).update({ [col]: v }).eq('id', fila.id); if (!r.error) ok++ }
      if (ok) { hechas.push(HOJAS[destKey].etiqueta); continue }
    }
    if (error) { fallos.push(`${HOJAS[destKey].etiqueta}: ${error.message}`); continue }
    hechas.push(HOJAS[destKey].etiqueta)
  }
  const partes = []
  if (hechas.length) partes.push('Actualizado también en ' + hechas.join(', ') + '.')
  if (noEsta.length) partes.push('No se encontró esta cuenta en ' + noEsta.join(', ') + ' (se busca por su usuario de Instagram exacto o su Instagram original).')
  if (dudas.length) partes.push('No se tocó ' + dudas.join(', ') + ': hay varias filas que podrían ser esta cuenta y no se sabe cuál.')
  if (fallos.length) return { tipo: 'error', texto: 'Se guardó, pero no se pudo actualizar en otros apartados: ' + fallos.join(' · ') + (partes.length ? ' ' + partes.join(' ') : '') }
  if (!partes.length) return null
  return { tipo: dudas.length || (noEsta.length && !hechas.length) ? 'error' : 'ok', texto: 'Guardado. ' + partes.join(' ') }
}

// Borrar una cuenta en Cuentas propias / Cuentas de modelos: también se borra la misma cuenta del General
// (se enlaza por cuenta_id; si no hay vínculo, por su usuario exacto y solo si es única). Si en el General hay más cuentas que dependen de ella, no se toca.
export async function borrarEnGeneral(supabase, hojaKey, fila) {
  if (!fila) return null
  const nombre = limpiaNombre(fila.usuario)
  let cuentas = []
  if (fila.cuenta_id) {
    const { data } = await supabase.from('instagram_accounts').select('id, username').eq('id', fila.cuenta_id).limit(2)
    cuentas = (data || []).filter((c) => c.id === fila.cuenta_id)
  }
  if (!cuentas.length && nombre) {
    const { data, error } = await supabase.from('instagram_accounts').select('id, username, archivada').ilike('username', `%${esc(nombre)}%`).limit(50)
    if (error) return { tipo: 'error', texto: 'Se eliminó, pero no se pudo buscar la cuenta en General: ' + error.message }
    cuentas = (data || []).filter((c) => norm(c.username) === norm(nombre) && c.archivada !== true)
  }
  if (!cuentas.length) return { tipo: 'ok', texto: 'Eliminada. No estaba en el General.' }
  if (cuentas.length > 1) return { tipo: 'error', texto: 'Eliminada de esta hoja. No se tocó el General: hay varias cuentas con ese usuario y no se sabe cuál es.' }
  const c = cuentas[0]
  // si otra fila de propias/modelos sigue enlazada a esa cuenta del General, se conserva
  for (const t of ['ig_cuentas_propias', 'ig_cuentas_modelos']) {
    const { data } = await supabase.from(t).select('id').eq('cuenta_id', c.id).limit(2)
    if ((data || []).some((r) => r.id !== fila.id)) return { tipo: 'ok', texto: 'Eliminada de esta hoja. Se conserva en General porque otra fila sigue vinculada a esa cuenta.' }
  }
  const { error } = await supabase.from('instagram_accounts').delete().eq('id', c.id)
  if (error) return { tipo: 'error', texto: `Eliminada de esta hoja, pero no se pudo borrar @${c.username} del General (${error.message}). Si tiene datos asociados, usa «Dar de baja».` }
  return { tipo: 'ok', texto: `Eliminada. También se ha eliminado @${c.username} del General.` }
}

// Cuenta COMPRADA creada o editada en Cuentas propias (tiene «IG original»): su usuario nuevo se anota en «Instagram nuevo» de la fila
// del Stock Instagram con ese mismo Instagram original (solo si hay exactamente una). Sirve al CREAR la fila y al editarla.
export async function anotarCompradaEnStock(supabase, fila) {
  const orig = norm(fila?.instagram_original)
  const nuevo = limpiaNombre(fila?.usuario)
  if (!orig || ['propia', 'de la modelo'].includes(orig) || !nuevo || norm(nuevo) === orig) return null
  const { data, error } = await supabase.from('ig_stock_instagram').select('id, instagram_original, instagram_actual').ilike('instagram_original', `%${esc(orig)}%`).limit(50)
  if (error) return { tipo: 'error', texto: 'Se guardó, pero no se pudo buscar en Stock Instagram: ' + error.message }
  const filas = (data || []).filter((f) => norm(f.instagram_original) === orig)
  if (!filas.length) return { tipo: 'error', texto: `Se guardó, pero «${fila.instagram_original}» no está en Stock Instagram: no se pudo anotar el usuario nuevo allí.` }
  if (filas.length > 1) return { tipo: 'error', texto: `Se guardó, pero «${fila.instagram_original}» aparece en ${filas.length} filas del Stock Instagram y no se sabe cuál es: no se tocó ninguna.` }
  if (norm(filas[0].instagram_actual) === norm(nuevo)) return null
  const { error: e2 } = await supabase.from('ig_stock_instagram').update({ instagram_actual: nuevo }).eq('id', filas[0].id)
  if (e2) return { tipo: 'error', texto: 'Se guardó, pero no se pudo actualizar Stock Instagram: ' + e2.message }
  return { tipo: 'ok', texto: `Guardado. «Instagram nuevo» del Stock Instagram ahora es @${nuevo}.` }
}
