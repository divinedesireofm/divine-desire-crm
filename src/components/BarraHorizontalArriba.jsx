import { useEffect, useRef, useState } from 'react'

// Barra de desplazamiento horizontal EXTRA que se pone encima de una tabla con scroll propio y va sincronizada con la de abajo.
// `destino`: ref del contenedor que se desplaza. `revision`: cualquier valor que cambie cuando cambia el contenido (para remedir).
export default function BarraHorizontalArriba({ destino, revision }) {
  const arriba = useRef(null)
  const [medida, setMedida] = useState({ ancho: 0, visible: 0 })
  useEffect(() => {
    const el = destino.current
    if (!el) return undefined
    const medir = () => setMedida({ ancho: el.scrollWidth, visible: el.clientWidth }) // clientWidth ya descuenta la barra vertical
    medir()
    let bloqueo = false
    const deAbajo = () => { if (bloqueo) { bloqueo = false; return } const a = arriba.current; if (a && a.scrollLeft !== el.scrollLeft) { bloqueo = true; a.scrollLeft = el.scrollLeft } }
    el.addEventListener('scroll', deAbajo)
    let ro = null
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(medir); ro.observe(el); if (el.firstElementChild) ro.observe(el.firstElementChild) }
    return () => { el.removeEventListener('scroll', deAbajo); ro?.disconnect() }
  }, [destino, revision])
  const hay = medida.ancho > medida.visible + 1
  const deArriba = () => { const el = destino.current, a = arriba.current; if (!el || !a || el.scrollLeft === a.scrollLeft) return; el.scrollLeft = a.scrollLeft }
  return (
    <div ref={arriba} onScroll={deArriba} className="tabla-pagos-scroll" data-barra-arriba-pagos aria-label="Desplazamiento horizontal de la tabla (arriba)"
      style={{ overflowX: 'scroll', overflowY: 'hidden', width: medida.visible || undefined, height: hay ? 18 : 0, visibility: hay ? 'visible' : 'hidden', borderBottom: hay ? '1px solid var(--border)' : 'none' }}>
      <div style={{ width: medida.ancho, height: 1 }} />
    </div>
  )
}
