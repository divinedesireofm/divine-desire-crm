import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { Button } from './ui'

// «Cuentas sin hoja»: cuentas del General que ya NO están en Cuentas propias ni en Cuentas de modelos
// (por ejemplo, las que se borraron de esas hojas antes de que el borrado se reflejara en el General).
// Nada se borra solo: se listan, eliges cuáles y confirmas.
const norm = (t) => String(t ?? '').trim().replace(/^@+/, '').toLowerCase()

export default function CuentasHuerfanas({ accounts, onCambiado }) {
  const [abierto, setAbierto] = useState(false)
  const [lista, setLista] = useState([])
  const [marcadas, setMarcadas] = useState(new Set())
  const [cargando, setCargando] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [msg, setMsg] = useState(null)

  async function abrir() {
    setAbierto(true); setCargando(true); setMsg(null); setMarcadas(new Set())
    const hojas = []
    for (const t of ['ig_cuentas_propias', 'ig_cuentas_modelos']) {
      const { data, error } = await supabase.from(t).select('usuario, cuenta_id').limit(10000)
      if (error) { setMsg({ tipo: 'error', texto: `No se pudo leer ${t}: ${error.message}. No se puede comparar con seguridad.` }); setLista([]); setCargando(false); return }
      hojas.push(...(data || []))
    }
    const ids = new Set(hojas.map((r) => r.cuenta_id).filter(Boolean))
    const nombres = new Set(hojas.map((r) => norm(r.usuario)).filter(Boolean))
    setLista((accounts || []).filter((a) => !a.archivada && !ids.has(a.id) && !nombres.has(norm(a.username))))
    setCargando(false)
  }

  const alternar = (id) => setMarcadas((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })

  async function eliminar() {
    if (!marcadas.size) return
    if (!confirm(`¿Eliminar ${marcadas.size} cuenta(s) del General?\n\nNo están en Cuentas propias ni en Cuentas de modelos. No se puede deshacer.`)) return
    setTrabajando(true); setMsg(null)
    const fallos = []; let hechas = 0
    for (const a of lista.filter((x) => marcadas.has(x.id))) {
      const { error } = await supabase.from('instagram_accounts').delete().eq('id', a.id)
      if (error) fallos.push(`@${a.username}: ${error.message}`); else hechas++
    }
    setTrabajando(false)
    setLista((p) => p.filter((a) => !marcadas.has(a.id) || fallos.some((f) => f.startsWith('@' + a.username + ':'))))
    setMarcadas(new Set())
    setMsg({ tipo: fallos.length ? 'error' : 'ok', texto: `${hechas} cuenta(s) eliminada(s) del General.${fallos.length ? ' No se pudieron borrar (tienen datos asociados; mejor «Dar de baja»): ' + fallos.join(' · ') : ''}` })
    onCambiado && onCambiado()
  }

  return (
    <>
      <Button variant="ghost" onClick={abrir} data-huerfanas-abrir title="Cuentas del General que ya no están en Cuentas propias ni en Cuentas de modelos">🧹 Cuentas sin hoja</Button>
      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.65)' }} onClick={() => setAbierto(false)} data-huerfanas>
          <div onClick={(e) => e.stopPropagation()} className="rounded-xl p-5 w-full" style={{ maxWidth: 640, maxHeight: '85vh', overflow: 'auto', background: 'var(--panel)', border: '1px solid var(--border)' }}>
            <h3 className="font-semibold mb-1">Cuentas del General que no están en Cuentas propias ni de modelos</h3>
            <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Marca las que quieras quitar del General (por ejemplo, las que borraste de Cuentas propias y se quedaron aquí). Revísalas antes: también aparecen las que nunca se añadieron a esas hojas.</p>
            {cargando ? <p className="text-sm">Comparando…</p> : lista.length === 0 ? <p className="text-sm" data-huerfanas-vacio style={{ color: 'var(--success)' }}>No hay ninguna: todas las cuentas del General están en Cuentas propias o de modelos.</p> : (
              <>
                <div className="flex gap-3 mb-2 text-xs">
                  <button type="button" className="underline" data-huerfanas-todas onClick={() => setMarcadas(new Set(lista.map((a) => a.id)))}>Marcar todas ({lista.length})</button>
                  <button type="button" className="underline" onClick={() => setMarcadas(new Set())}>Quitar marcas</button>
                </div>
                <div style={{ border: '1px solid var(--border)', borderRadius: 8 }}>
                  {lista.map((a) => (
                    <label key={a.id} data-huerfana={a.username} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer" style={{ borderBottom: '1px solid var(--border)' }}>
                      <input type="checkbox" checked={marcadas.has(a.id)} onChange={() => alternar(a.id)} />
                      <span className="font-medium">@{a.username}</span>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{a.models?.stage_name || 'sin modelo'}{a.estado_cuenta ? ` · ${a.estado_cuenta}` : ''}</span>
                    </label>
                  ))}
                </div>
              </>
            )}
            {msg && <p className="text-sm mt-3" data-huerfanas-msg style={{ color: msg.tipo === 'error' ? 'var(--danger)' : 'var(--success)' }}>{msg.texto}</p>}
            <div className="flex justify-end gap-2 mt-4">
              <Button variant="ghost" onClick={() => setAbierto(false)}>Cerrar</Button>
              {lista.length > 0 && <Button onClick={eliminar} disabled={!marcadas.size || trabajando} data-huerfanas-eliminar>{trabajando ? 'Eliminando…' : `Eliminar marcadas (${marcadas.size})`}</Button>}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
