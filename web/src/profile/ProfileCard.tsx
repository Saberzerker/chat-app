import { useEffect, useId, useRef, useState } from 'react'
import { getUser, startDirect, type UserCard } from '../api/api'
import { useApp } from '../app/context'
import { chatIdOf, closeModal, navigate, replaceModal, useRoute } from '../app/route'
import { chatName } from '../chats/people'
import { ChatActions } from '../folders/ChatMenu'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Handle } from '../shared/Handle'
import { Button } from '../shared/Button'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { CloseIcon, Spinner } from '../shared/icons'
import { useWide } from '../shared/useMedia'
import { GithubSection } from './GithubSection'

/** Not drawn: built from the dialog / sheet, avatar and button. Opens from a chat header, a group member row or a sender name;
 *  `panel`: in the chat's side panel on a wide screen (P-3, the slot Search and Thread use), else a dialog / sheet. */
export function ProfileCard({ id, panel = false }: { id: string; panel?: boolean }) {
  const { me, reloadChats, chats } = useApp()
  // The 1-1 the card was opened from: its settings sit under the card. Archiving takes it out of the list, so the last row seen is kept (as archived) to undo it.
  const chatId = chatIdOf(useRoute().path)
  // only for the other person of the open 1-1: never your own card, never a group sender's (group settings live in group info and the header menu)
  const row = id === me.id ? undefined : chats.find((c) => c.id === chatId && c.type === 'direct' && c.other_user?.id === id)
  const [kept, setKept] = useState(row)
  if (row && row !== kept) setKept(row)
  const chat = row ?? (kept && kept.id === chatId && kept.other_user?.id === id ? { ...kept, archived_at: kept.archived_at ?? 'archived' } : null)
  const settingsId = useId()
  const wide = useWide()
  const [card, setCard] = useState<UserCard | 'failed' | null>(null)
  const [tries, setTries] = useState(0)
  const [starting, setStarting] = useState<'idle' | 'busy' | 'failed'>('idle')

  useEffect(() => {
    const ctl = new AbortController()
    setCard(null)
    getUser(id, ctl.signal).then(setCard, () => !ctl.signal.aborted && setCard('failed'))
    return () => ctl.abort()
  }, [id, tries])

  async function message(userId: string) {
    if (starting === 'busy') return
    setStarting('busy')
    try {
      const chat = await startDirect(userId)
      reloadChats()
      navigate(`/chats/${encodeURIComponent(chat.id)}`) // also closes this card
    } catch {
      setStarting('failed')
    }
  }

  const loaded = card && card !== 'failed' ? card : null
  const messageBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => void messageBtn.current?.focus(), [loaded]) // the card arrives after the dialog opened, so focus moves here once it is in
  // Side panel: focus goes in when it opens and back to where it came from when it closes (a dialog does this itself).
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!panel) return
    const opener = document.activeElement as HTMLElement | null
    heading.current?.focus({ preventScroll: true })
    return () => void (opener?.isConnected && opener.focus({ preventScroll: true }))
  }, [panel])
  const title = loaded ? loaded.display_name : t('profileSection')
  const body = (
      <div className="pc">
        {card === null && <Spinner />}
        {card === 'failed' && <LoadAlert text={t('profileLoadFailed')} onRetry={() => setTries((n) => n + 1)} />}
        {loaded && (
          <>
            <Avatar name={loaded.display_name} src={loaded.avatar_path} size={80} />
            <bdi className="pc-name">{loaded.display_name}</bdi>
            <Handle user={loaded} className="mono pc-user" />
            {loaded.status && (
              <p className="pc-status" dir="auto">
                {loaded.status}
              </p>
            )}
            {loaded.bio && (
              <p className="pc-bio" dir="auto">
                {loaded.bio}
              </p>
            )}
            {loaded.id === me.id ? (
              <Button variant="primary" size="md" className="pc-message" ref={messageBtn} onClick={() => replaceModal({ kind: 'settings', section: 'profile' })}>
                {t('editProfile')}
              </Button>
            ) : (
              <>
                {starting === 'failed' && <LoadAlert text={t('cardMessageFailed')} />}
                <Button variant="primary" size="md" className="pc-message" ref={messageBtn} busy={starting === 'busy'} onClick={() => void message(loaded.id)}>
                  {t('cardMessage')}
                </Button>
              </>
            )}
            {loaded.github_username && <GithubSection key={loaded.id} id={loaded.id} />}
            {chat && (
              <section className="pc-settings" aria-labelledby={settingsId}>
                <h3 id={settingsId} className="nc-heading">
                  {t('settings')}
                </h3>
                <ChatActions chat={chat} name={chatName(chat)} own={[]} onChanged={reloadChats} />
              </section>
            )}
          </>
        )}
      </div>
  )
  if (!panel)
    return (
      <Modal variant={wide ? 'dialog' : 'sheet'} narrow title={title} onClose={closeModal}>
        {body}
      </Modal>
    )
  return (
    <aside className="thread-panel pc-panel" aria-label={t('profileSection')} onKeyDown={(e) => e.key === 'Escape' && closeModal()}>
      <div className="thread-head">
        <h2 ref={heading} tabIndex={-1} className="modal-title">
          <bdi>{title}</bdi>
        </h2>
        <button type="button" className="avatar avatar-36 icon-btn" aria-label={t('close')} onClick={closeModal}>
          <CloseIcon size={17} />
        </button>
      </div>
      {body}
    </aside>
  )
}
