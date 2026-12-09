import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, patchMe } from '../api/api'
import { openModal, type Modal } from '../app/route'
import { openNewChat } from '../newchat/open'
import { t, useLanguage } from '../lang/i18n'
import type { Me } from '../session/session'
import { Avatar } from '../shared/Avatar'
import { Handle } from '../shared/Handle'
import { Button } from '../shared/Button'
import { useFocusOnMount } from '../shared/focus'
import { AlertIcon, GithubIcon, LinkIcon, RepoIcon, SearchIcon } from '../shared/icons'
import { ThemePicker } from '../settings/ThemePicker'
import { markSetupDone } from './setupState'
import { StepCard } from '../shared/StepCard'

export type SetupStep = 'profile' | 'started'

/** Screens 06 and 07 (profile) and 09 (get started): a card over the blurred app (desktop) or the whole page (phone). */
export function Setup({ me, step, onSaved, onFinish }: { me: Me; step: SetupStep; onSaved: (me: Me) => void; onFinish: () => void }) {
  return (
    <div className="stage stage--over" data-step={step}>
      <StepCard key={step} className="card--roomy card--setup">
        {step === 'profile' ? <ProfileStep me={me} onSaved={onSaved} /> : <GetStarted me={me} onFinish={onFinish} />}
      </StepCard>
    </div>
  )
}

function ProfileStep({ me, onSaved }: { me: Me; onSaved: (me: Me) => void }) {
  const heading = useFocusOnMount<HTMLHeadingElement>()
  const language = useLanguage()
  const [name, setName] = useState(me.display_name)
  const [bio, setBio] = useState(me.bio ?? '')
  const [status, setStatus] = useState(me.status ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'nameRequired' | 'profileInvalid' | 'profileSaveFailed' | null>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  useEffect(() => () => void (alive.current = false), [])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const clean = name.trim()
    if (!clean) {
      setError('nameRequired')
      nameInput.current?.focus()
      return
    }
    setBusy(true)
    setError(null)
    try {
      // The language chosen before sign-in is saved to the profile now.
      onSaved(await patchMe({ display_name: clean, bio: bio.trim(), status: status.trim(), app_language: language }))
    } catch (err) {
      if (!alive.current) return
      setBusy(false)
      setError(err instanceof ApiError && err.status === 400 ? 'profileInvalid' : 'profileSaveFailed')
    }
  }

  return (
    <form className="setup-form" onSubmit={save} noValidate>
      <h1 ref={heading} tabIndex={-1} className="title">
        {t('profileTitle')}
      </h1>
      <p className="lede lede--tight">{me.github_username ? t('profileIntroGithub') : t('profileIntro')}</p>
      <div className="setup-who">
        <Avatar name={name || me.display_name} src={me.avatar_path} size={72} />
        <Handle user={me} className="mono setup-username" />
      </div>
      <label className="field">
        <span className="field-label">{t('nameLabel')}</span>
        <input
          ref={nameInput}
          className="input field-input"
          value={name}
          maxLength={50}
          autoComplete="name"
          aria-invalid={error === 'nameRequired' || undefined}
          aria-describedby={error ? 'setup-error' : undefined}
          onChange={(e) => setName(e.target.value)}
        />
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
        <input className="input field-input field-input--quiet" value={bio} maxLength={300} placeholder={t('bioPlaceholder')} onChange={(e) => setBio(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">
          {t('statusLabel')} <span className="optional">· {t('optional')}</span>
        </span>
        <input className="input field-input field-input--quiet" value={status} maxLength={80} placeholder={t('statusPlaceholder')} onChange={(e) => setStatus(e.target.value)} />
      </label>
      <div className="setup-themes">
        <span className="field-label">
          {t('themeTitle')} <span className="optional">· {t('optional')}</span>
        </span>
        <ThemePicker />
        <span className="field-count">{t('themeHint')}</span>
      </div>
      {error && (
        <div role="alert" id="setup-error" className="alert">
          <AlertIcon />
          <div className="alert-body">{t(error)}</div>
        </div>
      )}
      <Button type="submit" variant="primary" className="setup-continue" busy={busy}>
        {busy ? t('saving') : t('continue')}
      </Button>
    </form>
  )
}

function GetStarted({ me, onFinish }: { me: Me; onFinish: () => void }) {
  const heading = useFocusOnMount<HTMLHeadingElement>()
  const finish = () => {
    markSetupDone(me.id)
    onFinish()
  }
  const then = (modal: Modal) => () => {
    finish()
    openModal(modal)
  }
  return (
    <section aria-labelledby="started-title" className="setup-form">
      <h1 id="started-title" ref={heading} tabIndex={-1} className="title title--started">
        {t('startedTitle')}
      </h1>
      <p className="lede lede--tight">{t('startedIntro')}</p>
      <button
        type="button"
        className="row option option--main"
        onClick={() => {
          finish()
          openNewChat()
        }}
      >
        <span className="option-icon option-icon--main">
          <SearchIcon />
        </span>
        <span className="option-text">
          <span className="option-line">
            <span className="option-title">{t('messageSomeone')}</span>
            <span className="suggested">{t('suggested')}</span>
          </span>
          <span className="option-help">{t('messageSomeoneHelp')}</span>
        </span>
      </button>
      <button type="button" className="row option" onClick={then({ kind: 'open-invite' })}>
        <span className="option-icon">
          <LinkIcon />
        </span>
        <span className="option-text">
          <span className="option-title">{t('openInviteLink')}</span>
          <span className="option-help">{t('inviteHelp')}</span>
        </span>
      </button>
      <button type="button" className="row option" onClick={then({ kind: 'new-repo-room' })}>
        <span className="option-icon">
          <RepoIcon />
        </span>
        <span className="option-text">
          <span className="option-title">{t('startRepoRoom')}</span>
          <span className="option-help">{t('repoRoomHelp')}</span>
        </span>
      </button>
      <button type="button" className="skip" onClick={finish}>
        {t('skipForNow')}
      </button>
    </section>
  )
}
