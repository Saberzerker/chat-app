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
import { InviteLink } from '../rooms/InviteLink'
import { JoinRequests } from '../rooms/JoinRequests'
import { NewRepoRoom } from '../rooms/NewRepoRoom'
import { OpenInvite } from '../rooms/OpenInvite'
import { RoomsPane } from '../rooms/RoomsPane'
import { ProfileCard } from '../profile/ProfileCard'
import { Settings } from '../settings/Settings'
import { Setup } from '../setup/Setup'
import { useSetupStep } from '../setup/useSetupStep'
import { ChatIcon, RepoIcon } from '../shared/icons'
import { Splash } from '../shared/Splash'
import { Link } from '../shared/Link'
import { LoadAlert } from '../shared/LoadAlert'
import { useWide } from '../shared/useMedia'
import { GroupDetails } from '../groups/GroupDetails'
import { startPresence } from '../notify/push'
import { usePalette } from '../palette/Palette'
import { Tour } from '../tour/Tour'
import { startTourOnce } from '../tour/tourState'
import { AppCtx } from './context'
import { ProfileMenu } from './ProfileMenu'
import { chatIdOf, getRoute, inRooms, useRoute } from './route'
import { useAppData } from './useAppData'
import { PaneResizer } from '../shared/PaneResizer'
import { LIST } from '../shared/paneWidth'

/** What a signed-in person sees: rail (desktop) or tab bar (phone), the chat list, the open chat, and first-run setup over it. */
export function Frame() {
  const { data, load, reloadChats, setMe, onMessage, onReceipt, onEdit, onChat, markRead, dropChat } = useAppData()
  const [step, setSetup] = useSetupStep(data.status === 'ready' ? { me: data.me, chatCount: data.chats.length } : null)
  const route = useRoute()
  const wide = useWide()
  const palette = usePalette() // Ctrl+K / Cmd+K search
  useLive(data.status === 'ready' ? data.me.id : null, chatIdOf(route.path), onMessage, reloadChats, onReceipt, onEdit, onChat)

  const meId = data.status === 'ready' ? data.me.id : null
  useEffect(() => (meId ? startOutbox(meId) : undefined), [meId]) // this person's unsent messages, from the start and across chats
  useEffect(() => (meId ? startPresence(meId) : undefined), [meId]) // tells the server this browser is open, once a minute

  if (data.status === 'loading') return <Splash />
  if (data.status === 'error') {
    return (
      <div className="center">
        <LoadAlert text={t('loadFailed')} onRetry={load} />
      </div>
    )
  }

  const { me, chats } = data
  const chatId = chatIdOf(route.path)
  const rooms = inRooms(route.path)
  const modal = route.modal

  return (
    <AppCtx.Provider value={{ me, chats, reloadChats, markRead, setMe, dropChat }}>
      <div className={wide ? 'app app--wide' : 'app'} data-blur={step === 'done' ? undefined : step} inert={step !== 'done' || undefined}>
        {wide ? (
          <>
            <nav aria-label={t('mainNav')} className="rail">
              <Link to="/" aria-label={t('chats')} aria-current={rooms ? undefined : 'page'} className={rooms ? 'rail-link' : 'rail-link is-current'}>
                <ChatIcon />
              </Link>
              <Link to="/rooms" aria-label={t('repoRooms')} aria-current={rooms ? 'page' : undefined} className={rooms ? 'rail-link is-current' : 'rail-link'}>
                <RepoIcon />
              </Link>
              <ProfileMenu me={me} placement="up" className="avatar-btn avatar-btn--rail" />
            </nav>
            <div className="app-main">
              <ReconnectingBanner />
              <div className="app-panes">
                {rooms ? <RoomsPane wide /> : <ChatsPane wide />}
                <PaneResizer pane={LIST} />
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
            {rooms ? <RoomsPane wide={false} /> : <ChatsPane wide={false} />}
            <nav aria-label={t('mainNav')} className="tabbar">
              <Link to="/" aria-current={rooms ? undefined : 'page'} className={rooms ? 'tab' : 'tab is-current'}>
                <ChatIcon />
                {t('chats')}
              </Link>
              <Link to="/rooms" aria-current={rooms ? 'page' : undefined} className={rooms ? 'tab is-current' : 'tab'}>
                <RepoIcon />
                {t('repoRooms')}
              </Link>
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
          onFinish={() => {
            setSetup('done')
            queueMicrotask(() => getRoute().modal || startTourOnce(me.id)) // the tour follows a plain finish, not one that opens New chat etc.
          }}
        />
      )}
      {step === 'done' && !modal && <Tour meId={me.id} />}
      {modal?.kind === 'new-chat' && <NewChat />}
      {modal?.kind === 'new-group' && <NewGroup />}
      {modal?.kind === 'group-details' && <GroupDetails key={modal.id} id={modal.id} />}
      {modal?.kind === 'new-menu' && !wide && <NewMenuSheet />}
      {modal?.kind === 'settings' && <Settings section={modal.section} />}
      {modal?.kind === 'profile' && !(modal.panel && wide && chatId) && <ProfileCard id={modal.id} />}
      {modal?.kind === 'new-repo-room' && <NewRepoRoom />}
      {modal?.kind === 'invite-link' && <InviteLink id={modal.id} name={modal.name} />}
      {modal?.kind === 'open-invite' && <OpenInvite />}
      {modal?.kind === 'join-requests' && <JoinRequests id={modal.id} repo={modal.repo} />}
      {palette}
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
