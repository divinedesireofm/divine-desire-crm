import { Fragment, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { Panel, Button, Input, Select, StatusBadge, PageHeader } from '../components/ui'
import PermisosPersona from '../components/PermisosPersona'
import PermisosRolModelo from '../components/PermisosRolModelo'
import Desplegable from '../components/Desplegable'
import FichaModelo from '../components/FichaModelo'
import ProcesoModelo, { PlantillaProcesos } from '../components/ProcesoModelo'
import { tieneFicha, tieneLimites } from '../lib/fichaModelo'
import { ModelAvatar } from '../components/ModelAvatar'
import { reducirImagen, refrescarFotosModelos } from '../lib/modelPhotos'
import { readFunctionError } from '../lib/functions'
import CeldaCopia from '../components/CeldaCopia'
import { DATOS_MODELOS, permisoModelos } from '../lib/navigation'
import ScrollSuperior from '../components/ScrollSuperior'

// «Baja» ya no se elige aquí: se hace con el botón «Dar de baja» de la fila (quita también el acceso)
const STATUS_OPTIONS = ['en_preparacion', 'activa', 'pausada']
const STATUS_LABELS = { en_preparacion: 'En preparación', activa: 'Activa', pausada: 'Pausada', en_negociacion: 'En negociación', baja: 'Baja' }
// Lo que cuelga de una modelo y se cuenta antes de borrarla para siempre (el aviso enseña cuánto hay)
const TABLAS_CUELGAN = [
  ['weekly_metrics', 'métricas semanales'], ['shift_report_details', 'detalles de informes de turno'], ['content_assignments', 'contenidos asignados'],
  ['model_requests', 'solicitudes de la modelo'], ['model_voices', 'voces / audios'], ['model_procesos', 'pasos de proceso'], ['instagram_accounts', 'cuentas de Instagram vinculadas'],
]
// Sitios donde el nombre queda guardado como TEXTO (no enlazado): al borrarla se quita para que no quede su nombre por ahí
const TEXTOS_NOMBRE = [['requests', 'modelo', 'peticiones'], ['ig_eliminadas', 'modelo', 'cuentas eliminadas']]
// Tablas de su ficha: si bloquean el borrado (sin «on delete cascade») se vacían y se reintenta
const TABLAS_FICHA = ['model_private', 'model_general', 'model_procesos']
// El error de Postgres dice: «update or delete on table "models" violates foreign key constraint "x" on table "OTRA"». Interesa OTRA.
const tablaQueBloquea = (msg) => /violates foreign key constraint "[^"]*" on table "([^"]+)"/.exec(msg || '')?.[1] || null
const EMPTY_FORM = { stage_name: '', status: 'en_preparacion', commission_percent: '', email: '', phone: '', notes: '', notas_privadas: '' }

export default function Models() {
  const { hasRole, puedeVer, perms, userPerms } = useAuth()
  const canEdit = hasRole('admin')
  // Qué datos ve esta persona (el admin decide en Equipo → Permisos)
  const ver = Object.fromEntries(DATOS_MODELOS.map((d) => [d.k, puedeVer(permisoModelos(d.k), d.roles)]))
  // Tabla compacta: contacto (email + teléfono) y notas (notas + privada) comparten columna; Ficha y Proceso, también
  const columnas = [['Modelo', true], ['Estado', true], ['Comisión', ver.comision], ['Contacto', ver.email || ver.telefono], ['Notas', ver.notas || ver.privada],
    ['Ficha · Proceso', ver.ficha || ver.proceso], ['Acceso', ver.acceso], ['', canEdit]].filter(([, v]) => v).map(([n]) => n)
  const nCols = columnas.length
  const [models, setModels] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [error, setError] = useState(null)
  const [subiendo, setSubiendo] = useState(null)
  const [privados, setPrivados] = useState({}) // { model_id: { email, phone, notas } } — solo lo ve el admin
  const [fichas, setFichas] = useState({})     // { model_id: datos } — ficha general, la ve todo el equipo
  const [fichaAbierta, setFichaAbierta] = useState(null)
  const [fichaCerrando, setFichaCerrando] = useState(false)
  const [limAbierta, setLimAbierta] = useState(null)       // hoja de límites de contenido abierta (id de modelo)
  const [limCerrando, setLimCerrando] = useState(false)
  const [procAbierto, setProcAbierto] = useState(null)   // modelo cuyo proceso está desplegado
  const [procCerrando, setProcCerrando] = useState(false)
  const [progreso, setProgreso] = useState({})            // { model_id: { total, hechos } }
  const [verPlantilla, setVerPlantilla] = useState(false)
  const [accesoDe, setAccesoDe] = useState(null)   // modelo a la que se le está dando acceso
  const [accEmail, setAccEmail] = useState('')
  const [accPass, setAccPass] = useState('')
  const [accBusy, setAccBusy] = useState(false)
  const [accErr, setAccErr] = useState('')
  const [accRes, setAccRes] = useState(null)
  const [activos, setActivos] = useState({})      // { user_id: active } para saber si el acceso está suspendido
  const [yaEntro, setYaEntro] = useState({})      // { user_id: true } si ya ha entrado alguna vez (si no, aparece como pendiente)
  const [editAcc, setEditAcc] = useState(null)    // modelo cuyo acceso se está editando
  const [permM, setPermM] = useState(null)        // modelo cuyos permisos (apartados a los que entra) se están editando
  const [verPermRol, setVerPermRol] = useState(false)   // permisos de todas las modelos (rol Modelo)
  const [eaEmail, setEaEmail] = useState('')
  const [eaEmailOrig, setEaEmailOrig] = useState('')
  const [eaPass, setEaPass] = useState('')
  const [eaBusy, setEaBusy] = useState(false)
  const [eaMsg, setEaMsg] = useState(null)        // { ok: bool, text }
  const [bajaBusy, setBajaBusy] = useState(null)  // modelo a la que se está dando de baja / reactivando
  const [aviso, setAviso] = useState(null)        // { ok: bool, text } resultado de dar de baja / reactivar
  const [vista, setVista] = useState('activas')   // 'activas' | 'bajas'
  const [borrarDe, setBorrarDe] = useState(null)  // modelo de baja que se va a borrar para siempre
  const [borrarTxt, setBorrarTxt] = useState('')
  const [borrarInfo, setBorrarInfo] = useState(null)   // { cargando, filas: [[etiqueta, n]] }
  const [borrarBusy, setBorrarBusy] = useState(false)
  const [borrarErr, setBorrarErr] = useState('')
  const activas = models.filter((m) => m.status !== 'baja')
  const bajas = models.filter((m) => m.status === 'baja')

  async function invocar(body) {
    const { data, error: er } = await supabase.functions.invoke('team-admin', { body })
    if (er) return { error: await readFunctionError(er) }
    if (data?.error) return { error: data.error }
    return { data }
  }
  async function abrirEditarAcceso(m) {
    setAccesoDe(null); setEditAcc(m); setEaPass(''); setEaMsg(null); setEaEmail(''); setEaEmailOrig('')
    const { data } = await invocar({ action: 'get_email', user_id: m.user_id })
    setEaEmail(data?.email || ''); setEaEmailOrig(data?.email || '')
  }
  async function accionAcceso(tipo) {
    const m = editAcc
    setEaBusy(true); setEaMsg(null)
    let res
    if (tipo === 'email') {
      const nuevo = eaEmail.trim()
      if (!/^\S+@\S+\.\S+$/.test(nuevo)) { setEaBusy(false); setEaMsg({ ok: false, text: 'Escribe un email válido.' }); return }
      // Se mantiene el rol Modelo y su enlace a la ficha; solo cambia el email de acceso
      res = await invocar({ action: 'update_roles', user_id: m.user_id, full_name: m.stage_name, roles: ['modelo'], email: nuevo })
      if (!res.error) { setEaEmailOrig(nuevo); setEaMsg({ ok: true, text: 'Email de acceso actualizado ✓' }) }
    } else if (tipo === 'password') {
      if (eaPass.length < 8) { setEaBusy(false); setEaMsg({ ok: false, text: 'La contraseña debe tener al menos 8 caracteres.' }); return }
      res = await invocar({ action: 'reset', user_id: m.user_id, password: eaPass })
      if (!res.error) { setEaMsg({ ok: true, text: `Contraseña cambiada ✓ Comunícale la nueva: ${eaPass}` }); setEaPass('') }
    } else if (tipo === 'correo') {
      res = await invocar({ action: 'send_reset_email', user_id: m.user_id, redirect_to: `${window.location.origin}/restablecer-contrasena` })
      if (!res.error) setEaMsg({ ok: true, text: `Email para crear nueva contraseña enviado a ${res.data.email || eaEmailOrig} ✓` })
    } else if (tipo === 'suspender') {
      if (!confirm(`¿Suspender el acceso de ${m.stage_name}? No podrá entrar, pero conserva todo (cuentas, ficha, planificaciones) y podrás reactivarla cuando quieras.`)) { setEaBusy(false); return }
      res = await invocar({ action: 'delete', user_id: m.user_id })
      if (!res.error) { setEaMsg({ ok: true, text: 'Acceso suspendido ✓' }); setActivos((a) => ({ ...a, [m.user_id]: false })) }
    } else if (tipo === 'reactivar') {
      res = await invocar({ action: 'reactivate', user_id: m.user_id })
      if (!res.error) { setEaMsg({ ok: true, text: 'Acceso reactivado ✓' }); setActivos((a) => ({ ...a, [m.user_id]: true })) }
    }
    setEaBusy(false)
    if (res?.error) setEaMsg({ ok: false, text: res.error })
  }

  // Dar de baja a una modelo que deja la agencia: se le quita el acceso al CRM y pasa a estado «baja».
  // Se conserva todo lo suyo (ficha, cuentas, planificaciones, histórico) y se puede reactivar.
  async function darDeBaja(m) {
    const yaBaja = m.status === 'baja'
    const activo = !!m.user_id && activos[m.user_id] !== false
    const txt = yaBaja
      ? `¿Quitar el acceso al CRM de ${m.stage_name}?\n\nYa figura de baja. No podrá volver a entrar y se le cerrará la sesión si la tiene abierta.`
      : `¿Dar de baja a ${m.stage_name}?\n\n` + (m.user_id ? 'Se le quitará el acceso al CRM: no podrá volver a entrar y se le cerrará la sesión si la tiene abierta.\n' : '')
        + 'Se conserva todo lo suyo (ficha, cuentas, planificaciones e histórico) y podrás reactivarla cuando quieras.'
    if (!confirm(txt)) return
    setBajaBusy(m.id); setAviso(null)
    if (activo) {
      const res = await invocar({ action: 'delete', user_id: m.user_id })
      if (res.error) { setBajaBusy(null); setAviso({ ok: false, text: `No se pudo quitar el acceso de ${m.stage_name}: ${res.error}${yaBaja ? '' : ' No se ha dado de baja.'}` }); return }
      setActivos((a) => ({ ...a, [m.user_id]: false }))
    }
    if (!yaBaja) {
      const { error: er } = await supabase.from('models').update({ status: 'baja' }).eq('id', m.id)
      if (er) {
        setBajaBusy(null); load()
        setAviso({ ok: false, text: `Se quitó el acceso de ${m.stage_name}, pero no se pudo cambiar su estado a baja: ${er.message}. Vuelve a pulsar «Dar de baja».` })
        return
      }
    }
    setBajaBusy(null)
    if (editingId === m.id) { setShowForm(false); setEditingId(null) }
    if (editAcc?.id === m.id) setEditAcc(null)
    if (fichaAbierta === m.id) setFichaAbierta(null)
    if (limAbierta === m.id) setLimAbierta(null)
    if (procAbierto?.id === m.id) setProcAbierto(null)
    setAviso({ ok: true, text: m.user_id ? `${m.stage_name} dada de baja ✓ Ya no tiene acceso al CRM. La encontrarás en «Dadas de baja».` : `${m.stage_name} dada de baja ✓ (no tenía acceso al CRM). La encontrarás en «Dadas de baja».` })
    load(); refrescarFotosModelos()
  }
  // Vuelve a dejarla en «Activa» y le devuelve el acceso (si lo tenía)
  async function reactivarModelo(m) {
    const suspendido = !!m.user_id && activos[m.user_id] === false
    if (!confirm(`¿Reactivar a ${m.stage_name}?\n\nVolverá a estado «Activa»` + (suspendido ? ' y recuperará su acceso al CRM.' : '.'))) return
    setBajaBusy(m.id); setAviso(null)
    if (suspendido) {
      const res = await invocar({ action: 'reactivate', user_id: m.user_id })
      if (res.error) { setBajaBusy(null); setAviso({ ok: false, text: `No se pudo devolver el acceso a ${m.stage_name}: ${res.error} No se ha reactivado.` }); return }
      setActivos((a) => ({ ...a, [m.user_id]: true }))
    }
    const { error: er } = await supabase.from('models').update({ status: 'activa' }).eq('id', m.id)
    setBajaBusy(null)
    if (er) { load(); setAviso({ ok: false, text: `Se devolvió el acceso a ${m.stage_name}, pero no se pudo cambiar su estado a Activa: ${er.message}. Vuelve a pulsar «Reactivar».` }); return }
    setAviso({ ok: true, text: `${m.stage_name} reactivada ✓ Vuelve a estar en «Modelos» (estado Activa${suspendido ? ' y con acceso' : ''}).` })
    load(); refrescarFotosModelos()
  }

  // Antes de borrar: cuenta lo que hay colgando de ella para que el aviso sea concreto
  async function abrirBorrado(m) {
    setBorrarDe(m); setBorrarTxt(''); setBorrarErr(''); setBorrarInfo({ cargando: true, filas: [] }); setAviso(null)
    const res = await Promise.all(TABLAS_CUELGAN.map(async ([t, etiqueta]) => {
      const { count, error: er } = await supabase.from(t).select('*', { count: 'exact', head: true }).eq('model_id', m.id)
      return er ? null : [etiqueta, count || 0]
    }))
    const txt = await Promise.all(TEXTOS_NOMBRE.map(async ([t, col, etiqueta]) => {
      const { count, error: er } = await supabase.from(t).select('*', { count: 'exact', head: true }).eq(col, m.stage_name)
      return er ? null : [`${etiqueta} con su nombre escrito`, count || 0]
    }))
    setBorrarInfo({ cargando: false, filas: [...res, ...txt].filter((x) => x && x[1] > 0) })
  }
  // Borra la modelo de la base de datos. Sin vuelta atrás.
  async function borrarDefinitivo() {
    const m = borrarDe
    if (!m || m.status !== 'baja') return
    if (borrarTxt.trim().toLowerCase() !== (m.stage_name || '').trim().toLowerCase()) return
    setBorrarBusy(true); setBorrarErr('')
    // Si su usuario aún puede entrar, se bloquea antes de borrar nada
    if (m.user_id && activos[m.user_id] !== false) {
      const r = await invocar({ action: 'delete', user_id: m.user_id })
      if (r.error) { setBorrarBusy(false); setBorrarErr(`No se pudo quitar su acceso antes de borrarla: ${r.error}. No se ha borrado nada.`); return }
      setActivos((a) => ({ ...a, [m.user_id]: false }))
    }
    let res = null; const vaciadas = []
    for (let i = 0; i < 4; i++) {
      res = await supabase.from('models').delete().eq('id', m.id).select('id')
      if (!res.error) break
      const bloqueo = res.error.code === '23503' ? tablaQueBloquea(res.error.message) : null
      if (!bloqueo || !TABLAS_FICHA.includes(bloqueo) || vaciadas.includes(bloqueo)) break
      const r2 = await supabase.from(bloqueo).delete().eq('model_id', m.id)
      if (r2.error) { res = r2; break }
      vaciadas.push(bloqueo)
    }
    setBorrarBusy(false)
    const extra = vaciadas.length ? ` Antes de fallar se vació parte de su ficha (${vaciadas.join(', ')}).` : ''
    if (res.error) {
      const t = tablaQueBloquea(res.error.message)
      setBorrarErr(res.error.code === '23503' && t ? `No se puede borrar: aún tiene datos en «${t}» que lo impiden.${extra}` : `No se pudo borrar: ${res.error.message}.${extra}`)
      return
    }
    if (!(res.data || []).length) { setBorrarErr(`No se pudo borrar: la base de datos no lo ha permitido (¿permisos?) o ya no existe.${extra}`); load(); return }
    const foto = (m.photo_url || '').split('/model-photos/')[1]
    if (foto) supabase.storage.from('model-photos').remove([foto])
    // Quita su nombre de los textos sueltos (peticiones, cuentas eliminadas) para que no quede por ningún lado
    const sinLimpiar = []
    for (const [t, col, etiqueta] of TEXTOS_NOMBRE) {
      const { error: er } = await supabase.from(t).update({ [col]: null }).eq(col, m.stage_name)
      if (er) sinLimpiar.push(etiqueta)
    }
    setBorrarDe(null); setBorrarTxt('')
    setAviso({ ok: !sinLimpiar.length, text: `${m.stage_name} borrada para siempre ✓` + (m.user_id ? ' Su usuario de acceso no se borra: sigue bloqueado.' : '')
      + (sinLimpiar.length ? ` Pero su nombre sigue escrito en: ${sinLimpiar.join(', ')} (no se pudo quitar).` : '') })
    load(); refrescarFotosModelos()
  }

  function abrirAcceso(m) {
    setAccesoDe(m); setAccEmail(privados[m.id]?.email || ''); setAccPass(''); setAccErr(''); setAccRes(null)
  }
  // Crea el login y lo enlaza a ESTA modelo (no toca nada más de ella: cuentas, ficha, planificaciones…)
  async function darAcceso(e) {
    e.preventDefault()
    const email = accEmail.trim()
    if (!/^\S+@\S+\.\S+$/.test(email)) { setAccErr('Escribe un email válido.'); return }
    if (accPass && accPass.length < 8) { setAccErr('La contraseña debe tener al menos 8 caracteres (o déjala vacía para enviar invitación por email).'); return }
    setAccBusy(true); setAccErr('')
    const { data, error: er } = await supabase.functions.invoke('team-admin', {
      body: { action: 'create', email, full_name: accesoDe.stage_name, roles: ['modelo'], model_id: accesoDe.id, password: accPass || undefined, redirect_to: `${window.location.origin}/restablecer-contrasena` },
    })
    setAccBusy(false)
    if (er) { setAccErr(await readFunctionError(er)); return }
    if (data?.error) { setAccErr(data.error); return }
    setAccRes({ modo: data.modo, tempPassword: data.tempPassword, email })
    load()
  }

  async function load() {
    setLoading(true)
    const { data, error } = await supabase.from('models').select('*').order('created_at', { ascending: false })
    if (!error) setModels(data)
    if (ver.email || ver.telefono || ver.privada) {
      const { data: pv } = await supabase.from('model_private').select('*')
      setPrivados(Object.fromEntries((pv || []).map((r) => [r.model_id, r])))
    }
    if (ver.acceso) {
      let { data: pf, error: epf } = await supabase.from('profiles').select('id, active, primer_acceso')
      if (epf) ({ data: pf } = await supabase.from('profiles').select('id, active'))   // sin la migración 129 todos cuentan como que ya han entrado
      setActivos(Object.fromEntries((pf || []).map((x) => [x.id, x.active !== false])))
      setYaEntro(Object.fromEntries((pf || []).map((x) => [x.id, epf ? true : !!x.primer_acceso])))
    }
    if (ver.proceso) {
      const { data: mp } = await supabase.from('model_procesos').select('model_id, hecho_at')
      const pg = {}
      ;(mp || []).forEach((x) => { const o = pg[x.model_id] || (pg[x.model_id] = { total: 0, hechos: 0 }); o.total++; if (x.hecho_at) o.hechos++ })
      setProgreso(pg)
    }
    const { data: fg } = await supabase.from('model_general').select('model_id, datos')
    setFichas(Object.fromEntries((fg || []).map((r) => [r.model_id, r.datos || {}])))
    setLoading(false)
  }

  useEffect(() => { load() }, [perms, userPerms]) // eslint-disable-line react-hooks/exhaustive-deps

  async function guardarFicha(modeloId, datos) {
    const { error: e } = await supabase.from('model_general').upsert({ model_id: modeloId, datos, updated_at: new Date().toISOString() }, { onConflict: 'model_id' })
    if (e) return { error: /model_general|relation/.test(e.message) ? 'Falta ejecutar la migración 95 en Supabase (ficha general de modelos).' : 'No se pudo guardar: ' + e.message }
    setFichas((f) => ({ ...f, [modeloId]: datos }))
    return {}
  }
  const alternarProceso = (m) => { if (procAbierto?.id === m.id && !procCerrando) { setProcCerrando(true) } else { setProcCerrando(false); setProcAbierto(m) } }
  const actualizarProgreso = (id, lista) => setProgreso((p) => ({ ...p, [id]: { total: lista.length, hechos: lista.filter((x) => x.hecho_at).length } }))
  const alternarLimites = (id) => { if (limAbierta === id && !limCerrando) { setLimCerrando(true) } else { setLimCerrando(false); setLimAbierta(id) } }
  const alternarFicha = (id) => { if (fichaAbierta === id && !fichaCerrando) { setFichaCerrando(true) } else { setFichaCerrando(false); setFichaAbierta(id) } }

  async function subirFoto(m, file) {
    if (!file) return
    setError(null); setSubiendo(m.id)
    try {
      const blob = await reducirImagen(file)
      const ruta = `${m.id}-${Date.now()}.jpg`
      const { error: e1 } = await supabase.storage.from('model-photos').upload(ruta, blob, { contentType: 'image/jpeg', upsert: true })
      if (e1) throw e1
      const { data } = supabase.storage.from('model-photos').getPublicUrl(ruta)
      const { error: e2 } = await supabase.from('models').update({ photo_url: data.publicUrl }).eq('id', m.id)
      if (e2) throw e2
      if (m.photo_url) { const vieja = m.photo_url.split('/model-photos/')[1]; if (vieja) supabase.storage.from('model-photos').remove([vieja]) }
      await load(); refrescarFotosModelos()
    } catch (err) {
      setError('No se pudo subir la foto: ' + (err.message || 'inténtalo de nuevo'))
    }
    setSubiendo(null)
  }

  async function quitarFoto(m) {
    if (!confirm(`¿Quitar la foto de ${m.stage_name}?`)) return
    await supabase.from('models').update({ photo_url: null }).eq('id', m.id)
    const vieja = (m.photo_url || '').split('/model-photos/')[1]
    if (vieja) supabase.storage.from('model-photos').remove([vieja])
    await load(); refrescarFotosModelos()
  }

  function startCreate() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setShowForm(true)
  }

  function startEdit(m) {
    setEditingId(m.id)
    setForm({
      stage_name: m.stage_name || '',
      status: !m.status || m.status === 'en_negociacion' ? 'en_preparacion' : m.status,
      commission_percent: m.commission_percent ?? '',
      email: privados[m.id]?.email || '',
      phone: privados[m.id]?.phone || '',
      notes: m.notes || '',
      notas_privadas: privados[m.id]?.notas || '',
    })
    setShowForm(true)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    const payload = {
      stage_name: form.stage_name,
      status: form.status,
      commission_percent: form.commission_percent || null,
      notes: form.notes || null,
    }
    const res = editingId
      ? await supabase.from('models').update(payload).eq('id', editingId).select().single()
      : await supabase.from('models').insert([payload]).select().single()

    if (res.error) {
      setError('No se pudo guardar. Revisa los datos e inténtalo de nuevo.')
      return
    }
    // email, teléfono y notas privadas van aparte: solo el admin puede leerlos
    const { error: ePriv } = await supabase.from('model_private').upsert({
      model_id: editingId || res.data.id, email: form.email.trim() || null, phone: form.phone.trim() || null, notas: form.notas_privadas.trim() || null, updated_at: new Date().toISOString(),
    }, { onConflict: 'model_id' })
    if (ePriv) {
      setError('La modelo se guardó, pero no se pudieron guardar sus datos privados. ¿Has ejecutado la migración 63? ' + ePriv.message)
      load()
      return
    }
    setShowForm(false)
    setEditingId(null)
    setForm(EMPTY_FORM)
    load()
    refrescarFotosModelos()
  }

  return (
    <div>
      <PageHeader
        title="Modelos"
        subtitle="Ficha de creadoras activas, en negociación o de baja."
        action={canEdit && !editingId && (
          <div className="flex gap-2 flex-wrap">
            <Button variant="ghost" onClick={() => setVerPlantilla((v) => !v)}>🧩 Pasos para todas las modelos</Button>
            <Button variant="ghost" onClick={() => setVerPermRol((v) => !v)} data-abrir-permisos-modelos>🔑 Permisos de las modelos</Button>
            <Button onClick={showForm ? () => setShowForm(false) : startCreate}>
              {showForm ? 'Cancelar' : 'Añadir modelo'}
            </Button>
          </div>
        )}
      />

      {verPlantilla && canEdit && <PlantillaProcesos onCerrar={() => setVerPlantilla(false)} onCambio={() => { load(); setProcAbierto(null) }} />}

      {showForm && (
        <Panel className="p-5 mb-6">
          <p className="text-sm mb-4 font-medium">{editingId ? 'Editar modelo' : 'Nuevo modelo'}</p>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              placeholder="Nombre artístico"
              value={form.stage_name}
              onChange={(e) => setForm({ ...form, stage_name: e.target.value })}
              required
            />
            <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
            </Select>
            <Input
              type="number"
              step="0.01"
              placeholder="% comisión agencia"
              value={form.commission_percent}
              onChange={(e) => setForm({ ...form, commission_percent: e.target.value })}
            />
            <Input
              type="email"
              placeholder="Email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <Input
              placeholder="Teléfono / Whatsapp / Telegram"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            <Input
              placeholder="Notas"
              className="sm:col-span-2"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
            <div className="sm:col-span-2">
              <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>🔒 Información de la modelo (solo la ves tú: email, teléfono y estas notas no los ve nadie más del equipo)</label>
              <textarea
                rows={5}
                placeholder="Datos personales, acuerdos, preferencias, límites, horarios, cualquier cosa que quieras tener a mano de ella…"
                value={form.notas_privadas}
                onChange={(e) => setForm({ ...form, notas_privadas: e.target.value })}
                className="w-full px-3 py-2 rounded-md text-sm outline-none resize-y"
                style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)', color: 'var(--text)' }}
              />
            </div>
            {error && <p className="sm:col-span-2 text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
            <div className="sm:col-span-2 flex flex-wrap gap-2">
              <Button type="submit">{editingId ? 'Guardar cambios' : 'Guardar modelo'}</Button>
              {editingId && (
                <Button type="button" variant="ghost" onClick={() => { setShowForm(false); setEditingId(null) }}>
                  Cancelar
                </Button>
              )}
            </div>
          </form>
        </Panel>
      )}

      {canEdit && verPermRol && <PermisosRolModelo onClose={() => setVerPermRol(false)} />}
      {canEdit && permM && <PermisosPersona key={permM.user_id} u={{ id: permM.user_id, full_name: permM.stage_name }} rolesU={['modelo']} onClose={() => setPermM(null)} />}

      {editAcc && (
        <Panel className="p-5 mb-4">
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm font-medium">⚙️ Acceso de {editAcc.stage_name}</p>
            <button onClick={() => setEditAcc(null)} className="text-xs hover:underline" style={{ color: 'var(--text-muted)' }}>Cerrar</button>
          </div>
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Aquí cambias cómo entra ella al CRM. Nada de lo suyo (cuentas, ficha, planificaciones) se toca.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-3">
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Email de acceso</label>
              <div className="flex gap-2">
                <Input type="email" value={eaEmail} onChange={(e) => setEaEmail(e.target.value)} />
                <Button type="button" disabled={eaBusy || !eaEmail.trim() || eaEmail.trim() === eaEmailOrig} onClick={() => accionAcceso('email')}>Guardar</Button>
              </div>
            </div>
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Nueva contraseña (mín. 8)</label>
              <div className="flex gap-2">
                <Input type="text" value={eaPass} onChange={(e) => setEaPass(e.target.value)} />
                <Button type="button" disabled={eaBusy || !eaPass} onClick={() => accionAcceso('password')}>Cambiar</Button>
              </div>
            </div>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button type="button" variant="ghost" disabled={eaBusy} onClick={() => accionAcceso('correo')}>✉️ Enviarle email para crear contraseña</Button>
            {activos[editAcc.user_id] === false
              ? <Button type="button" disabled={eaBusy} onClick={() => accionAcceso('reactivar')}>✅ Reactivar acceso</Button>
              : <Button type="button" variant="ghost" disabled={eaBusy} onClick={() => accionAcceso('suspender')}>⛔ Suspender acceso</Button>}
          </div>
          {eaMsg && <p className="text-sm mt-3" style={{ color: eaMsg.ok ? 'var(--success)' : 'var(--danger)' }}>{eaMsg.text}</p>}
        </Panel>
      )}

      {accesoDe && (
        <Panel className="p-5 mb-4">
          <p className="text-sm font-medium mb-1">🔑 Dar acceso a {accesoDe.stage_name}</p>
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Se crea su usuario con el rol Modelo y se enlaza a esta ficha. Conserva todo lo que ya tiene (cuentas, ficha, planificaciones). Ella solo verá sus planificaciones y su perfil.</p>
          {accRes ? (
            <div>
              <p className="text-sm mb-3" style={{ color: 'var(--success)' }}>
                {accRes.modo === 'invitacion'
                  ? <>Acceso creado ✓. Le hemos enviado un email a <strong>{accRes.email}</strong> para que cree su contraseña y entre.</>
                  : <>Acceso creado ✓. Comunícale a {accesoDe.stage_name} su email <strong>{accRes.email}</strong> y esta contraseña: <strong>{accRes.tempPassword || accPass}</strong></>}
              </p>
              <Button onClick={() => setAccesoDe(null)}>Listo</Button>
            </div>
          ) : (
            <form onSubmit={darAcceso}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <Input type="email" placeholder="Email con el que entrará" value={accEmail} onChange={(e) => setAccEmail(e.target.value)} />
                <Input type="text" placeholder="Contraseña (opcional: vacío = invitación por email)" value={accPass} onChange={(e) => setAccPass(e.target.value)} />
              </div>
              {accErr && <p className="text-sm mb-3" style={{ color: 'var(--danger)' }}>{accErr}</p>}
              <div className="flex gap-2">
                <Button type="submit" disabled={accBusy}>{accBusy ? 'Creando…' : 'Dar acceso'}</Button>
                <Button type="button" variant="ghost" onClick={() => setAccesoDe(null)}>Cancelar</Button>
              </div>
            </form>
          )}
        </Panel>
      )}

      <div className="flex gap-2 mb-4" data-pestanas-modelos>
        {[['activas', `Modelos (${activas.length})`], ['bajas', `Dadas de baja (${bajas.length})`]].map(([id, label]) => (
          <button key={id} onClick={() => setVista(id)} data-pestana={id} className="px-3 py-1.5 rounded-full text-sm"
            style={{ background: vista === id ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${vista === id ? 'var(--accent)' : 'var(--border)'}`, color: vista === id ? 'var(--accent)' : 'var(--text)' }}>
            {label}
          </button>
        ))}
      </div>

      {borrarDe && vista === 'bajas' && canEdit && (
        <Panel className="p-5 mb-4" data-panel-borrar style={{ border: '1px solid var(--danger)' }}>
          <p className="text-sm font-medium mb-1" style={{ color: 'var(--danger)' }}>🗑️ Borrar para siempre a {borrarDe.stage_name}</p>
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
            Esto <strong>no se puede deshacer</strong>. Se elimina su ficha, sus datos privados y su proceso, y puede arrastrar consigo datos que dependen de ella (por ejemplo, sus métricas semanales).
            Su nombre también se quitará de los textos donde esté escrito (peticiones, cuentas eliminadas). Si solo quieres que no moleste, déjala en «Dadas de baja»: no tiene acceso y se muestra como «exmodelo».
          </p>
          <div className="text-xs mb-3 px-3 py-2 rounded-md" data-borrar-info style={{ background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
            {borrarInfo?.cargando ? 'Contando lo que depende de ella…' : borrarInfo?.filas.length
              ? <>Hoy tiene registrados: {borrarInfo.filas.map(([e, n]) => `${n} ${e}`).join(' · ')}. Algunos se borrarán con ella y otros quedarán sin modelo. No he podido comprobar cuáles; es lo que he podido contar y pueden colgar más cosas.</>
              : 'No he encontrado datos registrados que dependan de ella (puede haber otros que no se cuentan aquí).'}
          </div>
          <label className="text-xs mb-1 block" style={{ color: 'var(--text-muted)' }}>Para confirmar, escribe su nombre exacto: <strong style={{ color: 'var(--text)' }}>{borrarDe.stage_name}</strong></label>
          <div className="flex gap-2 flex-wrap items-center">
            <div style={{ maxWidth: 280, flex: 1 }}><Input data-borrar-input placeholder={borrarDe.stage_name} value={borrarTxt} onChange={(e) => setBorrarTxt(e.target.value)} /></div>
            <button data-borrar-confirmar disabled={borrarBusy || borrarInfo?.cargando || borrarTxt.trim().toLowerCase() !== (borrarDe.stage_name || '').trim().toLowerCase()} onClick={borrarDefinitivo}
              className="px-4 py-2 rounded-md text-sm font-medium disabled:opacity-40" style={{ background: 'var(--danger)', color: '#fff' }}>{borrarBusy ? 'Borrando…' : 'Borrar para siempre'}</button>
            <Button type="button" variant="ghost" disabled={borrarBusy} onClick={() => setBorrarDe(null)}>Cancelar</Button>
          </div>
          {borrarErr && <p className="text-sm mt-3" data-borrar-error style={{ color: 'var(--danger)' }}>{borrarErr}</p>}
        </Panel>
      )}

      {aviso && (
        <p className="text-sm mb-3 px-4 py-2 rounded-md flex items-center justify-between gap-3" data-aviso-baja style={{ color: aviso.ok ? 'var(--success)' : 'var(--danger)', background: 'var(--panel-alt)', border: '1px solid var(--border)' }}>
          <span>{aviso.text}</span>
          <button onClick={() => setAviso(null)} className="text-xs hover:underline" style={{ color: 'var(--text-muted)' }}>Cerrar</button>
        </p>
      )}

      {vista === 'activas' && <Panel>
        {loading ? (
          <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p>
        ) : (
          <ScrollSuperior>
            <table className="w-full text-sm" data-tabla-modelos>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  {columnas.map((col, i) => <Th key={col + i}>{col}</Th>)}
                </tr>
              </thead>
              <tbody>
                {activas.length === 0 ? (
                  <tr><td colSpan={nCols} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>Todavía no hay datos aquí.</td></tr>
                ) : activas.map((m) => {
                  const abierta = fichaAbierta === m.id
                  const fichaOn = abierta && !fichaCerrando
                  const conFicha = tieneFicha(fichas[m.id])
                  const limAbre = limAbierta === m.id
                  const limOn = limAbre && !limCerrando
                  const conLimites = tieneLimites(fichas[m.id])
                  const pg = progreso[m.id]
                  const procOn = procAbierto?.id === m.id && !procCerrando
                  return (
                    <Fragment key={m.id}>
                      <tr data-modelo-fila={m.id} className="transition-colors hover:bg-[var(--panel-alt)]" style={{ borderBottom: abierta ? 'none' : '1px solid var(--border)' }}>
                        <Cel>
                          <div className="flex items-center gap-3" style={{ width: 180, maxWidth: 180 }}>
                            {canEdit ? (
                              <label className="cursor-pointer relative group shrink-0" title={m.photo_url ? 'Cambiar foto' : 'Subir foto'} style={{ opacity: subiendo === m.id ? 0.5 : 1 }}>
                                <ModelAvatar name={m.stage_name} url={m.photo_url || null} size={40} />
                                <input type="file" accept="image/*" className="hidden" disabled={subiendo === m.id} onChange={(e) => { subirFoto(m, e.target.files[0]); e.target.value = '' }} />
                                <span className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full text-[10px] leading-4 text-center transition-opacity group-hover:opacity-100 ${m.photo_url ? 'opacity-0' : 'opacity-90'}`} style={{ background: 'var(--accent)', color: '#000' }}>{m.photo_url ? '✎' : '+'}</span>
                                {m.photo_url && <button type="button" title="Quitar foto" aria-label="Quitar foto" onClick={(e) => { e.preventDefault(); e.stopPropagation(); quitarFoto(m) }} className="absolute -top-1 -right-1 w-4 h-4 rounded-full text-[9px] leading-4 text-center opacity-0 group-hover:opacity-100 transition-opacity" style={{ background: 'var(--panel)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}>✕</button>}
                              </label>
                            ) : <ModelAvatar name={m.stage_name} url={m.photo_url || null} size={40} />}
                            <div className="min-w-0">
                              <p className="truncate font-medium" title={m.stage_name}>{m.stage_name}</p>
                              {subiendo === m.id && <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Subiendo foto…</p>}
                            </div>
                          </div>
                        </Cel>
                        <Cel nowrap><StatusBadge status={m.status} /></Cel>
                        {ver.comision && <Cel nowrap>{m.commission_percent ? `${m.commission_percent} %` : <span style={{ color: 'var(--text-muted)' }}>—</span>}</Cel>}
                        {(ver.email || ver.telefono) && (
                          <Cel><Contacto email={ver.email && privados[m.id]?.email} telefono={ver.telefono && privados[m.id]?.phone} /></Cel>
                        )}
                        {(ver.notas || ver.privada) && (
                          <Cel>
                            <div className="space-y-0.5" style={{ width: 160, maxWidth: 160 }}>
                              {ver.notas && <CeldaCopia muted titulo="Notas" texto={m.notes} />}
                              {ver.privada && privados[m.id]?.notas && (
                                <div className="flex items-center gap-1" title="Información privada">
                                  <span className="text-[10px] shrink-0">🔒</span>
                                  <div className="min-w-0 flex-1"><CeldaCopia muted titulo="Información privada" texto={privados[m.id]?.notas} /></div>
                                </div>
                              )}
                            </div>
                          </Cel>
                        )}
                        {(ver.ficha || ver.proceso) && (
                          <Cel nowrap>
                            <div className="flex flex-wrap gap-1" style={{ width: 146 }}>
                              {ver.ficha && (
                                <button data-ficha-boton onClick={() => alternarFicha(m.id)} title={conFicha ? 'Ficha rellenada' : 'Ficha vacía'} className="text-[11px] px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 transition-colors"
                                  style={{ background: fichaOn ? 'var(--accent-soft)' : 'transparent', border: `1px solid ${fichaOn ? 'var(--accent)' : 'var(--border)'}`, color: conFicha || fichaOn ? 'var(--accent)' : 'var(--text-muted)' }}>
                                  {fichaOn ? '▴' : '▾'} Ficha{conFicha ? ' ✓' : ''}
                                </button>
                              )}
                              {ver.ficha && (
                                <button data-limites-boton onClick={() => alternarLimites(m.id)} title={conLimites ? 'Límites de contenido definidos' : 'Límites de contenido sin definir'} className="text-[11px] px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 transition-colors"
                                  style={{ background: limOn ? 'var(--accent-soft)' : 'transparent', border: `1px solid ${limOn ? 'var(--accent)' : 'var(--border)'}`, color: conLimites || limOn ? 'var(--accent)' : 'var(--text-muted)' }}>
                                  {limOn ? '▴' : '▾'} Límites{conLimites ? ' ✓' : ''}
                                </button>
                              )}
                              {ver.proceso && (!canEdit
                                ? <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Proceso {pg?.total ? `${pg.hechos}/${pg.total}` : '—'}</span>
                                : (
                                  <button data-proceso-boton onClick={() => alternarProceso(m)} title={pg?.total ? `${pg.hechos} de ${pg.total} pasos` : 'Sin pasos'} className="text-[11px] px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 transition-colors"
                                    style={{ background: procOn ? 'var(--accent-soft)' : 'transparent', border: `1px solid ${procOn ? 'var(--accent)' : 'var(--border)'}`, color: pg?.total || procOn ? 'var(--accent)' : 'var(--text-muted)' }}>
                                    {procOn ? '▴' : '▾'} Proceso{pg?.total ? ` ${pg.hechos}/${pg.total}` : ''}
                                  </button>
                                ))}
                            </div>
                          </Cel>
                        )}
                        {ver.acceso && (
                          <Cel nowrap>
                            {m.user_id ? (
                              <div className="leading-tight">
                                {activos[m.user_id] === false
                                  ? <Punto color="var(--danger)">Suspendido</Punto>
                                  : yaEntro[m.user_id] === false
                                    ? <span data-pendiente title="Todavía no ha entrado por primera vez"><Punto color="#F97316">Pendiente</Punto></span>
                                    : <Punto color="var(--success)">Con acceso</Punto>}
                                {canEdit && <button onClick={() => abrirEditarAcceso(m)} className="block text-[11px] mt-0.5 hover:underline" style={{ color: 'var(--accent)' }}>Editar acceso</button>}
                                {canEdit && <button onClick={() => setPermM(m)} className="block text-[11px] mt-0.5 hover:underline" style={{ color: 'var(--accent)' }} data-permisos-modelo={m.id}>Permisos</button>}
                              </div>
                            ) : !canEdit
                              ? <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Sin acceso</span>
                              : <button onClick={() => abrirAcceso(m)} className="text-[11px] px-2.5 py-1 rounded-full whitespace-nowrap" style={{ border: '1px solid var(--border)', color: 'var(--accent)' }}>🔑 Dar acceso</button>}
                          </Cel>
                        )}
                        {canEdit && (
                          <Cel nowrap>
                            <div className="flex flex-col items-start gap-0.5 text-xs">
                              <button onClick={() => startEdit(m)} className="hover:underline" style={{ color: 'var(--accent)' }}>Editar</button>
                              <button data-baja-modelo disabled={bajaBusy === m.id} onClick={() => darDeBaja(m)} className="hover:underline" style={{ color: 'var(--danger)' }} title="Quita el acceso al CRM y la pasa a «Dadas de baja». Se conserva todo y se puede reactivar">{bajaBusy === m.id ? 'Dando de baja…' : 'Dar de baja'}</button>
                            </div>
                          </Cel>
                        )}
                      </tr>
                      {abierta && (
                        <tr style={{ borderBottom: '1px solid var(--border)' }}>
                          <td colSpan={nCols} style={{ padding: 0 }}>
                            <Desplegable abierto={!fichaCerrando} onCerrado={() => { setFichaAbierta(null); setFichaCerrando(false) }}>
                              <FichaModelo modelo={m} datos={fichas[m.id]} canEdit={canEdit} onGuardar={(d) => guardarFicha(m.id, d)} onCerrar={() => setFichaCerrando(true)} />
                            </Desplegable>
                          </td>
                        </tr>
                      )}
                      {limAbre && (
                        <tr style={{ borderBottom: '1px solid var(--border)' }}>
                          <td colSpan={nCols} style={{ padding: 0 }}>
                            <Desplegable abierto={!limCerrando} onCerrado={() => { setLimAbierta(null); setLimCerrando(false) }}>
                              <FichaModelo modelo={m} datos={fichas[m.id]} canEdit={canEdit} onGuardar={(d) => guardarFicha(m.id, d)} onCerrar={() => setLimCerrando(true)}
                                campo="limites" titulo="Límites de contenido" nombreBoton="hoja" tituloCopia="LÍMITES DE CONTENIDO"
                                subtitulo="Qué hace, qué no hace y con qué condiciones · hoja libre, sin campos fijos"
                                pista="Hoja en blanco: escribe aquí los límites de contenido de esta modelo (lo que SÍ hace, lo que NO hace, lo que solo hace con condiciones o por un precio, temas a evitar…) y ponlo como prefieras." />
                            </Desplegable>
                          </td>
                        </tr>
                      )}
                      {canEdit && procAbierto?.id === m.id && (
                        <tr style={{ borderBottom: '1px solid var(--border)' }}>
                          <td colSpan={nCols} style={{ padding: 0 }}>
                            <Desplegable abierto={!procCerrando} onCerrado={() => { setProcAbierto(null); setProcCerrando(false) }}>
                              <ProcesoModelo modelo={m} onCambio={actualizarProgreso} />
                            </Desplegable>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </ScrollSuperior>
        )}
      </Panel>}

      {vista === 'bajas' && (
        <Panel>
          {loading ? (
            <p className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p>
          ) : (
            <ScrollSuperior>
              <table className="w-full text-sm" data-tabla-bajas>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)' }}>
                    {[['Modelo', true], ['Comisión', ver.comision], ['Contacto', ver.email || ver.telefono], ['Notas', ver.notas], ['Acceso', ver.acceso], ['', canEdit]].filter(([, v]) => v).map(([n], i) => <Th key={n + i}>{n}</Th>)}
                  </tr>
                </thead>
                <tbody>
                  {bajas.length === 0 ? (
                    <tr><td colSpan={6} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>No hay ninguna modelo dada de baja.</td></tr>
                  ) : bajas.map((m) => (
                    <tr key={m.id} data-baja-fila={m.id} className="transition-colors hover:bg-[var(--panel-alt)]" style={{ borderBottom: '1px solid var(--border)' }}>
                      <Cel>
                        <div className="flex items-center gap-3" style={{ width: 180, maxWidth: 180 }}>
                          <ModelAvatar name={m.stage_name} url={m.photo_url || null} size={40} />
                          <p className="truncate font-medium min-w-0" title={m.stage_name}>{m.stage_name}</p>
                        </div>
                      </Cel>
                      {ver.comision && <Cel nowrap>{m.commission_percent ? `${m.commission_percent} %` : <span style={{ color: 'var(--text-muted)' }}>—</span>}</Cel>}
                      {(ver.email || ver.telefono) && (
                        <Cel><Contacto email={ver.email && privados[m.id]?.email} telefono={ver.telefono && privados[m.id]?.phone} /></Cel>
                      )}
                      {ver.notas && <Cel><div style={{ width: 160, maxWidth: 160 }}><CeldaCopia muted titulo="Notas" texto={m.notes} /></div></Cel>}
                      {ver.acceso && (
                        <Cel nowrap>
                          {m.user_id && activos[m.user_id] !== false
                            // De baja de antes (desplegable antiguo) y con el acceso todavía activo: se avisa y se puede quitar
                            ? <div className="leading-tight">
                                <span data-baja-con-acceso><Punto color="#F97316">De baja, pero con acceso</Punto></span>
                                {canEdit && <button disabled={bajaBusy === m.id} onClick={() => darDeBaja(m)} className="block text-[11px] mt-0.5 hover:underline" style={{ color: 'var(--danger)' }}>Quitar acceso</button>}
                              </div>
                            : <span data-baja-sin-acceso><Punto color="var(--text-muted)">Sin acceso</Punto></span>}
                        </Cel>
                      )}
                      {canEdit && (
                        <Cel nowrap>
                          <div className="flex flex-col items-start gap-0.5 text-xs">
                            <button data-reactivar-modelo disabled={bajaBusy === m.id} onClick={() => reactivarModelo(m)} className="hover:underline" style={{ color: 'var(--success)' }}>{bajaBusy === m.id ? 'Reactivando…' : 'Reactivar'}</button>
                            <button data-borrar-modelo onClick={() => abrirBorrado(m)} className="hover:underline" style={{ color: 'var(--danger)' }}>Borrar definitivamente</button>
                          </div>
                        </Cel>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollSuperior>
          )}
        </Panel>
      )}
    </div>
  )
}

// ── Piezas de la tabla (cabecera, celda y estado con punto de color) ──
function Th({ children }) {
  return <th className="text-left px-3 py-2.5 text-[11px] font-medium uppercase tracking-wider whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{children}</th>
}
function Cel({ children, nowrap = false }) {
  return <td className={`px-3 py-2.5 align-middle ${nowrap ? 'whitespace-nowrap' : ''}`}>{children}</td>
}
// Email y teléfono en dos líneas recortadas (con «ver más» y copiar); si no hay ninguno, un solo guion
function Contacto({ email, telefono }) {
  if (!String(email || '').trim() && !String(telefono || '').trim()) return <span style={{ color: 'var(--text-muted)' }}>—</span>
  return (
    <div className="space-y-0.5" style={{ width: 160, maxWidth: 160 }}>
      {String(email || '').trim() && <CeldaCopia muted titulo="Email" texto={email} />}
      {String(telefono || '').trim() && <CeldaCopia muted titulo="Teléfono / Whatsapp / Telegram" texto={telefono} />}
    </div>
  )
}
function Punto({ color, children }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap">
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
      <span style={{ color }}>{children}</span>
    </span>
  )
}
