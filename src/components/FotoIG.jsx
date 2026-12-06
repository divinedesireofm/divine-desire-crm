import { useState } from 'react'

// Foto de perfil del propio Instagram (la última leída con ScrapeCreators); si no hay o no carga, la inicial de la cuenta
export default function FotoIG({ url, url2, nombre, size = 36 }) {
  // url = copia permanente guardada; url2 = enlace de Instagram (puede haber caducado). Se prueba primero la permanente.
  const lista = [url, url2].filter(Boolean)
  const [i, setI] = useState(0)
  const base = { width: size, height: size, minWidth: size, borderRadius: '50%', flexShrink: 0 }
  if (lista[i]) return <img key={lista[i]} src={lista[i]} alt={nombre} loading="lazy" referrerPolicy="no-referrer" onError={() => setI((n) => n + 1)} style={{ ...base, objectFit: 'cover', border: '1px solid var(--border)' }} />
  return <span aria-hidden="true" style={{ ...base, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600, fontSize: 14 }}>{(nombre || '?').charAt(0).toUpperCase()}</span>
}
