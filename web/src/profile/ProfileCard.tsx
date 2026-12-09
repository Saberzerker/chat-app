import { useEffect, useRef, useState } from 'react'
import { getUser, startDirect, type UserCard } from '../api/api'
import { useApp } from '../app/context'
import { closeModal, navigate } from '../app/route'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Handle } from '../shared/Handle'
import { Button } from '../shared/Button'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { Spinner } from '../shared/icons'
import { useWide } from '../shared/useMedia'
import { GithubSection } from './GithubSection'

/** Not drawn: built from the dialog / sheet, avatar and button. Opens from a chat header, a group member row or a sender name. */
export function ProfileCard({ id }: { id: string }) {
  const { me, reloadChats } = useApp()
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
  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} narrow title={loaded ? loaded.display_name : t('profileSection')} onClose={closeModal}>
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
            {loaded.id !== me.id && (
              <>
                {starting === 'failed' && <LoadAlert text={t('cardMessageFailed')} />}
                <Button variant="primary" size="md" className="pc-message" ref={messageBtn} busy={starting === 'busy'} onClick={() => void message(loaded.id)}>
                  {t('cardMessage')}
                </Button>
              </>
            )}
            {loaded.github_username && <GithubSection key={loaded.id} id={loaded.id} />}
          </>
        )}
      </div>
    </Modal>
  )
}
