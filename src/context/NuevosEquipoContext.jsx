import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'

// Miembros del equipo que llevan menos de un mes en el CRM (según la fecha de alta de su perfil). Se carga una vez y se refresca cada 30 minutos.
// Si el usuario no puede leer los perfiles (permisos) o falla la consulta, simplemente no sale ninguna etiqueta.
export const normNombreEquipo = (s) => String(s || '').replace(/\s*\(extrabajador\)\s*$/i, '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()

const VACIO = { ids: new Set(), nombres: new Set() }
const Ctx = createContext(VACIO)

export function NuevosEquipoProvider({ children }) {
  const { profile } = useAuth()
  const [lista, setLista] = useState([])
  useEffect(() => {
    if (!profile?.id) return undefined
    let vivo = true
    const cargar = async () => {
      const desde = new Date(); desde.setMonth(desde.getMonth() - 1)
      const { data, error } = await supabase.from('profiles').select('id, full_name, created_at, active').gte('created_at', desde.toISOString())
      if (vivo && !error) setLista((data || []).filter((p) => p.active !== false))
    }
    cargar()
    const t = setInterval(cargar, 30 * 60 * 1000)
    return () => { vivo = false; clearInterval(t) }
  }, [profile?.id])
  const valor = useMemo(() => ({ ids: new Set(lista.map((p) => p.id)), nombres: new Set(lista.map((p) => normNombreEquipo(p.full_name)).filter(Boolean)) }), [lista])
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}

export const useNuevosEquipo = () => useContext(Ctx)
