import { useEffect, useRef } from 'react'

/**
 * Сетка точек на холсте, которая расступается вокруг курсора и пружинит обратно.
 * Рядом с курсором точки превращаются в крестики и соединяются линиями.
 * Двигается только в ответ на указатель; при reduced motion рисуется статично.
 */
const GAP = 30
const RADIUS = 150
const PUSH = 26
const SPRING = 0.07
const DAMPING = 0.8

type P = { x0: number; y0: number; x: number; y: number; vx: number; vy: number; near: number }

export default function PointerField({ onMove }: { onMove?: (x: number, y: number, active: boolean) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const moveRef = useRef(onMove)
  moveRef.current = onMove

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    const scheme = matchMedia('(prefers-color-scheme: dark)')
    let w = 0, h = 0, cols = 0, rows = 0
    let pts: P[] = []
    let color = '91 78 240'
    let ink = '107 107 118'
    const ptr = { x: -9999, y: -9999, sx: -9999, sy: -9999, in: false }
    let raf = 0
    let visible = true

    const readColors = () => {
      const cs = getComputedStyle(canvas)
      color = toTriplet(cs.color)
      ink = toTriplet(cs.borderTopColor) // CSS: color = акцент, border-color = приглушённый
    }

    const build = () => {
      const r = canvas.getBoundingClientRect()
      const dpr = Math.min(devicePixelRatio || 1, 2)
      w = r.width; h = r.height
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      cols = Math.ceil(w / GAP) + 1; rows = Math.ceil(h / GAP) + 1
      const ox = (w - (cols - 1) * GAP) / 2, oy = (h - (rows - 1) * GAP) / 2
      pts = []
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const x = ox + i * GAP, y = oy + j * GAP
          pts.push({ x0: x, y0: y, x, y, vx: 0, vy: 0, near: 0 })
        }
      draw()
    }

    const step = () => {
      // курсор с инерцией — «хвост», за которым тянется узор
      ptr.sx += (ptr.x - ptr.sx) * 0.18
      ptr.sy += (ptr.y - ptr.sy) * 0.18
      let energy = Math.abs(ptr.x - ptr.sx) + Math.abs(ptr.y - ptr.sy)
      for (const p of pts) {
        const dx = p.x0 - ptr.sx, dy = p.y0 - ptr.sy
        const d = Math.hypot(dx, dy)
        let tx = p.x0, ty = p.y0, near = 0
        if (ptr.in && d < RADIUS) {
          near = 1 - d / RADIUS
          const f = near * near * PUSH
          tx += (dx / (d || 1)) * f
          ty += (dy / (d || 1)) * f
        }
        p.vx = (p.vx + (tx - p.x) * SPRING) * DAMPING
        p.vy = (p.vy + (ty - p.y) * SPRING) * DAMPING
        p.x += p.vx; p.y += p.vy
        p.near += (near - p.near) * 0.2
        energy += Math.abs(p.vx) + Math.abs(p.vy) + p.near
      }
      return energy
    }

    const draw = () => {
      ctx.clearRect(0, 0, w, h)
      // сетка-«паутина» между возбуждёнными соседями
      ctx.lineWidth = 1
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const p = pts[j * cols + i]
          if (p.near < 0.05) continue
          const right = i + 1 < cols ? pts[j * cols + i + 1] : null
          const down = j + 1 < rows ? pts[(j + 1) * cols + i] : null
          const diag = right && down ? pts[(j + 1) * cols + i + 1] : null
          ctx.strokeStyle = `rgb(${color} / ${p.near * 0.55})`
          ctx.beginPath()
          if (right) { ctx.moveTo(p.x, p.y); ctx.lineTo(right.x, right.y) }
          if (down) { ctx.moveTo(p.x, p.y); ctx.lineTo(down.x, down.y) }
          if (diag && (i + j) % 2 === 0 && p.near > 0.35) { ctx.moveTo(p.x, p.y); ctx.lineTo(diag.x, diag.y) }
          ctx.stroke()
        }
      for (const p of pts) {
        if (p.near > 0.45) {
          // крестик рядом с курсором
          const s = 2 + p.near * 3
          ctx.strokeStyle = `rgb(${color} / ${0.4 + p.near * 0.6})`
          ctx.lineWidth = 1.4
          ctx.beginPath()
          ctx.moveTo(p.x - s, p.y); ctx.lineTo(p.x + s, p.y)
          ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x, p.y + s)
          ctx.stroke()
        } else {
          const a = 0.22 + p.near * 0.9
          ctx.fillStyle = p.near > 0.02 ? `rgb(${color} / ${a})` : `rgb(${ink} / .28)`
          ctx.beginPath()
          ctx.arc(p.x, p.y, 1.1 + p.near * 2, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    const loop = () => {
      const e = step()
      draw()
      moveRef.current?.(ptr.sx, ptr.sy, ptr.in)
      raf = e > 0.05 && visible ? requestAnimationFrame(loop) : 0
    }
    const kick = () => { if (!raf && visible && !still.matches) raf = requestAnimationFrame(loop) }

    const onPointer = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      const x = e.clientX - r.left, y = e.clientY - r.top
      const inside = x >= 0 && y >= 0 && x <= r.width && y <= r.height
      if (inside && !ptr.in && ptr.sx < -999) { ptr.sx = x; ptr.sy = y }
      ptr.x = x; ptr.y = y; ptr.in = inside
      kick()
    }
    const onLeave = () => { ptr.in = false; kick() }

    readColors(); build()
    const ro = new ResizeObserver(build)
    ro.observe(canvas)
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) kick() })
    io.observe(canvas)
    const onScheme = () => { readColors(); draw() }
    scheme.addEventListener('change', onScheme)
    window.addEventListener('pointermove', onPointer, { passive: true })
    document.documentElement.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect(); io.disconnect()
      scheme.removeEventListener('change', onScheme)
      window.removeEventListener('pointermove', onPointer)
      document.documentElement.removeEventListener('pointerleave', onLeave)
    }
  }, [])

  return <canvas ref={ref} className="field" aria-hidden="true" />
}

function toTriplet(c: string) {
  const m = c.match(/[\d.]+/g)
  return m && m.length >= 3 ? `${m[0]} ${m[1]} ${m[2]}` : '91 78 240'
}
