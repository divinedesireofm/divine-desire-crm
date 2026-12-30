import { supabase } from './supabase'
import { readFunctionError } from './functions'

// Todas las consultas pasan por la función «infloww» de Supabase: la clave de Infloww vive solo allí (secretos
// INFLOWW_API_KEY e INFLOWW_OID) y nunca llega al navegador. Solo lee datos de Infloww; no cambia nada allí.
async function llamar(body, textoError) {
  const { data, error } = await supabase.functions.invoke('infloww', { body })
  if (error) {
    const m = await readFunctionError(error)
    if (/not found|404|Failed to send a request|non-2xx/i.test(m) && !/Infloww|secreto|permiso/i.test(m)) throw new Error('La función «infloww» no responde. Comprueba que está desplegada en Supabase (Edge Functions → infloww → Deploy).')
    throw new Error(m)
  }
  if (!data?.ok) throw new Error(data?.error || textoError)
  return data
}

export const inflowwProbar = () => llamar({ accion: 'probar' }, 'No se pudo conectar con Infloww.')
export const inflowwEmpleados = async () => (await llamar({ accion: 'empleados' }, 'No se pudieron leer los empleados de Infloww.')).empleados
// desde/hasta: 'YYYY-MM-DD' (ambos incluidos, días completos en hora de Madrid)
export const inflowwVentas = (employeeIds, desde, hasta) => llamar({ accion: 'ventas', employee_ids: employeeIds, desde, hasta, zona: 'Europe/Madrid' }, 'No se pudieron leer las ventas de Infloww.')
// con hora exacta (HH:MM, hora de Madrid)
export const inflowwHoras = (employeeId, desde, hasta, horaDesde = '00:00', horaHasta = '23:59') => llamar({ accion: 'horas', employee_id: employeeId, desde, hasta, hora_desde: horaDesde, hora_hasta: horaHasta, zona: 'Europe/Madrid' }, 'No se pudieron leer las horas de Infloww.')
