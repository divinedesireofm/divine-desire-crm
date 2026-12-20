import { useState, useEffect, useRef } from 'react'
import { PAISES, partesPublico } from '../lib/paisesPublico'

// Windows no dibuja los emojis de bandera (salen como «US», «ES»), así que se usan imágenes.
// LATAM e INT no tienen bandera de país: se usan 🌎 / 🌐, que sí se ven en Windows.
const SIN_IMAGEN = { LATAM: '🌎', INT: '🌐' }
const nombreDe = (c) => PAISES.find((x) => x[0] === c)?.[2] || c

export function Bandera({ codigo, alto = 14 }) {
  const [falla, setFalla] = useState(false)
  if (SIN_IMAGEN[codigo]) return <span aria-hidden="true" style={{ fontSize: alto, lineHeight: 1 }}>{SIN_IMAGEN[codigo]}</span>
  if (falla) return <span className="text-[10px] font-semibold" style={{ opacity: 0.8 }}>{codigo}</span>
  const c = codigo.toLowerCase()
  return (
    <img src={`https://flagcdn.com/h20/${c}.png`} srcSet={`https://flagcdn.com/h40/${c}.png 2x`} alt={nombreDe(codigo)} title={nombreDe(codigo)}
      style={{ height: alto, width: 'auto', borderRadius: 2, display: 'inline-block', verticalAlign: '-2px', boxShadow: '0 0 0 1px rgba(255,255,255,0.15)' }}
      onError={() => setFalla(true)} data-bandera-img={codigo} />
  )
}

// Banderas (y opcionalmente nombres) de un público: valor = 'ES,US' o lista.
// sinSalto: las banderas van siempre en una línea y la celda se ensancha para ellas (en tablas con whitespace-nowrap, si no, se salían de su celda)
export function Banderas({ valor, nombres = false, alto = 14, sinSalto = false }) {
  const cods = Array.isArray(valor) ? valor : partesPublico(valor)
  if (!cods.length) return nombres ? <span>Sin indicar</span> : null
  return (
    // sinSalto: se reserva el ancho de las banderas (hasta ~28 px cada una). Sin esto, la tabla calculaba el ancho de la celda antes de cargar
    // las imágenes y la segunda bandera se salía de su celda encima de la columna siguiente.
    <span className={`inline-flex items-center gap-1.5 ${sinSalto ? 'flex-nowrap whitespace-nowrap shrink-0 align-middle' : 'flex-wrap'}`} data-banderas={cods.join(',')}
      style={sinSalto ? { minWidth: cods.length * Math.round(alto * 2) + (cods.length - 1) * 6 } : undefined}>
      {cods.map((c, i) => (
        <span key={c} className="inline-flex items-center gap-1">
          {i > 0 && nombres && <span style={{ opacity: 0.5 }}>·</span>}
          <Bandera codigo={c} alto={alto} />{nombres && <span>{nombreDe(c)}</span>}
        </span>
      ))}
    </span>
  )
}

// Desplegable propio (un <select> no puede llevar imágenes). value = código o ''.
export function MenuPais({ value, onChange, opciones, vacio, disabled = false, titulo, dataAttr, dataVal = '', ...rest }) {
  const [abierto, setAbierto] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!abierto) return
    const f = (e) => { if (ref.current && !ref.current.contains(e.target)) setAbierto(false) }
    document.addEventListener('mousedown', f); return () => document.removeEventListener('mousedown', f)
  }, [abierto])
  const elegir = (c) => { setAbierto(false); onChange(c) }
  const caja = { background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '8px 10px', width: '100%', display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left', opacity: disabled ? 0.5 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }
  return (
    <div ref={ref} className="relative" title={titulo}>
      <button type="button" disabled={disabled} onClick={() => setAbierto((v) => !v)} style={caja} aria-haspopup="listbox" aria-expanded={abierto} data-valor={value} {...{ [dataAttr]: dataVal }} {...rest}>
        <span className="flex-1 min-w-0 truncate inline-flex items-center gap-2">{value ? <><Bandera codigo={value} /><span>{nombreDe(value)}</span></> : <span style={{ color: 'var(--text-muted)' }}>{vacio}</span>}</span>
        <span aria-hidden="true" style={{ fontSize: 10, opacity: 0.7 }}>▾</span>
      </button>
      {abierto && (
        <div role="listbox" className="absolute z-50 mt-1 w-full overflow-auto rounded-lg py-1" style={{ maxHeight: 260, background: 'var(--panel)', border: '1px solid var(--border)', boxShadow: '0 8px 24px rgba(0,0,0,.45)', minWidth: 190 }}>
          <button type="button" role="option" onClick={() => elegir('')} className="w-full text-left px-3 py-1.5 text-sm hover:opacity-80" style={{ color: 'var(--text-muted)' }} data-opcion-pais="">{vacio}</button>
          {opciones.map((c) => (
            <button key={c} type="button" role="option" aria-selected={c === value} onClick={() => elegir(c)} className="w-full text-left px-3 py-1.5 text-sm flex items-center gap-2 hover:opacity-80" style={{ background: c === value ? 'var(--accent-soft)' : 'transparent' }} data-opcion-pais={c}>
              <Bandera codigo={c} /><span>{nombreDe(c)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
