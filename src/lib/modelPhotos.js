import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Caché compartida: se cargan una sola vez las fotos de todas las modelos y se reutilizan en todas las pantallas.
// También guarda qué modelos están de baja, para marcarlas como «exmodelo» allí donde salga su nombre.
let mapa = null            // { 'Nombre artístico': 'https://…/foto.jpg' }
let bajas = new Set()      // nombres artísticos de las modelos dadas de baja
let cargando = null
let cargada = false
const oyentes = new Set()
export const SUFIJO_EXMODELO = ' (exmodelo)'

async function cargar() {
  const { data } = await supabase.from('models').select('stage_name, photo_url, status')
  const m = {}, b = new Set()
  ;(data || []).forEach((r) => { if (r.stage_name) { m[r.stage_name] = r.photo_url || null; if (r.status === 'baja') b.add(r.stage_name) } })
  mapa = m; bajas = b; cargada = true
  oyentes.forEach((f) => f(m))
  return m
}

// Solo para MOSTRAR: «Lily» → «Lily (exmodelo)» si está de baja. Nunca se usa para guardar ni para comparar nombres.
export function etiquetaModelo(nombre) {
  if (typeof nombre !== 'string' || !nombre || !bajas.has(nombre)) return nombre
  return nombre + SUFIJO_EXMODELO
}

// Las exmodelos no se pueden ELEGIR (selectores y filtros): se quitan de la lista salvo la que ya está elegida ahora mismo,
// para no dejar vacío un campo que ya tenía a esa modelo. Se compara por id (con `actual`) y por nombre artístico.
export function esExmodelo(nombre) { return typeof nombre === 'string' && bajas.has(nombre) }
export function modelosElegibles(lista, actual) {
  return (lista || []).filter((m) => !esExmodelo(m.stage_name) || (actual != null && actual !== '' && String(m.id) === String(actual)))
}

// true cuando ya se sabe qué modelos están de baja (o si tarda más de 2,5 s, para no dejar la app esperando)
export function useModelosListos() {
  const [listo, setListo] = useState(cargada)
  useEffect(() => {
    if (cargada) { setListo(true); return undefined }
    const f = () => setListo(true)
    oyentes.add(f)
    if (!cargando) cargando = cargar().catch(() => { cargada = true; setListo(true) })
    const t = setTimeout(() => setListo(true), 2500)
    return () => { oyentes.delete(f); clearTimeout(t) }
  }, [])
  return listo
}

export function refrescarFotosModelos() {
  cargando = cargar()
  return cargando
}

export function useFotosModelos() {
  const [m, setM] = useState(mapa || {})
  useEffect(() => {
    oyentes.add(setM)
    if (mapa) setM(mapa)
    else {
      if (!cargando) cargando = cargar()
    }
    return () => { oyentes.delete(setM) }
  }, [])
  return m
}

// Reduce la imagen a un cuadrado de 256 px (recorte centrado) para que pese poco.
export function reducirImagen(file, lado = 256) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const s = Math.min(img.width, img.height)
      const c = document.createElement('canvas')
      c.width = lado; c.height = lado
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, lado, lado)
      URL.revokeObjectURL(url)
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo procesar la imagen'))), 'image/jpeg', 0.85)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('El archivo no es una imagen válida')) }
    img.src = url
  })
}
