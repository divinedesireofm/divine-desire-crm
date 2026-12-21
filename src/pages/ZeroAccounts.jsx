import { useEffect, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { supabase } from '../lib/supabase'
import { Panel, Button, Input, Select, PageHeader, DeltaBadge } from '../components/ui'
import { etiquetaModelo } from '../lib/modelPhotos'
import { coincidePalabras } from '../lib/buscar'

const PASOS_CALENTAMIENTO = [
  { key: 'perfil_completo', label: 'Perfil completo (foto, bio, destacadas)' },
  { key: 'seguridad_2fa', label: '2FA activado y verificación de email/teléfono' },
  { key: 'primera_semana', label: 'Primera semana: máximo 1 publicación al día, sin hashtags de nicho' },
  { key: 'seguir_afines', label: 'Seguir cuentas afines manualmente (20-30/día) la primera semana' },
  { key: 'primeros_100', label: 'Primeros 100 seguidores orgánicos alcanzados' },
  { key: 'reels_regulares', label: 'Publicando reels con regularidad, sin restricciones' },
  { key: 'listo_para_link', label: 'Lista para añadir el link en la destacada' },
]

// Una cuenta es «de cero» mientras lleve menos de 2 meses desde su creación (fecha de asignación/creación) o esté marcada como «Calentando»
export const MESES_DE_CERO = 2
export function fechaCorteDeCero(hoy = new Date()) {
  const d = new Date(hoy); d.setMonth(d.getMonth() - MESES_DE_CERO)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const diasDesde = (fecha) => { const f = new Date(String(fecha).slice(0, 10) + 'T00:00:00'); return Math.max(0, Math.floor((Date.now() - f.getTime()) / 86400000)) }

export default function ZeroAccounts({ embebido = false }) {
  const [cuentas, setCuentas] = useState([])
  const [cuentaId, setCuentaId] = useState('')
  const [log, setLog] = useState([])
  const [loading, setLoading] = useState(true)
  const [nuevoConteo, setNuevoConteo] = useState('')
  const [busca, setBusca] = useState('')
  const cuentasVis = busca.trim() ? cuentas.filter((c) => coincidePalabras(busca, [c.username, c.models?.stage_name, c.email, c.observations])) : cuentas
  // si la cuenta elegida ya no sale en la búsqueda, se pasa a la primera que sí sale
  useEffect(() => { if (cuentasVis.length && !cuentasVis.some((c) => c.id === cuentaId)) setCuentaId(cuentasVis[0].id) }, [busca, cuentas]) // eslint-disable-line

  async function loadCuentas() {
    const [{ data: marcadas }, { data: nuevas }] = await Promise.all([
      supabase.from('instagram_accounts').select('*, models!model_id(stage_name)').eq('status', 'calentando').eq('archivada', false),
      supabase.from('instagram_accounts').select('*, models!model_id(stage_name)').gte('assigned_at', fechaCorteDeCero()).eq('archivada', false),
    ])
    const porId = new Map(); ;[...(nuevas || []), ...(marcadas || [])].forEach((c) => porId.set(c.id, c))
    // Las más recientes primero (por fecha de creación; las marcadas «Calentando» sin fecha, al final)
    const data = [...porId.values()].sort((a, b) => String(b.assigned_at || '').localeCompare(String(a.assigned_at || '')) || String(a.username).localeCompare(String(b.username)))
    setCuentas(data)
    if (data.length && !cuentaId) setCuentaId(data[0].id)
  }
  async function loadLog(id) {
    if (!id) return
    setLoading(true)
    const { data } = await supabase.from('account_followers_log').select('*').eq('account_id', id).order('fecha', { ascending: true })
    setLog(data || [])
    setLoading(false)
  }
  useEffect(() => { loadCuentas() }, [])
  useEffect(() => { loadLog(cuentaId) }, [cuentaId])

  const cuenta = cuentas.find((c) => c.id === cuentaId)

  async function toggleChecklist(key) {
    if (!cuenta) return
    const actual = cuenta.warmup_checklist || {}
    const nuevo = { ...actual, [key]: actual[key] ? null : new Date().toISOString().slice(0, 10) }
    await supabase.from('instagram_accounts').update({ warmup_checklist: nuevo }).eq('id', cuenta.id)
    loadCuentas()
  }

  async function añadirConteo(e) {
    e.preventDefault()
    if (!nuevoConteo || !cuentaId) return
    await supabase.from('account_followers_log').upsert(
      [{ account_id: cuentaId, fecha: new Date().toISOString().slice(0, 10), seguidores: parseInt(nuevoConteo) }],
      { onConflict: 'account_id,fecha' }
    )
    setNuevoConteo('')
    loadLog(cuentaId)
  }

  const ultimo = log[log.length - 1]
  const anterior = log[log.length - 2]
  const chartData = log.map((l) => ({ fecha: l.fecha, Seguidores: l.seguidores }))

  if (cuentas.length === 0) {
    return (
      <div>
        {!embebido && <PageHeader title="Cuentas de cero" subtitle="Seguimiento especial para cuentas recién creadas, en fase de calentamiento." />}
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          No hay ninguna cuenta creada hace menos de {MESES_DE_CERO} meses ni marcada como "Calentando". Las cuentas entran aquí solas según su fecha de creación/asignación (la que pones en Cuentas de Instagram).
        </p>
      </div>
    )
  }

  return (
    <div>
      {!embebido && <PageHeader title="Cuentas de cero" subtitle="Seguimiento especial para cuentas recién creadas, en fase de calentamiento." />}

      <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }} data-cero-info>
        {cuentas.length} {cuentas.length === 1 ? 'cuenta' : 'cuentas'} · las creadas hace menos de {MESES_DE_CERO} meses (según su fecha de creación/asignación) y las marcadas como «Calentando».
      </p>
      <div className="mb-6 max-w-sm">
        <div className="mb-2"><Input placeholder="🔎 Buscar cuenta o modelo…" value={busca} onChange={(e) => setBusca(e.target.value)} data-buscar-cero /></div>
        {busca.trim() && cuentasVis.length === 0 && <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>Ninguna cuenta coincide con la búsqueda.</p>}
        <Select value={cuentaId} onChange={(e) => setCuentaId(e.target.value)} data-cero-selector>
          {cuentasVis.map((c) => <option key={c.id} value={c.id}>{c.username} {c.models?.stage_name ? `(${etiquetaModelo(c.models.stage_name)})` : ''} · {c.assigned_at ? `${diasDesde(c.assigned_at)} d` : 'sin fecha'}</option>)}
        </Select>
        {cuenta && <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }} data-cero-edad>{cuenta.assigned_at ? `Creada el ${String(cuenta.assigned_at).slice(0, 10).split('-').reverse().join('/')} · lleva ${diasDesde(cuenta.assigned_at)} días` : 'Sin fecha de creación: se muestra por estar marcada como «Calentando».'}</p>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <Panel className="p-5">
          <p className="text-sm font-medium mb-3">✅ Checklist de calentamiento</p>
          <div className="space-y-2">
            {PASOS_CALENTAMIENTO.map((p) => {
              const hecho = !!(cuenta?.warmup_checklist || {})[p.key]
              return (
                <label key={p.key} className="flex items-center gap-3 p-2 rounded-md cursor-pointer" style={{ background: 'var(--panel-alt)' }}>
                  <input type="checkbox" checked={hecho} onChange={() => toggleChecklist(p.key)} />
                  <span className="text-sm flex-1" style={{ textDecoration: hecho ? 'line-through' : 'none', color: hecho ? 'var(--text-muted)' : 'var(--text)' }}>
                    {p.label}
                  </span>
                  {hecho && <span className="text-xs" style={{ color: 'var(--success)' }}>{cuenta.warmup_checklist[p.key]}</span>}
                </label>
              )
            })}
          </div>
        </Panel>

        <Panel className="p-5">
          <p className="text-sm font-medium mb-3">📈 Seguidores desde cero</p>
          <form onSubmit={añadirConteo} className="flex gap-2 mb-4">
            <Input type="number" placeholder="Seguidores hoy" value={nuevoConteo} onChange={(e) => setNuevoConteo(e.target.value)} />
            <Button type="submit">Registrar hoy</Button>
          </form>
          {ultimo && (
            <div className="mb-4 flex items-center gap-2">
              <span className="text-2xl font-display font-semibold gold-text">{ultimo.seguidores}</span>
              <DeltaBadge actual={ultimo.seguidores} anterior={anterior?.seguidores} />
            </div>
          )}
          {loading ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p>
          ) : chartData.length > 1 ? (
            <ResponsiveContainer width="100%" height={180}>
              <LineChart data={chartData}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="fecha" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 8 }} />
                <Line type="monotone" dataKey="Seguidores" stroke="var(--accent)" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Registra al menos 2 días para ver la curva de crecimiento.</p>
          )}
        </Panel>
      </div>
    </div>
  )
}
