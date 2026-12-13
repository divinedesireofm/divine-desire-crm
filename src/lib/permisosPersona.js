import { permisoTab, rolesDefectoTab, pestanaNormal } from './navigation'

// Reglas de permisos con la capa INDIVIDUAL. ctx = { roles: ['chatter'], perms: {'rol|ruta': bool}, userPerms: {ruta: bool} }
// Orden: el admin lo ve todo → lo que se le haya puesto a esa persona → lo que diga cada uno de sus roles → el valor por defecto.
export function puedeVerPersona(ctx, ruta, rolesPorDefecto) {
  const { roles = [], perms = {}, userPerms = {} } = ctx
  if (roles.includes('admin') || ruta === '/') return true
  if (ruta in userPerms) return !!userPerms[ruta]
  return roles.some((r) => {
    const k = r + '|' + ruta
    return k in perms ? perms[k] : rolesPorDefecto.includes(r)
  })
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
  return puedeVerPersona(ctx, hijo.to, hijo.roles)
}
