import { openModal } from '../app/route'

export const openNewMenu = () => openModal({ kind: 'new-menu' })
export const openNewChat = () => openModal({ kind: 'new-chat' })
