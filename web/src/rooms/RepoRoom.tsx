import './rooms.css'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { Conversation } from '../api/api'
import { useApp } from '../app/context'
import { openModal } from '../app/route'
import { t } from '../lang/i18n'
import { GroupIcon as MembersIcon, RepoIcon } from '../shared/icons'
import { PaneResizer } from '../shared/PaneResizer'
import { ROOM_CHAT } from '../shared/paneWidth'
import { useMedia } from '../shared/useMedia'
import { Activity } from './Activity'
import { Files } from './Files'
import { Issues, Pulls } from './Lists'
import { Overview } from './Overview'
import { RoomDetails } from './RoomDetails'
import { useJoinRequests } from './useJoinRequests'
import { lastTab, saveTab, TAB_LABEL, TABS, type RepoTab } from './tabs'

/** From this width the repo views and the chat sit side by side; below it they are tabs: Chat and every view in one scrolling row. */
export const useSplit = () => useMedia('(min-width: 1100px)')

/** A repo room (screens 505-509, 514): the repo's views beside the room chat. `chat` is the chat itself, made by the page. */
export function RepoRoom({ room, back, chat }: { room: Conversation; back: ReactNode; chat: ReactNode }) {
  const repo = room.repo!
  const split = useSplit()
  const [tab, setTab] = useState<RepoTab>(lastTab)
  const [onChat, setOnChat] = useState(true) // a small screen opens a room on its chat
  const [details, setDetails] = useState(false)
  const { me } = useApp()
  const admin = room.members.some((m) => m.id === me.id && m.role === 'admin')
  const requests = useJoinRequests(room.id, admin)
  const waiting = requests.state.status === 'ok' ? requests.state.items.length : 0
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus({ preventScroll: true }), [room.id])
  const nameBtn = useRef<HTMLButtonElement>(null)
  const opened = useRef(false)
  useEffect(() => {
    // closing the details hands focus back to the room name (the button that opened them may be gone)
    if (opened.current && !details) nameBtn.current?.focus()
    opened.current = details
  }, [details])

  const pick = (x: RepoTab) => {
    setTab(x)
    saveTab(x)
    setOnChat(false)
  }
  const chatShown = !split && onChat
  const label = (x: RepoTab) => t(TAB_LABEL[x])
  const name = `${repo.owner}/${repo.name}`

  const tabButton = (x: RepoTab) => (
    <button key={x} type="button" role="tab" aria-selected={!chatShown && tab === x} className="room-tab" onClick={() => pick(x)}>
      {label(x)}
    </button>
  )
  const row = useRef<HTMLDivElement>(null)
  const more = useMoreSide(row, split)
  useEffect(() => {
    if (!split) row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [split, tab, chatShown])

  const tabs = split ? (
    TABS.map(tabButton)
  ) : (
    <>
      <button type="button" role="tab" aria-selected={chatShown} className="room-tab" onClick={() => setOnChat(true)}>
        {t('roomChat')}
      </button>
      {TABS.map(tabButton)}
    </>
  )

  const detailsPanel = <RoomDetails room={room} waiting={waiting} onClose={() => setDetails(false)} />
  return (
    <main className="chat-page room-page">
      {!split && details && detailsPanel}
      {/* hidden, not removed, while a small screen shows the details: the chat's draft survives */}
      <section className="room-main" aria-label={name} hidden={!split && details}>
        <header className="chat-head">
          {!split && back}
          {/* the name button below is the keyboard way in; the icon is a bigger target for the pointer */}
          <span className="room-head-icon" aria-hidden="true" onClick={() => setDetails(true)}>
            <RepoIcon size={20} />
          </span>
          <div className="room-head-who">
            <h1 ref={heading} tabIndex={-1} className="chat-name mono" dir="ltr" title={name}>
              <button ref={nameBtn} type="button" className="person-link" onClick={() => setDetails(true)}>
                {name}
              </button>
            </h1>
            <span className="room-head-sub">{t('roomMembers', { n: room.members.length })}</span>
          </div>
          {admin && waiting > 0 && (
            <button type="button" className="chip room-requests-chip" onClick={() => openModal({ kind: 'join-requests', id: room.id, repo: name })}>
              {t('joinRequests')}
              <span className="badge">
                <span aria-hidden="true">{waiting}</span>
                <span className="visually-hidden">{t('joinRequestsBadge', { n: waiting })}</span>
              </span>
            </button>
          )}
        </header>
        <div ref={row} className="room-tabs" data-more={more} role="tablist" aria-label={t('roomViews')}>
          {tabs}
        </div>
        <div className="room-body" role="tabpanel" hidden={chatShown}>
          {tab === 'overview' && <Overview repo={repo} chatId={room.id} />}
          {tab === 'files' && <Files repo={repo} />}
          {tab === 'pulls' && <Pulls repo={repo} />}
          {tab === 'issues' && <Issues repo={repo} />}
          {tab === 'activity' && <Activity chatId={room.id} />}
        </div>
        {/* on a small screen the chat lives here, kept mounted so a half-written message survives a look at the files */}
        {!split && (
          <div className="room-chat" role="tabpanel" aria-label={t('roomChat')} hidden={!chatShown}>
            {chat}
          </div>
        )}
      </section>
      {split && <PaneResizer pane={ROOM_CHAT} />}
      {split && (
        <section className="room-chat" aria-label={t('roomChat')}>
          {details ? (
            detailsPanel
          ) : (
            <>
              <header className="chat-head">
                <h2 className="chat-name">{t('roomChatTitle')}</h2>
                <button type="button" aria-label={t('roomDetails')} className="room-details-btn" onClick={() => setDetails(true)}>
                  <MembersIcon />
                </button>
              </header>
              {chat}
            </>
          )}
        </section>
      )}
    </main>
  )
}

/** Which side of the small screen's tab row has tabs out of sight ('start', 'end' or 'both'), for the fade that hints at them. */
function useMoreSide(row: RefObject<HTMLDivElement | null>, off: boolean) {
  const [side, setSide] = useState<string>()
  useEffect(() => {
    const el = row.current
    if (off || !el) return
    const measure = () => {
      const start = el.scrollLeft > 1 // the layout never mirrors: the row always scrolls left to right
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setSide(start && end ? 'both' : start ? 'start' : end ? 'end' : undefined)
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    addEventListener('resize', measure)
    void document.fonts?.ready.then(measure) // the web font changes the tabs' widths
    return () => {
      el.removeEventListener('scroll', measure)
      removeEventListener('resize', measure)
    }
  }, [row, off])
  return off ? undefined : side
}
