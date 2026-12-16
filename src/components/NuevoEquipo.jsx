import { useNuevosEquipo, normNombreEquipo } from '../context/NuevosEquipoContext'
import ConNew from './ConNew'

// ¿Es un miembro del equipo de menos de un mes en el CRM? Por id si se tiene; si no, por su nombre (solo hay un perfil con cada nombre).
export function useEsNuevoEquipo() {
  const { ids, nombres } = useNuevosEquipo()
  return (id, nombre) => (id ? ids.has(id) : !!nombre && nombres.has(normNombreEquipo(nombre)))
}

export function EtiquetaNew({ style }) {
  return (
    <span data-nuevo-equipo title="Miembro nuevo del equipo: lleva menos de un mes en el CRM"
      style={{ display: 'inline-block', verticalAlign: 'middle', marginLeft: 6, background: '#22c55e', color: '#052e16', fontSize: 9, fontWeight: 800, letterSpacing: '.05em', lineHeight: 1, padding: '2px 5px', borderRadius: 999, whiteSpace: 'nowrap', ...style }}>NEW</span>
  )
}

// Un nombre de miembro del equipo y, si es nuevo (menos de un mes), su etiqueta NEW. <Nombre n={perfil?.full_name} /> o <Nombre id={id}>texto</Nombre>
export function Nombre({ n, id, children }) {
  const esNuevo = useEsNuevoEquipo()
  const texto = children ?? n
  return <>{texto}{texto && esNuevo(id, n ?? (typeof children === 'string' ? children : '')) ? <EtiquetaNew /> : null}</>
}

// Foto de un miembro del equipo con la etiqueta NEW debajo (igual que en las cuentas nuevas)
export function FotoNuevoEquipo({ id, nombre, children }) {
  const esNuevo = useEsNuevoEquipo()
  return <ConNew show={esNuevo(id, nombre)} titulo="Miembro nuevo del equipo: lleva menos de un mes en el CRM">{children}</ConNew>
}
