// Configuración de los subapartados de «Cuentas de Instagram» (Eliminadas, Stock mails, Cuentas propias y Stock Instagram).
// Cada columna: k = columna en Supabase · n = cabecera · tipo = texto | fecha | estado | secreto | largo | enlace | modelo
// w = ancho máximo (solo si queremos abreviar el texto largo con «ver más»).
export const ESTADOS_CUENTA = ['ACTIVA', 'ELIMINADA', 'SUSPENDIDA', 'BLOQUEADA', 'RESTRINGIDA', 'EN REPOSO']
// PERDIDA solo existe al dar de baja una cuenta (apartado Eliminadas); no se elige en General ni en el resto de apartados
// Stock mails: los correos solo pueden estar en estos 4 estados
export const ESTADOS_MAIL = ['ACTIVA', 'BLOQUEADA', 'ELIMINADA', 'PERDIDA']
export const ESTADOS_ELIMINADAS = ['ELIMINADA', 'SUSPENDIDA INDEFINIDAMENTE', 'PERDIDA']   // los 3 estados de baja
// Los mismos estados en General y en todos los apartados (ELIMINADA solo se pone con «Dar de baja»)
export const ESTADOS_GENERAL = ESTADOS_CUENTA.filter((e) => e !== 'ELIMINADA')
const ESTADO_DE_STATUS = { activa: 'ACTIVA', calentando: 'ACTIVA', suspendida: 'SUSPENDIDA', baneada: 'BLOQUEADA', en_revision: 'RESTRINGIDA', en_pausa: 'EN REPOSO' }
// Estado unificado de una cuenta del General (si aún no tiene el campo nuevo, se deduce del antiguo)
export const estadoDeCuenta = (a) => (a?.archivada && !a?.estado_cuenta ? 'ELIMINADA' : a?.estado_cuenta || ESTADO_DE_STATUS[a?.status] || '')
// Normaliza un texto de estado a la lista única
export function normalizaEstado(e) {
  const t = String(e || '').toUpperCase()
  if (t.startsWith('SUSP') && t.includes('INDEF')) return 'SUSPENDIDA INDEFINIDAMENTE'
  if (t.startsWith('ACTIV')) return 'ACTIVA'
  if (t.startsWith('SUSP')) return 'SUSPENDIDA'
  if (t.startsWith('BLOQ')) return 'BLOQUEADA'
  if (t.startsWith('RESTR')) return 'RESTRINGIDA'
  if (t.includes('REPOSO')) return 'EN REPOSO'
  if (t.startsWith('ELIM')) return 'ELIMINADA'
  if (t.startsWith('PERD')) return 'PERDIDA'
  return ''
}

export const SECCIONES = {
  eliminadas: {
    id: 'eliminadas', pestana: 'Eliminadas', tabla: 'ig_eliminadas',
    titulo: 'Cuentas eliminadas o suspendidas',
    subtitulo: 'Cuentas suspendidas de forma permanente o eliminadas voluntariamente, con la fecha y el motivo.',
    singular: 'cuenta eliminada', vacio: 'Todavía no hay cuentas eliminadas. Se añaden desde «General» con el botón «Dar de baja» de cada cuenta.',
    sinAnadir: true, rehabilitar: true,
    antiguedad: ['fecha_asignacion', 'fecha_eliminacion'], // campos de fecha para el orden automático (el primero que tenga valor)
    ordenSoloAntiguedad: true, // aquí todos los estados son de baja: el orden automático solo mira la antigüedad
    filtroModelo: 'modelo', filtroResp: 'asistente', // columnas por las que se puede filtrar con botones (Modelo / Responsable)
    estados: ESTADOS_ELIMINADAS, prohibidos: ['ACTIVA'], nuevo: { estado: 'ELIMINADA' }, // una cuenta eliminada nunca está «activa»
    cols: [
      { k: 'instagram_nuevo', n: 'Instagram nuevo', tipo: 'texto', principal: true, usuarioIG: true },
      { k: 'estado', n: 'Estado', tipo: 'estado' },
      { k: 'motivo', n: 'Motivo eliminación / suspensión', tipo: 'texto', ancho: 2 },
      { k: 'fecha_eliminacion', n: 'Fecha eliminación', tipo: 'fecha' },
      { k: 'modelo', n: 'Modelo', tipo: 'modelo' },
      { k: 'instagram_original', n: 'Instagram original', tipo: 'texto', usuarioIG: true },
      { k: 'contrasena', n: 'Contraseña de Instagram', tipo: 'secreto', ayuda: 'La de entrar a la cuenta de Instagram, no la del correo' },
      { k: 'correo', n: 'Correo', tipo: 'texto' },
      { k: 'contrasena_email', n: 'Contraseña del correo', tipo: 'secreto', ayuda: 'La del correo (Gmail, Outlook…), no la de Instagram' },
      { k: 'idioma', n: 'Idioma', tipo: 'texto' },
      { k: 'link_bio', n: 'Link bio', tipo: 'enlace' },
      { k: 'asistente', n: 'Asistente', tipo: 'texto' },
      { k: 'proxy', n: 'Proxy', tipo: 'texto' },
      { k: 'pais_proxy', n: 'País proxy', tipo: 'texto' },
      { k: 'dos_fa', n: '2FA', tipo: 'texto', w: 200, mono: true, qrDe: 'instagram_nuevo' },
      { k: 'fecha_asignacion', n: 'Fecha asignación/creación', tipo: 'fecha' },
      { k: 'observaciones', n: 'Observaciones', tipo: 'largo', w: 260 },
    ],
  },
  stock_mails: {
    id: 'stock_mails', pestana: 'Stock mails', tabla: 'ig_stock_mails',
    titulo: 'Stock de mails',
    subtitulo: 'Correos que compramos: fecha, proveedor, credenciales, estado y la cuenta de Instagram a la que se han dado.',
    singular: 'mail', vacio: 'Todavía no hay mails en el stock.',
    estados: ESTADOS_MAIL, nuevo: { estado: 'ACTIVA', bloque: 'Stock' },
    agrupar: ['fecha_compra', 'proveedor'],
    agruparPorFecha: true, // un grupo por fecha (aunque cambie el proveedor); el proveedor se muestra una vez por tramo seguido
    antiguedad: ['fecha_compra'],
    cols: [
      { k: 'fecha_compra', n: 'Fecha compra', tipo: 'fecha' },
      { k: 'proveedor', n: 'Proveedor', tipo: 'texto' },
      { k: 'correo', n: 'Correo', tipo: 'texto', principal: true },
      { k: 'contrasena', n: 'Contraseña del correo', tipo: 'secreto', ayuda: 'La del correo (Gmail, Outlook…), no la de Instagram' },
      { k: 'email_recuperacion', n: 'Email recuperación', tipo: 'texto' },
      { k: 'estado', n: 'Estado', tipo: 'estado' },
      { k: 'instagram', n: 'Instagram', tipo: 'texto', usuarioIG: true },
      { k: 'estado_ig', n: 'Estado cuenta IG', tipo: 'estadoIG', calculado: true },   // se calcula con el Instagram asignado (no se guarda)
      { k: 'bloque', n: 'Origen', tipo: 'texto' },
      { k: 'observaciones', n: 'Observaciones', tipo: 'largo', w: 260, notaBajaIG: true },   // además del texto, muestra motivo y fecha si el Instagram se dio de baja
    ],
  },
  propias: {
    id: 'propias', pestana: 'Cuentas propias', tabla: 'ig_cuentas_propias',
    titulo: 'Cuentas propias',
    subtitulo: 'Cuentas de Instagram que creamos nosotros, con sus credenciales, creador y estado. Todo lo que cambies aquí se refleja en el resto de apartados.',
    singular: 'cuenta propia', vacio: 'Todavía no hay cuentas propias.',
    sincroniza: true, // al asignar una modelo, la cuenta se añade (o se actualiza) en el cuadro General
    foto: true,       // foto de perfil de Instagram junto al usuario (se toma de las cuentas del General)
    antiguedad: ['fecha_creacion'],
    filtroModelo: 'modelo_id', filtroResp: 'responsable',
    estados: ESTADOS_CUENTA, nuevo: { estado: 'ACTIVA' },
    cols: [
      { k: 'usuario', n: 'Usuario', tipo: 'texto', principal: true, usuarioIG: true },
      { k: 'instagram_original', n: 'IG original (si fue comprada)', tipo: 'texto', usuarioIG: true, stockIG: true },
      { k: 'modelo_id', n: 'Modelo', tipo: 'modeloSel' },
      { k: 'contrasena', n: 'Contraseña de Instagram', tipo: 'secreto', ayuda: 'La de entrar a la cuenta de Instagram, no la del correo' },
      { k: 'email', n: 'Email', tipo: 'texto', correoStock: true },
      { k: 'contrasena_email', n: 'Contraseña del correo', tipo: 'secreto', ayuda: 'La del email de arriba (Gmail, Outlook…), no la de Instagram' },
      { k: 'fecha_creacion', n: 'Fecha de creación', tipo: 'fecha' },
      { k: 'creador', n: 'Creador', tipo: 'persona', sinSi: 'instagram_original', sinEtiqueta: 'Comprada' }, // si es una cuenta comprada (tiene IG original) no la creó nadie del equipo
      { k: 'responsable', n: 'Responsable', tipo: 'persona' },
      { k: 'dos_fa', n: '2FA', tipo: 'texto', w: 200, mono: true, qrDe: 'usuario' },
      { k: 'estado', n: 'Estado', tipo: 'estado' },
    ],
  },
  modelos: {
    id: 'modelos', pestana: 'Cuentas de modelos', tabla: 'ig_cuentas_modelos',
    titulo: 'Cuentas de modelos',
    subtitulo: 'Cuentas de Instagram que las modelos traen consigo y son suyas: las trabajamos nosotros. Todo lo que cambies aquí se refleja en el resto de apartados.',
    singular: 'cuenta de modelo', vacio: 'Todavía no hay cuentas de modelos.',
    sincroniza: true, // al asignar una modelo, la cuenta se añade (o se actualiza) en el cuadro General
    foto: true,       // foto de perfil de Instagram junto al usuario (se toma de las cuentas del General)
    antiguedad: ['fecha_creacion'],
    filtroModelo: 'modelo_id', filtroResp: 'responsable',
    estados: ESTADOS_CUENTA, nuevo: { estado: 'ACTIVA' },
    cols: [
      { k: 'usuario', n: 'Usuario', tipo: 'texto', principal: true, usuarioIG: true },
      { k: 'modelo_id', n: 'Modelo (dueña de la cuenta)', tipo: 'modeloSel' },
      { k: 'responsable', n: 'Responsable', tipo: 'persona' },
      { k: 'contrasena', n: 'Contraseña de Instagram', tipo: 'secreto', ayuda: 'La de entrar a la cuenta de Instagram, no la del correo' },
      { k: 'email', n: 'Email', tipo: 'texto' },
      { k: 'contrasena_email', n: 'Contraseña del correo', tipo: 'secreto', ayuda: 'La del email de arriba (Gmail, Outlook…), no la de Instagram' },
      { k: 'fecha_creacion', n: 'Fecha de incorporación', tipo: 'fecha' },
      { k: 'dos_fa', n: '2FA', tipo: 'texto', w: 200, mono: true, qrDe: 'usuario' },
      { k: 'estado', n: 'Estado', tipo: 'estado' },
      { k: 'observaciones', n: 'Observaciones', tipo: 'largo', w: 260 },
    ],
  },
  stock_ig: {
    id: 'stock_ig', pestana: 'Stock Instagram', tabla: 'ig_stock_instagram',
    titulo: 'Stock de Instagram',
    subtitulo: 'Cuentas de Instagram que compramos: fecha, proveedor, credenciales, estado y 2FA. Si le cambias el nombre a la cuenta (en cualquier apartado), el nombre nuevo se anota aquí en «Instagram nuevo».',
    singular: 'cuenta de stock', vacio: 'Todavía no hay cuentas en el stock.',
    estados: ESTADOS_CUENTA, nuevo: { estado: 'ACTIVA' },
    anadirOtra: ['fecha_compra', 'proveedor'], // «Guardar y añadir otra»: conserva la fecha y el proveedor de la compra
    agrupar: ['fecha_compra', 'proveedor'],
    agruparPorFecha: true, // un grupo por fecha (aunque cambie el proveedor); el proveedor se muestra una vez por tramo seguido
    antiguedad: ['fecha_compra'],
    cols: [
      { k: 'fecha_compra', n: 'Fecha compra', tipo: 'fecha' },
      { k: 'proveedor', n: 'Proveedor', tipo: 'texto' },
      { k: 'correo', n: 'Correo', tipo: 'texto' },
      { k: 'contrasena', n: 'Contraseña del correo', tipo: 'secreto', ayuda: 'La del correo (Gmail, Outlook…), no la de Instagram' },
      { k: 'instagram_original', n: 'Instagram original', tipo: 'texto', usuarioIG: true },
      { k: 'instagram_actual', n: 'Instagram nuevo', tipo: 'texto', principal: true, usuarioIG: true },
      { k: 'contrasena_ig', n: 'Contraseña de Instagram', tipo: 'secreto', ayuda: 'La de entrar a la cuenta de Instagram, no la del correo' },
      { k: 'estado', n: 'Estado', tipo: 'estado' },
      { k: 'dos_fa', n: '2FA', tipo: 'texto', w: 150, mono: true },
      { k: 'pagina_2fa', n: 'Página 2FA', tipo: 'texto' },
    ],
  },
}
export const ORDEN_SECCIONES = ['eliminadas', 'stock_mails', 'propias', 'modelos', 'stock_ig']
