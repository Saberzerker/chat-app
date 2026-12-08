import { useCallback, useEffect, useState } from 'react'
import { listFolders, type Folder } from '../api/api'

/** The person's own folders and how many chats they archived. A failed load keeps what was there: the list works without filters. */
export function useFolders(refreshOn: unknown) {
  const [data, setData] = useState<{ own: Folder[]; archived: number } | null>(null)
  const load = useCallback(() => {
    listFolders().then(
      (l) => setData({ own: l.folders.filter((f) => f.kind === 'own'), archived: l.archived_count }),
      () => undefined,
    )
  }, [])
  useEffect(load, [load, refreshOn])
  return { own: data?.own ?? [], archived: data?.archived ?? 0, load }
}
