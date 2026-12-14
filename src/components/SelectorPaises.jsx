import { Select } from './ui'
import { PAISES, partesPublico } from '../lib/paisesPublico'

// Elegir hasta 2 países. value = 'ES,US' (texto con códigos separados por coma) o '' ; onChange recibe el mismo formato.
export default function SelectorPaises({ value, onChange, disabled = false, dataAttr = 'selector-paises' }) {
  const [a = '', b = ''] = partesPublico(value)
  const cambiar = (n1, n2) => {
    let x = n1, y = n2
    if (!x && y) { x = y; y = '' }   // si se quita el primero, el segundo pasa a ser el primero
    if (x && x === y) y = ''
    onChange([x, y].filter(Boolean).join(','))
  }
  const opciones = (excluir) => PAISES.filter(([c]) => c !== excluir).map(([c, bandera, n]) => <option key={c} value={c}>{bandera} {n}</option>)
  return (
    <div className="flex gap-2 flex-wrap" data-selector-paises>
      <div className="flex-1 min-w-[150px]">
        <Select value={a} disabled={disabled} onChange={(e) => cambiar(e.target.value, b)} data-pais-1={dataAttr}>
          <option value="">— Sin indicar —</option>
          {opciones(b)}
        </Select>
      </div>
      <div className="flex-1 min-w-[150px]">
        <Select value={b} disabled={disabled || !a} onChange={(e) => cambiar(a, e.target.value)} data-pais-2={dataAttr} title={!a ? 'Elige primero el país principal' : 'Segundo país (opcional, máximo 2)'}>
          <option value="">+ Segundo país (opcional)</option>
          {opciones(a)}
        </Select>
      </div>
    </div>
  )
}
