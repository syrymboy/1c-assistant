import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/**
 * «База 1С в разборе»: секция закрепляется на экране, и прокрутка ведёт сцену.
 * 1) база собрана → 2) слои расходятся, у каждого выноска → 3) сквозь слои проходит
 * луч запроса → 4) слои собираются, над базой вырастает график-ответ.
 * Модель строится из примитивов прямо в коде — внешних файлов нет.
 */

const ACCENT = new THREE.Color('#8c82ff')
const ACCENT_DIM = new THREE.Color('#3a3566')

type LayerDef = { key: string; title: string; sub: string; r: number; h: number; detail: 'odata' | 'refs' | 'docs' | 'regs' | 'base' }
export const LAYERS: LayerDef[] = [
  { key: 'odata', title: 'OData-интерфейс', sub: 'стандартный REST, только чтение', r: 1.5, h: 0.14, detail: 'odata' },
  { key: 'refs', title: 'Справочники', sub: 'Контрагенты, Номенклатура, Склады', r: 1.6, h: 0.34, detail: 'refs' },
  { key: 'docs', title: 'Документы', sub: 'Реализации, Заказы, Поступления', r: 1.6, h: 0.34, detail: 'docs' },
  { key: 'regs', title: 'Регистры', sub: 'Продажи, Остатки, Взаиморасчёты', r: 1.6, h: 0.34, detail: 'regs' },
  { key: 'base', title: 'Платформа 1С', sub: 'ваша база, без доработок', r: 1.75, h: 0.24, detail: 'base' },
]

export const STEPS = [
  { no: '01', title: 'Структура', text: 'Ассистент знает устройство вашей базы — справочники, документы и регистры — из метаданных OData.' },
  { no: '02', title: 'Запрос', text: 'Вопрос превращается в запросы только на чтение. Они проходят через нужные слои и ничего в них не меняют.' },
  { no: '03', title: 'Ответ', text: 'Данные собираются в ответ и график, а под ним — каждый запрос, по которому он посчитан.' },
]

// при «уменьшении движения» — один статичный кадр: база в разборе, все подписи видны
const STILL_FRAME = 0.34

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a))
const ease = (t: number) => t * t * (3 - 2 * t)
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647) })()

/** Состояние сцены по прогрессу прокрутки 0..1 — единственный источник правды для кадра. */
function timeline(p: number) {
  return {
    explode: ease(seg(p, 0.06, 0.3)) * (1 - ease(seg(p, 0.66, 0.82))),
    labels: LAYERS.map((_, i) => ease(seg(p, 0.14 + i * 0.03, 0.22 + i * 0.03)) * (1 - ease(seg(p, 0.62, 0.68)))),
    beam: seg(p, 0.38, 0.62),
    beamOn: p > 0.36 && p < 0.66 ? 1 : 0,
    chart: ease(seg(p, 0.78, 0.94)),
    step: p < 0.36 ? 0 : p < 0.7 ? 1 : 2,
    spin: -0.7 + p * 1.5,
  }
}

function buildLayer(def: LayerDef) {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(def.r, def.r, def.h, 96, 1),
    new THREE.MeshStandardMaterial({ color: def.detail === 'base' ? '#15151c' : '#1f1f2a', metalness: 0.75, roughness: 0.32 }),
  )
  g.add(body)
  // светящиеся кромки сверху и снизу
  const rimMat = new THREE.MeshBasicMaterial({ color: ACCENT_DIM.clone(), toneMapped: false })
  for (const y of [def.h / 2, -def.h / 2]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(def.r + 0.004, 0.012, 8, 160), rimMat)
    rim.rotation.x = Math.PI / 2
    rim.position.y = y
    g.add(rim)
  }
  // детали на верхней грани
  const top = def.h / 2
  const metal = new THREE.MeshStandardMaterial({ color: '#3a3a48', metalness: 0.8, roughness: 0.3 })
  const glowMat = new THREE.MeshBasicMaterial({ color: ACCENT_DIM.clone(), toneMapped: false })
  const dummy = new THREE.Object3D()
  const place = (geo: THREE.BufferGeometry, items: { x: number; z: number; h: number; ry?: number; glow?: boolean }[]) => {
    const plain = items.filter((i) => !i.glow), lit = items.filter((i) => i.glow)
    for (const [list, mat] of [[plain, metal], [lit, glowMat]] as const) {
      if (!list.length) continue
      const im = new THREE.InstancedMesh(geo, mat, list.length)
      list.forEach((it, k) => {
        dummy.position.set(it.x, top + it.h / 2, it.z)
        dummy.rotation.set(0, it.ry ?? 0, 0)
        dummy.scale.set(1, it.h, 1)
        dummy.updateMatrix()
        im.setMatrixAt(k, dummy.matrix)
      })
      g.add(im)
    }
  }
  const ring = (radii: number[], step: number, f: (x: number, z: number, a: number) => { x: number; z: number; h: number; ry?: number; glow?: boolean }) => {
    const out = []
    for (const r of radii) {
      const n = Math.floor((Math.PI * 2 * r) / step)
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2
        out.push(f(Math.cos(a) * r, Math.sin(a) * r, a))
      }
    }
    return out
  }
  if (def.detail === 'odata') {
    place(new THREE.CylinderGeometry(0.045, 0.045, 1, 12), ring([1.22], 0.2, (x, z) => ({ x, z, h: 0.05, glow: true })))
    place(new THREE.BoxGeometry(0.5, 1, 0.5), [{ x: 0, z: 0, h: 0.06 }])
  }
  if (def.detail === 'refs')
    place(new THREE.BoxGeometry(0.09, 1, 0.09), ring([0.45, 0.8, 1.15, 1.42], 0.2, (x, z) => ({ x, z, h: 0.09, glow: rnd() < 0.12 })))
  if (def.detail === 'docs')
    place(new THREE.BoxGeometry(0.24, 1, 0.025), ring([0.62, 1.1], 0.16, (x, z, a) => ({ x, z, h: 0.14, ry: -a, glow: rnd() < 0.1 })))
  if (def.detail === 'regs') {
    const items = []
    for (let x = -1.3; x <= 1.3; x += 0.17)
      for (let z = -1.3; z <= 1.3; z += 0.17)
        if (Math.hypot(x, z) < 1.38) items.push({ x, z, h: 0.03 + rnd() * 0.22, glow: rnd() < 0.08 })
    place(new THREE.BoxGeometry(0.1, 1, 0.1), items)
  }
  if (def.detail === 'base')
    for (const r of [1.45, 1.1]) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.014, 6, 140), glowMat)
      t.rotation.x = Math.PI / 2
      t.position.y = top + 0.01
      g.add(t)
    }
  return { group: g, rimMat, glowMat }
}

function useReducedMotion() {
  const [v, set] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const m = matchMedia('(prefers-reduced-motion: reduce)')
    const on = () => set(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return v
}

export default function DbScene() {
  const section = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelRefs = useRef<(HTMLDivElement | null)[]>([])
  const lineRefs = useRef<(SVGLineElement | null)[]>([])
  const dotRefs = useRef<(SVGCircleElement | null)[]>([])
  const [step, setStep] = useState(0)
  const [failed, setFailed] = useState(false)
  const reduced = useReducedMotion()

  useEffect(() => {
    const canvas = canvasRef.current!, box = stage.current!, sec = section.current!
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    } catch {
      setFailed(true)
      return
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.outputColorSpace = THREE.SRGBColorSpace

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    const key = new THREE.DirectionalLight('#ffffff', 1.4)
    key.position.set(4, 8, 5)
    scene.add(key, new THREE.AmbientLight('#8c82ff', 0.25))
    const under = new THREE.PointLight(ACCENT, 0, 8)
    scene.add(under)

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100)
    const model = new THREE.Group()
    scene.add(model)

    // слои: позиция в собранном виде считается снизу вверх
    const built = LAYERS.map(buildLayer)
    const restY: number[] = []
    let y = 0
    for (let i = LAYERS.length - 1; i >= 0; i--) {
      restY[i] = y + LAYERS[i].h / 2
      y += LAYERS[i].h + 0.025
    }
    built.forEach((b) => model.add(b.group))

    // луч запроса: тонкий светящийся столб + яркая «голова»
    const beamMat = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false })
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 16, 1, true), beamMat)
    model.add(beam)
    const glowTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64
      const x = c.getContext('2d')!
      const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32)
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(160,150,255,.8)'); gr.addColorStop(1, 'rgba(140,130,255,0)')
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64)
      return new THREE.CanvasTexture(c)
    })()
    const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))
    head.scale.setScalar(0.9)
    model.add(head)

    // ответ: столбики графика над базой
    const HEIGHTS = [0.45, 0.75, 0.55, 1.05, 0.85, 1.3]
    const bars = HEIGHTS.map((_, i) => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 1, 0.22).translate(0, 0.5, 0),
        new THREE.MeshStandardMaterial({ color: '#2a2740', emissive: ACCENT, emissiveIntensity: 0.25 + (i / HEIGHTS.length) * 0.9, metalness: 0.4, roughness: 0.4 }),
      )
      m.position.set(-0.85 + i * 0.34, 0, 0)
      model.add(m)
      return m
    })

    // кадры камеры: [прогресс, позиция, точка взгляда]
    const keys: [number, THREE.Vector3, THREE.Vector3][] = [
      [0, new THREE.Vector3(5.2, 3.4, 6.2), new THREE.Vector3(0, 0.6, 0)],
      [0.3, new THREE.Vector3(8.8, 3.8, 10.0), new THREE.Vector3(0, 2.1, 0)],
      [0.62, new THREE.Vector3(7.8, 5.0, 8.8), new THREE.Vector3(0, 2.0, 0)],
      [1, new THREE.Vector3(4.8, 4.6, 6.0), new THREE.Vector3(0, 1.4, 0)],
    ]
    const camAt = (p: number, pos: THREE.Vector3, look: THREE.Vector3) => {
      let k = 0
      while (k < keys.length - 2 && p > keys[k + 1][0]) k++
      const [p0, a0, l0] = keys[k], [p1, a1, l1] = keys[k + 1]
      const t = ease(seg(p, p0, p1))
      pos.lerpVectors(a0, a1, t); look.lerpVectors(l0, l1, t)
    }

    const pos = new THREE.Vector3(), look = new THREE.Vector3(), tmp = new THREE.Vector3(), right = new THREE.Vector3()
    const pointer = { x: 0, y: 0, sx: 0, sy: 0 }
    let target = 0, current = 0, w = 0, h = 0, lastStep = -1, raf = 0, visible = false
    const narrow = () => w < 640

    const resize = () => {
      const r = box.getBoundingClientRect()
      w = r.width; h = r.height
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      // на узком экране сдвигаем модель влево, чтобы справа поместились подписи
      if (narrow()) camera.setViewOffset(w, h, w * 0.12, 0, w, h)
      else camera.clearViewOffset()
      camera.updateProjectionMatrix()
    }

    const readScroll = () => {
      if (reduced) { target = STILL_FRAME; return }
      const r = sec.getBoundingClientRect()
      target = clamp(-r.top / Math.max(1, r.height - innerHeight))
    }

    const frame = (p: number) => {
      const t = timeline(p)
      model.rotation.y = t.spin

      // слои: в разборе расходятся вверх с шагом
      const gap = 0.85 * t.explode
      built.forEach((b, i) => {
        const fromBottom = LAYERS.length - 1 - i
        b.group.position.y = restY[i] + fromBottom * gap
        b.group.rotation.y = (i % 2 ? 1 : -1) * 0.25 * t.explode
      })
      const topY = built[0].group.position.y + LAYERS[0].h / 2

      // луч проходит сверху вниз; слой вспыхивает, когда «голова» рядом
      const startY = topY + 0.9, endY = -0.1
      const headY = startY + (endY - startY) * t.beam
      beam.scale.y = Math.max(0.001, startY - headY)
      beam.position.y = (startY + headY) / 2
      beamMat.opacity = 0.75 * t.beamOn
      head.position.set(0, headY, 0)
      ;(head.material as THREE.SpriteMaterial).opacity = t.beamOn
      under.intensity = 6 * t.beamOn
      under.position.set(0, headY, 0)
      built.forEach((b, i) => {
        const near = t.beamOn ? clamp(1 - Math.abs(headY - b.group.position.y) / 0.6) : 0
        const passed = t.beamOn && headY < b.group.position.y ? 0.35 : 0
        const k = Math.max(near, passed, 0.12 + t.labels[i] * 0.35)
        b.rimMat.color.copy(ACCENT_DIM).lerp(ACCENT, k)
        b.glowMat.color.copy(ACCENT_DIM).lerp(ACCENT, Math.max(near * 1.2, 0.25))
      })

      // график растёт над крышкой
      bars.forEach((m, i) => {
        const g = clamp(t.chart * 1.4 - i * 0.07)
        m.scale.set(1, Math.max(0.001, HEIGHTS[i] * ease(g)), 1)
        m.position.y = topY + 0.04
        m.visible = g > 0
      })

      // камера + лёгкий параллакс от указателя
      camAt(p, pos, look)
      if (narrow()) pos.multiplyScalar(1.35)
      pos.x += pointer.sx * 0.5; pos.y += pointer.sy * 0.3
      camera.position.copy(pos)
      camera.lookAt(look)
      camera.updateMatrixWorld()

      // выноски: точка на кромке слоя (со стороны «вправо от камеры») → подпись
      right.setFromMatrixColumn(camera.matrixWorld, 0)
      built.forEach((b, i) => {
        const side = narrow() ? 1 : i % 2 ? -1 : 1
        tmp.set(0, b.group.position.y, 0).addScaledVector(right, LAYERS[i].r * side)
        model.localToWorld(tmp)
        tmp.project(camera)
        const ax = (tmp.x * 0.5 + 0.5) * w, ay = (-tmp.y * 0.5 + 0.5) * h
        const lx = ax + side * (narrow() ? 28 : 56)
        const o = t.labels[i]
        const el = labelRefs.current[i], ln = lineRefs.current[i], dot = dotRefs.current[i]
        if (el) {
          el.style.opacity = String(o)
          const x = side > 0 ? lx + 8 : lx - 8 - el.offsetWidth
          el.style.translate = `${clamp(x, 4, w - el.offsetWidth - 4)}px ${ay - el.offsetHeight / 2}px`
        }
        if (ln) { ln.setAttribute('x1', String(ax)); ln.setAttribute('y1', String(ay)); ln.setAttribute('x2', String(lx)); ln.setAttribute('y2', String(ay)); ln.style.opacity = String(o) }
        if (dot) { dot.setAttribute('cx', String(ax)); dot.setAttribute('cy', String(ay)); dot.style.opacity = String(o) }
      })

      if (t.step !== lastStep) { lastStep = t.step; setStep(t.step) }
      renderer.render(scene, camera)
    }

    const loop = () => {
      current += (target - current) * (reduced ? 1 : 0.1)
      pointer.sx += (pointer.x - pointer.sx) * 0.06
      pointer.sy += (pointer.y - pointer.sy) * 0.06
      frame(current)
      const busy = Math.abs(target - current) > 0.0004 || Math.abs(pointer.x - pointer.sx) + Math.abs(pointer.y - pointer.sy) > 0.002
      raf = busy && visible ? requestAnimationFrame(loop) : 0
    }
    const kick = () => { if (!raf && visible) raf = requestAnimationFrame(loop) }

    const onScroll = () => { readScroll(); kick() }
    const onPointer = (e: PointerEvent) => {
      if (reduced) return
      pointer.x = (e.clientX / innerWidth - 0.5) * 2
      pointer.y = (e.clientY / innerHeight - 0.5) * -2
      kick()
    }

    resize(); readScroll(); current = target; frame(current)
    const ro = new ResizeObserver(() => { resize(); frame(current) })
    ro.observe(box)
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) { readScroll(); kick() } })
    io.observe(sec)
    addEventListener('scroll', onScroll, { passive: true })
    addEventListener('pointermove', onPointer, { passive: true })

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect(); io.disconnect()
      removeEventListener('scroll', onScroll)
      removeEventListener('pointermove', onPointer)
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
        mats.forEach((x) => x.dispose())
      })
      glowTex.dispose(); pmrem.dispose(); renderer.dispose()
    }
  }, [reduced])

  return (
    <section ref={section} id="how" className={`scene ${reduced ? 'still' : ''}`} aria-labelledby="scene-title">
      <div className="scene-sticky">
        <div className="scene-text">
          <p className="scene-kicker">Как это работает</p>
          <h2 id="scene-title">Ваша база 1С —<br />по слоям</h2>
          <ol className="scene-steps">
            {STEPS.map((s, i) => (
              <li key={s.no} className={i === step ? 'on' : ''} aria-current={i === step ? 'step' : undefined}>
                <span>{s.no}</span>
                <div><strong>{s.title}</strong><p>{s.text}</p></div>
              </li>
            ))}
          </ol>
        </div>
        <div className="scene-stage" ref={stage}>
          {failed ? (
            <ul className="scene-fallback">
              {LAYERS.map((l) => <li key={l.key}><strong>{l.title}</strong> — {l.sub}</li>)}
            </ul>
          ) : (
            <>
              <canvas ref={canvasRef} aria-hidden="true" />
              <svg className="scene-lines" aria-hidden="true">
                {LAYERS.map((l, i) => (
                  <g key={l.key}>
                    <line ref={(el) => { lineRefs.current[i] = el }} />
                    <circle r="3.5" ref={(el) => { dotRefs.current[i] = el }} />
                  </g>
                ))}
              </svg>
              {LAYERS.map((l, i) => (
                <div key={l.key} className="callout" ref={(el) => { labelRefs.current[i] = el }}>
                  <strong>{l.title}</strong>
                  <span>{l.sub}</span>
                </div>
              ))}
            </>
          )}
        </div>
        {!reduced && <div className="scene-progress" aria-hidden="true"><i style={{ scale: `${(step + 1) / 3} 1` }} /></div>}
      </div>
    </section>
  )
}
