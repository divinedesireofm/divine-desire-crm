import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { SECTIONS } from '../lib/navigation'
import { Panel, Button } from './ui'

// Qué apartados ven TODAS las modelos (permisos del rol «Modelo»). Se abre desde Modelos; solo lo ve el admin.
// Para una modelo concreta se usa el botón «Permisos» de su fila (permisos individuales).
export default function PermisosRolModelo({ onClose }) {
  const { perms, refreshPermissions } = useAuth()
  const [borrador, setBorrador] = useState({})   // { ruta: true/false } sin guardar
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const filas = SECTIONS.flatMap((sec) => sec.items.filter((it) => it.to !== '/').map((it) => ({ ...it, seccion: sec.label || 'General' })))
  const defecto = (it) => it.roles.includes('modelo')
  const guardado = (it) => (('modelo|' + it.to) in perms ? perms['modelo|' + it.to] : defecto(it))
  const valor = (it) => (it.to in borrador ? borrador[it.to] : guardado(it))
  const nCambios = Object.keys(borrador).length

  function cambiar(it, v) {
    setMsg(''); setErr('')
    setBorrador((b) => {
      const n = { ...b }
      if (v === guardado(it)) delete n[it.to]; else n[it.to] = v
      return n
    })
  }

  async function guardar() {
    setBusy(true); setMsg(''); setErr('')
    const cambios = filas.filter((it) => it.to in borrador)
    const subir = cambios.filter((it) => borrador[it.to] !== defecto(it)).map((it) => ({ role: 'modelo', ruta: it.to, permitido: borrador[it.to] }))
    const borrar = cambios.filter((it) => borrador[it.to] === defecto(it))   // vuelven a lo de siempre: se borra la excepción
    let error = null
    if (subir.length) ({ error } = await supabase.from('role_permissions').upsert(subir, { onConflict: 'role,ruta' }))
    for (const it of borrar) {
      if (error) break
      ;({ error } = await supabase.from('role_permissions').delete().eq('role', 'modelo').eq('ruta', it.to))
    }
    setBusy(false)
    if (error) { setErr('No se pudieron guardar los cambios: ' + error.message); return }
    await refreshPermissions()
    setBorrador({})
    setMsg(`✓ ${cambios.length} ${cambios.length === 1 ? 'cambio guardado' : 'cambios guardados'}.`)
  }

  let seccionActual = null
  return (
    <Panel className="p-5 mb-4" data-permisos-rol-modelo>
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
        <p className="text-sm font-medium">🔑 Permisos de todas las modelos</p>
        <button type="button" onClick={onClose} className="text-xs underline" style={{ color: 'var(--text-muted)' }}>Cerrar</button>
      </div>
      <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
        Marca los apartados a los que entran <strong>todas</strong> las modelos. Para dar o quitar algo a <strong>una sola</strong>, usa el botón «Permisos» de su fila.
        Los datos siguen protegidos por la base de datos: si abres un apartado cuyos datos no puede leer una modelo, lo verá vacío.
      </p>
      <div className="rounded-md overflow-hidden" style={{ border: '1px solid var(--border)' }}>
        <table className="w-full text-sm">
          <tbody>
            {filas.map((it) => {
              const cab = it.seccion !== seccionActual; seccionActual = it.seccion
              const v = valor(it), cambiado = it.to in borrador
              return (
                <Fragmento key={it.to}>
                  {cab && <tr style={{ background: 'var(--panel-alt)' }}><td colSpan={2} className="px-4 py-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{it.seccion}</td></tr>}
                  <tr style={{ borderBottom: '1px solid var(--border)', background: cambiado ? 'color-mix(in srgb, var(--accent-soft) 40%, transparent)' : undefined }} data-apartado-modelo={it.to}>
                    <td className="px-4 py-2">{it.label}{it.soloModelo ? <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>(solo para modelos)</span> : null}</td>
                    <td className="px-3 py-2 text-center" style={{ width: 90 }}>
                      <input type="checkbox" checked={v} onChange={(e) => cambiar(it, e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--accent)' }} aria-label={`${it.label} para las modelos`} data-permiso={it.to} data-rol="modelo" />
                    </td>
                  </tr>
                </Fragmento>
              )
            })}
          </tbody>
        </table>
      </div>
      {err && <p className="text-sm mt-3" style={{ color: 'var(--danger)' }}>{err}</p>}
      {msg && <p className="text-sm mt-3" style={{ color: 'var(--success)' }}>{msg}</p>}
      {nCambios > 0 && (
        <div className="mt-4 flex items-center gap-3 flex-wrap">
          <span className="text-sm">Tienes <strong>{nCambios}</strong> {nCambios === 1 ? 'cambio' : 'cambios'} sin guardar.</span>
          <Button onClick={guardar} disabled={busy} data-guardar-permisos-rol-modelo>{busy ? 'Guardando…' : 'Guardar cambios'}</Button>
          <Button variant="ghost" onClick={() => { setBorrador({}); setMsg('') }} disabled={busy}>Descartar</Button>
        </div>
      )}
    </Panel>
  )
}

function Fragmento({ children }) { return <>{children}</> }
