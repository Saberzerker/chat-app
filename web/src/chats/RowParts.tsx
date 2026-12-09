import type { Message, Quote } from '../api/api'
import { t } from '../lang/i18n'
import { CloseIcon } from '../shared/icons'
import { nameOf } from './people'

export type Actions = { reply: (id: string) => void; thread: (rootOrId: string) => void; forward: (id: string) => void; /** Received text messages only; `auto` is the "translate messages I receive" setting asking. */ translate?: (id: string, auto?: boolean) => void }

/** What a quote shows of the message it answers: its text, "Message deleted", or what the file was. */
export function quoteText(q: Quote): string {
  if (q.deleted || (q.content === null && !q.attachment)) return t('messageDeleted')
  if (q.content) return q.content
  const a = q.attachment
  return !a ? t('messageDeleted') : a.kind === 'image' ? t('quoteImage') : a.kind === 'video' ? t('quoteVideo') : t('quoteFile', { name: a.file_name })
}

/** Above the text of a bubble: "Forwarded from X in Y", and the quote of the message this one answers. */
export function MessageBubbleExtras({ forwarded, quote }: { forwarded?: { display_name: string | null; conversation_name: string | null } | null; quote?: Quote | null }) {
  return (
    <>
      {forwarded && (
        <div className="msg-forwarded">
          {forwarded.conversation_name
            ? t('forwardedFromIn', { name: forwarded.display_name ?? t('someone'), chat: forwarded.conversation_name })
            : t('forwardedFrom', { name: forwarded.display_name ?? t('someone') })}
        </div>
      )}
      {quote && (
        <div className={quote.deleted ? 'msg-quote is-deleted' : 'msg-quote'}>
          <bdi className="msg-quote-who">{nameOf(quote.sender_id)}</bdi>
          <span className="msg-quote-text" dir="auto">{quoteText(quote)}</span>
        </div>
      )}
    </>
  )
}

/** Reply, Thread and Forward of one saved message: a small bar over the bubble's corner, shown on hover, on focus, or after a tap. */
export function RowActions({ id, root, name, actions, received = false }: { id: string; root: string | null; name: string; actions: Actions; received?: boolean }) {
  return (
    <div className="msg-actions" role="group" aria-label={t('rowActionsFor', { text: name })}>
      <button type="button" aria-label={t('replyNamed', { text: name })} onClick={() => actions.reply(id)}>
        {t('reply')}
      </button>
      <button type="button" aria-label={t('threadNamed', { text: name })} onClick={() => actions.thread(root ?? id)}>
        {t('thread')}
      </button>
      <button type="button" aria-label={t('forwardNamed', { text: name })} onClick={() => actions.forward(id)}>
        {t('forward')}
      </button>
      {received && actions.translate && (
        <button type="button" aria-label={t('translateNamed', { text: name })} onClick={() => actions.translate!(id)}>
          {t('translate')}
        </button>
      )}
    </div>
  )
}

/** Above the writing box while replying (screen 410): who and what is answered, and a way to cancel. */
export function ReplyBar({ name, text, onCancel }: { name: string; text: string; onCancel: () => void }) {
  return (
    <div className="reply-bar">
      <span className="reply-bar-text">
        <span className="reply-bar-who">{t('replyingTo', { name })}</span>
        <bdi className="reply-bar-quote">{text}</bdi>
      </span>
      <button type="button" className="avatar avatar-32 icon-btn" aria-label={t('cancelReply')} onClick={onCancel}>
        <CloseIcon size={15} />
      </button>
    </div>
  )
}

/** One line about a saved message, for the reply bar and the forward preview. */
export const previewOf = (m: Message) => quoteText({ id: m.id, sender_id: m.sender_id, kind: m.kind, content: m.content || null, deleted: false, attachment: m.attachments?.[0] ?? null })
