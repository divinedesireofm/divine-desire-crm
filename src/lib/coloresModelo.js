// Colores de modelo para distinguir sus planificaciones. El color elegido se guarda en models.color (#rrggbb);
// si una modelo no tiene, se le asigna uno automático y estable según su id.
export const PALETA_MODELOS = ['#e5484d', '#f76b15', '#f5b400', '#46a758', '#12a594', '#3e63dd', '#8e4ec6', '#d6409f', '#ab6e4c', '#7d8a99']
export const esHex = (c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)
export function colorAuto(id) {
  let h = 0; const s = String(id || '')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return PALETA_MODELOS[h % PALETA_MODELOS.length]
}
