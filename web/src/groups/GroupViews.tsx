import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, removeMember, type Conversation } from '../api/api'
import { useApp } from '../app/context'
import { closeModal, openModal, replaceModal, useRoute } from '../app/route'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Handle } from '../shared/Handle'
import { Button } from '../shared/Button'
import { CloseIcon, PlusIcon } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { AddMembers } from './AddMembers'
import { EditGroup } from './EditGroup'
import { isAdmin } from './isAdmin'
import { GroupDetails } from './GroupDetails'

/** Everything a group chat opens from its header: info (a side panel on desktop, a sheet on phones), edit, add members, leave. */
export function GroupViews({ chat, title, reload, returnTo }: { chat: Conversation; title: string; reload: () => void; returnTo: React.RefObject<HTMLElement | null> }) {
  const { me, reloadChats } = useApp()
  const wide = useWide()
  const kind = useRoute().modal?.kind
  const [leaving, setLeaving] = useState(false)
  const left = chat.left_at_seq != null
  const admin = isAdmin(chat, me.id)
  const info = (
    <GroupInfo
      chat={chat}
      title={title}
      admin={admin}
      left={left}
      onAdd={() => replaceModal({ kind: 'group-add' })}
      onEdit={() => replaceModal({ kind: 'group-edit' })}
      onDetails={() => replaceModal({ kind: 'group-details', id: chat.id })}
      onLeave={() => setLeaving(true)}
    />
  )
  return (
    <>
      {kind === 'group-info' && (wide ? <Panel returnTo={returnTo}>{info}</Panel> : <Modal variant="sheet" tall title={t('groupInfo')} onClose={closeModal}>{info}</Modal>)}
      {kind === 'group-details' && <GroupDetails id={chat.id} />}
      {kind === 'group-edit' && <EditGroup chat={chat} reload={reload} />}
      {kind === 'group-add' && <AddMembers chat={chat} reload={reload} />}
      {leaving && (
        <Leave
          chat={chat}
          onClose={() => setLeaving(false)}
          onDone={() => {
            setLeaving(false)
            closeModal()
            reload()
            reloadChats()
          }}
        />
      )}
    </>
  )
}

/** Screen 303 on desktop: not a dialog, the chat stays usable beside it. Esc or the close button closes it. */
function Panel({ children, returnTo }: { children: React.ReactNode; returnTo: React.RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLElement>(null)
  const id = useId()
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    const home = returnTo.current
    return () => {
      // The panel closed and took the focus with it: back to the button that opened it.
      if (document.activeElement === document.body || !document.activeElement) home?.focus({ preventScroll: true })
    }
  }, [returnTo])
  return (
    <aside ref={ref} tabIndex={-1} aria-labelledby={id} className="gi-panel" onKeyDown={(e) => e.key === 'Escape' && closeModal()}>
      <div className="gi-head">
        <h2 id={id} className="modal-title">
          {t('groupInfo')}
        </h2>
        <button type="button" aria-label={t('close')} className="avatar avatar-36 icon-btn" onClick={closeModal}>
          <CloseIcon />
        </button>
      </div>
      {children}
    </aside>
  )
}

function GroupInfo({ chat, title, admin, left, onAdd, onEdit, onDetails, onLeave }: { chat: Conversation; title: string; admin: boolean; left: boolean; onAdd: () => void; onEdit: () => void; onDetails: () => void; onLeave: () => void }) {
  const { me } = useApp()
  const people = [...chat.members.filter((m) => m.id === me.id), ...chat.members.filter((m) => m.id !== me.id)]
  return (
    <>
      <div className="gi-scroll">
        <div className="gi-top">
          <Avatar name={title} size={80} group className="avatar-other" />
          <h3 className="gi-name">
            <bdi>{title}</bdi>
          </h3>
          <p className="gi-sub">{t('groupMembers', { n: chat.members.length })}</p>
        </div>
        <h3 className="nc-heading">{t('membersHeading')}</h3>
        {admin && (
          <button type="button" className="gi-row gi-add" onClick={onAdd}>
            <span className="avatar avatar-38 gi-plus">
              <PlusIcon size={18} />
            </span>
            <span className="gi-add-text">{t('addMembers')}</span>
          </button>
        )}
        <ul className="gi-list">
          {people.map((m) => (
            <li key={m.id} className="gi-item">
              <button type="button" className="gi-row gi-open" onClick={() => openModal({ kind: 'profile', id: m.id, panel: true })}>
                <Avatar name={m.display_name} src={m.avatar_path} size={38} className={m.id === me.id ? '' : 'avatar-other'} />
                <span className="gi-who">
                  <bdi className="gi-person">{m.id === me.id ? t('you') : m.display_name}</bdi>
                  <Handle user={m} className="nc-user mono" />
                </span>
              </button>
              {m.role === 'admin' && <span className="gi-badge">{t('adminBadge')}</span>}
            </li>
          ))}
        </ul>
      </div>
      {!left && (
        <div className="gi-foot">
          <Button variant="secondary" size="md" className="gi-edit" onClick={onDetails}>
            {t('groupDetails')}
          </Button>
          {admin && (
            <Button variant="secondary" size="md" className="gi-edit" onClick={onEdit}>
              {t('editGroup')}
            </Button>
          )}
          <Button variant="secondary" size="md" className="gi-leave" onClick={onLeave}>
            {t('leaveGroup')}
          </Button>
        </div>
      )}
    </>
  )
}

/** Leaving always asks first. */
function Leave({ chat, onClose, onDone }: { chat: Conversation; onClose: () => void; onDone: () => void }) {
  const { me } = useApp()
  const [failed, setFailed] = useState(false)
  const pressing = useRef(false)
  const onlyAdmin = chat.members.length > 1 && chat.members.filter((m) => m.role === 'admin').length === 1 && chat.members.some((m) => m.id === me.id && m.role === 'admin')
  async function leave() {
    if (pressing.current) return
    pressing.current = true
    setFailed(false)
    try {
      await removeMember(chat.id, me.id)
      onDone()
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return onDone() // the group is gone for us already
      setFailed(true)
    } finally {
      pressing.current = false
    }
  }
  return (
    <Modal variant="small" title={t('leaveTitle')} onClose={onClose}>
      <p className="soon-text">
        {t('leaveBody')}
        {onlyAdmin && ` ${t('leaveLastAdmin')}`}
      </p>
      {failed && <LoadAlert text={t('leaveFailed')} />}
      <div className="gi-confirm">
        <Button variant="secondary" size="md" data-autofocus onClick={onClose}>
          {t('stayInGroup')}
        </Button>
        <Button variant="primary" size="md" className="btn-danger" onClick={() => void leave()}>
          {t('leaveGroup')}
        </Button>
      </div>
    </Modal>
  )
}
