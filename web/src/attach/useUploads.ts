import { useCallback, useEffect, useReducer, useRef } from 'react'
import { ApiError, type Message } from '../api/api'
import { refusal } from './files'
import { uploadAndSend } from './upload'
import { noUploads, uploadsReducer } from './uploadsState'

/**
 * The files being sent in one chat. Each is its own message once uploaded (its client_id is the upload id); `onSaved` hands that message to the chat.
 * A failed file stays as an unsent bubble with its `File` kept in memory (not on reload) so Retry can send it again under the same client_id.
 */
export function useUploads(chatId: string, onSaved: (m: Message) => void) {
  const [state, dispatch] = useReducer(uploadsReducer, noUploads)
  const ctls = useRef(new Map<string, AbortController>())
  const files = useRef(new Map<string, File>())
  const saved = useRef(onSaved)
  useEffect(() => void (saved.current = onSaved))
  useEffect(() => () => ctls.current.forEach((c) => c.abort()), []) // leaving the chat cancels what is still going up

  const run = useCallback(
    (id: string, file: File) => {
      const ctl = new AbortController()
      ctls.current.set(id, ctl)
      uploadAndSend(chatId, file, (loaded) => dispatch({ t: 'progress', id, loaded }), ctl.signal, id).then(
        (m) => (files.current.delete(id), dispatch({ t: 'remove', id }), saved.current(m)),
        (e) => {
          if (ctl.signal.aborted) return
          const status = e instanceof ApiError ? e.status : 0
          if (status === 413 || status === 415) {
            // the server refused the file itself: sending again changes nothing
            files.current.delete(id)
            dispatch({ t: 'remove', id })
            dispatch({ t: 'notice', notice: { name: file.name, size: file.size, why: status === 413 ? 'tooLarge' : 'type' } })
          } else dispatch({ t: 'fail', id })
        },
      ).finally(() => ctls.current.delete(id))
    },
    [chatId],
  )
  const add = useCallback(
    (list: File[]) => {
      for (const file of list) {
        const bad = refusal(file)
        if (bad) {
          dispatch({ t: 'notice', notice: { name: file.name, size: file.size, why: bad } })
          continue
        }
        const id = crypto.randomUUID()
        files.current.set(id, file)
        dispatch({ t: 'add', upload: { id, name: file.name, size: file.size, loaded: 0, at: Date.now() } })
        run(id, file)
      }
    },
    [run],
  )
  /** Cancel while going up, or Delete once failed. */
  const cancel = useCallback((id: string) => {
    ctls.current.get(id)?.abort()
    ctls.current.delete(id)
    files.current.delete(id)
    dispatch({ t: 'remove', id })
  }, [])
  const retry = useCallback(
    (id: string) => {
      const file = files.current.get(id)
      if (!file) return dispatch({ t: 'remove', id })
      dispatch({ t: 'retry', id })
      run(id, file)
    },
    [run],
  )
  return { ...state, add, cancel, retry, dismiss: () => dispatch({ t: 'notice', notice: null }) }
}
