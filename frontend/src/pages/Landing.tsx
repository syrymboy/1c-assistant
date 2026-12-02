import { lazy, Suspense, useCallback, useRef } from 'react'
import { keycloak } from '../auth'
import PointerField from '../components/PointerField'

// three.js тяжёлый — грузим 3D-сцену отдельным чанком, чтобы первый экран открывался сразу
const DbScene = lazy(() => import('../components/DbScene'))

export default function Landing() {
  const hero = useRef<HTMLElement>(null)
  const magnet = useRef<HTMLButtonElement>(null)
  const login = () => keycloak.login()

  // световое пятно за курсором + «магнитная» кнопка входа
  const onMove = useCallback((x: number, y: number, active: boolean) => {
    const el = hero.current, btn = magnet.current
    if (!el) return
    el.style.setProperty('--mx', `${x}px`)
    el.style.setProperty('--my', `${y}px`)
    el.style.setProperty('--on', active ? '1' : '0')
    if (!btn) return
    const hr = el.getBoundingClientRect(), br = btn.getBoundingClientRect()
    const bx = br.left - hr.left + br.width / 2 - parseFloat(btn.style.getPropertyValue('--tx') || '0')
    const by = br.top - hr.top + br.height / 2 - parseFloat(btn.style.getPropertyValue('--ty') || '0')
    const dx = x - bx, dy = y - by, d = Math.hypot(dx, dy)
    const pull = active && d < 140 ? (1 - d / 140) * 0.35 : 0
    btn.style.setProperty('--tx', `${(dx * pull).toFixed(1)}px`)
    btn.style.setProperty('--ty', `${(dy * pull).toFixed(1)}px`)
  }, [])

  return (
    <div className="landing">
      <header className="land-nav">
        <div className="brand"><span className="brand-logo">1С</span>Ассистент</div>
        <button className="ghost" onClick={login}>Войти</button>
      </header>

      <section className="hero" ref={hero}>
        <PointerField onMove={onMove} />
        <div className="hero-inner">
          <p className="eyebrow">Ассистент для 1С</p>
          <h1>Спросите 1С обычными словами</h1>
          <p className="lead">Задайте вопрос про продажи, склад или расчёты — ассистент найдёт ответ в вашей базе и покажет, как его получил.</p>
          <div className="hero-actions">
            <button ref={magnet} className="primary magnet" onClick={login}>Войти</button>
            <a className="ghost" href="#how">Как это работает</a>
          </div>
          <ul className="landing-examples">
            <li>Выручка за сентябрь по филиалам</li>
            <li>Топ-10 клиентов за квартал</li>
            <li>Остатки на складах</li>
          </ul>
        </div>
      </section>

      <Suspense fallback={<section id="how" className="scene scene-loading" aria-busy="true" />}>
        <DbScene />
      </Suspense>

      <section className="final">
        <h2>Доступ под контролем</h2>
        <p>Роли, выбранные источники и журнал всех запросов. Ассистент только читает данные — в 1С ничего не меняется.</p>
        <button className="primary" onClick={login}>Войти и спросить</button>
      </section>
    </div>
  )
}
