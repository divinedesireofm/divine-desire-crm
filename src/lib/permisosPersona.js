import { permisoTab, rolesDefectoTab, pestanaNormal, permisoSeccionIG, permisoPassIG, permisoGestIG, PERMISO_IG_CONTRASENAS, PERMISO_IG_EDITAR, IG_SIN_CONTRASENAS } from './navigation'

// Reglas de permisos con la capa INDIVIDUAL. ctx = { roles: ['chatter'], perms: {'rol|ruta': bool}, userPerms: {ruta: bool} }
// Orden: el admin lo ve todo → lo que se le haya puesto a esa persona → lo que diga cada uno de sus roles → el valor por defecto.
// `alt` (opcional): clave antigua que vale mientras no se haya marcado nada en `ruta` (así no se pierde lo que ya estaba configurado).
export function puedeVerPersona(ctx, ruta, rolesPorDefecto, alt) {
  const { roles = [], perms = {}, userPerms = {} } = ctx
  if (roles.includes('admin') || ruta === '/') return true
  if (ruta in userPerms) return !!userPerms[ruta]
  if (alt && alt in userPerms) return !!userPerms[alt]
  return roles.some((r) => {
    const k = r + '|' + ruta
    if (k in perms) return perms[k]
    const ka = alt ? r + '|' + alt : null
    if (ka && ka in perms) return perms[ka]
    return rolesPorDefecto.includes(r)
  })
}

// ¿Se ha marcado (o desmarcado) algo explícito para esta clave? true/false si sí, undefined si no (para esta persona o alguno de sus roles).
export function definidoPersona(ctx, clave) {
  const { roles = [], perms = {}, userPerms = {} } = ctx
  if (clave in userPerms) return !!userPerms[clave]
  const vals = roles.filter((r) => (r + '|' + clave) in perms).map((r) => !!perms[r + '|' + clave])
  return vals.length ? vals.some(Boolean) : undefined
}

// Niveles de acceso a un subapartado de Cuentas de Instagram: ver (sin contraseñas) → ver con contraseñas → gestión total.
// Sin nada marcado valen los permisos de siempre. `gestMarcada`: true/false si el admin ha marcado la gestión de este subapartado.
export function nivelIGPersona(ctx, id) {
  const { roles = [] } = ctx
  if (roles.includes('admin')) return { ver: true, pass: true, gestion: true, gestMarcada: true }
  const ver = IG_SIN_CONTRASENAS.includes(id) ? puedeTabPersona(ctx, '/instagram', id) : puedeVerPersona(ctx, permisoSeccionIG(id), ['admin', 'ig_manager'])
  const gestMarcada = definidoPersona(ctx, permisoGestIG(id))
  const gestionAntigua = id === 'general' ? puedeVerPersona(ctx, PERMISO_IG_EDITAR, ['admin', 'ig_manager', 'ig_assistant']) : roles.includes('ig_manager')
  const gestion = ver && (gestMarcada ?? gestionAntigua)
  const passMarcada = definidoPersona(ctx, permisoPassIG(id))
  const pass = ver && (gestMarcada === true || (passMarcada ?? puedeVerPersona(ctx, PERMISO_IG_CONTRASENAS, ['admin', 'ig_manager'])))
  return { ver, pass, gestion, gestMarcada }
}

// Pestañas: si a la persona se le ha dado el apartado entero, se abren con él sus pestañas «normales»
// (salvo que a esa pestaña concreta se le haya puesto otra cosa).
export function puedeTabPersona(ctx, ruta, id) {
  const { roles = [], userPerms = {} } = ctx
  const clave = permisoTab(ruta, id)
  if (!roles.includes('admin') && !(clave in userPerms) && userPerms[ruta] === true && pestanaNormal(ruta, id)) return true
  return puedeVerPersona(ctx, clave, rolesDefectoTab(ruta, id))
}

// Para la pantalla de permisos: ¿puede este hijo (pestaña, dato o acción) del apartado `padre`?
export function puedeHijoPersona(ctx, padre, hijo) {
  const pref = `permiso:tab:${padre}:`
  if (hijo.to.startsWith(pref)) return puedeTabPersona(ctx, padre, hijo.to.slice(pref.length))
  return puedeVerPersona(ctx, hijo.to, hijo.roles, hijo.alt)
}
