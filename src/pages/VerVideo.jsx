import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { urlPublicaVideo, urlVideo } from '../lib/planVideos'

// Página pública (sin iniciar sesión) para ver el video de un reel desde el link que va en el texto de la planificación.
// Pensada para el móvil: el video ocupa la pantalla y se reproduce al abrirla.
export default function VerVideo() {
  const [params] = useSearchParams()
  const f = params.get('f') || ''
  const [url, setUrl] = useState(f ? urlPublicaVideo(f) : '')
  const [fallo, setFallo] = useState(!f)
  const [bajando, setBajando] = useState(false)
  const [errDesc, setErrDesc] = useState('')

  useEffect(() => {
    let m = document.querySelector('meta[name="robots"]'); const nuevo = !m
    if (!m) { m = document.createElement('meta'); m.name = 'robots'; document.head.appendChild(m) }
    const antes = m.content; m.content = 'noindex, nofollow'
    return () => { if (nuevo) m.remove(); else m.content = antes }
  }, [])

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
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'reel.mp4'; document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    } catch { setErrDesc('No se pudo descargar. Mantén pulsado el video y elige «Guardar video».') }
    setBajando(false)
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4" style={{ background: '#000', color: '#fff' }} data-ver-video-publico>
      {fallo ? (
        <div className="max-w-sm text-center space-y-2" data-video-no-disponible>
          <p className="text-lg font-medium">Este video ya no está disponible</p>
          <p className="text-sm" style={{ color: '#aaa' }}>Puede que la planificación ya se haya completado (el video se borra entonces) o que el link esté incompleto. Pídele a tu equipo que te lo vuelva a pasar.</p>
        </div>
      ) : (
        <>
          <video src={url} controls autoPlay playsInline preload="auto" onError={alFallar} data-video-reproductor style={{ width: '100%', maxWidth: 480, maxHeight: '82vh', background: '#000' }} />
          <div className="mt-4 flex flex-col items-center gap-2">
            <button type="button" onClick={descargar} disabled={bajando} data-descargar-video className="px-5 py-3 rounded-full text-base font-medium" style={{ background: '#fff', color: '#000', opacity: bajando ? 0.6 : 1 }}>{bajando ? 'Descargando…' : '⬇ Descargar video'}</button>
            {errDesc && <p className="text-sm text-center" style={{ color: '#fca5a5' }}>{errDesc}</p>}
          </div>
        </>
      )}
    </div>
  )
}
