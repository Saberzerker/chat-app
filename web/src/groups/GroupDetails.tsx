import { useEffect, useRef, useState } from 'react'
import { ApiError, getConversation, getGroupPhotoUrl, patchConversation, requestGroupPhoto, type Conversation } from '../api/api'
import { useApp } from '../app/context'
import { closeModal } from '../app/route'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { Spinner } from '../shared/icons'

export const DESCRIPTION_MAX = 200
export const PHOTO_MAX = 2 * 1024 * 1024
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const photoOk = (f: Pick<File, 'type' | 'size'>) => PHOTO_TYPES.includes(f.type) && f.size > 0 && f.size <= PHOTO_MAX

/** PUT the picture's bytes to the one-time link from POST /group-photos; the id then goes into the save. */
async function uploadPhoto(file: File): Promise<string> {
  const { photo_id, upload_url } = await requestGroupPhoto({ type: file.type, size: file.size })
  const r = await fetch(upload_url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })
  if (!r.ok) throw new ApiError(r.status)
  return photo_id
}

/** Screen 304 for what stage 4 adds: the group's photo and description. Admins edit; the rest read. Members and name come with group info (stage 3). */
export function GroupDetails({ id }: { id: string }) {
  const { me } = useApp()
  const [chat, setChat] = useState<Conversation | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState<{ url: string | null; file?: File; removed?: boolean }>({ url: null })
  const [problem, setProblem] = useState<'photo' | 'save' | null>(null)
  const [busy, setBusy] = useState(false)
  const pick = useRef<HTMLInputElement>(null)
  const admin = chat?.members.find((m) => m.id === me.id)?.role === 'admin'

  useEffect(() => {
    let live = true
    setFailed(false)
    getConversation(id).then(
      async (c) => {
        if (!live) return
        const url = c.has_photo ? await getGroupPhotoUrl(id).then((p) => p.url, () => null) : null
        if (!live) return
        setChat(c)
        setText(c.description ?? '')
        setPhoto({ url })
      },
      () => live && setFailed(true),
    )
    return () => void (live = false)
  }, [id, attempt])
  useEffect(() => () => void (photo.file && photo.url && URL.revokeObjectURL(photo.url)), [photo])

  function choose(f: File | undefined) {
    if (!f) return
    if (!photoOk(f)) return setProblem('photo')
    setProblem(null)
    setPhoto({ url: URL.createObjectURL(f), file: f })
  }
  async function save() {
    if (!chat) return
    setBusy(true)
    setProblem(null)
    try {
      const body: Parameters<typeof patchConversation>[1] = {}
      if (text.trim() !== (chat.description ?? '')) body.description = text.trim()
      if (photo.file) body.photo_id = await uploadPhoto(photo.file)
      else if (photo.removed) body.remove_photo = true
      if (Object.keys(body).length) await patchConversation(id, body)
      setBusy(false)
      closeModal()
    } catch {
      setProblem('save')
      setBusy(false)
    }
  }

  const name = chat?.name || t('someone')
  return (
    <Modal variant="dialog" title={t('groupDetails')} onClose={closeModal} narrow>
      {failed && <LoadAlert text={t('chatLoadFailed')} onRetry={() => setAttempt((n) => n + 1)} />}
      {!chat && !failed && (
        <p className="nc-loading" role="status">
          <Spinner size={18} />
          {t('loading')}
        </p>
      )}
      {chat && (
        <form
          className="gd"
          onSubmit={(e) => {
            e.preventDefault()
            if (admin) void save()
          }}
        >
          <div className="gd-photo">
            {photo.url && !photo.removed ? <img className="gd-img" src={photo.url} alt="" /> : <Avatar name={name} size={72} group />}
            {admin && (
              <div className="gd-photo-actions">
                <input ref={pick} type="file" className="visually-hidden" tabIndex={-1} accept={PHOTO_TYPES.join(',')} onChange={(e) => (choose(e.target.files?.[0]), (e.target.value = ''))} />
                <Button variant="secondary" size="md" onClick={() => pick.current?.click()}>
                  {photo.url && !photo.removed ? t('groupPhotoChange') : t('groupPhotoChoose')}
                </Button>
                {photo.url && !photo.removed && (
                  <Button variant="secondary" size="md" onClick={() => setPhoto({ url: null, removed: true })}>
                    {t('groupPhotoRemove')}
                  </Button>
                )}
              </div>
            )}
          </div>
          <label className="field">
            <span className="field-label">{t('groupDescription')}</span>
            <textarea className="input field-input gd-text" rows={3} maxLength={DESCRIPTION_MAX} placeholder={t('groupDescriptionHint')} readOnly={!admin} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          {admin && <p className="muted">{`${Array.from(text).length}/${DESCRIPTION_MAX}`}</p>}
          {!admin && <p className="muted">{t('groupAdminOnly')}</p>}
          {problem && (
            <p role="alert" className="muted">
              {t(problem === 'photo' ? 'groupPhotoBad' : 'groupSaveFailed')}
            </p>
          )}
          <div className="dnd-actions">
            <Button variant="secondary" size="md" onClick={closeModal}>
              {admin ? t('cancel') : t('close')}
            </Button>
            {admin && (
              <Button variant="primary" size="md" type="submit" busy={busy}>
                {t('save')}
              </Button>
            )}
          </div>
        </form>
      )}
    </Modal>
  )
}
