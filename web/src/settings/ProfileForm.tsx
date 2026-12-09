import { useRef, useState, type FormEvent } from 'react'
import { ApiError, patchMe } from '../api/api'
import { t } from '../lang/i18n'
import type { Me } from '../session/session'
import { isLocked } from '../setup/setupState'
import { Avatar } from '../shared/Avatar'
import { Handle } from '../shared/Handle'
import { Button } from '../shared/Button'
import { GithubIcon } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'

export const NAME_MAX = 50
const BIO_MAX = 300
const STATUS_MAX = 80

/** Screen 313: name, bio and status line. The name limit is shown as a count that turns into a warning at the limit. */
export function ProfileForm({ me, onSaved, onCancel }: { me: Me; onSaved: (me: Me) => void; onCancel: () => void }) {
  const locked = isLocked(me)
  const [name, setName] = useState(me.display_name)
  const [bio, setBio] = useState(me.bio ?? '')
  const [status, setStatus] = useState(me.status ?? '')
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'nameRequired' | 'profileInvalid' | 'profileSaveFailed'>('idle')
  const busy = useRef(false)
  const nameInput = useRef<HTMLInputElement>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy.current || locked) return
    if (!name.trim()) {
      setState('nameRequired')
      return nameInput.current?.focus()
    }
    busy.current = true
    setState('busy')
    try {
      onSaved(await patchMe({ display_name: name.trim(), bio: bio.trim(), status: status.trim() }))
      setState('saved')
    } catch (err) {
      setState(err instanceof ApiError && err.status === 400 ? 'profileInvalid' : 'profileSaveFailed')
    } finally {
      busy.current = false
    }
  }

  const edit = (set: (v: string) => void) => (e: { target: { value: string } }) => (set(e.target.value), setState('idle'))
  return (
    <form className="set-form" onSubmit={save} noValidate>
      <div className="set-who">
        <Avatar name={name || me.display_name} src={me.avatar_path} size={80} />
        <Handle user={me} className="mono setup-username" />
      </div>
      <label className="field">
        <span className="field-label">{t('nameLabel')}</span>
        <input ref={nameInput} className="input field-input" value={name} maxLength={NAME_MAX} readOnly={locked} autoComplete="name" aria-invalid={state === 'nameRequired' || undefined} aria-describedby="name-count" onChange={edit(setName)} />
        <span id="name-count" className={`field-count${Array.from(name).length >= NAME_MAX ? ' is-full' : ''}`}>
          {t('nameCount', { n: Array.from(name).length, max: NAME_MAX })}
        </span>
      </label>
      {me.github_username && (
        <div className="github-row">
          <GithubIcon />
          <bdi className="mono github-name">{me.github_username}</bdi>
          <span className="github-note">{t('githubConnected')}</span>
        </div>
      )}
      <label className="field">
        <span className="field-label">
          {t('bioLabel')} <span className="optional">· {t('optional')}</span>
        </span>
        <input className="input field-input field-input--quiet" value={bio} maxLength={BIO_MAX} readOnly={locked} placeholder={t('bioPlaceholder')} onChange={edit(setBio)} />
      </label>
      <label className="field">
        <span className="field-label">
          {t('statusLabel')} <span className="optional">· {t('optional')}</span>
        </span>
        <input className="input field-input field-input--quiet" value={status} maxLength={STATUS_MAX} readOnly={locked} placeholder={t('statusPlaceholder')} onChange={edit(setStatus)} />
        <span className="field-count">{t('statusHelp')}</span>
      </label>
      {locked && <p className="soon-text">{t('profileLocked')}</p>}
      {(state === 'nameRequired' || state === 'profileInvalid' || state === 'profileSaveFailed') && <LoadAlert text={t(state)} />}
      {state === 'saved' && (
        <p role="status" className="set-saved">
          {t('profileSaved')}
        </p>
      )}
      <div className="gi-confirm">
        <Button variant="secondary" size="md" onClick={onCancel}>
          {t('cancel')}
        </Button>
        {!locked && (
          <Button type="submit" variant="primary" size="md" busy={state === 'busy'}>
            {state === 'busy' ? t('saving') : t('save')}
          </Button>
        )}
      </div>
    </form>
  )
}
