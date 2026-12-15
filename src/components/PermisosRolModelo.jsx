import PermissionsMatrix from './PermissionsMatrix'

// Permisos de TODAS las modelos (rol «Modelo»): la misma tabla desplegable de Equipo → Permisos, con la columna Modelo. Se abre desde Modelos.
// Para una modelo concreta se usa el botón «Permisos» de su fila (permisos individuales).
export default function PermisosRolModelo({ onClose }) {
  return <PermissionsMatrix modoModelo onClose={onClose} />
}
