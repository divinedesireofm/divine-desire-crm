// Recuperar las fotos de perfil de las cuentas de Instagram que aún no tienen copia permanente.
// 1) copiarFotosIG: GRATIS (0 créditos). Guarda la copia a partir del último enlace de foto ya leído, si aún funciona.
// 2) releerFotosIG: lee de nuevo el perfil (solo el perfil, sin reels: 1 crédito por cuenta) y guarda la copia.
import { supabase } from './supabase'
import { readFunctionError } from './functions'
import { actualizarMetricasIG } from './igScrape'

export async function copiarFotosIG(ids) {
  const { data, error } = await supabase.functions.invoke('ig-scrape', { body: { copiar_fotos: true, account_ids: ids } })
  if (error) throw new Error(await readFunctionError(error))
  if (!data?.ok) throw new Error(data?.error || 'No se pudieron copiar las fotos.')
  if (!data.copiar_fotos) throw new Error('Falta volver a desplegar la función ig-scrape (lote 259) en Supabase.')
  return data.resultados || []
}

export async function releerFotosIG(ids) {
  let ok = 0
  const errores = []
  for (let i = 0; i < ids.length; i += 25) {
    const lote = ids.slice(i, i + 25)
    const r = await actualizarMetricasIG(lote, { reels: false })
    ;(r.resultados || []).forEach((x) => { if (x.ok) ok += 1; else errores.push(`@${x.username}: ${x.error}`) })
  }
  return { ok, errores }
}
