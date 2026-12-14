import { MenuPais } from './Banderas'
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
  const opciones = (excluir) => PAISES.map(([c]) => c).filter((c) => c !== excluir)
  return (
    <div className="flex gap-2 flex-wrap" data-selector-paises>
      <div className="flex-1 min-w-[150px]">
        <MenuPais value={a} disabled={disabled} onChange={(v) => cambiar(v, b)} opciones={opciones(b)} vacio="— Sin indicar —" dataAttr="data-pais-1" dataVal={dataAttr} />
      </div>
      <div className="flex-1 min-w-[150px]">
        <MenuPais value={b} disabled={disabled || !a} onChange={(v) => cambiar(a, v)} opciones={opciones(a)} vacio="+ Segundo país (opcional)" dataAttr="data-pais-2" dataVal={dataAttr} titulo={!a ? 'Elige primero el país principal' : 'Segundo país (opcional, máximo 2)'} />
      </div>
    </div>
  )
}
