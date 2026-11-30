// Exporta pagos a un único Excel (.xlsx) con varias hojas. Usa xlsx-js-style (cargado solo al exportar).
// Cada hoja: { nombre, color?: 'RRGGBB', columnas: [{ n, ancho?, fmt? }], filas: [[valor]], total?: [indices de columnas a sumar] }
//   fmt: 'money' ($ con 2 decimales, negativos en rojo) · 'pct' · 'fecha' (valor 'YYYY-MM-DD') · 'int' · (texto por defecto)
// Los números se guardan como números reales (se pueden sumar y filtrar en Excel), no como texto.

const FMT = { money: '"$"#,##0.00;[Red]-"$"#,##0.00', pct: '0%', fecha: 'dd/mm/yyyy', int: '0' }
const borde = { style: 'thin', color: { rgb: 'D0D0D0' } }
const BORDES = { top: borde, bottom: borde, left: borde, right: borde }

const serie = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  return m ? Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000) : null
}
const textoColor = (hex) => {
  const h = /^[0-9a-f]{6}$/i.test(hex || '') ? hex : '1F4E78'
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
  return { fondo: h.toUpperCase(), letra: r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '000000' : 'FFFFFF' }
}
const letraCol = (i) => { let s = ''; let n = i + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) } return s }

function nombreUnico(n, usados) {
  const base = String(n || 'Hoja').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Hoja'
  let t = base; let i = 2
  while (usados.has(t.toLowerCase())) t = base.slice(0, 28) + ' ' + i++
  usados.add(t.toLowerCase())
  return t
}

function celda(valor, fmt, extra = {}) {
  const vacio = valor === null || valor === undefined || valor === ''
  if (fmt === 'fecha') {
    const s = serie(valor)
    return s === null ? { t: 's', v: vacio ? '' : String(valor), s: { border: BORDES, ...extra } } : { t: 'n', v: s, z: FMT.fecha, s: { border: BORDES, alignment: { horizontal: 'center' }, ...extra } }
  }
  if (fmt && FMT[fmt]) {
    if (vacio || Number.isNaN(Number(valor))) return { t: 's', v: '', s: { border: BORDES, ...extra } }
    return { t: 'n', v: Number(valor), z: FMT[fmt], s: { border: BORDES, ...extra } }
  }
  return { t: 's', v: vacio ? '' : String(valor), s: { border: BORDES, alignment: { vertical: 'top', wrapText: true }, ...extra } }
}

export function construirLibro(XLSX, hojas) {
  const wb = XLSX.utils.book_new()
  const usados = new Set()
  hojas.forEach((h) => {
    const cols = h.columnas
    const { fondo, letra } = textoColor(h.color)
    const cab = cols.map((c) => ({ t: 's', v: c.n, s: { font: { bold: true, color: { rgb: letra } }, fill: { patternType: 'solid', fgColor: { rgb: fondo } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: BORDES } }))
    const cuerpo = h.filas.map((f) => cols.map((c, i) => celda(f[i], c.fmt)))
    const aoa = [cab, ...cuerpo]
    if (h.total && h.filas.length) {
      const fila = cols.map((c, i) => {
        const neg = { font: { bold: true }, fill: { patternType: 'solid', fgColor: { rgb: 'F2F2F2' } } }
        if (i === 0) return celda('TOTAL', null, neg)
        if (h.total.includes(i)) return { t: 'n', f: `SUM(${letraCol(i)}2:${letraCol(i)}${h.filas.length + 1})`, v: h.filas.reduce((s, r) => s + (Number(r[i]) || 0), 0), z: FMT[c.fmt] || FMT.money, s: { border: BORDES, ...neg } }
        return celda('', null, neg)
      })
      aoa.push(fila)
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    ws['!cols'] = cols.map((c) => ({ wch: c.ancho || (c.fmt === 'money' ? 14 : c.fmt === 'fecha' ? 12 : 18) }))
    ws['!rows'] = [{ hpt: 32 }]
    ws['!autofilter'] = { ref: `A1:${letraCol(cols.length - 1)}${Math.max(2, h.filas.length + 1)}` }
    ws['!views'] = [{ state: 'frozen', ySplit: 1 }]
    XLSX.utils.book_append_sheet(wb, ws, nombreUnico(h.nombre, usados))
  })
  return wb
}

export async function descargarLibro(hojas, archivo) {
  const XLSX = (await import('xlsx-js-style')).default
  const wb = construirLibro(XLSX, hojas)
  XLSX.writeFile(wb, archivo)
}

export const hoyArchivo = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
