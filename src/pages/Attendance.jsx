import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { Panel, Select, Input, Button, PageHeader } from '../components/ui'
import { exportCSV } from '../lib/csv'
import { horarioTurno } from '../lib/horasTurno'
import AsistenciaFaltante from '../components/AsistenciaFaltante'
import ReportesFaltantes from '../components/ReportesFaltantes'
import { Nombre } from '../components/NuevoEquipo'

const TIPOS = {
  entrada: { n: 'Entró', color: 'var(--success)' },
  break: { n: 'Break', color: 'var(--gold)' },
  fin_break: { n: 'Volvió del break', color: 'var(--accent)' },
  salida: { n: 'Salió', color: 'var(--danger)' },
}

function fmtTS(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
}

export default function Attendance() {
  const { profile, hasRole } = useAuth()
  
  const [borrarAntes, setBorrarAntes] = useState('')
  const [borrando, setBorrando] = useState(false)
  const [mostrarRecordatorioReporte, setMostrarRecordatorioReporte] = useState(false)
  const [feed, setFeed] = useState([])
  const [miUltimo, setMiUltimo] = useState(null)
  const [fUser, setFUser] = useState('todos')
  const [fFecha, setFFecha] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(null)

  async function loadMio() {
    const { data } = await supabase
      .from('attendance_events')
      .select('*')
      .eq('chatter_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(1)
    setMiUltimo(data?.[0] || null)
  }

  async function load() {
    let query = supabase
      .from('attendance_events')
      .select('*, profiles(full_name)')
      .order('created_at', { ascending: false })
      .limit(300)
    if (fUser !== 'todos') query = query.eq('chatter_id', fUser)
    if (fFecha) query = query.gte('created_at', `${fFecha}T00:00:00`).lte('created_at', `${fFecha}T23:59:59`)
    const { data } = await query
    setFeed(data || [])
  }

  useEffect(() => { load() }, [fUser, fFecha])
  useEffect(() => { if (profile) loadMio() }, [profile])

  const miEstado = miUltimo?.tipo
  const permitido = !miEstado ? ['entrada']
    : miEstado === 'entrada' ? ['break', 'salida']
    : miEstado === 'break' ? ['fin_break']
    : miEstado === 'fin_break' ? ['break', 'salida']
    : ['entrada'] // salida
  const puede = (t) => busy === '' && permitido.includes(t)

  async function marcar(tipo) {
    setBusy(tipo)
    setError(null)
    const { error } = await supabase.from('attendance_events').insert([{ chatter_id: profile.id, tipo }])
    if (error) setError('No se pudo registrar.')
    else {
      window.dispatchEvent(new CustomEvent('attendance-changed', { detail: { tipo } }))
      if (tipo === 'salida') setMostrarRecordatorioReporte(true)
    }
    await load()
    await loadMio()
    setBusy('')
  }

  const usuariosVistos = useMemo(() => {
    const map = new Map()
    feed.forEach((f) => { if (f.profiles?.full_name) map.set(f.chatter_id, f.profiles.full_name) })
    if (profile) map.set(profile.id, profile.full_name)
    return Array.from(map.entries())
  }, [feed, profile])

  const BOTONES = [
    { tipo: 'entrada', label: 'Entro', sub: 'inicio de jornada', variant: 'primary' },
    { tipo: 'break', label: 'Break', sub: 'pausa comida / personal', variant: 'ghost' },
    { tipo: 'fin_break', label: 'Vuelvo', sub: 'fin del break', variant: 'ghost' },
    { tipo: 'salida', label: 'Salgo', sub: 'fin de jornada', variant: 'danger' },
  ]

  function exportar() {
    exportCSV('entradas_y_salidas', feed, [
      { label: 'Chatter', get: (r) => r.profiles?.full_name || '' },
      { label: 'Tipo', get: (r) => TIPOS[r.tipo]?.n || r.tipo },
      { label: 'Fecha y hora', get: (r) => fmtTS(r.created_at) },
    ])
  }

  async function borrarAntiguos() {
    if (!borrarAntes) return
    if (!confirm(`¿Borrar TODOS los fichajes anteriores al ${borrarAntes}? Esta acción no se puede deshacer.`)) return
    setBorrando(true)
    await supabase.from('attendance_events').delete().lt('created_at', `${borrarAntes}T00:00:00`)
    setBorrando(false)
    setBorrarAntes('')
    load()
  }

  return (
    <div>
      <PageHeader
        title="Entradas y salidas"
        subtitle={`Marca tu jornada y tus breaks. Turnos: Mañana ${horarioTurno('noche')} · Tarde ${horarioTurno('mañana')} · Noche ${horarioTurno('tarde')}`}
      />

      <ReportesFaltantes enlace />
      <AsistenciaFaltante />

      {mostrarRecordatorioReporte && (
        <Panel className="p-4 mb-6 flex items-center justify-between" style={{ borderColor: 'var(--gold)' }}>
          <p className="text-sm">📝 No olvides mandar tu <strong>reporte de turno</strong> antes de desconectar.</p>
          <div className="flex gap-2 items-center">
            <Link to="/reportes-turno">
              <Button>Ir a reportes de turno</Button>
            </Link>
            <button onClick={() => setMostrarRecordatorioReporte(false)} className="text-xs hover:underline" style={{ color: 'var(--text-muted)' }}>
              Ya lo mandé
            </button>
          </div>
        </Panel>
      )}

      <Panel className="p-5 mb-6">
        <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>
          Tu último registro:{' '}
          {miEstado ? <strong style={{ color: 'var(--text)' }}>{TIPOS[miEstado].n} · {fmtTS(miUltimo.created_at)}</strong> : 'sin registros recientes'}
        </p>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {BOTONES.map((b) => (
            <button
              key={b.tipo}
              disabled={!puede(b.tipo)}
              onClick={() => marcar(b.tipo)}
              className="rounded-lg py-4 text-center transition-opacity disabled:opacity-30 hover:opacity-85"
              style={{
                background: b.variant === 'danger' ? 'transparent' : b.variant === 'ghost' ? 'var(--panel-alt)' : 'var(--accent)',
                border: b.variant === 'danger' ? '1px solid var(--danger)' : '1px solid var(--border)',
                color: b.variant === 'danger' ? 'var(--danger)' : b.variant === 'primary' ? '#0B1020' : 'var(--text)',
              }}
            >
              <div className="font-semibold">{b.label}</div>
              <div className="text-xs mt-0.5 opacity-70">{b.sub}</div>
            </button>
          ))}
        </div>
        {error && <p className="text-sm mt-3" style={{ color: 'var(--danger)' }}>{error}</p>}
      </Panel>

      <Panel className="p-5">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <p className="text-sm font-medium">Registro del equipo</p>
          <div className="flex gap-2">
            <Select value={fUser} onChange={(e) => setFUser(e.target.value)} className="max-w-[180px]">
              <option value="todos">Todos</option>
              {usuariosVistos.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </Select>
            <Input type="date" value={fFecha} onChange={(e) => setFFecha(e.target.value)} className="max-w-[160px]" />
            <Button variant="ghost" onClick={exportar}>Exportar a Excel</Button>
          </div>
        </div>
        {hasRole('admin') && (
          <div className="flex items-center gap-2 mb-4 pb-4" style={{ borderBottom: '1px solid var(--border)' }}>
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Borrar fichajes anteriores a:</span>
            <Input type="date" value={borrarAntes} onChange={(e) => setBorrarAntes(e.target.value)} className="max-w-[160px]" />
            <Button variant="danger" onClick={borrarAntiguos} disabled={!borrarAntes || borrando}>
              {borrando ? 'Borrando…' : 'Borrar'}
            </Button>
          </div>
        )}
        {feed.length === 0 ? (
          <p className="text-sm text-center py-6" style={{ color: 'var(--text-muted)' }}>Sin registros</p>
        ) : (
          <div className="space-y-2">
            {feed.map((f, i) => {
              let duracionBreak = null
              let duracionTurno = null
              if (f.tipo === 'fin_break') {
                const inicio = feed.slice(i + 1).find((e) => e.chatter_id === f.chatter_id && e.tipo === 'break')
                if (inicio) duracionBreak = Math.round((new Date(f.created_at) - new Date(inicio.created_at)) / 60000)
              }
              if (f.tipo === 'salida') {
                const inicio = feed.slice(i + 1).find((e) => e.chatter_id === f.chatter_id && e.tipo === 'entrada')
                if (inicio) {
                  const mins = Math.round((new Date(f.created_at) - new Date(inicio.created_at)) / 60000)
                  duracionTurno = `${Math.floor(mins / 60)}h ${mins % 60}min`
                }
              }
              return (
                <div key={f.id} className="flex items-center gap-3 text-sm py-1.5">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: TIPOS[f.tipo]?.color }} />
                  <strong className="w-32 truncate"><Nombre n={f.profiles?.full_name} /></strong>
                  <span
                    className="px-2 py-0.5 rounded-full text-xs"
                    style={{ background: `${TIPOS[f.tipo]?.color}22`, color: TIPOS[f.tipo]?.color }}
                  >
                    {TIPOS[f.tipo]?.n}
                  </span>
                  {duracionBreak !== null && (
                    <span className="text-xs" style={{ color: 'var(--gold)' }}>({duracionBreak} min de break)</span>
                  )}
                  {duracionTurno !== null && (
                    <span className="text-xs" style={{ color: 'var(--success)' }}>(turno de {duracionTurno})</span>
                  )}
                  <span className="ml-auto" style={{ color: 'var(--text-muted)' }}>{fmtTS(f.created_at)}</span>
                </div>
              )
            })}
          </div>
        )}
      </Panel>
    </div>
  )
}
