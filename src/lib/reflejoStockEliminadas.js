// Stock Instagram ↔ Eliminadas: si cambias la contraseña de Instagram, la del correo, el correo o el 2FA de una cuenta en una de las dos hojas,
// el mismo cambio se aplica a la otra. Se emparejan por el usuario de Instagram actual (sin @ y sin mayúsculas).
// Solo se copian los campos que HAS CAMBIADO en este guardado (así guardar otro dato, como el estado, nunca pisa lo que la otra hoja tenga).
const norm = (t) => String(t ?? '').trim().replace(/^@+/, '').toLowerCase()
const igual = (a, b) => String(a ?? '').trim() === String(b ?? '').trim()

const HOJAS = {
  ig_stock_instagram: { otra: 'ig_eliminadas', clave: 'instagram_actual', claveOtra: 'instagram_nuevo', orig: 'instagram_original', nombreOtra: 'Eliminadas',
    campos: { contrasena_ig: 'contrasena', contrasena: 'contrasena_email', correo: 'correo', dos_fa: 'dos_fa' } },
  ig_eliminadas: { otra: 'ig_stock_instagram', clave: 'instagram_nuevo', claveOtra: 'instagram_actual', orig: 'instagram_original', nombreOtra: 'Stock Instagram',
    campos: { contrasena: 'contrasena_ig', contrasena_email: 'contrasena', correo: 'correo', dos_fa: 'dos_fa' } },
}

export const aplicaReflejo = (tabla) => !!HOJAS[tabla]

// previa = la fila antes de editar · nueva = la fila guardada. Devuelve un aviso {tipo, texto} o null si no hacía falta nada.
export async function reflejarStockEliminadas(supabase, tabla, previa, nueva) {
  const h = HOJAS[tabla]
  if (!h || !previa || !nueva) return null
  const cambios = {}
  for (const [k, kOtra] of Object.entries(h.campos)) if (!igual(previa[k], nueva[k])) cambios[kOtra] = nueva[k] == null || String(nueva[k]).trim() === '' ? null : nueva[k]
  if (!Object.keys(cambios).length) return null
  const claves = [...new Set([norm(previa[h.clave]), norm(nueva[h.clave])].filter(Boolean))]
  if (!claves.length) return null
  const ids = new Set()
  for (const c of claves) {
    const { data, error } = await supabase.from(h.otra).select(`id, ${h.claveOtra}`).ilike(h.claveOtra, `%${c}%`).limit(50)
    if (error) return { tipo: 'error', texto: `Se guardó, pero no se pudo buscar la cuenta en ${h.nombreOtra}: ${error.message}` }
    ;(data || []).forEach((r) => { if (norm(r[h.claveOtra]) === c) ids.add(r.id) })
  }
  if (!ids.size) return null
  for (const id of ids) {
    const { error } = await supabase.from(h.otra).update(cambios).eq('id', id)
    if (error) return { tipo: 'error', texto: `Se guardó, pero no se pudo actualizar ${h.nombreOtra}: ${error.message}${/contrasena/.test(error.message) ? ' (¿has ejecutado el SQL 393?)' : ''}` }
  }
  return { tipo: 'ok', texto: `Guardado. También se ha actualizado en ${h.nombreOtra} (${Object.keys(cambios).length === 1 ? 'un dato' : Object.keys(cambios).length + ' datos'}).` }
}
