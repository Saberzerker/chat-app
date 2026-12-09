import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t, type LabelKey } from '../lang/i18n'
import { Button } from '../shared/Button'
import { endTour, placeCard, useTourOpen } from './tourState'
import './tour.css'

// Targets are found by the classes Frame and ChatsPane already have, so the tour needs no hooks in them.
const STEPS: { sel: string; title: LabelKey; body: LabelKey }[] = [
  { sel: '.rail > .rail-link:nth-child(1), .tabbar > .tab:nth-child(1)', title: 'tourChatsTitle', body: 'tourChatsBody' },
  { sel: '.rail > .rail-link:nth-child(2), .tabbar > .tab:nth-child(2)', title: 'tourRoomsTitle', body: 'tourRoomsBody' },
  { sel: '.new-btn', title: 'tourNewTitle', body: 'tourNewBody' },
  { sel: '.filter-row', title: 'tourFiltersTitle', body: 'tourFiltersBody' },
  { sel: '.avatar-btn', title: 'tourProfileTitle', body: 'tourProfileBody' },
]

function target(sel: string) {
  const el = document.querySelector(sel)
  const r = el?.getBoundingClientRect()
  return r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight ? r : null
}

/** "Get started" tour over the main app: a ring around one control at a time and a card beside it. */
export function Tour({ meId }: { meId: string }) {
  return useTourOpen() ? <Steps meId={meId} /> : null
}

function Steps({ meId }: { meId: string }) {
  const [steps] = useState(() => STEPS.filter((s) => target(s.sel))) // a phone shows fewer controls: those steps are left out
  const [i, setI] = useState(0)
  const ring = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const step = steps[i]
  const finish = () => endTour(meId)
  const go = (d: number) => (i + d >= steps.length ? finish() : setI(Math.max(0, i + d)))

  useEffect(() => {
    if (steps.length === 0) finish()
  })

  // The app behind is out of reach while the tour runs; focus goes home afterwards (the control that opened it is gone).
  useEffect(() => {
    const app = document.querySelector('.app')
    const from = document.activeElement as HTMLElement | null
    app?.setAttribute('inert', '')
    return () => {
      app?.removeAttribute('inert')
      if (from?.isConnected && from !== document.body) from.focus()
      else document.querySelector<HTMLElement>('[data-focus-home]')?.focus()
    }
  }, [])

  useLayoutEffect(() => {
    if (!step) return
    const place = () => {
      const r = target(step.sel)
      if (!r || !ring.current || !card.current) return
      const pad = 4
      const s = ring.current.style
      s.setProperty('--x', `${r.left - pad}px`)
      s.setProperty('--y', `${r.top - pad}px`)
      s.setProperty('--w', `${r.width + 2 * pad}px`)
      s.setProperty('--h', `${r.height + 2 * pad}px`)
      const p = placeCard(r, { w: card.current.offsetWidth, h: card.current.offsetHeight }, { w: innerWidth, h: innerHeight })
      card.current.style.setProperty('--x', `${p.x}px`)
      card.current.style.setProperty('--y', `${p.y}px`)
    }
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [step])

  useEffect(() => next.current?.focus(), [i])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const rtl = document.documentElement.dir === 'rtl'
      const forward = e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') || (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) // a focused button clicks itself
      const backward = e.key === 'ArrowUp' || e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')
      if (e.key !== 'Escape' && !forward && !backward) return
      e.preventDefault()
      if (e.key === 'Escape') finish()
      else go(forward ? 1 : -1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  if (!step) return null
  const count = t('tourStep', { n: i + 1, total: steps.length })
  return (
    <div className="tour">
      <div ref={ring} className="tour-ring" aria-hidden="true" />
      <div ref={card} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body" className="tour-card">
        <p className="tour-count">{count}</p>
        <h2 id="tour-title" className="tour-title">
          {t(step.title)}
        </h2>
        <p id="tour-body" className="tour-body">
          {t(step.body)}
        </p>
        <div className="tour-actions">
          <Button variant="secondary" size="md" onClick={finish}>
            {t('tourSkip')}
          </Button>
          <Button ref={next} variant="primary" size="md" onClick={() => go(1)}>
            {i === steps.length - 1 ? t('done') : t('tourNext')}
          </Button>
        </div>
      </div>
      <p className="visually-hidden" aria-live="polite">
        {`${count}. ${t(step.title)}. ${t(step.body)}`}
      </p>
    </div>
  )
}
