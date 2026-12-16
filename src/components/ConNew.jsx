// Envuelve una foto de perfil y, si la cuenta es nueva (sin ninguna planificación y de menos de 2 semanas), le pone la etiqueta NEW
export default function ConNew({ show, children, titulo = 'Cuenta nueva: todavía no ha recibido ninguna planificación' }) {
  if (!show) return children
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }} data-con-new>
      {children}
      <span data-etiqueta-new title={titulo}
        style={{ position: 'absolute', bottom: -5, left: '50%', transform: 'translateX(-50%)', background: '#22c55e', color: '#052e16', fontSize: 9, fontWeight: 800, letterSpacing: '.05em', lineHeight: 1, padding: '2px 5px', borderRadius: 999, boxShadow: '0 0 0 2px var(--panel, #111)', pointerEvents: 'auto' }}>NEW</span>
    </span>
  )
}
