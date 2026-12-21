import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import { reproducirAviso, instalarDesbloqueo } from '../lib/sonido'
import { avisosDeFechas, iso } from '../lib/fechasEventos'
import { horaDoble } from '../lib/masivos'
import { cargarFaltasAsistencia, textoFalta } from '../lib/asistenciaFaltante'
import { fechaHoraDoble } from '../lib/horasTurno'
import { etiquetaModelo } from '../lib/modelPhotos'

const DIAS_ALERTA_CONTENIDO = 14
const Ctx = createContext(null)

// Reúne en una sola lista:
//  - los avisos guardados en la base de datos (reportes, sanciones, nuevos compañeros, entradas/salidas)
//  - los avisos calculados al vuelo para quien gestiona (contenido atrasado, contraseña sin crear)
//  - los avisos de fechas importantes para TODO el mundo, también modelos (1 semana, 2 días, 1 día y el mismo día)
// Cada aviso tiene una clave; al marcarlo como leído se guarda esa clave y desaparece para esa persona.
export function NotificationsProvider({ children }) {
  const { profile, roles, hasAnyRole } = useAuth()
  const activo = !!profile && hasAnyRole(['admin', 'manager', 'chatter', 'ig_manager', 'ig_assistant', 'reddit_manager', 'reddit_assistant', 'modelo'])
  const gestiona = hasAnyRole(['admin', 'manager', 'ig_manager'])
  const esModelo = hasAnyRole(['modelo'])
  const cobraComoChatter = hasAnyRole(['chatter']) && !hasAnyRole(['admin', 'manager']) // quien solo cobra: ve únicamente sus pagos
  const [items, setItems] = useState([])
  const [leidas, setLeidas] = useState(() => new Set())
  const [cargado, setCargado] = useState(false)
  const leidasRef = useRef(leidas)
  const vistosRef = useRef(null) // claves ya conocidas; null hasta la primera carga
  leidasRef.current = leidas
  const fechasRef = useRef({ t: 0, rows: [], paises: ['es', 've'], custom: [] }) // datos de fechas, se refrescan cada 10 min

  async function datosFechas() {
    const f = fechasRef.current
    if (Date.now() - f.t < 600000) return f
    f.t = Date.now() // aunque falle, no se reintenta en cada refresco
    const [r1, r2, r3] = await Promise.all([
      supabase.rpc('fechas_visibles'),
      supabase.from('paises_fechas').select('id, nombre, color'),
      supabase.from('fechas_config').select('valor').eq('clave', 'paises').maybeSingle(),
    ])
    f.rows = r1.data || []
    f.custom = r2.data || []
    f.paises = Array.isArray(r3.data?.valor) ? r3.data.valor : ['es', 've']
    return f
  }

  // Personas que aún no han creado su contraseña. El admin las ve todas; cada manager, solo las de SU departamento
  // (Manager de Chatting: chatters · Manager de Instagram: asistentes de IG).
  function pendientesDeContrasena() {
    const hace1d = new Date(Date.now() - 86400000).toISOString()
    const base = () => supabase.from('profiles').select('id, full_name').eq('password_set', false).eq('active', true).lt('created_at', hace1d)
    if (roles.includes('admin')) return base()
    const dept = []
    if (roles.includes('manager')) dept.push('manager', 'chatter')
    if (roles.includes('ig_manager')) dept.push('ig_manager', 'ig_assistant')
    if (!dept.length) return Promise.resolve({ data: [] })
    return supabase.from('user_roles').select('user_id').in('role', dept).then(({ data }) => {
      const ids = Array.from(new Set((data || []).map((r) => r.user_id)))
      return ids.length ? base().in('id', ids) : { data: [] }
    })
  }

  const cargar = useCallback(async () => {
    if (!profile) return
    const hace14d = new Date(Date.now() - 14 * 86400000).toISOString()
    const hace14dias = new Date(Date.now() - DIAS_ALERTA_CONTENIDO * 86400000).toISOString().slice(0, 10)

    const consultas = [
      supabase.from('notifications').select('id, tipo, prioridad, texto, ruta, created_at').gte('created_at', hace14d).order('created_at', { ascending: false }).limit(150),
      supabase.from('notification_reads').select('clave').eq('user_id', profile.id).limit(2000),
    ]
    if (gestiona) {
      consultas.push(
        supabase.from('content_assignments').select('id, titulo, models(stage_name)').lte('enviado_en', hace14dias).is('hecho_en', null).not('enviado_en', 'is', null),
        pendientesDeContrasena(), // solo si lleva más de 1 día sin crearla
      )
    }
    const [{ data: notifs }, { data: reads }, r3, r4] = await Promise.all(consultas)

    const lista = (notifs || []).map((n) => ({ key: 'n:' + n.id, tipo: n.tipo, prioridad: n.prioridad, texto: n.texto, ruta: n.ruta, fecha: n.created_at }))
    ;((r3 && r3.data) || []).forEach((c) => lista.push({ key: 'cont:' + c.id, tipo: 'contenido', prioridad: 'alta', texto: `${etiquetaModelo(c.models?.stage_name)}: "${c.titulo}" lleva más de 14 días sin entregarse`, ruta: '/contenido', fecha: null }))
    ;((r4 && r4.data) || []).forEach((p) => lista.push({ key: 'pwd:' + p.id, tipo: 'pendiente', prioridad: 'alta', texto: `${p.full_name} todavía no ha creado su contraseña`, ruta: '/equipo', fecha: null }))

    // Planificaciones de reels enviadas a la modelo en los últimos 7 días
    if (esModelo) {
      try {
        const { data: planes } = await supabase.rpc('mis_planificaciones')
        const desde = Date.now() - 7 * 86400000
        ;(planes || []).filter((x) => x.enviado_at && new Date(x.enviado_at).getTime() > desde).forEach((x) => lista.push({
          key: 'plan:' + x.id + ':' + x.enviado_at, tipo: 'planificacion', prioridad: 'alta',
          texto: `Tienes una planificación de reels nueva para @${String(x.usuario || '').replace(/^@/, '')}`, ruta: '/mis-planificaciones', fecha: x.enviado_at,
        }))
      } catch { /* sin planificaciones */ }
    }

    // Pagos que le han enviado (marcados como Pagado). Al pulsar el aviso se abre ese pago en "Mis pagos".
    if (cobraComoChatter) {
      try {
        const { data: pagos } = await supabase.from('chatter_payouts').select('*').eq('estado', 'Pagado').order('fecha', { ascending: false }).limit(20)
        const limite = Date.now() - 21 * 86400000
        ;(pagos || []).forEach((x) => {
          const marcas = [x.pagado_at, x.updated_at, x.created_at, x.fecha].map((v) => (v ? new Date(v).getTime() : 0))
          const t = Math.max(...marcas)
          if (!t || t < limite) return
          const total = Math.round((Number(x.fact_neta || 0) * Number(x.pct || 0) + Number(x.bonos || 0) + Number(x.adelanto || 0) + Number(x.penalizacion || 0) + Number(x.deuda || 0)) * 100) / 100
          const [y, m, d] = String(x.fecha || '').slice(0, 10).split('-')
          const importe = (total < 0 ? '−' : '') + '$' + Math.abs(total).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          lista.push({ key: 'pago:' + x.id, tipo: 'pago', prioridad: 'alta', texto: `💸 Te han enviado tu pago${d ? ' del ' + d + '/' + m + '/' + y.slice(2) : ''}: ${importe}. Pulsa para ver el detalle`, ruta: '/pagos?pago=' + x.id, fecha: new Date(t).toISOString() })
        })
      } catch { /* sin pagos */ }
    }

    // Reels que una modelo ha marcado como «No realizado» (con su motivo) en los últimos 14 días: al pulsarlo se abre esa planificación
    if (gestiona) {
      try {
        const { data: nr } = await supabase.from('plan_reels_no_realizados').select('plan_id, dia, reel, motivo, marcado_at').gte('marcado_at', hace14d).order('marcado_at', { ascending: false }).limit(50)
        if ((nr || []).length) {
          const { data: pl } = await supabase.from('ig_plans').select('id, account_id').in('id', Array.from(new Set(nr.map((x) => x.plan_id))))
          const cuentasIds = Array.from(new Set((pl || []).map((x) => x.account_id).filter(Boolean)))
          const { data: ac } = cuentasIds.length ? await supabase.from('instagram_accounts').select('id, username, models!model_id(stage_name)').in('id', cuentasIds) : { data: [] }
          const cuentaDePlan = Object.fromEntries((pl || []).map((x) => [x.id, (ac || []).find((c) => c.id === x.account_id)]))
          nr.forEach((x) => {
            const c = cuentaDePlan[x.plan_id]
            const quien = etiquetaModelo(c?.models?.stage_name) || (c?.username ? '@' + String(c.username).replace(/^@/, '') : 'Una modelo')
            const motivo = String(x.motivo || '').trim()
            lista.push({
              key: `noreal:${x.plan_id}:${x.dia}:${x.reel}:${x.marcado_at}`, tipo: 'planificacion', prioridad: 'alta',
              texto: `🚫 ${quien} no ha podido hacer el reel ${Number(x.reel) + 1} del día ${Number(x.dia) + 1}${c?.username ? ' (@' + String(c.username).replace(/^@/, '') + ')' : ''}: «${motivo.length > 140 ? motivo.slice(0, 140) + '…' : motivo}»`,
              ruta: '/planificaciones?ver=' + x.plan_id, fecha: x.marcado_at,
            })
          })
        }
      } catch { /* sin reels no realizados */ }
    }

    // Masivos asignados a esta persona: aviso al asignarlo y otro cuando llega la hora (10 min antes)
    try {
      const { data: ms } = await supabase.from('massive_calendar').select('id, formato, modelo_id, enviar_en, created_at')
        .eq('chatter_id', profile.id).is('enviado_at', null).not('enviar_en', 'is', null)
      if ((ms || []).length) {
        const ids = Array.from(new Set(ms.map((x) => x.modelo_id).filter(Boolean)))
        const { data: mods } = ids.length ? await supabase.from('models').select('id, stage_name').in('id', ids) : { data: [] }
        const nom = Object.fromEntries((mods || []).map((x) => [x.id, etiquetaModelo(x.stage_name)]))
        ms.forEach((x) => {
          const que = `${x.formato || 'masivo'} para ${nom[x.modelo_id] || 'una modelo'} (${horaDoble(x.enviar_en)})`
          const t = new Date(x.enviar_en).getTime()
          if (Date.now() >= t - 10 * 60000) lista.push({ key: 'masivo-hora:' + x.id, tipo: 'masivo', prioridad: 'alta', texto: `Es hora de enviar el masivo: ${que}`, ruta: '/masivos', fecha: new Date(t - 10 * 60000).toISOString() })
          if (Date.now() - new Date(x.created_at).getTime() < 7 * 86400000) lista.push({ key: 'masivo-nuevo:' + x.id, tipo: 'masivo', prioridad: 'alta', texto: `Te han asignado un masivo: ${que}`, ruta: '/masivos', fecha: x.created_at })
        })
      }
    } catch { /* sin masivos */ }

    // Avisos de fichajes que faltan según el horario (solo admin y manager; los quitados por el admin no salen)
    if (hasAnyRole(['admin', 'manager'])) {
      try {
        const { faltas } = await cargarFaltasAsistencia()
        faltas.forEach((x) => lista.push({ key: 'asist:' + x.clave, tipo: 'pendiente', prioridad: 'alta', texto: `${x.nombre}: ${textoFalta(x, fechaHoraDoble)}`, ruta: '/', fecha: new Date(x.inicio).toISOString() }))
      } catch { /* sin avisos de fichajes */ }
    }

    try {
      const f = await datosFechas()
      avisosDeFechas({ rows: f.rows, paises: f.paises, custom: f.custom, hoy: iso(new Date()) }).forEach((a) => lista.push(a))
    } catch { /* si fallan las fechas, el resto de avisos sigue funcionando */ }

    setItems(lista)
    setLeidas(new Set((reads || []).map((r) => r.clave)))
    setCargado(true)
  }, [profile, roles, gestiona, esModelo, cobraComoChatter]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!activo) return
    cargar()
    const poll = setInterval(cargar, 30000)
    const alVolver = () => { if (document.visibilityState === 'visible') cargar() }
    document.addEventListener('visibilitychange', alVolver)
    return () => { clearInterval(poll); document.removeEventListener('visibilitychange', alVolver) }
  }, [activo, cargar])

  // Tiempo real: cuando la base de datos guarda un aviso nuevo que esta persona puede ver, llega al instante.
  // (La base de datos solo envía los avisos que le corresponden por rol.) Si el canal falla,
  // el refresco cada 30 s y al volver a la pestaña sigue funcionando como respaldo.
  useEffect(() => {
    if (!activo || !profile) return
    let temporizador = null
    const canal = supabase
      .channel('avisos-' + profile.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, () => {
        clearTimeout(temporizador)
        temporizador = setTimeout(cargar, 300)
      })
    // Si la base de datos tiene el tiempo real activado para los pagos, el aviso llega al instante; si no, en menos de 30 s
    if (cobraComoChatter) {
      canal.on('postgres_changes', { event: '*', schema: 'public', table: 'chatter_payouts' }, () => {
        clearTimeout(temporizador)
        temporizador = setTimeout(cargar, 500)
      })
    }
    canal.subscribe()
    return () => { clearTimeout(temporizador); supabase.removeChannel(canal) }
  }, [activo, profile, cargar, cobraComoChatter])

  const marcarLeidas = useCallback(async (claves) => {
    if (!claves.length || !profile) return
    setLeidas((s) => { const n = new Set(s); claves.forEach((c) => n.add(c)); return n })
    const { error } = await supabase.from('notification_reads').upsert(claves.map((clave) => ({ user_id: profile.id, clave })), { onConflict: 'user_id,clave' })
    if (error) cargar() // si falla, vuelve al estado real
  }, [profile, cargar])

  const noLeidas = useMemo(() => items.filter((i) => !leidas.has(i.key)), [items, leidas])
  const importantes = useMemo(() => noLeidas.filter((i) => i.prioridad !== 'baja'), [noLeidas])
  const secundarias = useMemo(() => noLeidas.filter((i) => i.prioridad === 'baja'), [noLeidas])

  // Sonido: solo cuando aparece un aviso nuevo sin leer después de la primera carga
  useEffect(() => { if (!activo) return undefined; return instalarDesbloqueo() }, [activo])
  useEffect(() => {
    if (!cargado) return
    if (vistosRef.current === null) { vistosRef.current = new Set(items.map((i) => i.key)); return }
    const nuevos = noLeidas.filter((i) => !vistosRef.current.has(i.key))
    items.forEach((i) => vistosRef.current.add(i.key))
    if (nuevos.length) reproducirAviso(nuevos.some((i) => i.prioridad !== 'baja') ? 'importante' : 'secundaria')
  }, [items, cargado])

  const value = { activo, cargado, importantes, secundarias, marcarLeidas, recargar: cargar }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useNotifications() {
  return useContext(Ctx)
}
