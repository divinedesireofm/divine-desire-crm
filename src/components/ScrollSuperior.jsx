import { useEffect, useRef, useState } from 'react'

// Envuelve una tabla ancha y pone una barra de desplazamiento horizontal ARRIBA, sincronizada con la de abajo.
// Con `altoMax` la tabla tiene su propio alto con scroll vertical, y la barra vertical sale a los DOS lados (izquierda y derecha, sincronizadas).
// `llena`: la tabla se estira a todo el ancho disponible (por defecto el contenedor se ajusta al contenido, como siempre)
export default function ScrollSuperior({ children, altoMax, className, style, llena }) {
  const arriba = useRef(null)
  const abajo = useRef(null)
  const izq = useRef(null)
  const bloqueo = useRef(false)
  const bloqueoV = useRef(false)
  const [ancho, setAncho] = useState(0)
  const [hayScroll, setHayScroll] = useState(false)
  const [vert, setVert] = useState({ visible: 0, total: 0 })
  const [topFijo, setTopFijo] = useState(0)
  // El contenedor que se desplaza (p. ej. <main>) tiene padding: la barra fija se compensa para quedar pegada al borde superior
  useEffect(() => {
    let e = abajo.current?.parentElement
    while (e && e !== document.body) {
      const c = getComputedStyle(e)
      if (/(auto|scroll)/.test(c.overflowY)) { setTopFijo(-(parseFloat(c.paddingTop) || 0)); return undefined }
      e = e.parentElement
    }
    return undefined
  }, [])

  useEffect(() => {
    const el = abajo.current
    if (!el) return undefined
    const medir = () => {
      setAncho(el.scrollWidth); setHayScroll(el.scrollWidth > el.clientWidth + 1)
      if (altoMax) setVert({ visible: el.clientHeight, total: el.scrollHeight > el.clientHeight + 1 ? el.scrollHeight : 0 })
    }
    medir()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(medir)
    ro.observe(el); if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro.disconnect()
  }, [children, altoMax])

  const sync = (origen, destino) => () => {
    if (bloqueo.current) { bloqueo.current = false; return }
    if (!destino.current || destino.current.scrollLeft === origen.current.scrollLeft) return
    bloqueo.current = true
    destino.current.scrollLeft = origen.current.scrollLeft
  }
  const syncV = (origen, destino) => () => {
    if (bloqueoV.current) { bloqueoV.current = false; return }
    if (!destino.current || destino.current.scrollTop === origen.current.scrollTop) return
    bloqueoV.current = true
    destino.current.scrollTop = origen.current.scrollTop
  }
  const lateral = altoMax && vert.total > 0

  return (
    <div className={className} style={style}>
      {/* La barra horizontal se queda FIJA arriba mientras te desplazas hacia abajo por la tabla (solo si la tabla no tiene su propio alto con scroll) */}
      <div ref={arriba} onScroll={sync(arriba, abajo)} aria-label="Desplazamiento horizontal de la tabla" data-barra-horizontal-fija
        style={{ overflowX: 'auto', overflowY: 'hidden', height: hayScroll ? 16 : 0, marginLeft: lateral ? 16 : 0, borderBottom: hayScroll ? '1px solid var(--border)' : 'none', ...(altoMax ? {} : { position: 'sticky', top: topFijo, zIndex: 30, background: 'var(--panel)' }) }}>
        <div style={{ width: ancho, height: 1 }} />
      </div>
      <div style={{ display: 'flex' }}>
        {lateral && (
          <div ref={izq} onScroll={syncV(izq, abajo)} aria-label="Desplazamiento vertical de la tabla (lado izquierdo)" data-scroll-izq
            style={{ width: 16, flex: 'none', height: vert.visible, overflowY: 'scroll', overflowX: 'hidden', borderRight: '1px solid var(--border)' }}>
            <div style={{ height: vert.total, width: 1 }} />
          </div>
        )}
        <div ref={abajo} onScroll={(e) => { sync(abajo, arriba)(e); if (lateral) syncV(abajo, izq)() }} className="overflow-x-auto"
          style={altoMax ? { flex: 1, minWidth: 0, maxHeight: altoMax, overflowY: 'auto' } : llena ? { flex: 1, minWidth: 0 } : undefined}>{children}</div>
      </div>
    </div>
  )
}
