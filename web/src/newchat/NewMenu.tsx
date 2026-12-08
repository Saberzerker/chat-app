import { closeModal, replaceModal } from '../app/route'
import { t } from '../lang/i18n'
import { ChatIcon, GroupIcon, RepoIcon } from '../shared/icons'
import { Menu, MenuItem } from '../shared/Menu'
import { Modal } from '../shared/Modal'

/** The New menu's three items. The letters (labels keyNewChat, keyNewGroup, keyNewRepo) pick one, but only while this menu is open. */
export function NewMenuItems() {
  const chat = () => replaceModal({ kind: 'new-chat' })
  const group = () => replaceModal({ kind: 'soon', topic: 'newGroup' })
  const repo = () => replaceModal({ kind: 'soon', topic: 'newRepoRoom' })
  return (
    <Menu label={t('menuNew')} shortcuts={{ [t('keyNewChat').toLowerCase()]: chat, [t('keyNewGroup').toLowerCase()]: group, [t('keyNewRepo').toLowerCase()]: repo }}>
      <MenuItem icon={<ChatIcon size={19} />} title={t('newChat')} help={t('newChatHelp')} shortcut={t('keyNewChat')} onSelect={chat} />
      <MenuItem icon={<GroupIcon size={19} />} title={t('newGroup')} help={t('newGroupHelp')} shortcut={t('keyNewGroup')} onSelect={group} />
      <MenuItem icon={<RepoIcon size={19} />} title={t('newRepoRoom')} help={t('newRepoRoomHelp')} shortcut={t('keyNewRepo')} onSelect={repo} />
    </Menu>
  )
}

/** Phone: the New menu as a sheet. (On desktop it is a popover under the New button, in ChatsPane.) */
export function NewMenuSheet() {
  return (
    <Modal variant="sheet" title={t('menuNew')} onClose={closeModal}>
      <NewMenuItems />
    </Modal>
  )
}
