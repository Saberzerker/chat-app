import { useRef, useState } from 'react'
import { ApiError, getConversation, removeMember, setRole, updateGroup, type Conversation } from '../api/api'
import { useApp } from '../app/context'
import { closeModal, replaceModal } from '../app/route'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { CloseIcon, Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { isAdmin } from './isAdmin'

const NAME_MAX = 100
type Draft = { name: string; history: boolean; roles: Record<string, string>; gone: string[] }
const draftOf = (c: Conversation): Draft => ({ name: c.name ?? '', history: !!c.history_open, roles: Object.fromEntries(c.members.map((m) => [m.id, m.role])), gone: [] })
/** What the server said no to, in words. */
const refusal = (e: unknown) => (e instanceof ApiError ? ({ 403: 'editNotAdmin', 404: 'editGone', 409: 'editNeedsAdmin' } as const)[e.status as 403] : undefined) ?? 'editFailed'

/** Screen 304. Changes are collected and sent on Save; anything the server refuses is listed, and the list shows the group as it is now. */
export function EditGroup({ chat, reload }: { chat: Conversation; reload: () => void }) {
  const { me } = useApp()
  const wide = useWide()
  const [base, setBase] = useState(chat) // the group as the draft started from, to work out what changed
  const [draft, setDraft] = useState(() => draftOf(chat))
  const [refused, setRefused] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const pressing = useRef(false)
  const admin = isAdmin(chat, me.id) // live: demoted while editing
  const name = draft.name.trim()
  const others = base.members.filter((m) => m.id !== me.id && !draft.gone.includes(m.id))
  const mine = chat.members.find((m) => m.id === me.id)

  async function save() {
    if (pressing.current || !name || !admin) return
    pressing.current = true
    setBusy(true)
    const from = base
    const bad = new Set<string>()
    const run = async (call: Promise<unknown>) => void (await call.catch((e) => bad.add(refusal(e))))
    const patch = { ...(name !== (from.name ?? '') && { name }), ...(draft.history !== !!from.history_open && { history_open: draft.history }) }
    if (Object.keys(patch).length) await run(updateGroup(chat.id, patch))
    // New admins first, so a swap never leaves the group without one.
    const changed = others.filter((m) => draft.roles[m.id] !== m.role)
    for (const m of [...changed.filter((m) => draft.roles[m.id] === 'admin'), ...changed.filter((m) => draft.roles[m.id] !== 'admin')]) await run(setRole(chat.id, m.id, draft.roles[m.id] as 'admin' | 'member'))
    for (const id of draft.gone) await run(removeMember(chat.id, id))
    const fresh = await getConversation(chat.id).catch(() => null)
    reload()
    pressing.current = false
    setBusy(false)
    if (bad.size === 0) return replaceModal({ kind: 'group-info' })
    if (fresh) {
      setBase(fresh)
      setDraft(draftOf(fresh))
    }
    setRefused([...bad])
  }

  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} tall title={t('editGroup')} onClose={closeModal}>
      <form
        className="ng-name ge-form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        {!admin && <LoadAlert text={t('editNotAdmin')} />}
        {refused.map((r) => (
          <LoadAlert key={r} text={t(r as 'editFailed')} />
        ))}
        <fieldset className="ge-fields" disabled={!admin}>
          <label className="ng-field">
            <span className="ng-label">{t('groupName')}</span>
            <input data-autofocus className="input field-input ng-input" maxLength={NAME_MAX} autoComplete="off" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="row nc-row ng-row ge-history">
            <input type="checkbox" className="visually-hidden" checked={draft.history} onChange={(e) => setDraft({ ...draft, history: e.target.checked })} />
            <span className="nc-who">{t('historyOpen')}</span>
            <span className={draft.history ? 'ng-check is-on' : 'ng-check'} aria-hidden="true">
              {draft.history && <Tick />}
            </span>
          </label>
          <h3 className="nc-heading">{t('membersAndAdmins')}</h3>
          <ul className="ge-list">
            <li className="ge-row">
              <Avatar name={me.display_name} src={me.avatar_path} size={34} />
              <bdi className="ge-name">{me.display_name}</bdi>
              <span className="ge-you">{mine?.role === 'admin' ? t('youAdmin') : t('you')}</span>
            </li>
            {others.map((m) => {
              const isAdmin = draft.roles[m.id] === 'admin'
              return (
                <li key={m.id} className="ge-row">
                  <Avatar name={m.display_name} src={m.avatar_path} size={34} className="avatar-other" />
                  <bdi className="ge-name">{m.display_name}</bdi>
                  <button type="button" className="ge-pill" onClick={() => setDraft({ ...draft, roles: { ...draft.roles, [m.id]: isAdmin ? 'member' : 'admin' } })}>
                    {isAdmin ? t('removeAdmin') : t('makeAdmin')}
                    <span className="visually-hidden"> — {m.display_name}</span>
                  </button>
                  <button type="button" aria-label={t('removeFromGroup', { name: m.display_name })} className="ge-x" onClick={(e) => removeRow(e.currentTarget, m.id)}>
                    <CloseIcon size={14} />
                  </button>
                </li>
              )
            })}
          </ul>
        </fieldset>
        <div className="ng-foot ng-foot--end">
          <Button variant="secondary" size="md" onClick={() => replaceModal({ kind: 'group-info' })}>
            {t('cancel')}
          </Button>
          {admin && (
            // not `disabled` while busy: a disabled button drops the keyboard focus out of the dialog
            <Button variant="primary" size="md" type="submit" className="ng-create" disabled={!name} aria-disabled={busy || undefined} icon={busy && <Spinner />}>
              {busy ? t('saving') : t('save')}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )

  /** The pressed button goes away with its row: the keyboard moves to the next row's button, or the one before. */
  function removeRow(button: HTMLElement, id: string) {
    const li = button.closest('li')
    const next = (li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector<HTMLElement>('.ge-pill')
    ;(next ?? button.closest('form')?.querySelector('input'))?.focus()
    setDraft({ ...draft, gone: [...draft.gone, id] })
  }
}

const Tick = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12l4 4 10-10" />
  </svg>
)
