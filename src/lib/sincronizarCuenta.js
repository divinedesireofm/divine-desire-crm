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
  general:     { tabla: 'instagram_accounts', etiqueta: 'General', nombres: ['username'], orig: null },
  propias:     { tabla: 'ig_cuentas_propias', etiqueta: 'Cuentas propias', nombres: ['usuario'], orig: 'instagram_original' },
  modelos:     { tabla: 'ig_cuentas_modelos', etiqueta: 'Cuentas de modelos', nombres: ['usuario'], orig: null },
  stock_ig:    { tabla: 'ig_stock_instagram', etiqueta: 'Stock Instagram', nombres: ['instagram_actual', 'instagram_original'], orig: 'instagram_original' },
  eliminadas:  { tabla: 'ig_eliminadas', etiqueta: 'Eliminadas', nombres: ['instagram_nuevo'], orig: 'instagram_original' },
  stock_mails: { tabla: 'ig_stock_mails', etiqueta: 'Stock mails', nombres: ['instagram'], orig: null },
}
export const HOJA_DE_TABLA = Object.fromEntries(Object.entries(HOJAS).map(([k, h]) => [h.tabla, k]))

export const CAMPOS = {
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
const NO_BORRAR = new Set(['estado'])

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

// origen: clave de hoja ('general', 'propias', …) · previa/nueva: la fila antes y después de guardar (con los nombres de columna de ESA hoja)
export async function sincronizarCuenta(supabase, origen, previa, nueva, { omitir = [] } = {}) {
  if (!HOJAS[origen] || !previa || !nueva) return null
  // 1) qué datos han cambiado (en términos canónicos)
  const cambios = {}
  for (const [campo, mapa] of Object.entries(CAMPOS)) {
    const col = mapa[origen]; if (!col) continue
    if (igual(previa[col], nueva[col])) continue
    if (vacioV(nueva[col]) && NO_BORRAR.has(campo)) continue
    cambios[campo] = vacioV(nueva[col]) ? null : nueva[col]
  }
  if (!Object.keys(cambios).length) return null
  // 2) a qué cuenta pertenece (nombre actual y anterior)
  const nombres = nombresDe(origen, previa, nueva)
  if (!nombres.size) return null
  const origVal = HOJAS[origen].orig ? norm(nueva[HOJAS[origen].orig]) : ''
  const hechas = []; const dudas = []; const fallos = []
  for (const destKey of Object.keys(HOJAS)) {
    if (destKey === origen || omitir.includes(destKey)) continue
    const campos = Object.entries(cambios).filter(([c]) => CAMPOS[c][destKey])
    if (!campos.length) continue
    let filas
    try { filas = await buscarFilas(supabase, destKey, nombres) } catch (ex) { fallos.push(ex.message); continue }
    if (filas.length > 1 && origVal && HOJAS[destKey].orig) filas = filas.filter((f) => norm(f[HOJAS[destKey].orig]) === origVal)
    if (!filas.length) continue
    if (filas.length > 1) { dudas.push(HOJAS[destKey].etiqueta); continue }
    const fila = filas[0]
    const payload = {}
    for (const [c, v] of campos) { const col = CAMPOS[c][destKey]; if (!igual(fila[col], v)) payload[col] = v }
    if (!Object.keys(payload).length) continue
    let { error } = await supabase.from(HOJAS[destKey].tabla).update(payload).eq('id', fila.id)
    if (error && Object.keys(payload).length > 1) {   // alguna columna puede no existir todavía (SQL pendiente): se prueba dato a dato
      let ok = 0
      for (const [col, v] of Object.entries(payload)) { const r = await supabase.from(HOJAS[destKey].tabla).update({ [col]: v }).eq('id', fila.id); if (!r.error) ok++ }
      if (ok) { hechas.push(HOJAS[destKey].etiqueta); continue }
    }
    if (error) { fallos.push(`${HOJAS[destKey].etiqueta}: ${error.message}`); continue }
    hechas.push(HOJAS[destKey].etiqueta)
  }
  if (fallos.length) return { tipo: 'error', texto: 'Se guardó, pero no se pudo actualizar en otros apartados: ' + fallos.join(' · ') }
  if (dudas.length) return { tipo: 'error', texto: `Se guardó. ${hechas.length ? 'También se actualizó en ' + hechas.join(', ') + '. ' : ''}No se tocó ${dudas.join(', ')}: hay varias filas que podrían ser esta cuenta y no se sabe cuál.` }
  if (hechas.length) return { tipo: 'ok', texto: `Guardado. También se ha actualizado en ${hechas.join(', ')}.` }
  return null
}
