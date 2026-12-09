import { useEffect, useSyncExternalStore, type RefObject } from 'react'
import { call, json } from '../api/api'
import type { LabelKey } from '../lang/i18n'

/** The languages messages can be translated into (the app itself stays English / Arabic). */
export const TARGETS = [
  { code: 'en', label: 'langEn' },
  { code: 'ar', label: 'langAr' },
  { code: 'hi', label: 'langHi' },
  { code: 'fr', label: 'langFr' },
  { code: 'ja', label: 'langJa' },
] as const satisfies readonly { code: string; label: LabelKey }[]
export const targetLabel = (code: string): LabelKey => TARGETS.find((l) => l.code === code)?.label ?? 'langEn'

/** What one message shows: being translated, translated (or toggled back to the original), or failed. */
export type Translation = { status: 'busy' | 'done' | 'failed'; target: string; text?: string; original?: boolean }

const MAX_AT_ONCE = 3
const texts = new Map<string, string>() // `${messageId}:${target}` -> translated text, kept for the whole visit
const shown = new Map<string, Translation>() // messageId -> what its bubble shows
const listeners = new Set<() => void>()
const queue: (() => Promise<void>)[] = []
let running = 0

function set(id: string, value: Translation) {
  shown.set(id, value)
  listeners.forEach((fn) => fn())
}

function pump() {
  while (running < MAX_AT_ONCE && queue.length) {
    running++
    void queue.shift()!().finally(() => {
      running--
      pump()
    })
  }
}

/**
 * Translate one received message. `auto` (the "translate messages I receive" setting) asks once per message and leaves
 * alone one the reader already translated or toggled. 404, 429 and 503 all end as "Couldn't translate".
 */
// shortcut: a 429 is not retried, the reader can press Translate again; add a Retry-After wait if auto-translate hits it often.
export function translateMessage(chatId: string, id: string, target: string, auto = false) {
  const now = shown.get(id)
  if (auto && now) return
  const key = `${id}:${target}`
  const hit = texts.get(key)
  if (hit !== undefined) return set(id, { status: 'done', target, text: hit })
  if (now?.status === 'busy' && now.target === target) return
  set(id, { status: 'busy', target })
  queue.push(async () => {
    try {
      const r = await call<{ text: string }>(`/api/v1/conversations/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(id)}/translate`, json({ target }))
      texts.set(key, r.text)
      set(id, { status: 'done', target, text: r.text })
    } catch {
      set(id, { status: 'failed', target })
    }
  })
  pump()
}

export function toggleOriginal(id: string) {
  const now = shown.get(id)
  if (now?.status === 'done') set(id, { ...now, original: !now.original })
}

const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn))
export const useTranslation = (id: string | undefined) => useSyncExternalStore(subscribe, () => (id ? shown.get(id) : undefined))

/** Ask for a translation the first time the element scrolls into view. */
export function useTranslateInView(ref: RefObject<Element | null>, run: (() => void) | null) {
  useEffect(() => {
    const el = ref.current
    if (!run || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((seen) => {
      if (!seen.some((e) => e.isIntersecting)) return
      io.disconnect()
      run()
    })
    io.observe(el)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when asking starts or stops
  }, [ref, !!run])
}

/** Tests only. */
export function resetTranslations() {
  texts.clear()
  shown.clear()
  queue.length = 0
  running = 0
}
