const ID = /\/chats\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i

/** The room's link. It never expires: it only lets a person ask, an admin still approves. */
export const inviteLinkFor = (chatId: string) => `${location.origin}/chats/${chatId}`

/** The chat id inside a pasted link (or path), or null when the text is not a link to a chat. */
export function chatIdFromLink(text: string): string | null {
  const m = ID.exec(text.trim())
  return m ? m[1].toLowerCase() : null
}
