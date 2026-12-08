import { useApp } from '../app/context'
import { ProfileMenu } from '../app/ProfileMenu'
import { chatIdOf, closeModal, openModal, useRoute } from '../app/route'
import { t } from '../lang/i18n'
import { NewMenuItems } from '../newchat/NewMenu'
import { openNewChat, openNewMenu } from '../newchat/open'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { Link } from '../shared/Link'
import { Popover } from '../shared/Menu'

/** The chat list column: title, New, and the chats (screens 12 and 14). S2-8 builds the real rows in ChatRows. */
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
      {chats.length === 0 ? <EmptyChats /> : <ChatRows />}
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

/** Plain rows: the other person's name, linking to the chat. S2-8 replaces this with the designed rows (preview, time, unread). */
function ChatRows() {
  const { chats } = useApp()
  const open = chatIdOf(useRoute().path)
  return (
    <ul className="chat-rows">
      {chats.map((c) => {
        const name = c.other_user?.display_name || t('someone')
        return (
          <li key={c.id}>
            <Link to={`/chats/${encodeURIComponent(c.id)}`} className="row chat-link" aria-current={c.id === open ? 'page' : undefined} title={name}>
              <Avatar name={name} size={38} className="avatar-other" />
              <bdi className="chat-link-name">{name}</bdi>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
