import { useEffect, useRef, useState } from 'react'
import { urlVideo, descargarVideo, MAX_EJEMPLO_MB } from '../lib/planVideos'

const tam = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB')

// Un solo vídeo suena a la vez en la página
const soloUno = (e) => { document.querySelectorAll('video').forEach((v) => { if (v !== e.currentTarget && !v.paused) v.pause() }) }

// Ejemplo adjunto (video o imagen) de un campo de la planificación: gancho, indicaciones o edición.
// En el editor se sube, cambia y quita; en lectura solo se ve (el video no se descarga hasta pulsar ▶).
export default function EjemploAdjunto({ clave, etiqueta, adjunto, editable = false, subiendo = false, onSubir, onQuitar }) {
  const inputRef = useRef(null)
  const [url, setUrl] = useState('')
  const [quiere, setQuiere] = useState(false)
  const [fallo, setFallo] = useState(false)
  const [errDesc, setErrDesc] = useState('')
  const path = adjunto?.path
  const esVideo = adjunto?.tipo === 'video'
  useEffect(() => { setUrl(''); setQuiere(false); setFallo(false); setErrDesc('')
    if (!path || esVideo) return undefined
    let vivo = true; urlVideo(path).then((u) => { if (vivo) { if (u) setUrl(u); else setFallo(true) } }); return () => { vivo = false }
  }, [path, esVideo])
  if (!path && !editable) return null
  const lbl = { color: 'var(--text-muted)' }
  const elegir = (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && onSubir) onSubir(f) }
  async function cargar() { setQuiere(true); setFallo(false); const u = await urlVideo(path); if (u) setUrl(u); else setFallo(true) }
  async function descargar() { setErrDesc(''); const r = await descargarVideo(path, adjunto.nombre); if (r.error) setErrDesc(r.error) }
  const input = <input ref={inputRef} type="file" accept="video/*,image/*" className="hidden" onChange={elegir} data-ejemplo-input={clave} />

  if (!path) {
    return (
      <div className="mt-1 mb-1" data-ejemplo={clave}>
        {input}
        <button type="button" disabled={!!subiendo} onClick={() => inputRef.current?.click()} data-ejemplo-subir={clave} className="text-xs underline" style={{ color: 'var(--accent)', opacity: subiendo ? 0.6 : 1 }}>
          {subiendo ? (typeof subiendo === 'string' ? subiendo : 'Subiendo…') : `📎 Adjuntar ejemplo de ${etiqueta} (video o imagen)`}
        </button>
        <span className="text-[11px] ml-2" style={lbl}>se comprime al máximo al subirlo (máx. {MAX_EJEMPLO_MB} MB)</span>
      </div>
    )
  }
  return (
    <div className="mt-1 mb-2 flex gap-3 items-start" data-ejemplo={clave} data-ejemplo-tipo={adjunto.tipo}>
      <div className="rounded-md overflow-hidden shrink-0" style={{ width: esVideo ? 120 : 84, background: '#000', border: '1px solid var(--border)' }}>
        {esVideo
          ? (url
            ? <video src={url} controls autoPlay playsInline preload="auto" onPlay={soloUno} style={{ width: '100%', maxHeight: 220, display: 'block', background: '#000' }} />
            : fallo ? <div className="flex items-center justify-center text-[11px] text-center p-2" style={{ height: 100, ...lbl }}>No se pudo cargar</div>
              : quiere ? <div className="flex items-center justify-center text-[11px] p-2" style={{ height: 100, ...lbl }}>Cargando…</div>
                : <button type="button" onClick={cargar} data-ejemplo-ver={clave} className="w-full flex flex-col items-center justify-center gap-1 text-[11px]" style={{ height: 100, color: '#fff' }}><span style={{ fontSize: 24, lineHeight: 1 }}>▶</span>Ver video</button>)
          : (url ? <a href={url} target="_blank" rel="noopener noreferrer" title="Clic para ampliar"><img src={url} alt={adjunto.nombre || 'Ejemplo'} style={{ width: 84, height: 84, objectFit: 'cover', display: 'block' }} /></a>
            : <div style={{ width: 84, height: 84 }} />)}
      </div>
      <div className="text-xs space-y-1 min-w-0">
        <p className="truncate" style={lbl} title={adjunto.nombre}>📎 Ejemplo de {etiqueta} · {esVideo ? 'video' : 'imagen'}{adjunto.size ? ` · ${tam(adjunto.size)}` : ''}{adjunto.original_size ? ` (antes ${tam(adjunto.original_size)})` : ''}</p>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <button type="button" onClick={descargar} className="underline" style={{ color: 'var(--accent)' }}>⬇ Descargar</button>
          {errDesc && <span style={{ color: 'var(--danger)' }}>{errDesc}</span>}
          {editable && (<>
            {input}
            <button type="button" disabled={!!subiendo} onClick={() => inputRef.current?.click()} className="underline">{subiendo ? (typeof subiendo === 'string' ? subiendo : 'Subiendo…') : 'Cambiar'}</button>
            <button type="button" onClick={onQuitar} data-ejemplo-quitar={clave} className="underline" style={{ color: 'var(--danger)' }}>Quitar</button>
          </>)}
        </div>
      </div>
    </div>
  )
}
