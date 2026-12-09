import { useEffect } from 'react'
import { ChatPage } from '../chats/ChatPage'
import { ChatsPane } from '../chats/ChatsPane'
import { startOutbox } from '../chats/outbox'
import { useLive } from '../chats/useLive'
import { ReconnectingBanner } from '../connection/ReconnectingBanner'
import { t } from '../lang/i18n'
import { NewChat } from '../newchat/NewChat'
import { NewGroup } from '../newchat/NewGroup'
import { NewMenuSheet } from '../newchat/NewMenu'
import { Setup } from '../setup/Setup'
import { useSetupStep } from '../setup/useSetupStep'
import { ComingSoon } from '../shared/ComingSoon'
import { ChatIcon, RepoIcon, Spinner } from '../shared/icons'
import { Link } from '../shared/Link'
import { LoadAlert } from '../shared/LoadAlert'
import { useWide } from '../shared/useMedia'
import { GroupDetails } from '../groups/GroupDetails'
import { NotificationSettings } from '../notify/NotificationSettings'
import { startPresence } from '../notify/push'
import { AppCtx } from './context'
import { ProfileMenu } from './ProfileMenu'
import { chatIdOf, openModal, useRoute } from './route'
import { useAppData } from './useAppData'

/** What a signed-in person sees: rail (desktop) or tab bar (phone), the chat list, the open chat, and first-run setup over it. */
export function Frame() {
  const { data, load, reloadChats, setMe, onMessage, markRead } = useAppData()
  const [step, setSetup] = useSetupStep(data.status === 'ready' ? { me: data.me, chatCount: data.chats.length } : null)
  const route = useRoute()
  const wide = useWide()
  useLive(data.status === 'ready' ? data.me.id : null, chatIdOf(route.path), onMessage, reloadChats)

  const meId = data.status === 'ready' ? data.me.id : null
  useEffect(() => (meId ? startOutbox(meId) : undefined), [meId]) // this person's unsent messages, from the start and across chats
  useEffect(() => (meId ? startPresence(meId) : undefined), [meId]) // tells the server this browser is open, once a minute

  if (data.status !== 'ready') {
    return (
      <div className="center" role={data.status === 'error' ? undefined : 'status'}>
        {data.status === 'loading' ? (
          <>
            <Spinner size={24} />
            <span className="visually-hidden">{t('loading')}</span>
          </>
        ) : (
          <LoadAlert text={t('loadFailed')} onRetry={load} />
        )}
      </div>
    )
  }

  const { me, chats } = data
  const chatId = chatIdOf(route.path)
  const soon = () => openModal({ kind: 'soon', topic: 'repoRooms' })
  const modal = route.modal

  return (
    <AppCtx.Provider value={{ me, chats, reloadChats, markRead }}>
      <div className={wide ? 'app app--wide' : 'app'} data-blur={step === 'done' ? undefined : step} inert={step !== 'done' || undefined}>
        {wide ? (
          <>
            <nav aria-label={t('mainNav')} className="rail">
              <Link to="/" aria-label={t('chats')} aria-current="page" className="rail-link is-current">
                <ChatIcon />
              </Link>
              <button type="button" aria-label={t('repoRooms')} className="rail-link" onClick={soon}>
                <RepoIcon />
              </button>
              <ProfileMenu me={me} placement="up" className="avatar-btn avatar-btn--rail" />
            </nav>
            <div className="app-main">
              <ReconnectingBanner />
              <div className="app-panes">
                <ChatsPane wide />
                {chatId ? <ChatPage id={chatId} key={chatId} /> : <PickChat />}
              </div>
            </div>
          </>
        ) : chatId ? (
          <>
            <ReconnectingBanner />
            <ChatPage id={chatId} key={chatId} />
          </>
        ) : (
          <>
            <ReconnectingBanner />
            <ChatsPane wide={false} />
            <nav aria-label={t('mainNav')} className="tabbar">
              <Link to="/" aria-current="page" className="tab is-current">
                <ChatIcon />
                {t('chats')}
              </Link>
              <button type="button" className="tab" onClick={soon}>
                <RepoIcon />
                {t('repoRooms')}
              </button>
            </nav>
          </>
        )}
      </div>
      {step !== 'done' && (
        <Setup
          me={me}
          step={step}
          onSaved={(m) => {
            setMe(m)
            setSetup('started')
          }}
          onFinish={() => setSetup('done')}
        />
      )}
      {modal?.kind === 'new-chat' && <NewChat />}
      {modal?.kind === 'new-group' && <NewGroup />}
      {modal?.kind === 'notifications' && <NotificationSettings />}
      {modal?.kind === 'group-details' && <GroupDetails key={modal.id} id={modal.id} />}
      {modal?.kind === 'new-menu' && !wide && <NewMenuSheet />}
      {modal?.kind === 'soon' && <ComingSoon topic={modal.topic} />}
    </AppCtx.Provider>
  )
}

function PickChat() {
  return (
    <main className="pick-chat">
      <ChatIcon size={40} strokeWidth={1.4} />
      <p>{t('pickChat')}</p>
    </main>
  )
}
