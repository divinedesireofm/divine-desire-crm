import { Fragment, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { SECTIONS, HIJOS, nombreNivelIG } from '../lib/navigation'
import { puedeVerPersona, puedeHijoPersona } from '../lib/permisosPersona'
import { Panel, Button } from './ui'
import ScrollSuperior from './ScrollSuperior'

const ETIQUETA_TIPO = { pestana: 'Pestaña', dato: 'Dato', accion: 'Acción' }
const SIN_SQL = /does not exist|schema cache|relation/i

// Permisos de UNA persona: por cada apartado (y sus pestañas, datos y acciones) se puede dejar lo que diga su rol, permitirlo o denegarlo.
// Lo individual manda sobre el rol. Solo lo ve el admin.
export default function PermisosPersona({ u, rolesU, onClose, onCambio }) {
  const { perms } = useAuth()
  const [guardados, setGuardados] = useState(null)   // { ruta: true/false } de esta persona (null = cargando)
  const [borrador, setBorrador] = useState({})       // { ruta: 'rol' | 'permitir' | 'denegar' } sin guardar
  const [abiertos, setAbiertos] = useState({})
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const esAdminU = rolesU.includes('admin')
  const conHijos = Object.keys(HIJOS).filter((r) => HIJOS[r].length)

  async function cargar() {
    const { data, error } = await supabase.from('user_permissions').select('ruta, permitido').eq('user_id', u.id)
    if (error) { setErr(SIN_SQL.test(error.message || '') ? 'Falta ejecutar el SQL 171 en Supabase (permisos individuales).' : 'No se pudieron leer los permisos: ' + error.message); setGuardados({}); return }
    setGuardados(Object.fromEntries((data || []).map((p) => [p.ruta, p.permitido])))
  }
  useEffect(() => { setGuardados(null); setBorrador({}); setMsg(''); setErr(''); cargar() }, [u.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const valorGuardado = (ruta) => (guardados && ruta in guardados ? (guardados[ruta] ? 'permitir' : 'denegar') : 'rol')
  const valor = (ruta) => (ruta in borrador ? borrador[ruta] : valorGuardado(ruta))
  const mapaFinal = useMemo(() => {
    const m = { ...(guardados || {}) }
    Object.entries(borrador).forEach(([r, v]) => { if (v === 'rol') delete m[r]; else m[r] = v === 'permitir' })
    return m
  }, [guardados, borrador])
  const ctxRol = { roles: rolesU, perms, userPerms: {} }
  const ctxFinal = { roles: rolesU, perms, userPerms: mapaFinal }
  const nBorrador = Object.keys(borrador).filter((r) => borrador[r] !== valorGuardado(r)).length
  const nPropios = Object.keys(mapaFinal).length

  function cambiarUno(ruta, v) {
    setBorrador((b) => {
      const n = { ...b }
      if (v === valorGuardado(ruta)) delete n[ruta]; else n[ruta] = v
      return n
    })
  }
  // Niveles de Cuentas de Instagram: «Permitir» gestión total abre también «ver con contraseñas» y «solo ver»; «Denegar» solo ver cierra los de arriba
  function cambiar(ruta, v) {
    setMsg('')
    cambiarUno(ruta, v)
    if (v === 'rol') return
    // Si se le da algo de dentro de un apartado, se le permite también el apartado (si no podría gestionarlo sin poder entrar)
    if (v === 'permitir') {
      const padre = SECTIONS.flatMap((sec) => sec.items).find((it) => (HIJOS[it.to] || []).some((h) => h.to === ruta))
      if (padre && !puedeVerPersona(ctxFinal, padre.to, padre.roles)) cambiarUno(padre.to, 'permitir')
    }
    const hermanos = HIJOS['/instagram'] || []
    const it = hermanos.find((x) => x.to === ruta)
    const otros = (v === 'permitir' ? it?.requiere : it?.dependen) || []
    otros.forEach((to) => {
      const o = hermanos.find((x) => x.to === to)
      if (o && puedeHijoPersona(ctxFinal, '/instagram', o) !== (v === 'permitir')) cambiarUno(to, v)
    })
  }

  async function guardar() {
    setBusy(true); setMsg(''); setErr('')
    const subir = [], borrar = []
    Object.entries(borrador).forEach(([ruta, v]) => {
      if (v === valorGuardado(ruta)) return
      if (v === 'rol') borrar.push(ruta); else subir.push({ user_id: u.id, ruta, permitido: v === 'permitir' })
    })
    let error = null
    if (subir.length) ({ error } = await supabase.from('user_permissions').upsert(subir, { onConflict: 'user_id,ruta' }))
    if (!error && borrar.length) ({ error } = await supabase.from('user_permissions').delete().eq('user_id', u.id).in('ruta', borrar))
    setBusy(false)
    if (error) { setErr(SIN_SQL.test(error.message || '') ? 'Falta ejecutar el SQL 171 en Supabase (permisos individuales).' : 'No se pudieron guardar los cambios: ' + error.message); return }
    await cargar(); setBorrador({}); onCambio?.()
    setMsg(`✓ ${subir.length + borrar.length} ${subir.length + borrar.length === 1 ? 'cambio guardado' : 'cambios guardados'}. Se aplican la próxima vez que ${u.full_name?.split(' ')[0] || 'la persona'} abra o recargue el CRM.`)
  }

  async function quitarTodos() {
    if (!confirm(`¿Quitar todos los permisos individuales de ${u.full_name}? Volverá a tener solo los de su rol.`)) return
    setBusy(true); setMsg(''); setErr('')
    const { error } = await supabase.from('user_permissions').delete().eq('user_id', u.id)
    setBusy(false)
    if (error) { setErr('No se pudo: ' + error.message); return }
    await cargar(); setBorrador({}); onCambio?.(); setMsg('✓ Permisos individuales quitados.')
  }

  const aplica = (it) => !(it.soloRoles && !it.soloRoles.some((r) => rolesU.includes(r)))
  // Apartados en los que se le ha dado algo suelto (pestaña, dato o acción) pero la persona no puede entrar al apartado
  const sinAcceso = SECTIONS.flatMap((sec) => sec.items).filter((it) => {
    if (puedeVerPersona(ctxFinal, it.to, it.roles) || !aplica(it)) return false
    return (HIJOS[it.to] || []).some((h) => valor(h.to) === 'permitir')
  })


  function fila({ it, segun, final, atenuado }) {
    const noAplica = !aplica(it)
    const v = valor(it.to)
    const fijo = it.to === '/'
    const cambiado = v !== 'rol'
    return (
      <>
        <td className="px-3 py-2 text-center text-xs" style={{ color: 'var(--text-muted)', opacity: atenuado ? 0.5 : 1 }}>{noAplica ? '—' : segun ? 'Sí' : 'No'}</td>
        <td className="px-3 py-2" style={{ opacity: atenuado ? 0.5 : 1 }}>
          {fijo ? <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Lo ven todos</span> : noAplica ? (
            <span className="text-xs" style={{ color: 'var(--text-muted)' }} title={'Solo funciona para ' + (it.soloRoles || []).join(' / ')}>No aplica a sus roles</span>
          ) : (
            <select value={v} onChange={(e) => cambiar(it.to, e.target.value)} data-permiso-persona={it.to} aria-label={`${it.label} para ${u.full_name}`}
              className="px-2 py-1 rounded-md text-xs outline-none"
              style={{ background: cambiado ? 'var(--accent-soft)' : 'var(--panel-alt)', border: `1px solid ${cambiado ? 'var(--accent)' : 'var(--border)'}`, color: 'var(--text)' }}>
              <option value="rol">Según su rol ({segun ? 'sí' : 'no'})</option>
              <option value="permitir">Permitir</option>
              <option value="denegar">Denegar</option>
            </select>
          )}
        </td>
        <td className="px-3 py-2 text-center text-sm font-medium" style={{ color: noAplica ? 'var(--text-muted)' : final ? 'var(--success)' : 'var(--danger)', opacity: atenuado ? 0.5 : 1 }} data-resultado-persona={it.to}>
          {noAplica ? '—' : final ? '✓ Sí' : '✗ No'}
        </td>
      </>
    )
  }

  return (
    <Panel className="p-5 mb-4" data-permisos-persona={u.id}>
      <div className="flex items-start justify-between gap-3 flex-wrap mb-2">
        <p className="text-sm font-medium">Permisos individuales · {u.full_name}</p>
        <button type="button" onClick={onClose} className="text-xs underline" style={{ color: 'var(--text-muted)' }}>Cerrar</button>
      </div>
      {esAdminU ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Esta persona es <strong>admin</strong>: siempre lo ve todo, no se le pueden limitar los apartados.</p>
      ) : guardados === null ? <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p> : (
        <>
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
            Por cada apartado, deja <strong>«Según su rol»</strong> (lo que ya le toca) o ponle <strong>Permitir</strong> / <strong>Denegar</strong> solo a esta persona: lo individual manda sobre el rol.
            Al permitirle un apartado se abren también sus pestañas habituales; las que tengan restricción propia (credenciales, acciones, datos) hay que darlas una a una en el desplegable.
            Esto decide qué ve en el menú y a qué apartados entra; los datos siguen protegidos por la base de datos (si le das un apartado cuyos datos su rol no puede leer, lo verá vacío).
            Roles de esta persona: <strong>{rolesU.join(', ') || '—'}</strong>. {nPropios > 0 ? <>Tiene <strong>{nPropios}</strong> {nPropios === 1 ? 'permiso propio' : 'permisos propios'}.</> : 'Ahora mismo no tiene permisos propios.'}
          </p>
          {sinAcceso.length > 0 && (
            <p className="text-xs mb-3 px-3 py-2 rounded-md" style={{ border: '1px solid var(--danger)', color: 'var(--danger)' }} data-aviso-sin-acceso>
              ⚠ Le has dado permisos dentro de {sinAcceso.map((it) => `«${it.label}»`).join(', ')}, pero esa persona NO puede entrar a {sinAcceso.length === 1 ? 'ese apartado' : 'esos apartados'}. Ponle también «Permitir» en {sinAcceso.length === 1 ? 'el apartado' : 'los apartados'}.
            </p>
          )}
          <div className="flex gap-2 mb-3 flex-wrap">
            <Button variant="ghost" onClick={() => setAbiertos({ ...Object.fromEntries(conHijos.map((r) => [r, true])), ...Object.fromEntries(conHijos.flatMap((r) => (HIJOS[r] || []).filter((h) => h.grupo).map((h) => [`g:${r}:${h.grupo}`, true]))) })}>Desplegar todo</Button>
            <Button variant="ghost" onClick={() => setAbiertos({})}>Plegar todo</Button>
            {Object.keys(guardados).length > 0 && <Button variant="ghost" onClick={quitarTodos} disabled={busy} data-quitar-todos-persona>Quitar todos los permisos individuales</Button>}
          </div>
          <ScrollSuperior className="rounded-md" style={{ border: '1px solid var(--border)' }}>
            <table className="w-full text-sm">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-muted)' }}>Apartado</th>
                  <th className="px-3 py-2 font-medium text-center" style={{ color: 'var(--text-muted)' }}>Por su rol</th>
                  <th className="px-3 py-2 font-medium" style={{ color: 'var(--text-muted)', textAlign: 'left' }}>Para esta persona</th>
                  <th className="px-3 py-2 font-medium text-center" style={{ color: 'var(--text-muted)' }}>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {SECTIONS.map((sec) => (
                  <Fragment key={sec.id}>
                    <tr style={{ background: 'var(--panel-alt)' }}><td colSpan={4} className="px-4 py-1.5 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{sec.label || 'General'}</td></tr>
                    {sec.items.map((it) => {
                      const hijos = HIJOS[it.to] || []
                      const abierto = !!abiertos[it.to]
                      const segun = puedeVerPersona(ctxRol, it.to, it.roles), final = puedeVerPersona(ctxFinal, it.to, it.roles)
                      const nProp = hijos.filter((h) => valor(h.to) !== 'rol').length
                      return (
                        <Fragment key={it.to}>
                          <tr style={{ borderBottom: '1px solid var(--border)', background: valor(it.to) !== 'rol' ? 'color-mix(in srgb, var(--accent-soft) 40%, transparent)' : undefined }} data-apartado-persona={it.to}>
                            <td className="px-4 py-2">
                              {hijos.length ? (
                                <button type="button" onClick={() => setAbiertos((a) => ({ ...a, [it.to]: !a[it.to] }))} className="inline-flex items-center gap-2 text-left" aria-expanded={abierto} data-desplegar-persona={it.to}>
                                  <span style={{ color: 'var(--accent)', display: 'inline-block', width: 12 }}>{abierto ? '▾' : '▸'}</span>
                                  <span>{it.label}</span>
                                  <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: 'var(--panel-alt)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>{hijos.length}{nProp ? ` · ${nProp} propio${nProp === 1 ? '' : 's'}` : ''}</span>
                                </button>
                              ) : it.label}
                            </td>
                            {fila({ it, segun, final })}
                          </tr>
                          {abierto && hijos.map((h, i) => {
                            // Un permiso de dentro solo cuenta si la persona puede entrar al apartado
                            const sg = puedeHijoPersona(ctxRol, it.to, h) && segun, fn = puedeHijoPersona(ctxFinal, it.to, h) && final
                            const filaHijo = (
                              <tr key={h.to} style={{ borderBottom: '1px solid var(--border)', background: valor(h.to) !== 'rol' ? 'color-mix(in srgb, var(--accent-soft) 40%, transparent)' : 'color-mix(in srgb, var(--panel-alt) 55%, transparent)' }} data-hijo-persona={h.to}>
                                <td className="py-2 pr-4" style={{ paddingLeft: h.grupo ? 76 : 44 }}>
                                  <span className="text-xs mr-2 px-1.5 py-0.5 rounded" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>{ETIQUETA_TIPO[h.tipo] || 'Permiso'}</span>{h.label}
                                </td>
                                {fila({ it: h, segun: sg, final: fn, atenuado: !final })}
                              </tr>
                            )
                            if (!h.grupo) return filaHijo
                            const claveG = `g:${it.to}:${h.grupo}`
                            const abiertoG = !!abiertos[claveG]
                            const primero = hijos[i - 1]?.grupo !== h.grupo
                            const delGrupo = hijos.filter((x) => x.grupo === h.grupo)
                            const nPropG = delGrupo.filter((x) => valor(x.to) !== 'rol').length
                            const ef = (t) => { const x = delGrupo.find((d) => d.tipo === t); return x ? puedeHijoPersona(ctxFinal, it.to, x) && final : false }
                            const nivel = nombreNivelIG({ ver: ef('pestana'), pass: ef('dato') || ef('accion'), gest: ef('accion') })
                            return (
                              <Fragment key={h.to}>
                                {primero && (
                                  <tr style={{ borderBottom: '1px solid var(--border)', background: nPropG ? 'color-mix(in srgb, var(--accent-soft) 40%, transparent)' : 'color-mix(in srgb, var(--panel-alt) 80%, transparent)' }} data-grupo-persona={claveG}>
                                    <td className="py-2 pr-4" style={{ paddingLeft: 44 }}>
                                      <button type="button" onClick={() => setAbiertos((a) => ({ ...a, [claveG]: !a[claveG] }))} className="inline-flex items-center gap-2 text-left" data-desplegar-grupo-persona={claveG} aria-expanded={abiertoG}>
                                        <span style={{ color: 'var(--accent)', display: 'inline-block', width: 12 }}>{abiertoG ? '▾' : '▸'}</span>
                                        <span className="font-medium">{h.grupoLabel}</span>
                                        <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: 'var(--panel-alt)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>{delGrupo.length}{nPropG ? ` · ${nPropG} propio${nPropG === 1 ? '' : 's'}` : ''}</span>
                                      </button>
                                    </td>
                                    <td colSpan={3} className="px-3 py-2 text-xs" style={{ color: nivel === 'Sin acceso' ? 'var(--text-muted)' : 'var(--text)' }} data-resumen-grupo-persona={claveG}>Nivel actual: <strong>{nivel}</strong></td>
                                  </tr>
                                )}
                                {abiertoG && filaHijo}
                              </Fragment>
                            )
                          })}
                        </Fragment>
                      )
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </ScrollSuperior>
        </>
      )}
      {err && <p className="text-sm mt-3" style={{ color: 'var(--danger)' }} data-permisos-error>{err}</p>}
      {msg && <p className="text-sm mt-3" style={{ color: 'var(--success)' }}>{msg}</p>}
      {nBorrador > 0 && (
        <div className="sticky bottom-3 z-20 mt-4 flex items-center gap-3 flex-wrap rounded-lg px-4 py-3" data-barra-guardar-persona style={{ background: 'var(--panel)', border: '1px solid var(--accent)', boxShadow: '0 4px 16px rgba(0,0,0,.35)' }}>
          <span className="text-sm">Tienes <strong>{nBorrador}</strong> {nBorrador === 1 ? 'cambio' : 'cambios'} sin guardar.</span>
          <Button onClick={guardar} disabled={busy} data-guardar-permisos-persona>{busy ? 'Guardando…' : 'Guardar cambios'}</Button>
          <Button variant="ghost" onClick={() => { setBorrador({}); setMsg('') }} disabled={busy}>Descartar</Button>
        </div>
      )}
    </Panel>
  )
}
