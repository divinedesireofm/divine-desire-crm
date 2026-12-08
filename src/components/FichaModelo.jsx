import { useLayoutEffect, useRef, useState } from 'react'
import { textoLibre, textoDesdeAntigua, hayFichaAntigua, tieneFicha, textoFicha } from '../lib/fichaModelo'
import { Button } from './ui'

const lbl = { color: 'var(--text-muted)' }
const hoja = { background: 'var(--panel)', border: '1px solid var(--border)', color: 'var(--text)' }
const PISTA = 'Hoja en blanco: escribe aquí lo que quieras y ponlo como prefieras (datos personales, gustos, qué contenido hace, qué hay que evitar con los clientes, notas…).'

// Ficha general de una modelo: una hoja en blanco para rellenar a gusto.
// Se ve en lectura para todo el equipo y el admin (o la propia modelo) la edita aquí mismo.
export default function FichaModelo({ modelo, datos, canEdit, onGuardar, onCerrar, propia = false }) {
  const guardado = textoLibre(datos)
  const antigua = !guardado.trim() && hayFichaAntigua(datos)          // ficha hecha con el formato antiguo por campos
  const visible = guardado.trim() ? guardado : (antigua ? textoDesdeAntigua(datos) : '')
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [err, setErr] = useState('')
  const [copiado, setCopiado] = useState(false)
  const area = useRef(null)
  const sucio = editando && texto !== visible

  // La hoja crece con lo que se escribe (sin barra de scroll interna)
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.max(320, el.scrollHeight + 2) + 'px'
  }, [texto, editando])

  function empezar() { setTexto(visible); setErr(''); setEditando(true) }
  async function guardar(e) {
    e?.preventDefault()
    if (guardando) return
    setGuardando(true); setErr('')
    const limpio = { ...(datos || {}) }          // se conserva lo antiguo tal cual; solo cambia el texto libre
    const t = texto.replace(/\s+$/, '')
    if (t.trim()) limpio.texto = t; else delete limpio.texto
    const r = await onGuardar(limpio)
    setGuardando(false)
    if (r?.error) { setErr(r.error); return }
    setEditando(false)
  }
  const salir = (fn) => () => { if (sucio && !confirm('Tienes cambios sin guardar en la ficha. ¿Salir y perderlos?')) return; fn() }
  async function copiar() {
    try { await navigator.clipboard.writeText(textoFicha(modelo.stage_name, datos)) } catch { /* sin portapapeles */ }
    setCopiado(true); setTimeout(() => setCopiado(false), 1500)
  }

  return (
    <div className="p-5" style={{ background: 'var(--panel-alt)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <p className="font-medium">Ficha general · {modelo.stage_name}</p>
          <p className="text-xs" style={lbl}>Información que no importa que sepan los usuarios · hoja libre, sin campos fijos</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!editando && tieneFicha(datos) && <Button variant="ghost" type="button" onClick={copiar}>{copiado ? '✓ Copiada' : 'Copiar ficha'}</Button>}
          {!editando && canEdit && <Button type="button" data-ficha-editar onClick={empezar}>{visible ? 'Editar ficha' : 'Rellenar ficha'}</Button>}
          {onCerrar && <Button variant="ghost" type="button" onClick={salir(onCerrar)}>Cerrar</Button>}
        </div>
      </div>

      {!editando ? (
        !visible ? (
          <p className="text-sm py-4" style={lbl} data-ficha-vacia>{canEdit ? (propia ? 'Todavía no has rellenado tu ficha. Pulsa «Rellenar ficha».' : 'Todavía no hay información general de esta modelo. Pulsa «Rellenar ficha».') : 'Todavía no hay información general de esta modelo.'}</p>
        ) : (
          <>
            {antigua && <p className="text-xs mb-2" style={lbl} data-ficha-antigua>Esta ficha se rellenó con el formato antiguo por campos. Al editarla pasa a hoja libre y se conserva todo lo que ya estaba escrito.</p>}
            <div className="rounded-lg px-5 py-4 text-sm whitespace-pre-wrap break-words leading-relaxed max-w-4xl" style={hoja} data-ficha-texto>{visible}</div>
          </>
        )
      ) : (
        <form onSubmit={guardar} className="space-y-3">
          <textarea ref={area} data-ficha-area autoFocus value={texto} placeholder={PISTA}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') guardar(e) }}
            className="w-full px-5 py-4 rounded-lg text-sm outline-none resize-y leading-relaxed" style={{ ...hoja, minHeight: 320 }} />
          {err && <p className="text-sm" style={{ color: 'var(--danger)' }}>{err}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" data-ficha-guardar disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar ficha'}</Button>
            <Button type="button" variant="ghost" onClick={salir(() => setEditando(false))}>Cancelar</Button>
            <span className="text-xs" style={lbl}>Ctrl + S para guardar{sucio ? ' · cambios sin guardar' : ''}</span>
          </div>
        </form>
      )}
    </div>
  )
}
