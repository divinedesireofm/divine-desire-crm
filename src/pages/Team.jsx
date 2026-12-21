import { useEffect, useMemo, useRef, useState, Fragment } from 'react'
import { supabase, comprobarLogin } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { readFunctionError } from '../lib/functions'
import { Panel, Button, Input, Select, StatusBadge, PageHeader } from '../components/ui'
import PermissionsMatrix from '../components/PermissionsMatrix'
import PermisosPersona from '../components/PermisosPersona'
import { etiquetaModelo, modelosElegibles } from '../lib/modelPhotos'
import { Nombre } from '../components/NuevoEquipo'
import ScrollSuperior from '../components/ScrollSuperior'

const ROLE_LABEL = { admin: 'Admin', manager: 'Manager de Chatting', chatter: 'Chatter', ig_manager: 'Manager de Instagram', ig_assistant: 'Asistente IG', reddit_manager: 'Manager de Reddit', reddit_assistant: 'Asistente de Reddit', planner: 'Planner', masivos: 'Masivos', modelo: 'Modelo' }
// El rol «modelo» ya no se gestiona desde aquí: las modelos se enlazan desde la sección Modelos («Dar acceso»)
// Acciones de cada fila: botones compactos; las menos usadas van en el menú «⋯»
const BTN_ACCION = 'text-xs font-medium px-3 py-1.5 rounded-lg transition-colors hover:brightness-125'
const ESTILO_ACCION = { background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }
const ITEM_MENU = 'w-full text-left text-sm px-3 py-2 rounded-md hover:brightness-125 flex items-center gap-2'
const TODOS_LOS_ROLES = ['manager', 'chatter', 'ig_manager', 'ig_assistant', 'reddit_manager', 'reddit_assistant', 'planner', 'masivos']
// Orden en que se muestran los grupos: cada persona sale una sola vez, en el grupo de su rol más alto
const ORDEN_GRUPOS = ['admin', 'manager', 'ig_manager', 'reddit_manager', 'chatter', 'ig_assistant', 'planner', 'masivos', 'reddit_assistant']
const GRUPO_PLURAL = { admin: 'Administración', manager: 'Managers de Chatting', ig_manager: 'Managers de Instagram', chatter: 'Chatters', ig_assistant: 'Asistentes de Instagram', reddit_manager: 'Managers de Reddit', reddit_assistant: 'Asistentes de Reddit', planner: 'Planners', masivos: 'Equipo de Masivos', modelo: 'Modelos' }

// Qué roles puede ASIGNAR cada tipo de manager (marcando varias casillas)
function rolesAsignables(roles) {
  if (roles.includes('admin')) return TODOS_LOS_ROLES
  const s = new Set()
  if (roles.includes('manager')) s.add('chatter')
  if (roles.includes('ig_manager')) s.add('ig_assistant')
  if (roles.includes('reddit_manager')) s.add('reddit_assistant')
  return Array.from(s)
}
// Qué filas de la tabla puede VER cada tipo de manager (si el usuario tiene AL MENOS uno de estos roles, se lista)
function rolesVisibles(roles) {
  if (roles.includes('admin')) return TODOS_LOS_ROLES
  const s = new Set()
  if (roles.includes('manager')) { s.add('manager'); s.add('chatter') }
  if (roles.includes('ig_manager')) { s.add('ig_manager'); s.add('ig_assistant') }
  if (roles.includes('reddit_manager')) { s.add('reddit_manager'); s.add('reddit_assistant') }
  return Array.from(s)
}
// Sobre qué filas puede activar/desactivar y borrar cada tipo de manager
function puedeGestionar(rolesGestor, rolesObjetivo) {
  if (rolesGestor.includes('admin')) return true
  if (rolesGestor.includes('manager') && rolesObjetivo.includes('chatter')) return true
  if (rolesGestor.includes('ig_manager') && rolesObjetivo.includes('ig_assistant')) return true
  if (rolesGestor.includes('reddit_manager') && rolesObjetivo.includes('reddit_assistant')) return true
  return false
}

const TURNOS = [
  { id: 'noche', n: 'Mañana' },
  { id: 'mañana', n: 'Tarde' },
  { id: 'tarde', n: 'Noche' },
]
function TurnoSelector({ value, onChange }) {
  const sel = (value || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => (x === 'madrugada' ? 'noche' : x))
  const toggle = (id) => onChange((sel.includes(id) ? sel.filter((x) => x !== id) : sel.concat([id])).join(','))
  return (
    <div className="flex flex-wrap gap-1.5">
      {TURNOS.map((t) => {
        const on = sel.includes(t.id)
        return (
          <button key={t.id} type="button" onClick={() => toggle(t.id)} className="px-3 py-1 rounded-full text-xs"
            style={{ background: on ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, color: on ? 'var(--accent)' : 'var(--text)' }}>
            {t.n}
          </button>
        )
      })}
    </div>
  )
}

export default function Team() {
  const { profile, roles, hasRole, puedeTab } = useAuth()
  const esAdmin = hasRole('admin')
  const [vistaSel, setVista] = useState('miembros')
  const verExtra = puedeTab('/equipo', 'extrabajadores')   // Equipo → Permisos
  const vista = vistaSel === 'extrabajadores' && !verExtra ? 'miembros' : vistaSel
  const asignables = rolesAsignables(roles)
  const visibles = rolesVisibles(roles)
  const [rows, setRows] = useState([])
  const [exRows, setExRows] = useState([])
  const [rolesPorUsuario, setRolesPorUsuario] = useState({}) // { userId: ['chatter', 'manager'] }
  const [loading, setLoading] = useState(true)
  const [nuevo, setNuevo] = useState(null)
  const [aviso, setAviso] = useState(null) // «Cuenta creada ✓…» tras dar de alta (sin ventana intermedia)
  const [editar, setEditar] = useState(null)
  const [resetU, setResetU] = useState(null)
  const [permU, setPermU] = useState(null)   // persona cuyos permisos individuales se están editando (solo admin)
  const [menuU, setMenuU] = useState(null)       // menú «⋯» abierto: { id, top, left } (posición fija para que no lo recorte la tabla)
  function abrirMenu(e, id) {
    if (menuU?.id === id) { setMenuU(null); return }
    const r = e.currentTarget.getBoundingClientRect()
    const alto = 190, ancho = 210
    const top = r.bottom + 6 + alto > window.innerHeight ? Math.max(8, r.top - 6 - alto) : r.bottom + 6
    setMenuU({ id, top, left: Math.max(8, Math.min(r.right - ancho, window.innerWidth - ancho - 8)) })
  }
  useEffect(() => {
    if (!menuU) return undefined
    const cerrar = () => setMenuU(null)
    const tecla = (e) => { if (e.key === 'Escape') setMenuU(null) }
    const clic = (e) => { if (!e.target.closest?.('[data-menu-acciones],[data-mas-acciones]')) setMenuU(null) }
    document.addEventListener('mousedown', clic); document.addEventListener('keydown', tecla)
    window.addEventListener('scroll', cerrar, true); window.addEventListener('resize', cerrar)
    return () => { document.removeEventListener('mousedown', clic); document.removeEventListener('keydown', tecla); window.removeEventListener('scroll', cerrar, true); window.removeEventListener('resize', cerrar) }
  }, [menuU])
  const [conPermisos, setConPermisos] = useState(new Set())   // quién tiene permisos individuales
  const [ficha, setFicha] = useState(null)
  const panelRef = useRef(null)
  // Al abrir «Nuevo usuario», «Editar» o «Contraseña», el formulario sale ARRIBA y se sube la pantalla hasta él
  useEffect(() => { if (nuevo || editar || resetU || permU) panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [!!nuevo, editar?.id, resetU?.id, permU?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function cargarConPermisos() {
    if (!esAdmin) return
    try { const { data, error } = await supabase.from('user_permissions').select('user_id').limit(5000); if (!error) setConPermisos(new Set((data || []).map((r) => r.user_id))) } catch { /* sin la tabla todavía */ }
  }
  async function load() {
    setLoading(true)
    cargarConPermisos()
    const { data: ur } = await supabase.from('user_roles').select('user_id, role').in('role', visibles)
    const ids = Array.from(new Set((ur || []).map((r) => r.user_id)))
    const byUser = {}
    ;(ur || []).forEach((r) => { (byUser[r.user_id] = byUser[r.user_id] || []).push(r.role) })
    setRolesPorUsuario(byUser)
    if (!ids.length) { setRows([]); setExRows([]); setLoading(false); return }
    const { data } = await supabase.from('profiles').select('*').in('id', ids).order('full_name')
    setRows((data || []).filter((u) => !u.extrabajador))
    setExRows((data || []).filter((u) => u.extrabajador).sort((a, b) => String(b.baja_en || '').localeCompare(String(a.baja_en || ''))))
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  // Agrupa por el rol más alto de cada persona; dentro de cada grupo, activos primero y por nombre
  const grupos = useMemo(() => {
    const por = {}
    rows.forEach((u) => {
      const rs = rolesPorUsuario[u.id] || [u.role]
      const rol = ORDEN_GRUPOS.find((r) => rs.includes(r)) || rs[0] || 'otro'
      ;(por[rol] = por[rol] || []).push(u)
    })
    const orden = [...ORDEN_GRUPOS, ...Object.keys(por).filter((r) => !ORDEN_GRUPOS.includes(r))]
    return orden.filter((r) => por[r]?.length).map((rol) => ({
      rol,
      personas: por[rol].sort((a, b) => (b.active === a.active ? 0 : a.active ? -1 : 1) || (a.full_name || '').localeCompare(b.full_name || '', 'es')),
    }))
  }, [rows, rolesPorUsuario])

  async function toggleActivo(u) {
    if (u.id === profile.id) { alert('No puedes desactivar tu propia cuenta.'); return }
    await supabase.from('profiles').update({ active: !u.active }).eq('id', u.id)
    load()
  }

  async function borrar(u) {
    if (u.id === profile.id) { alert('No puedes borrarte a ti mismo.'); return }
    if (!confirm(`¿Dar de baja a ${u.full_name}?\n\nSe conservan todos sus reportes y lo que haya hecho en el CRM (aparecerá como «${u.full_name} (extrabajador)»), ya no podrá entrar y pasará a la pestaña Extrabajadores, desde donde podrás reactivarlo.`)) return
    const { data, error } = await supabase.functions.invoke('team-admin', { body: { action: 'delete', user_id: u.id } })
    if (error) { alert('No se pudo dar de baja: ' + (await readFunctionError(error))); return }
    if (data?.error) { alert('No se pudo dar de baja: ' + data.error); return }
    load()
  }

  async function reactivar(u) {
    if (!confirm(`¿Reactivar a ${u.full_name.replace(/\s*\(extrabajador\)\s*$/i, '')}? Volverá a poder entrar con sus roles anteriores.`)) return
    const { data, error } = await supabase.functions.invoke('team-admin', { body: { action: 'reactivate', user_id: u.id } })
    if (error) { alert('No se pudo reactivar: ' + (await readFunctionError(error))); return }
    if (data?.error) { alert('No se pudo reactivar: ' + data.error); return }
    load()
  }

  async function enviarEmailReset(u) {
    const { data, error } = await supabase.functions.invoke('team-admin', {
      body: { action: 'send_reset_email', user_id: u.id, redirect_to: `${window.location.origin}/restablecer-contrasena` },
    })
    if (error) { alert('No se pudo enviar: ' + (await readFunctionError(error))); return }
    if (data?.error) { alert('No se pudo enviar: ' + data.error); return }
    alert(`Email de restablecimiento enviado a ${data.email}.`)
  }

  return (
    <div>
      <PageHeader
        title="Equipo"
        subtitle="Gestiona a tu equipo. Cada persona puede tener uno o varios roles a la vez."
        action={asignables.length > 0 && (
          <Button onClick={() => setNuevo({ email: '', full_name: '', roles: [], password: '', model_id: '', shift: '' })}>+ Nuevo usuario</Button>
        )}
      />

      {(esAdmin || asignables.length > 0) && (
        <div className="flex gap-2 mb-4">
          {[['miembros', 'Miembros'], ...(verExtra ? [['extrabajadores', `Extrabajadores (${exRows.length})`]] : []), ...(esAdmin ? [['permisos', 'Permisos por rol']] : [])].map(([id, label]) => (
            <button
              key={id}
              onClick={() => setVista(id)}
              className="px-3 py-1.5 rounded-full text-sm"
              style={{ background: vista === id ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${vista === id ? 'var(--accent)' : 'var(--border)'}`, color: vista === id ? 'var(--accent)' : 'var(--text)' }}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {aviso && (
        <div data-aviso-alta className="mb-4 rounded-lg px-4 py-2.5 text-sm flex items-start justify-between gap-3" style={{ background: 'color-mix(in srgb, var(--success) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 35%, transparent)', color: 'var(--success)' }}>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-2"><span>{aviso.texto}</span>{aviso.password && <BotonCopiar texto={aviso.password} />}</span>
          <button type="button" onClick={() => setAviso(null)} aria-label="Cerrar aviso" className="text-xs underline whitespace-nowrap">Cerrar</button>
        </div>
      )}
      <div ref={panelRef}>
      {nuevo && (
        <NuevoUsuarioModal
          form={nuevo} setForm={setNuevo} asignables={asignables}
          onClose={() => setNuevo(null)} onSaved={(m, pass) => { setNuevo(null); if (typeof m === 'string' && m) setAviso({ texto: m, password: pass || null }); load() }}
        />
      )}
      {editar && (
        <EditarRolesModal
          usuario={editar} asignables={asignables}
          onClose={() => setEditar(null)} onSaved={() => { setEditar(null); load() }}
        />
      )}
      {resetU && <ResetModal u={resetU} onClose={() => setResetU(null)} />}
      {permU && esAdmin && <PermisosPersona u={permU} rolesU={rolesPorUsuario[permU.id] || [permU.role]} onClose={() => setPermU(null)} onCambio={cargarConPermisos} />}
      </div>

      {vista === 'extrabajadores' ? (
        <Panel>
          {exRows.length === 0 ? (
            <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>No hay extrabajadores. Cuando des de baja a alguien, aparecerá aquí con todo su historial intacto.</p>
          ) : (
            <ScrollSuperior>
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    {['Nombre', 'Roles', 'Baja el', ''].map((c) => <th key={c} className="text-left px-4 py-3 font-medium" style={{ color: 'var(--text-muted)' }}>{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {exRows.map((u) => {
                    const rs = rolesPorUsuario[u.id] || [u.role]
                    return (
                      <tr key={u.id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td className="px-4 py-3"><strong><Nombre id={u.id} n={u.full_name} /></strong></td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {rs.map((r) => <span key={r} className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>{ROLE_LABEL[r] || r}</span>)}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">{u.baja_en ? new Date(u.baja_en).toLocaleDateString('es-ES') : '—'}</td>
                        <td className="px-4 py-3 text-right">
                          {puedeGestionar(roles, rs) && <Button variant="ghost" onClick={() => reactivar(u)}>Reactivar</Button>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </ScrollSuperior>
          )}
        </Panel>
      ) : esAdmin && vista === 'permisos' ? <PermissionsMatrix /> : (<>
      <Panel>
        {loading ? (
          <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p>
        ) : rows.length === 0 ? (
          <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>Sin miembros de equipo todavía.</p>
        ) : (
          <ScrollSuperior llena>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                {['Nombre', 'Roles', 'Estado', ''].map((c) => (
                  <th key={c} className="text-left px-4 py-3 font-medium" style={{ color: 'var(--text-muted)' }}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grupos.map((g) => (
                <Fragment key={g.rol}>
                  <tr style={{ background: 'var(--panel-alt)', borderBottom: '1px solid var(--border)' }}>
                    <td colSpan={4} className="px-4 py-2">
                      <span className="text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--accent)' }}>{GRUPO_PLURAL[g.rol] || g.rol}</span>
                      <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>{g.personas.length}</span>
                    </td>
                  </tr>
                  {g.personas.map((u) => {
                const rs = rolesPorUsuario[u.id] || [u.role]
                const puede = puedeGestionar(roles, rs)
                return (
                  <tr key={u.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td className="px-4 py-3"><span className="inline-flex items-center gap-2">
                      {u.foto_url ? <img src={u.foto_url} alt="" style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover' }} /> : <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--accent-soft)', color: 'var(--accent)', fontSize: 12, fontWeight: 600 }}>{(u.full_name || '?').trim().charAt(0).toUpperCase()}</span>}
                      <strong><Nombre id={u.id} n={u.full_name} /></strong>{conPermisos.has(u.id) && <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }} title="Tiene permisos propios distintos de los de su rol" data-con-permisos={u.id}>🔧 permisos propios</span>}</span></td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {rs.map((r) => (
                          <span key={r} className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                            {ROLE_LABEL[r] || r}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={(!u.password_set || ('primer_acceso' in u && !u.primer_acceso)) ? 'pendiente' : (u.active ? 'activa' : 'baja')} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        {esAdmin && <button onClick={() => setFicha(u)} className={BTN_ACCION} style={ESTILO_ACCION}>Ficha</button>}
                        {esAdmin && <button onClick={() => setPermU(u)} className={BTN_ACCION} style={ESTILO_ACCION} data-permisos-persona-btn={u.id}>Permisos</button>}
                        {puede && <button onClick={() => setEditar({ ...u, roles: rs })} className={BTN_ACCION} style={ESTILO_ACCION}>Editar</button>}
                        <button type="button" onClick={(e) => abrirMenu(e, u.id)} className={BTN_ACCION} style={{ ...ESTILO_ACCION, padding: '4px 9px', fontSize: 15, lineHeight: 1 }} aria-label={`Más acciones de ${u.full_name}`} aria-haspopup="menu" aria-expanded={menuU?.id === u.id} data-mas-acciones={u.id}>⋯</button>
                      </span>
                      {menuU?.id === u.id && (
                        <div role="menu" data-menu-acciones={u.id} onClick={(e) => e.stopPropagation()}
                          style={{ position: 'fixed', top: menuU.top, left: menuU.left, zIndex: 80, minWidth: 210, padding: 6, textAlign: 'left', borderRadius: 10, background: 'var(--panel)', border: '1px solid var(--border)', boxShadow: '0 12px 32px rgba(0,0,0,0.45)' }}>
                          <button role="menuitem" className={ITEM_MENU} style={{ color: 'var(--text)' }} onClick={() => { setMenuU(null); setResetU(u) }}>🔑 Contraseña manual</button>
                          <button role="menuitem" className={ITEM_MENU} style={{ color: 'var(--text)' }} onClick={() => { setMenuU(null); enviarEmailReset(u) }}>✉️ Enviar email de reset</button>
                          {puede && u.id !== profile.id && <div style={{ height: 1, background: 'var(--border)', margin: '4px 2px' }} />}
                          {puede && u.id !== profile.id && (
                            <button role="menuitem" className={ITEM_MENU} style={{ color: u.active ? 'var(--danger)' : 'var(--success)' }} onClick={() => { setMenuU(null); toggleActivo(u) }}>{u.active ? '🚫 Desactivar' : '✅ Activar'}</button>
                          )}
                          {puede && u.id !== profile.id && (
                            <button role="menuitem" className={ITEM_MENU} style={{ color: 'var(--danger)' }} onClick={() => { setMenuU(null); borrar(u) }}>🗑 Dar de baja</button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                )
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
          </ScrollSuperior>
        )}
      </Panel>

      </>)}
      {ficha && <FichaPersona u={ficha} rs={rolesPorUsuario[ficha.id] || [ficha.role]} onClose={() => setFicha(null)} />}
    </div>
  )
}

// Ficha de una persona del equipo (solo la ve el admin): foto, contacto e información útil que ella misma ha puesto
function FichaPersona({ u, rs, onClose }) {
  const [d, setD] = useState(null)
  const [cargando, setCargando] = useState(true)
  useEffect(() => { supabase.from('team_private').select('email, phone, notas').eq('user_id', u.id).maybeSingle().then(({ data }) => { setD(data || {}); setCargando(false) }) }, [u.id])
  const lbl = { color: 'var(--text-muted)' }
  return (
    <div className="fixed inset-0 flex items-start justify-center p-4 overflow-y-auto" style={{ zIndex: 900, background: 'rgba(0,0,0,0.6)' }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <Panel className="p-5 w-full max-w-lg my-8">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            {u.foto_url ? <img src={u.foto_url} alt="" style={{ width: 72, height: 72, borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--border)' }} /> : <span aria-hidden="true" style={{ width: 72, height: 72, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--accent-soft)', color: 'var(--accent)', fontSize: 28, fontWeight: 600 }}>{(u.full_name || '?').trim().charAt(0).toUpperCase()}</span>}
            <div>
              <p className="text-lg font-medium"><Nombre id={u.id} n={u.full_name} /></p>
              <p className="text-xs" style={lbl}>{rs.map((r) => ROLE_LABEL[r] || r).join(' · ')}</p>
            </div>
          </div>
          <button onClick={onClose} style={lbl}>✕</button>
        </div>
        {cargando ? <p className="text-sm" style={lbl}>Cargando…</p> : (
          <div className="space-y-3 text-sm">
            <div><p className="text-xs" style={lbl}>Email de contacto</p><p>{d?.email || <span style={lbl}>— sin rellenar</span>}</p></div>
            <div><p className="text-xs" style={lbl}>Teléfono</p><p>{d?.phone || <span style={lbl}>— sin rellenar</span>}</p></div>
            <div><p className="text-xs" style={lbl}>Información útil</p><p className="whitespace-pre-wrap">{d?.notas || <span style={lbl}>— sin rellenar</span>}</p></div>
          </div>
        )}
        <div className="mt-5"><Button variant="ghost" onClick={onClose}>Cerrar</Button></div>
      </Panel>
    </div>
  )
}

function RoleCheckboxes({ asignables, selected, onChange }) {
  function toggle(r) {
    onChange(selected.includes(r) ? selected.filter((x) => x !== r) : selected.concat([r]))
  }
  return (
    <div className="flex flex-wrap gap-2">
      {asignables.map((r) => {
        const on = selected.includes(r)
        return (
          <button
            key={r} type="button" onClick={() => toggle(r)}
            className="px-3 py-1.5 rounded-full text-sm"
            style={{ background: on ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border)'}`, color: on ? 'var(--accent)' : 'var(--text)' }}
          >
            {ROLE_LABEL[r] || r}
          </button>
        )
      })}
    </div>
  )
}

function NuevoUsuarioModal({ form: f, setForm: setF, asignables, onClose, onSaved }) {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [resultado, setResultado] = useState(null) // { modo, tempPassword, email }
  const [modelosSinCuenta, setModelosSinCuenta] = useState([])

  useEffect(() => {
    if (!asignables.includes('modelo')) return
    supabase.from('models').select('id, stage_name').is('user_id', null).order('stage_name')
      .then(({ data }) => setModelosSinCuenta(data || []))
  }, [asignables])

  async function guardar() {
    if (!f.email.trim() || !f.full_name.trim()) { setErr('Completa nombre y email.'); return }
    if (!f.roles.length) { setErr('Selecciona al menos un rol.'); return }
    if (f.roles.includes('modelo') && !f.model_id) { setErr('Selecciona a qué modelo se enlaza esta cuenta.'); return }
    setBusy(true); setErr('')
    const { data, error } = await supabase.functions.invoke('team-admin', {
      body: {
        action: 'create', email: f.email.trim(), full_name: f.full_name.trim(), roles: f.roles, shift: f.roles.includes('chatter') ? (f.shift || '') : undefined,
        password: f.password || undefined, model_id: f.roles.includes('modelo') ? f.model_id : undefined,
        redirect_to: `${window.location.origin}/restablecer-contrasena`,
      },
    })
    setBusy(false)
    if (error) { setErr(await readFunctionError(error)); return }
    if (data?.error) { setErr(data.error); return }
    // sin ventana intermedia: se cierra el formulario y el nuevo miembro sale directamente en la tabla; el aviso queda arriba
    onSaved(data.modo === 'invitacion'
      ? `Cuenta creada ✓ para ${f.full_name.trim()}. Le hemos enviado un email a ${f.email.trim()} para que cree su contraseña y entre.`
      : `Cuenta creada ✓ para ${f.full_name.trim()}. Su email es ${f.email.trim()} y su contraseña: ${data.tempPassword}`, data.tempPassword)
  }

  return (
    <Panel className="p-5 mb-4">
      <p className="text-sm font-medium mb-3">Nuevo usuario</p>
      {resultado ? (
        <div>
          {resultado.modo === 'invitacion' ? (
            <p className="text-sm mb-3" style={{ color: 'var(--success)' }}>
              Cuenta creada ✓. Le hemos enviado un email a <strong>{resultado.email}</strong> para que cree su propia contraseña y entre.
            </p>
          ) : (
            <p className="text-sm mb-3" style={{ color: 'var(--success)' }}>
              Cuenta creada ✓. Comunícale a <strong>{f.full_name}</strong> su email y esta contraseña: <strong>{resultado.tempPassword}</strong>
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            {resultado.modo !== 'invitacion' && resultado.tempPassword && <BotonCopiar texto={resultado.tempPassword} />}
            <Button onClick={onSaved}>Listo</Button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <Input placeholder="Nombre" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
            <Input placeholder="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </div>
          <label className="text-xs mb-2 block" style={{ color: 'var(--text-muted)' }}>Roles (puedes marcar varios)</label>
          <div className="mb-3">
            <RoleCheckboxes asignables={asignables} selected={f.roles} onChange={(r) => setF({ ...f, roles: r })} />
          </div>
          {f.roles.includes('chatter') && (
            <div className="mb-3">
              <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Turno del chatter (puedes marcar varios)</label>
              <TurnoSelector value={f.shift || ''} onChange={(v) => setF({ ...f, shift: v })} />
            </div>
          )}
          {f.roles.includes('modelo') && (
            <div className="mb-3">
              <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>A qué modelo se enlaza esta cuenta</label>
              <Select value={f.model_id || ''} onChange={(e) => setF({ ...f, model_id: e.target.value })}>
                <option value="">Selecciona…</option>
                {modelosElegibles(modelosSinCuenta, f.model_id).map((m) => <option key={m.id} value={m.id}>{etiquetaModelo(m.stage_name)}</option>)}
              </Select>
              {modelosSinCuenta.length === 0 && (
                <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>No hay modelos sin cuenta todavía (todas ya tienen una, o no has creado ninguna en "Modelos").</p>
              )}
            </div>
          )}
          <Input placeholder="Contraseña (opcional)" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="mb-3" />
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
            Si dejas la contraseña vacía, le llegará un email para que se cree su propia contraseña él mismo.
            Si escribes una aquí, se la asignas tú directamente.
          </p>
          {err && <p className="text-sm mb-3" style={{ color: 'var(--danger)' }}>{err}</p>}
          <div className="flex gap-2">
            <Button onClick={guardar} disabled={busy}>{busy ? 'Creando…' : 'Guardar'}</Button>
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          </div>
        </>
      )}
    </Panel>
  )
}

function EditarRolesModal({ usuario, asignables, onClose, onSaved }) {
  const panelRef = useRef(null)
  useEffect(() => { panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [])
  const [nombre, setNombre] = useState(usuario.full_name)
  const [rolesSel, setRolesSel] = useState(usuario.roles)
  const [turno, setTurno] = useState('')
  const [turnoTocado, setTurnoTocado] = useState(false)
  const [email, setEmail] = useState('')
  const [emailOriginal, setEmailOriginal] = useState(null) // null = aún cargando
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.from('chatters').select('shift').eq('id', usuario.id).maybeSingle().then(({ data }) => setTurno(data?.shift || ''))
  }, [usuario.id])
  useEffect(() => {
    supabase.functions.invoke('team-admin', { body: { action: 'get_email', user_id: usuario.id } }).then(({ data }) => {
      setEmail(data?.email || '')
      setEmailOriginal(data?.email || '')
    })
  }, [usuario.id])

  async function guardar() {
    if (!nombre.trim()) { setErr('El nombre no puede quedar vacío.'); return }
    if (!rolesSel.length) { setErr('Debe tener al menos un rol.'); return }
    const emailNuevo = email.trim()
    if (emailOriginal !== null && emailNuevo && !/^\S+@\S+\.\S+$/.test(emailNuevo)) { setErr('El email no es válido.'); return }
    setBusy(true); setErr('')
    const cambiaEmail = emailOriginal !== null && emailNuevo && emailNuevo.toLowerCase() !== emailOriginal.toLowerCase()
    const { data, error } = await supabase.functions.invoke('team-admin', {
      body: { action: 'update_roles', user_id: usuario.id, full_name: nombre.trim(), roles: rolesSel, email: cambiaEmail ? emailNuevo : undefined, shift: rolesSel.includes('chatter') && turnoTocado ? turno : undefined },
    })
    setBusy(false)
    if (error) { setErr(await readFunctionError(error)); return }
    if (data?.error) { setErr(data.error); return }
    onSaved()
  }

  return (
    <div ref={panelRef} style={{ scrollMarginTop: 12 }}><Panel className="p-5 mb-4">
      <p className="text-sm font-medium mb-3">Editar · {usuario.full_name}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-1">
        <Input placeholder="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        <Input placeholder={emailOriginal === null ? 'Cargando email…' : 'Email'} type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={emailOriginal === null} />
      </div>
      <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Si cambias el email, esa persona entrará con el nuevo desde ese momento.</p>
      <label className="text-xs mb-2 block" style={{ color: 'var(--text-muted)' }}>Roles (puedes marcar varios)</label>
      <div className="mb-3">
        <RoleCheckboxes asignables={asignables} selected={rolesSel} onChange={setRolesSel} />
      </div>
      {rolesSel.includes('chatter') && (
        <div className="mb-3">
          <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Turno del chatter (puedes marcar varios)</label>
          <TurnoSelector value={turno} onChange={(v) => { setTurno(v); setTurnoTocado(true) }} />
        </div>
      )}
      {err && <p className="text-sm mb-3" style={{ color: 'var(--danger)' }}>{err}</p>}
      <div className="flex gap-2">
        <Button onClick={guardar} disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</Button>
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
      </div>
    </Panel></div>
  )
}

// Botón «Copiar»: copia solo el texto indicado (sin espacios sobrantes) y avisa un momento con «Copiado ✓»
function BotonCopiar({ texto, etiqueta = 'Copiar contraseña' }) {
  const [hecho, setHecho] = useState(false)
  async function copiar() {
    const t = String(texto || '')
    try { await navigator.clipboard.writeText(t) } catch {
      const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'
      document.body.appendChild(a); a.select()
      try { document.execCommand('copy') } catch { /* sin portapapeles */ }
      document.body.removeChild(a)
    }
    setHecho(true); setTimeout(() => setHecho(false), 2000)
  }
  return <Button type="button" variant="ghost" onClick={copiar} data-copiar-password>{hecho ? 'Copiado ✓' : '📋 ' + etiqueta}</Button>
}

function ResetModal({ u, onClose }) {
  const [pass, setPass] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [ok, setOk] = useState(false)
  const [email, setEmail] = useState('')
  const [verif, setVerif] = useState(null) // null = comprobando · 'ok' · { fallo } · 'sin-email'

  async function guardar() {
    const nueva = pass.trim() // los espacios al principio o al final son casi siempre un descuido al copiar/pegar
    if (nueva.length < 6) { setErr('La contraseña debe tener al menos 6 caracteres.'); return }
    setBusy(true); setErr('')
    const { data, error } = await supabase.functions.invoke('team-admin', {
      body: { action: 'reset', user_id: u.id, password: nueva },
    })
    if (error) { setBusy(false); setErr(await readFunctionError(error)); return }
    if (data?.error) { setBusy(false); setErr(data.error); return }
    setPass(nueva); setOk(true); setVerif(null)
    // Comprobación real: entra con esa contraseña. Así se ve si quedó guardada o no, sin depender de que el trabajador lo pruebe.
    try {
      const r = await supabase.functions.invoke('team-admin', { body: { action: 'get_email', user_id: u.id } })
      const mail = (r.data?.email || '').trim()
      setEmail(mail)
      if (!mail) setVerif('sin-email')
      else { const c = await comprobarLogin(mail, nueva); setVerif(c.ok ? 'ok' : { fallo: c.mensaje }) }
    } catch { setVerif('sin-email') }
    setBusy(false)
  }

  return (
    <Panel className="p-5 mb-4">
      <p className="text-sm font-medium mb-3">Resetear contraseña · {u.full_name}</p>
      {ok ? (
        <div>
          <p className="text-sm mb-3" style={{ color: 'var(--success)' }}>
            Contraseña actualizada ✓. Comunícasela a <strong>{u.full_name}</strong>: <strong>{pass}</strong>
          </p>
          {verif === null && <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Comprobando que la contraseña funciona…</p>}
          {verif === 'ok' && <p className="text-xs mb-3" style={{ color: 'var(--success)' }} data-reset-verif="ok">Comprobado ✓: con el email <strong>{email}</strong> y esa contraseña se puede entrar.</p>}
          {verif === 'sin-email' && <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }} data-reset-verif="sin-email">No he podido comprobar el acceso (no se pudo leer su email). Pídele que pruebe a entrar.</p>}
          {verif && typeof verif === 'object' && (
            <p className="text-xs mb-3" style={{ color: 'var(--danger)' }} data-reset-verif="fallo">
              ⚠ La función dijo que se guardó, pero entrar con <strong>{email}</strong> y esa contraseña NO funciona ({verif.fallo || 'credenciales no válidas'}). No se la des todavía: es un fallo del servidor, no de la persona.
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            <BotonCopiar texto={pass} />
            <Button onClick={onClose}>Listo</Button>
          </div>
        </div>
      ) : (
        <>
          <Input placeholder="Nueva contraseña (mínimo 6 caracteres)" value={pass} onChange={(e) => setPass(e.target.value)} className="mb-3" />
          {err && <p className="text-sm mb-3" style={{ color: 'var(--danger)' }}>{err}</p>}
          <div className="flex gap-2">
            <Button onClick={guardar} disabled={busy}>{busy ? 'Reseteando…' : 'Resetear'}</Button>
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          </div>
        </>
      )}
    </Panel>
  )
}
