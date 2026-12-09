import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, getConversation, type Conversation, type Member, type Message } from '../api/api'
import { useApp } from '../app/context'
import { translateMessage } from '../translate/translate'
import { closeModal, getRoute, inArchive, inRooms, openModal, useRoute } from '../app/route'
import { ProfileCard } from '../profile/ProfileCard'
import { GroupViews } from '../groups/GroupViews'
import { ChatHeaderMenu } from '../folders/ChatMenu'
import { rich, t, useLanguage } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { BackIcon, InfoIcon, PanelIcon, SearchIcon, Spinner } from '../shared/icons'
import { Link } from '../shared/Link'
import { LoadAlert } from '../shared/LoadAlert'
import { useWide } from '../shared/useMedia'
import { AttachMenu } from '../attach/AttachMenu'
import { viewables } from '../attach/files'
import { MediaViewer } from '../attach/MediaViewer'
import { UploadTray } from '../attach/UploadTray'
import { useUploads } from '../attach/useUploads'
import { Composer } from './Composer'
import { RepoRoom } from '../rooms/RepoRoom'
import { RoomInvitation } from '../rooms/RoomInvitation'
import { DeleteDialog } from './DeleteDialog'
import { ForwardPicker } from './ForwardPicker'
import { ellipsize, minutesLeft } from './messages'
import { useNow } from './useNow'
import { MessageList } from './MessageList'
import { nameOf, remember } from './people'
import { useStatuses } from './presence'
import { liveConfigured, onMemberReceipt, onUp } from './realtime'
import { markRead as markSeen } from './receipts'
import { previewOf, ReplyBar } from './RowParts'
import { goneInfo } from './system'
import { ThreadPanel } from './ThreadPanel'
import { SearchPanel } from './SearchPanel'
import { NotifyPrompt } from '../notify/NotifyPrompt'
import { shouldAsk } from '../notify/push'
import { cursorsOf, raiseSeen } from './ticks'
import { useTypers, useTypingSender } from './typing'
import { useChat } from './useChat'

const SNIPPET = '```\n\n```'

type State = { status: 'loading' } | { status: 'missing' } | { status: 'error' } | { status: 'ok'; chat: Conversation }

/** An open chat: header, messages, composer. The address /chats/{id} is the chat, so a reload comes back to it. */
export function ChatPage({ id }: { id: string }) {
  const { me, markRead } = useApp()
  const wide = useWide()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const stale = useRef(false) // the last refresh of a chat already showing failed
  const heading = useRef<HTMLHeadingElement>(null)
  const [thread, setThread] = useState<{ root: string; target: string } | null>(null) // the open thread: its first message, and what the next reply answers
  const [searching, setSearching] = useState(false)
  const jumpTo = useRef<((m: Message) => Promise<void>) | null>(null)
  const infoBtn = useRef<HTMLButtonElement>(null)
  const modal = useRoute().modal
  const panelOpen = modal?.kind === 'group-info'
  // P-3: a name or avatar clicked in the chat opens the profile card in the side panel on a wide screen; one panel at a time
  const profile = wide && modal?.kind === 'profile' && modal.panel ? modal.id : null
  const reload = () => setAttempt((n) => n + 1)
  const [selfLeft, setSelfLeft] = useState(false) // left on purpose (else removed); read from the system line, which Thread holds

  useEffect(() => {
    const ctl = new AbortController()
    getConversation(id, ctl.signal).then(
      (chat) => {
        if (ctl.signal.aborted) return
        stale.current = false
        remember(chat.members)
        setState({ status: 'ok', chat })
      },
      (e) => {
        if (ctl.signal.aborted) return
        stale.current = true
        // A chat already showing stays: an error screen would throw away the text being written.
        setState((s) => (s.status === 'ok' ? s : { status: e instanceof ApiError && (e.status === 404 || e.status === 400) ? 'missing' : 'error' }))
      },
    )
    return () => ctl.abort()
  }, [id, attempt])
  useEffect(() => onUp(() => stale.current && setAttempt((n) => n + 1)), [])
  useEffect(() => {
    if (profile) (setThread(null), setSearching(false))
  }, [profile])
  useEffect(() => {
    if ((thread || searching) && getRoute().modal?.kind === 'profile') closeModal()
  }, [thread, searching])

  const opened = state.status === 'ok' ? state.chat.id : null
  const live = state.status === 'ok' && state.chat.left_at_seq == null
  const typers = useTypers(live ? opened : null, me.id)
  const others = state.status === 'ok' ? state.chat.members.filter((m) => m.id !== me.id).map((m) => m.id) : []
  const statuses = useStatuses(live ? others : [])
  useEffect(() => heading.current?.focus({ preventScroll: true }), [opened]) // a new page: tell screen readers
  useEffect(() => (opened ? markRead(opened) : undefined), [opened, markRead]) // opening a chat clears its unread count on this screen

  const back = !wide && (
    <Link to={inArchive(location.pathname) ? '/archived' : inRooms(location.pathname) ? '/rooms' : '/'} className="icon-link" aria-label={t('backToChats')}>
      <BackIcon size={22} />
    </Link>
  )

  const missingPage = (
    <main className="chat-page">
      <header className="chat-head">{back}</header>
      <div className="chat-body">
        <LoadAlert text={t('chatMissing')} />
      </div>
    </main>
  )
  if (state.status === 'missing') {
    // Not your chat: if it is a repo room (a link someone shared) you see its invitation, else the chat is not there.
    const reload = () => {
      setState({ status: 'loading' })
      setAttempt((n) => n + 1)
    }
    return <RoomInvitation id={id} back={back} onMember={reload} missing={missingPage} />
  }
  if (state.status !== 'ok') {
    return (
      <main className="chat-page" aria-busy={state.status === 'loading'}>
        <header className="chat-head">{back}</header>
        <div className={state.status === 'loading' ? 'chat-body chat-wait' : 'chat-body'}>
          {state.status === 'loading' && (
            <p className="nc-loading" role="status">
              <Spinner size={18} />
              {t('loading')}
            </p>
          )}
          {state.status !== 'loading' && (
            <LoadAlert
              text={t('chatLoadFailed')}
              onRetry={
                state.status === 'error'
                  ? () => {
                      setState({ status: 'loading' })
                      setAttempt(attempt + 1)
                    }
                  : undefined
              }
            />
          )}
        </div>
      </main>
    )
  }
  const group = state.chat.type === 'group'
  const left = state.chat.left_at_seq != null
  const other = state.chat.members.find((m) => m.id !== me.id) ?? state.chat.members[0]
  if (state.chat.type === 'repo' && state.chat.repo) {
    // A repo room: the repo's views beside the chat (a group chat underneath, named after the repo).
    const name = `${state.chat.repo.owner}/${state.chat.repo.name}`
    const chatView = (
      <Thread id={state.chat.id} title={name} group members={state.chat.members} typers={typers} meId={me.id} admin={state.chat.members.some((m) => m.id === me.id && m.role === 'admin')} wide={wide} leftAt={state.chat.left_at_seq ?? null} onGone={setSelfLeft} onSystem={reload} onThread={(root, target = root) => setThread({ root, target })} jumpTo={jumpTo} />
    )
    return (
      <>
        <RepoRoom room={state.chat} back={back} chat={chatView} />
        {thread && <ThreadPanel key={thread.root} chatId={state.chat.id} root={thread.root} target={thread.target} meId={me.id} wide={wide} onTarget={(target) => setThread({ root: thread.root, target })} onClose={() => setThread(null)} />}
        {profile && <ProfileCard key={profile} id={profile} panel />}
      </>
    )
  }
  const title = (group ? state.chat.name : other.display_name) || t('someone')
  const status = statuses.get(other.id)
  const heard = others.length > 0 && others.every((id) => statuses.has(id)) // an online count only once everyone has answered
  const members = t('groupMembers', { n: state.chat.members.length })
  const sub = group
    ? left
      ? t(selfLeft ? 'leftSub' : 'removedSub')
      : heard
        ? t('groupOnline', { members, n: 1 + others.filter((id) => statuses.get(id) === 'online').length })
        : members
    : typers.length > 0
      ? t('typing')
      : status
        ? t(status)
        : liveConfigured
          ? '\u00a0' // keeps the line, so the header does not grow when the status arrives
          : null
  return (
    <div className="chat-split">
      <main className="chat-page">
        <header className="chat-head">
          {back}
          <Avatar name={title} src={group ? null : other.avatar_path} size={36} group={group} className="avatar-other" />
          <div className="chat-titles">
            <h1 ref={heading} tabIndex={-1} className="chat-name" title={title}>
              {group ? (
                <bdi>{title}</bdi>
              ) : (
                <button type="button" className="person-link" onClick={() => openModal({ kind: 'profile', id: other.id, panel: true })}>
                  <bdi>{title}</bdi>
                </button>
              )}
            </h1>
            {sub !== null && <p className={`chat-sub${!group && typers.length > 0 ? ' is-typing' : ''}`}>{sub}</p>}
          </div>
          <button type="button" className="avatar avatar-40 icon-btn chat-head-btn" aria-label={t('searchOpen')} aria-expanded={searching} onClick={() => setSearching(!searching)}>
            <SearchIcon size={19} />
          </button>
          <ChatHeaderMenu chat={state.chat} name={title} />
          {group && !left && (
            <button ref={infoBtn} type="button" className="icon-link chat-info" aria-label={t('groupInfo')} aria-expanded={wide ? panelOpen : undefined} onClick={() => (panelOpen ? closeModal() : openModal({ kind: 'group-info' }))}>
              <PanelIcon size={20} />
            </button>
          )}
        </header>
        <Thread id={state.chat.id} title={title} group={group} members={state.chat.members} typers={typers} meId={me.id} admin={state.chat.members.some((m) => m.id === me.id && m.role === 'admin')} wide={wide} leftAt={state.chat.left_at_seq ?? null} onGone={setSelfLeft} onSystem={reload} onThread={(root, target = root) => setThread({ root, target })} jumpTo={jumpTo} />
      </main>
      {group && <GroupViews chat={state.chat} title={title} reload={reload} returnTo={infoBtn} />}
      {thread && <ThreadPanel key={thread.root} chatId={state.chat.id} root={thread.root} target={thread.target} meId={me.id} wide={wide} onTarget={(target) => setThread({ root: thread.root, target })} onClose={() => setThread(null)} />}
      {profile && <ProfileCard key={profile} id={profile} panel />}
      {searching && (
        <SearchPanel
          chatId={state.chat.id}
          meId={me.id}
          wide={wide}
          onClose={() => setSearching(false)}
          onJump={(m) => {
            if (!wide) setSearching(false)
            void jumpTo.current?.(m)
          }}
        />
      )}
    </div>
  )
}

/** The messages and the box to write in. Mounted once the chat itself is known. */
function Thread({ id, title, group, members, typers, meId, admin, wide, leftAt, onGone, onSystem, onThread, jumpTo }: { id: string; title: string; group: boolean; members: Member[]; typers: string[]; meId: string; admin: boolean; wide: boolean; leftAt: number | null; onGone: (left: boolean) => void; onSystem: () => void; onThread: (root: string, target?: string) => void; jumpTo: React.RefObject<((m: Message) => Promise<void>) | null> }) {
  const { state, pending, accept, older, loadOlder, edit, remove, send, retryUnsent, deleteUnsent, retry, retryOlder, trim, detached, jump, latest } = useChat(id)
  const [found, setFound] = useState<{ id: string } | null>(null)
  useEffect(() => {
    jumpTo.current = async (m) => {
      if (await jump(m.seq)) setFound({ id: m.id })
    }
  })
  const avatar = group ? null : members.find((m) => m.id !== meId)?.avatar_path
  const [text, setText] = useState('')
  const [prompting, setPrompting] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const uploads = useUploads(id, accept)
  const choose = useRef<(() => void) | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null) // the message the next one answers (screen 410)
  const [forwarding, setForwarding] = useState<string | null>(null) // id of the message in the forward picker
  const { chats, me } = useApp()
  const appLanguage = useLanguage()
  const forwarded = forwarding ? state.messages.find((m) => m.id === forwarding) : undefined
  const actions = {
    // A reply to something already in a thread (depth 2 and more) is written in the thread.
    reply: (mid: string) => {
      const m = state.messages.find((x) => x.id === mid)
      if (!m) return
      if (m.thread_root_id) return onThread(m.thread_root_id, m.id)
      setReplyTo(m)
      box.current?.focus()
    },
    thread: (rootOrId: string) => onThread(rootOrId),
    forward: setForwarding,
    // Translate (one-off) reads into the app's language; auto-translate uses the Settings choice.
    translate: (mid: string, auto?: boolean) => translateMessage(id, mid, auto ? (me.message_language ?? 'en') : appLanguage, auto),
  }
  const media = useMemo(() => viewables(state.messages), [state.messages])
  // Editing a message uses the box, with its own text: the draft comes back when it ends.
  const [editing, setEditing] = useState<{ id: string; original: string; created: number } | null>(null)
  const [editText, setEditText] = useState('')
  const [editError, setEditError] = useState<'msgEditTooLate' | 'msgEditFailed' | null>(null)
  const saving = useRef(false)
  const [deleting, setDeleting] = useState<{ id: string; content: string } | null>(null)
  const startEdit = (messageId: string, content: string, created: number) => {
    setEditing({ id: messageId, original: content, created })
    setEditText(content)
    setEditError(null)
    setTimeout(() => box.current?.focus(), 0) // after the menu has handed focus back
  }
  const endEdit = () => {
    setEditing(null)
    setEditError(null)
    box.current?.focus()
  }
  function save(v: string): 'wait' | true {
    if (!editing || saving.current) return 'wait'
    if (v === editing.original) return void endEdit(), true
    saving.current = true
    edit(editing.id, v).then(endEdit, (e) => setEditError(e instanceof ApiError && e.status === 409 ? 'msgEditTooLate' : 'msgEditFailed')).finally(() => (saving.current = false))
    return 'wait'
  }
  const [seenBy, setSeenBy] = useState<ReadonlyMap<string, { delivered: number; read: number }>>(new Map())
  const { ping, stop } = useTypingSender(id, leftAt === null)
  // Cursors that came live; the member list holds those from when the chat was fetched, and the higher one counts.
  useEffect(
    () =>
      onMemberReceipt((r) => {
        if (r.conversation_id !== id) return
        setSeenBy((m) => raiseSeen(m, [{ id: r.user_id, delivered: r.delivered_seq, read: r.read_seq }]))
      }),
    [id],
  )
  // After a reconnect: cursors missed while offline. Only the cursors are taken, so group info and the draft stay as they are.
  useEffect(
    () =>
      onUp(() => {
        getConversation(id).then(
          (c) => setSeenBy((m) => raiseSeen(m, c.members.map((x) => ({ id: x.id, delivered: x.delivered_seq ?? 0, read: x.read_seq ?? 0 })))),
          () => {}, // the next live receipt or reconnect fixes it
        )
      }),
    [id],
  )
  const cursors = useMemo(() => cursorsOf(members, meId, seenBy), [members, meId, seenBy])
  const ok = state.status === 'ok'
  const empty = ok && state.messages.length === 0 && pending.length === 0 && uploads.items.length === 0
  // A group changed (someone added, removed, renamed): ask for the chat again, which also teaches us new names. Only for
  // a system message newer than what was there at load; older ones also appear while scrolling back.
  const known = useRef<number | null>(null)
  const newest = state.messages.at(-1)?.seq ?? 0
  const system = state.messages.findLast((m) => m.kind === 'system')?.seq ?? 0
  useEffect(() => {
    if (!group || !ok) return
    if (known.current !== null && system > known.current) onSystem()
    known.current = Math.max(known.current ?? newest, system)
  }, [ok, system]) // eslint-disable-line react-hooks/exhaustive-deps -- newest counts only at load; onSystem is a new function each render
  useEffect(() => {
    if (leftAt !== null) onGone(goneInfo(state.messages, leftAt).left)
  }, [leftAt, state.messages, onGone])
  return (
    <>
      {state.status === 'loading' && (
        <div className="chat-body chat-wait" aria-busy="true">
          <p className="nc-loading" role="status">
            <Spinner size={18} />
            {t('loading')}
          </p>
        </div>
      )}
      {state.status === 'error' && (
        <div className="chat-body">
          <LoadAlert text={t('chatLoadFailed')} onRetry={retry} />
        </div>
      )}
      {empty && (
        <div className="chat-body chat-start">
          <Avatar name={title} src={avatar} size={wide ? 80 : 72} group={group} className="avatar-other" />
          <div className="chat-start-name">
            <bdi>{title}</bdi>
          </div>
          <p className="chat-start-text">{t('chatStart')}</p>
          <Button
            variant="secondary"
            size="md"
            className="chat-start-hi"
            onClick={() => {
              setText(t('hi'))
              box.current?.focus()
            }}
          >
            {t('sayHi')}
          </Button>
        </div>
      )}
      {ok && !empty && (
        <MessageList messages={state.messages} pending={pending} hasMore={state.hasMore} older={older} meId={meId} name={title} group={group} members={members} cursors={cursors} typers={typers} onSeen={(seq) => markSeen(id, seq)} onOlder={loadOlder} onRetryOlder={retryOlder} onRetryUnsent={retryUnsent} onDeleteUnsent={deleteUnsent} onTrim={trim} admin={admin} onEdit={startEdit} onDeleteMessage={(messageId, content) => setDeleting({ id: messageId, content })} onView={setViewing} actions={actions} uploads={uploads.items} onCancelUpload={uploads.cancel} onRetryUpload={uploads.retry} found={found} detached={detached} onLatest={latest} autoTranslate={!!me.message_language} />
      )}
      <UploadTray notice={uploads.notice} onDismiss={uploads.dismiss} onChoose={() => choose.current?.()} />
      {viewing && <MediaViewer items={media} startId={viewing} onClose={() => setViewing(null)} onForward={setForwarding} />}
      {forwarded && <ForwardPicker message={forwarded} chats={chats} onClose={() => setForwarding(null)} onDone={() => setForwarding(null)} />}
      {deleting && <DeleteDialog content={deleting.content} onDelete={() => remove(deleting.id)} onClose={() => setDeleting(null)} />}
      {prompting && <NotifyPrompt meId={meId} onDone={() => setPrompting(false)} />}
      {leftAt === null ? (
        <>
          {editing && <EditBar created={editing.created} error={editError} onCancel={endEdit} onSave={() => void box.current?.form?.requestSubmit()} />}
          <Composer placeholder={group ? t('messageGroup') : t('messagePlaceholder', { name: ellipsize(title, NAME_MAX) })} value={editing ? editText : text} onChange={editing ? (v) => (setEditText(v), setEditError(null)) : (v) => (setText(v), v ? ping() : stop())} onSend={editing ? save : (v) => (stop(), send(v, replyTo?.id) && (setReplyTo(null), shouldAsk(meId) && setPrompting(true), true))} onBlur={stop} onEscape={editing ? endEdit : undefined} disabled={!ok} boxRef={box} bar={!editing && replyTo && <ReplyBar name={nameOf(replyTo.sender_id)} text={previewOf(replyTo)} onCancel={() => (setReplyTo(null), box.current?.focus())} />} attach={<AttachMenu onFiles={uploads.add} onSnippet={() => (setText((v) => `${v}${v && !v.endsWith('\n') ? '\n' : ''}${SNIPPET}`), box.current?.focus())} disabled={!ok || !!editing} chooseRef={choose} />} />
        </>
      ) : (
        <ReadOnlyNotice messages={state.messages} leftAt={leftAt} />
      )}
    </>
  )
}

const NAME_MAX = 30 // a longer name would not fit the placeholder on one line

/** Screens 308/309: above the box while a message is edited: time left, how to finish, and Cancel and Save. */
function EditBar({ created, error, onCancel, onSave }: { created: number; error: 'msgEditTooLate' | 'msgEditFailed' | null; onCancel: () => void; onSave: () => void }) {
  const left = minutesLeft(created, useNow())
  return (
    <div className="edit-bar">
      <span className="edit-text">{rich('editingHint', { n: String(left), esc: <kbd>{t('keyEsc')}</kbd>, enter: <kbd>{t('keyEnter')}</kbd> })}</span>
      <Button variant="secondary" size="md" onClick={onCancel}>
        {t('cancel')}
      </Button>
      <Button variant="primary" size="md" onClick={onSave}>
        {t('save')}
      </Button>
      {error && (
        <p className="edit-error" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  )
}

/** Removed or left: the history stays, the box to write in is replaced by this (screen 305). Says why once the system line is loaded. */
function ReadOnlyNotice({ messages, leftAt }: { messages: Message[]; leftAt: number }) {
  const gone = goneInfo(messages, leftAt)
  return (
    <div className="ro-notice" role="status">
      <InfoIcon size={20} />
      <div>
        <div className="ro-title">{gone.left ? t('leftNotice') : gone.by ? t('removedNotice', { name: gone.by }) : t('removedNoticeUnknown')}</div>
        <div className="ro-hint">{t('readOnlyHint')}</div>
      </div>
    </div>
  )
}
