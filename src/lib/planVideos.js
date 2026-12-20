import { supabase } from './supabase'
import { reducirAdjunto } from './imagenesInforme'
import { comprimirVideo } from './comprimirVideo'

// Videos de los reels de referencia de las planificaciones de Instagram (copia propia por si tumban el reel original).
// Se guardan en el bucket privado «ig-plan-videos» y en cada reel queda { path, nombre, size }.
export const BUCKET = 'ig-plan-videos'
export const MAX_MB = 50              // peso máximo que se guarda (ya comprimido)
export const MAX_ORIGINAL_MB = 800    // lo que se acepta elegir: se comprime en el navegador antes de subir

// Archivos de los reels que ocupan espacio en el almacén: el video de cada reel y sus imágenes de aclaración
// Ejemplos adjuntos (video o imagen) de cada reel: uno por cada campo de texto (gancho, indicaciones, edición)
export const CLAVES_EJEMPLO = ['ej_gancho', 'ej_texto', 'ej_edicion']
export const ejemplosDe = (r) => CLAVES_EJEMPLO.map((k) => r?.[k]).filter((v) => v && v.path)
export const videosDe = (dias) => (dias || []).flatMap((d) => d.reels || []).flatMap((r) => [r.video, ...(Array.isArray(r.imagenes) ? r.imagenes : []), ...ejemplosDe(r)]).filter((v) => v && v.path)
export const quitarVideos = (dias) => (dias || []).map((d) => ({ ...d, reels: (d.reels || []).map((r) => {
  if (!r.video && !r.imagenes && !ejemplosDe(r).length) return r
  const { video: _v, imagenes: _i, ej_gancho: _a, ej_texto: _b, ej_edicion: _c, ...resto } = r
  return resto
}) }))

export const MAX_IMG_MB = 10
// Imagen de aclaración de un reel: se reduce y se guarda como JPG en el mismo almacén
export async function subirImagenReel(file, cuentaId) {
  if (!file) return { error: 'No hay archivo.' }
  if (!/^image\//.test(file.type || '')) return { error: 'Ese archivo no es una imagen (usa JPG, PNG o WEBP).' }
  if (file.size > MAX_IMG_MB * 1024 * 1024) return { error: `La imagen pesa más de ${MAX_IMG_MB} MB.` }
  try {
    const blob = await reducirAdjunto(file)
    const path = `${cuentaId || 'general'}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`
    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false })
    if (error) return { error: 'No se pudo subir la imagen: ' + error.message }
    return { imagen: { path, nombre: file.name || 'imagen.jpg', size: blob.size } }
  } catch (ex) { return { error: ex.message } }
}

// onEstado(texto) avisa de lo que se está haciendo («Comprimiendo… 40 %», «Subiendo…»)
export async function subirVideo(file, cuentaId, onEstado) {
  if (!file) return { error: 'No hay archivo.' }
  if (!/^video\//.test(file.type || '')) return { error: 'Ese archivo no es un video (usa mp4, mov o webm).' }
  if (file.size > MAX_ORIGINAL_MB * 1024 * 1024) return { error: `El video pesa ${(file.size / 1048576).toFixed(0)} MB; el máximo para elegirlo es ${MAX_ORIGINAL_MB} MB. Recórtalo e inténtalo de nuevo.` }
  onEstado?.('Comprimiendo… 0 %')
  const c = await comprimirVideo(file, (p) => onEstado?.(`Comprimiendo… ${Math.round(p * 100)} %`), { perfil: 'reel' })   // perfil ligero: carga rápido en el móvil de la modelo
  const archivo = c.file
  if (archivo.size > MAX_MB * 1024 * 1024) return { error: `El video pesa ${(archivo.size / 1048576).toFixed(0)} MB incluso después de comprimirlo y el máximo es ${MAX_MB} MB. Recórtalo (más corto) e inténtalo de nuevo.${c.motivo ? ' (' + c.motivo + ')' : ''}` }
  onEstado?.('Subiendo video…')
  const ext = (String(archivo.name || '').split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp4'
  const rnd = Math.random().toString(36).slice(2, 10)
  const path = `${cuentaId || 'general'}/${Date.now()}-${rnd}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, archivo, { contentType: archivo.type, upsert: false, cacheControl: '31536000' })
  if (error) {
    const falta = /bucket|not found|does not exist/i.test(error.message || '')
    return { error: falta ? 'Falta ejecutar la migración 93 en Supabase (almacén de videos).' : 'No se pudo subir el video: ' + error.message }
  }
  return { video: { path, nombre: archivo.name || file.name, size: archivo.size, ...(c.comprimido ? { original_size: c.antes } : {}) }, aviso: c.comprimido ? '' : c.motivo }
}

export const MAX_EJEMPLO_MB = 25            // peso máximo de un ejemplo YA comprimido
export const MAX_EJEMPLO_ORIGINAL_MB = 500   // lo que se acepta elegir (se comprime en el navegador antes de subir)
export const IMG_EJEMPLO_LADO = 960          // lado largo de la imagen de ejemplo
export const IMG_EJEMPLO_CALIDAD = 0.55      // JPG de calidad baja: pesa muy poco y se entiende igual

// Ejemplo adjunto de un campo: video (perfil de compresión «máximo») o imagen (reducida y en JPG de poca calidad).
// Devuelve { ejemplo: { path, nombre, size, tipo, original_size? } } o { error }
export async function subirEjemplo(file, cuentaId, onEstado) {
  if (!file) return { error: 'No hay archivo.' }
  const esVideo = /^video\//.test(file.type || '')
  const esImagen = /^image\//.test(file.type || '')
  if (!esVideo && !esImagen) return { error: 'Solo se puede adjuntar un video (mp4, mov, webm) o una imagen (JPG, PNG, WEBP).' }
  if (file.size > MAX_EJEMPLO_ORIGINAL_MB * 1024 * 1024) return { error: `El archivo pesa ${(file.size / 1048576).toFixed(0)} MB; el máximo para elegirlo es ${MAX_EJEMPLO_ORIGINAL_MB} MB.` }
  let archivo, ext, tipoMime, original = null, aviso = ''
  try {
    if (esVideo) {
      onEstado?.('Comprimiendo… 0 %')
      const c = await comprimirVideo(file, (p) => onEstado?.(`Comprimiendo… ${Math.round(p * 100)} %`), { perfil: 'maximo' })
      archivo = c.file; tipoMime = archivo.type || 'video/mp4'
      ext = (String(archivo.name || '').split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp4'
      if (c.comprimido) original = c.antes; else aviso = c.motivo
    } else {
      onEstado?.('Comprimiendo imagen…')
      archivo = await reducirAdjunto(file, IMG_EJEMPLO_LADO, IMG_EJEMPLO_CALIDAD); tipoMime = 'image/jpeg'; ext = 'jpg'
      original = file.size
    }
  } catch (ex) { return { error: ex.message } }
  if (archivo.size > MAX_EJEMPLO_MB * 1024 * 1024) return { error: `El archivo pesa ${(archivo.size / 1048576).toFixed(0)} MB incluso después de comprimirlo y el máximo es ${MAX_EJEMPLO_MB} MB. Recórtalo (más corto) e inténtalo de nuevo.${aviso ? ' (' + aviso + ')' : ''}` }
  onEstado?.('Subiendo…')
  const path = `${cuentaId || 'general'}/ej-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, archivo, { contentType: tipoMime, upsert: false, cacheControl: '31536000' })
  if (error) return { error: 'No se pudo subir el ejemplo: ' + error.message }
  const nombre = esImagen ? String(file.name || 'imagen').replace(/\.[^.]+$/, '') + '.jpg' : (archivo.name || file.name)
  return { ejemplo: { path, nombre, size: archivo.size, tipo: esVideo ? 'video' : 'imagen', ...(original && original > archivo.size ? { original_size: original } : {}) }, aviso }
}

export async function borrarVideos(paths) {
  const lista = [...new Set((paths || []).filter(Boolean))]
  if (!lista.length) return { ok: true, borrados: 0 }
  const { data, error } = await supabase.storage.from(BUCKET).remove(lista)
  if (error) return { ok: false, error: error.message }
  return { ok: true, borrados: (data || []).length, pedidos: lista.length }
}

// Descarga directa: URL firmada con «Content-Disposition: attachment», así el navegador baja el archivo solo (sin abrirlo en otra pestaña)
export async function descargarVideo(path, nombre) {
  const fichero = String(nombre || 'reel.mp4').replace(/[\\/:*?"<>|]+/g, '_')
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600, { download: fichero })
  if (error || !data?.signedUrl) return { error: 'No se pudo preparar la descarga.' }
  const a = document.createElement('a')
  a.href = data.signedUrl; a.download = fichero; a.rel = 'noopener'
  document.body.appendChild(a); a.click(); document.body.removeChild(a)
  return { ok: true }
}

// Link corto para ver el video en el navegador sin iniciar sesión (página /video del CRM).
// Va dentro del texto que se copia para mandar a las modelos.
export const linkVideo = (path) => `${window.location.origin}/video?f=${encodeURIComponent(path)}`
// Dirección directa del archivo (solo funciona si el almacén «ig-plan-videos» es público: SQL del lote 371)
export const urlPublicaVideo = (path) => supabase.storage.from(BUCKET).getPublicUrl(path).data?.publicUrl || ''

const cache = new Map() // path -> { url, hasta }
export async function urlVideo(path, forzar = false) {
  const c = cache.get(path)
  if (!forzar && c && c.hasta > Date.now()) return c.url
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 7200)
  if (error || !data?.signedUrl) return null
  cache.set(path, { url: data.signedUrl, hasta: Date.now() + 100 * 60 * 1000 })
  return data.signedUrl
}
