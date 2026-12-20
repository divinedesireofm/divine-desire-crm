import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { urlPublicaVideo, urlVideo } from '../lib/planVideos'

// Página pública (sin iniciar sesión) para ver un video o una imagen adjunta de un reel desde el link que va en el texto de la planificación.
// Pensada para el móvil: el video ocupa la pantalla y se reproduce al abrirla.
export default function VerVideo() {
  const [params] = useSearchParams()
  const f = params.get('f') || ''
  const esImagen = /\.(jpe?g|png|webp|gif)$/i.test(f)
  const [url, setUrl] = useState(f ? urlPublicaVideo(f) : '')   // el archivo empieza a cargarse YA, en paralelo a la comprobación
  const [ok, setOk] = useState(false)   // el CRM ya confirmó que el archivo sigue activo: solo entonces se muestra
  const ref = useRef(null)
  const [fallo, setFallo] = useState(!f)
  const [bajando, setBajando] = useState(false)
  const [errDesc, setErrDesc] = useState('')

  useEffect(() => {
    let m = document.querySelector('meta[name="robots"]'); const nuevo = !m
    if (!m) { m = document.createElement('meta'); m.name = 'robots'; document.head.appendChild(m) }
    const antes = m.content; m.content = 'noindex, nofollow'
    return () => { if (nuevo) m.remove(); else m.content = antes }
  }, [])

  // Antes de cargar nada se pregunta al CRM si el video sigue en alguna planificación. Cuando una planificación se da por hecha
  // sus videos se borran y el link deja de funcionar al instante (aunque el archivo siguiera en la caché de internet).
  useEffect(() => {
    if (!f) return undefined
    let vivo = true
    Promise.resolve(supabase.rpc('video_activo', { p_path: f })).then(({ data }) => {
      if (!vivo) return
      if (data === false) setFallo(true); else setOk(true)   // si la función aún no existe (error), se muestra igualmente
    }).catch(() => { if (vivo) setOk(true) })
    return () => { vivo = false }
  }, [f])

  useEffect(() => { if (ok && ref.current && !esImagen) ref.current.play?.().catch(() => {}) }, [ok, esImagen])

  // Si el almacén no fuese público pero quien abre el link tiene sesión, se usa una dirección firmada
  async function alFallar() {
    if (!f) return
    const u = await urlVideo(f, true)
    if (u && u !== url) setUrl(u); else setFallo(true)
  }
  async function descargar() {
    setErrDesc(''); setBajando(true)
    try {
      const r = await fetch(url); if (!r.ok) throw new Error('http ' + r.status)
      const b = await r.blob()
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = esImagen ? 'imagen.jpg' : 'reel.mp4'; document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    } catch { setErrDesc('No se pudo descargar. Mantén pulsado el video y elige «Guardar video».') }
    setBajando(false)
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4" style={{ background: '#000', color: '#fff' }} data-ver-video-publico>
      {fallo ? (
        <div className="max-w-sm text-center space-y-2" data-video-no-disponible>
          <p className="text-lg font-medium">Este archivo ya no está disponible</p>
          <p className="text-sm" style={{ color: '#aaa' }}>Puede que la planificación ya se haya completado (los archivos se borran entonces) o que el link esté incompleto. Pídele a tu equipo que te lo vuelva a pasar.</p>
        </div>
      ) : (
        !url ? <p className="text-sm" style={{ color: '#aaa' }}>Cargando…</p> : <>
          {!ok && <p className="text-sm" style={{ color: '#aaa' }} data-comprobando>Cargando…</p>}
          <div style={ok ? undefined : { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0, pointerEvents: 'none' }} data-contenido-visible={ok ? '1' : '0'}>
            {esImagen
              ? <img src={url} alt="" onError={alFallar} data-imagen-publica style={{ width: '100%', maxWidth: 480, maxHeight: '82vh', objectFit: 'contain' }} />
              : <video ref={ref} src={url} controls playsInline preload="auto" onError={alFallar} data-video-reproductor style={{ width: '100%', maxWidth: 480, maxHeight: '82vh', background: '#000' }} />}
            <div className="mt-4 flex flex-col items-center gap-2">
              <button type="button" onClick={descargar} disabled={bajando} data-descargar-video className="px-5 py-3 rounded-full text-base font-medium" style={{ background: '#fff', color: '#000', opacity: bajando ? 0.6 : 1 }}>{bajando ? 'Descargando…' : '⬇ Descargar'}</button>
              {errDesc && <p className="text-sm text-center" style={{ color: '#fca5a5' }}>{errDesc}</p>}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
