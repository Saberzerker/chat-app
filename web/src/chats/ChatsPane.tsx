import { useApp } from '../app/context'
import { ProfileMenu } from '../app/ProfileMenu'
import { closeModal, openModal, useRoute } from '../app/route'
import { t } from '../lang/i18n'
import { NewMenuItems } from '../newchat/NewMenu'
import { openNewChat, openNewMenu } from '../newchat/open'
import { Button } from '../shared/Button'
import { Popover } from '../shared/Menu'
import { ChatRows } from './ChatRows'

/** The chat list column: title, New, and the chats (screens 12, 13 and 14). */
export function ChatsPane({ wide }: { wide: boolean }) {
  const { me, chats } = useApp()
  const route = useRoute()
  const menuOpen = route.modal?.kind === 'new-menu'
  return (
    <section aria-label={t('chats')} className="chats-pane">
      <div className="chats-head">
        {!wide && <ProfileMenu me={me} placement="down" className="avatar-btn avatar-btn--phone" />}
        <h1 className="chats-title" tabIndex={-1} data-focus-home>
          {t('chats')}
        </h1>
        <button type="button" data-popover-trigger aria-haspopup={wide ? 'menu' : 'dialog'} aria-expanded={menuOpen} className="chip btn-primary new-btn" onClick={() => (menuOpen ? closeModal() : openNewMenu())}>
          {t('newButton')}
        </button>
        {wide && menuOpen && (
          <Popover className="new-popover" onClose={closeModal}>
            <NewMenuItems />
          </Popover>
        )}
      </div>
      {chats.length === 0 ? <EmptyChats /> : <ChatRows wide={wide} />}
    </section>
  )
}

function EmptyChats() {
  return (
    <div className="empty-chats">
      <div aria-hidden="true" className="empty-art">
        <span className="empty-bubble empty-bubble--a" />
        <span className="empty-bubble empty-bubble--b" />
      </div>
      <h2 className="empty-title">{t('noChatsTitle')}</h2>
      <p className="empty-text">{t('noChatsBody')}</p>
      <div className="empty-actions">
        <Button variant="primary" size="md" className="btn--pill" onClick={openNewChat}>
          {t('findSomeone')}
        </Button>
        <Button variant="secondary" size="md" className="btn--pill" onClick={() => openModal({ kind: 'soon', topic: 'inviteLink' })}>
          {t('openInviteLink')}
        </Button>
      </div>
    </div>
  )
}
