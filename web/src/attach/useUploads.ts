import { useCallback, useEffect, useReducer, useRef } from 'react'
import { ApiError, type Message } from '../api/api'
import { refusal } from './files'
import { uploadAndSend } from './upload'
import { noUploads, uploadsReducer } from './uploadsState'

/** The files being sent in one chat. Each is its own message once uploaded (its client_id is the upload id); `onSaved` hands that message to the chat. */
export function useUploads(chatId: string, onSaved: (m: Message) => void) {
  const [state, dispatch] = useReducer(uploadsReducer, noUploads)
  const ctls = useRef(new Map<string, AbortController>())
  const saved = useRef(onSaved)
  useEffect(() => void (saved.current = onSaved))
  useEffect(() => () => ctls.current.forEach((c) => c.abort()), []) // leaving the chat cancels what is still going up

  const add = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const bad = refusal(file)
        if (bad) {
          dispatch({ t: 'notice', notice: { name: file.name, size: file.size, why: bad } })
          continue
        }
        const id = crypto.randomUUID()
        const ctl = new AbortController()
        ctls.current.set(id, ctl)
        dispatch({ t: 'add', upload: { id, name: file.name, size: file.size, loaded: 0, at: Date.now() } })
        uploadAndSend(chatId, file, (loaded) => dispatch({ t: 'progress', id, loaded }), ctl.signal, id).then(
          (m) => (dispatch({ t: 'remove', id }), saved.current(m)),
          (e) => {
            if (ctl.signal.aborted) return
            dispatch({ t: 'remove', id })
            const status = e instanceof ApiError ? e.status : 0
            dispatch({ t: 'notice', notice: { name: file.name, size: file.size, why: status === 413 ? 'tooLarge' : status === 415 ? 'type' : status === 429 ? 'busy' : 'failed' } })
          },
        ).finally(() => ctls.current.delete(id))
      }
    },
    [chatId],
  )
  const cancel = useCallback((id: string) => {
    ctls.current.get(id)?.abort()
    ctls.current.delete(id)
    dispatch({ t: 'remove', id })
  }, [])
  return { ...state, add, cancel, dismiss: () => dispatch({ t: 'notice', notice: null }) }
}
