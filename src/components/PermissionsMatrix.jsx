import { Fragment, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { SECTIONS, ROLES_EDITABLES, HIJOS, nombreNivelIG } from '../lib/navigation'
import { Panel, Button } from './ui'

// Tabla de permisos: cada fila es un apartado del CRM y cada columna un rol.
// Solo la ve el admin. Los cambios se acumulan y se aplican al pulsar «Guardar cambios».
export default function PermissionsMatrix() {
  const { perms, refreshPermissions } = useAuth()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [borrador, setBorrador] = useState({}) // { 'rol|ruta': { rol, item, valor } } cambios aún sin guardar
  const [abiertos, setAbiertos] = useState({}) // apartados desplegados: { ruta: true }
  const alternar = (ruta) => setAbiertos((a) => ({ ...a, [ruta]: !a[ruta] }))
  const conHijos = Object.keys(HIJOS).filter((r) => HIJOS[r].length)

  // Valor por defecto de un permiso para un rol: el de siempre, o el de la clave antigua (`alt`) si el admin ya la había tocado
  const defecto = (rol, item) => {
    if (item.alt && (rol + '|' + item.alt) in perms) return perms[rol + '|' + item.alt]
    return item.roles.includes(rol)
  }
  const efectivo = (rol, item) => {
    const k = rol + '|' + item.to
    if (k in borrador) return borrador[k].valor
    return k in perms ? perms[k] : defecto(rol, item)
  }
  const personalizado = (rol, item) => {
    const k = rol + '|' + item.to
    if (k in borrador) return borrador[k].valor !== defecto(rol, item)
    return k in perms && perms[k] !== defecto(rol, item)
  }

  // Marca el cambio en el borrador; si vuelve a coincidir con lo ya guardado, se quita del borrador
  function cambiarUno(rol, item, valor) {
    const k = rol + '|' + item.to
    const guardado = k in perms ? perms[k] : defecto(rol, item)
    setBorrador((b) => {
      const n = { ...b }
      if (valor === guardado) delete n[k]; else n[k] = { rol, item, valor }
      return n
    })
  }
  // Niveles de Cuentas de Instagram: al marcar «gestión total» se marcan también «ver con contraseñas» y «solo ver»; al quitar «solo ver» se quitan los de arriba
  function cambiar(rol, item, valor) {
    setMsg('')
    cambiarUno(rol, item, valor)
    // Si se da cualquier permiso de dentro de un apartado, el apartado se abre solo (no tiene sentido poder gestionarlo sin poder entrar)
    const padre = valor ? PADRE[item.to] : null
    if (padre && !efectivo(rol, padre)) cambiarUno(rol, padre, true)
    const hermanos = HIJOS['/instagram'] || []
    const otros = (valor ? item.requiere : item.dependen) || []
    otros.forEach((to) => { const o = hermanos.find((x) => x.to === to); if (o && efectivo(rol, o) !== valor) cambiarUno(rol, o, valor) })
  }

  async function guardar() {
    setBusy(true); setMsg('')
    const cambios = Object.values(borrador)
    const subir = cambios.filter((c) => c.valor !== defecto(c.rol, c.item)).map((c) => ({ role: c.rol, ruta: c.item.to, permitido: c.valor }))
    const borrar = cambios.filter((c) => c.valor === defecto(c.rol, c.item)) // vuelven al valor por defecto: se borra la excepción
    let error = null
    if (subir.length) ({ error } = await supabase.from('role_permissions').upsert(subir, { onConflict: 'role,ruta' }))
    for (const c of borrar) {
      if (error) break
      ;({ error } = await supabase.from('role_permissions').delete().eq('role', c.rol).eq('ruta', c.item.to))
    }
    setBusy(false)
    if (error) { setMsg('No se pudieron guardar los cambios. ¿Has ejecutado la migración 38?'); return }
    await refreshPermissions()
    setBorrador({})
    setMsg(`✓ ${cambios.length} ${cambios.length === 1 ? 'cambio guardado' : 'cambios guardados'}.`)
  }

  async function restablecer() {
    if (!confirm('¿Volver a los permisos por defecto de todos los roles? Se borran todos tus cambios.')) return
    setBorrador({})
    setBusy(true)
    const { error } = await supabase.from('role_permissions').delete().neq('ruta', '')
    setBusy(false)
    if (error) { setMsg('No se pudo restablecer.'); return }
    await refreshPermissions()
    setMsg('Permisos restablecidos.')
  }

  const hayCambios = Object.keys(perms).length > 0
  const nBorrador = Object.keys(borrador).length

  return (
    <div>
      <Panel className="p-4 mb-4">
        <p className="text-sm mb-1"><strong>Qué apartados ve cada rol.</strong> Marca o desmarca y pulsa «Guardar cambios» para aplicarlo. El admin siempre lo ve todo.</p>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Esto decide qué aparece en el menú y a qué apartados se puede entrar. Los datos de cada apartado siguen protegidos por la base de datos: si das acceso a un apartado cuyos datos ese rol no puede leer, lo verá vacío.
        </p>
      </Panel>

      <Panel className="p-4 mb-4" data-aviso-modelos>
        <p className="text-sm"><strong>Modelos.</strong> Por defecto una modelo solo ve «Planificaciones» y «Mi perfil». Marca la columna <strong>Modelo</strong> en los apartados que quieras darle (por ejemplo Anuncios, Fechas importantes o Recursos). Entrará en el apartado, pero si la base de datos no le permite leer esos datos lo verá vacío: dímelo y se lo abro apartado por apartado.</p>
      </Panel>

      <Panel className="p-4 mb-4">
        <p className="text-sm"><strong>Dentro de cada apartado</strong> hay un desplegable <span style={{ color: 'var(--accent)' }}>▸</span> con sus pestañas, datos y acciones (por ejemplo, en Cuentas de Instagram: Métricas de perfil, Stock mails, ver contraseñas, 2FA…). Despliégalo para dar o quitar cada cosa por separado. Si un rol no tiene el apartado, sus permisos de dentro no le sirven de nada (salen atenuados).</p>
        <div className="flex gap-2 mt-3">
          <Button variant="ghost" onClick={() => setAbiertos(Object.fromEntries(conHijos.map((r) => [r, true])))} data-expandir-todo>Desplegar todo</Button>
          <Button variant="ghost" onClick={() => setAbiertos({})} data-contraer-todo>Plegar todo</Button>
        </div>
      </Panel>

      <Panel>
        {/* En pantallas anchas no se recorta en vertical (overflow-x: clip) para que la cabecera con los roles se quede fija al bajar; en móvil se desliza de lado */}
        <div className="overflow-x-auto md:overflow-x-clip" data-tabla-permisos>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left px-4 py-3 font-medium" style={{ color: 'var(--text-muted)', ...CABECERA_FIJA }} data-cabecera-fija>Apartado</th>
                {ROLES_TABLA.map((r) => (
                  <th key={r.id} className="px-3 py-3 font-medium text-center" style={{ color: 'var(--text-muted)', minWidth: 90, ...CABECERA_FIJA }} data-cabecera-fija>{r.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SECTIONS.map((sec) => ({ ...sec, items: sec.items.filter((it) => !it.soloModelo) })).filter((sec) => sec.items.length).map((sec) => (
                <SeccionFilas key={sec.id} sec={sec} efectivo={efectivo} personalizado={personalizado} cambiar={cambiar} abiertos={abiertos} alternar={alternar} />
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel className="mt-4" data-bloque-modelos>
        <div className="px-4 pt-4 pb-2">
          <p className="text-sm"><strong>Permisos de las modelos</strong></p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Las modelos no están en la tabla de arriba: lo que pueden ver se decide solo aquí. Salen sus apartados y cualquier otro al que ya se les hubiera dado acceso.</p>
        </div>
        <table className="w-full text-sm">
          <thead><tr style={{ borderBottom: '1px solid var(--border)' }}>
            <th className="text-left px-4 py-2 font-medium" style={{ color: 'var(--text-muted)' }}>Apartado</th>
            <th className="px-3 py-2 font-medium text-center" style={{ color: 'var(--text-muted)', minWidth: 90 }}>{ROL_MODELO.label}</th>
          </tr></thead>
          <tbody>
            {SECTIONS.flatMap((sec) => sec.items).filter((it) => it.roles.includes('modelo') || ('modelo|' + it.to) in perms).map((it) => (
              <tr key={it.to} style={{ borderBottom: '1px solid var(--border)' }} data-apartado-modelo={it.to}>
                <td className="px-4 py-2">{it.label}{it.soloModelo ? <span className="text-xs ml-2" style={{ color: 'var(--text-muted)' }}>(solo para modelos)</span> : null}</td>
                <CasillaPermiso item={it} rol={ROL_MODELO} on={efectivo('modelo', it)} cambiar={cambiar} />
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      {nBorrador > 0 && (
        <div className="sticky bottom-3 z-20 mt-4 flex items-center gap-3 flex-wrap rounded-lg px-4 py-3" data-barra-guardar style={{ background: 'var(--panel)', border: '1px solid var(--accent)', boxShadow: '0 4px 16px rgba(0,0,0,.35)' }}>
          <span className="text-sm">Tienes <strong>{nBorrador}</strong> {nBorrador === 1 ? 'cambio' : 'cambios'} sin guardar.</span>
          <Button onClick={guardar} disabled={busy} data-guardar-permisos>{busy ? 'Guardando…' : 'Guardar cambios'}</Button>
          <Button variant="ghost" onClick={() => { setBorrador({}); setMsg('') }} disabled={busy} data-descartar-permisos>Descartar</Button>
        </div>
      )}

      <div className="flex items-center gap-3 mt-4">
        {hayCambios && <Button variant="ghost" onClick={restablecer} disabled={busy}>Restablecer valores por defecto</Button>}
        {msg && <span className="text-sm" style={{ color: 'var(--text-muted)' }}>{msg}</span>}
      </div>
    </div>
  )
}

// La tabla general solo lleva los roles del equipo; los permisos de las modelos van en su propio bloque
const ROLES_TABLA = ROLES_EDITABLES.filter((r) => r.id !== 'modelo')
const ROL_MODELO = ROLES_EDITABLES.find((r) => r.id === 'modelo')

// Apartado al que pertenece cada permiso interno (pestañas, datos y acciones)
const PADRE = Object.fromEntries(SECTIONS.flatMap((sec) => sec.items).flatMap((it) => (HIJOS[it.to] || []).map((h) => [h.to, it])))

// Cabecera de la tabla: se queda pegada arriba al bajar, con fondo opaco para que no se transparenten las filas
const CABECERA_FIJA = { position: 'sticky', top: 0, zIndex: 20, background: 'var(--panel)', boxShadow: 'inset 0 -1px 0 var(--border)' }

const ETIQUETA_TIPO = { pestana: 'Pestaña', dato: 'Dato', accion: 'Acción' }

function CasillaPermiso({ item, rol, on, fijo: fijoProp, cambiar, atenuado }) {
  const noAplica = item.soloRoles && !item.soloRoles.includes(rol.id)   // p. ej. pestañas que solo funcionan para managers
  const fijo = fijoProp || noAplica
  on = noAplica ? false : on
  return (
    <td className="px-3 py-2 text-center" style={atenuado ? { opacity: 0.45 } : undefined}>
      <label className="inline-flex items-center gap-1 cursor-pointer" title={noAplica ? 'Esta pestaña solo funciona para ' + item.soloRoles.join(' / ') : fijo ? 'El panel general lo ven todos' : atenuado ? 'Este rol no tiene el apartado, así que no le sirve' : ''}>
        <input
          type="checkbox"
          checked={on}
          disabled={fijo}
          onChange={(e) => cambiar(rol.id, item, e.target.checked)}
          style={{ width: 18, height: 18, accentColor: 'var(--accent)' }}
          aria-label={`${item.label} para ${rol.label}`}
          data-permiso={item.to}
          data-rol={rol.id}
        />
      </label>
    </td>
  )
}

function SeccionFilas({ sec, efectivo, personalizado, cambiar, abiertos, alternar }) {
  return (
    <>
      <tr style={{ background: 'var(--panel-alt)' }}>
        <td colSpan={ROLES_TABLA.length + 1} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
          {sec.label || 'General'}
        </td>
      </tr>
      {sec.items.map((item) => {
        const fijo = item.to === '/'
        const hijos = HIJOS[item.to] || []
        const abierto = !!abiertos[item.to]
        // Un permiso de dentro solo cuenta si el rol tiene el apartado: si no, se ve desmarcado (antes salían marcados, p. ej. las modelos, sin que nadie se lo hubiera dado)
        const mostrado = (rolId, h) => efectivo(rolId, h) && efectivo(rolId, item)
        const nPers = hijos.reduce((a, h) => a + ROLES_TABLA.filter((r) => personalizado(r.id, h)).length, 0)
        return (
          <FilaApartado key={item.to}>
            <tr style={{ borderBottom: '1px solid var(--border)' }} data-apartado={item.to}>
              <td className="px-4 py-2">
                {hijos.length ? (
                  <button type="button" onClick={() => alternar(item.to)} className="inline-flex items-center gap-2 text-left" data-desplegar={item.to} aria-expanded={abierto}>
                    <span style={{ color: 'var(--accent)', display: 'inline-block', width: 12 }}>{abierto ? '▾' : '▸'}</span>
                    <span>{item.label}</span>
                    <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: 'var(--panel-alt)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>{hijos.length} {hijos.length === 1 ? 'permiso' : 'permisos'}{nPers ? ` · ${nPers} cambiado${nPers === 1 ? '' : 's'}` : ''}</span>
                  </button>
                ) : item.label}
              </td>
              {ROLES_TABLA.map((r) => {
                // El panel general lo ven todos los roles del equipo; las modelos no tienen panel general (entran directas a sus planificaciones)
                return <CasillaPermiso key={r.id} item={item} rol={r} on={fijo ? true : efectivo(r.id, item)} fijo={fijo} cambiar={cambiar} />
              })}
            </tr>
            {abierto && hijos.map((h, i) => {
              const filaHijo = (
                <tr key={h.to} style={{ borderBottom: '1px solid var(--border)', background: 'color-mix(in srgb, var(--panel-alt) 55%, transparent)' }} data-hijo={h.to}>
                  <td className="py-2 pr-4" style={{ paddingLeft: h.grupo ? 76 : 44 }}>
                    <span className="text-xs mr-2 px-1.5 py-0.5 rounded" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>{ETIQUETA_TIPO[h.tipo] || 'Permiso'}</span>{h.label}
                  </td>
                  {ROLES_TABLA.map((r) => <CasillaPermiso key={r.id} item={h} rol={r} on={mostrado(r.id, h)} cambiar={cambiar} atenuado={!efectivo(r.id, item)} />)}
                </tr>
              )
              if (!h.grupo) return filaHijo
              const claveG = `g:${item.to}:${h.grupo}`
              const abiertoG = !!abiertos[claveG]
              const primero = hijos[i - 1]?.grupo !== h.grupo
              const delGrupo = hijos.filter((x) => x.grupo === h.grupo)
              return (
                <Fragment key={h.to}>
                  {primero && (
                    <tr style={{ borderBottom: '1px solid var(--border)', background: 'color-mix(in srgb, var(--panel-alt) 80%, transparent)' }} data-grupo={claveG}>
                      <td className="py-2 pr-4" style={{ paddingLeft: 44 }}>
                        <button type="button" onClick={() => alternar(claveG)} className="inline-flex items-center gap-2 text-left" data-desplegar-grupo={claveG} aria-expanded={abiertoG}>
                          <span style={{ color: 'var(--accent)', display: 'inline-block', width: 12 }}>{abiertoG ? '▾' : '▸'}</span>
                          <span className="font-medium">{h.grupoLabel}</span>
                          <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: 'var(--panel-alt)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>{delGrupo.length} permisos</span>
                        </button>
                      </td>
                      {ROLES_TABLA.map((r) => {
                        const ef = (t) => { const x = delGrupo.find((d) => d.tipo === t); return x ? mostrado(r.id, x) : false }
                        const nivel = nombreNivelIG({ ver: ef('pestana'), pass: ef('dato') || ef('accion'), gest: ef('accion') })
                        return <td key={r.id} className="px-2 py-2 text-center text-xs" style={{ color: nivel === 'Sin acceso' ? 'var(--text-muted)' : 'var(--text)' }} data-resumen-grupo={`${claveG}:${r.id}`}>{nivel}</td>
                      })}
                    </tr>
                  )}
                  {abiertoG && filaHijo}
                </Fragment>
              )
            })}
          </FilaApartado>
        )
      })}
    </>
  )
}

// Fragmento con clave para agrupar la fila del apartado y sus hijos
function FilaApartado({ children }) { return <>{children}</> }
