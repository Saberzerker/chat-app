import { useState } from 'react'
import { Code } from '../format/Code'
import { t } from '../lang/i18n'
import { BackIcon } from '../shared/icons'
import { getFile, getFiles, type FileEntry, type RoomRepo } from './api'
import { TabState } from './TabState'

import { gh } from './tabs'
import { useLoad } from './useLoad'

/** What is directly inside a folder ('' is the top): folders first, then files, each by name. */
export function childrenOf(entries: FileEntry[], dir: string): FileEntry[] {
  const prefix = dir ? `${dir}/` : ''
  return entries
    .filter((e) => e.path.startsWith(prefix) && !e.path.slice(prefix.length).includes('/'))
    .sort((a, b) => Number(b.type === 'dir') - Number(a.type === 'dir') || a.path.localeCompare(b.path))
}
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Screen 506: folders and files. A folder or a file opens inside the app; only a file that cannot be shown offers GitHub. */
export function Files({ repo }: { repo: RoomRepo }) {
  const [at, setAt] = useState<{ dir: string; file: string | null }>({ dir: '', file: null })
  const list = useLoad((s) => getFiles(repo, s), `files:${repo.owner}/${repo.name}`)
  const files = list.data
  return (
    <TabState loading={list.loading} error={list.error} hasData={!!files} fresh={list.fresh} busy={list.busy} onRetry={list.retry}>
      {files &&
        (at.file ? (
          <FileText repo={repo} branch={files.branch} path={at.file} onBack={() => setAt({ dir: parentOf(at.file!), file: null })} />
        ) : (
          <>
            <div className="room-path">
              <span className="chip room-branch mono" dir="ltr">{t('filesBranch', { branch: files.branch })}</span>
              <bdi dir="ltr" className="mono room-crumb">
                {repo.owner}/{repo.name}
                {at.dir && ` / ${at.dir}`}
              </bdi>
            </div>
            {at.dir && (
              <button type="button" className="row room-row" onClick={() => setAt({ dir: parentOf(at.dir), file: null })}>
                <BackIcon size={18} />
                <span className="room-row-title">{t('filesUp')}</span>
              </button>
            )}
            {childrenOf(files.entries, at.dir).map((e) => (
              <button key={e.path} type="button" className="row room-row" onClick={() => setAt(e.type === 'dir' ? { dir: e.path, file: null } : { dir: at.dir, file: e.path })}>
                <span className="room-row-main">
                  <bdi dir="ltr" className="room-row-title mono">
                    {nameOf(e.path)}
                    {e.type === 'dir' && '/'}
                  </bdi>
                </span>
                {e.size !== null && e.type === 'file' && <span className="room-row-end">{size(e.size)}</span>}
              </button>
            ))}
            {childrenOf(files.entries, at.dir).length === 0 && <p className="muted room-note">{t('filesEmpty')}</p>}
            {files.truncated && <p className="muted room-note">{t('filesCut')}</p>}
          </>
        ))}
    </TabState>
  )
}

function FileText({ repo, branch, path, onBack }: { repo: RoomRepo; branch: string; path: string; onBack: () => void }) {
  const l = useLoad((s) => getFile(repo, branch, path, s), `file:${repo.owner}/${repo.name}:${branch}:${path}`)
  const f = l.data
  const github = gh(f?.html_url)
  return (
    <>
      <button type="button" className="row room-row" onClick={onBack}>
        <BackIcon size={18} />
        <bdi dir="ltr" className="room-row-title mono">{path}</bdi>
      </button>
      <TabState loading={l.loading} error={l.error} hasData={!!f} fresh={l.fresh} busy={l.busy} onRetry={l.retry}>
        {f?.kind === 'text' && (
          <>
            <pre className="room-code" dir="ltr" tabIndex={0} aria-label={path}>
              <Code code={f.content ?? ''} lang={path.includes('.') ? path.slice(path.lastIndexOf('.') + 1) : ''} />
            </pre>
            {f.truncated && <p className="muted room-note">{t('repoCut')}</p>}
          </>
        )}
        {f && f.kind !== 'text' && (
          <div className="room-cannot">
            <p className="muted room-note">
              {f.kind === 'binary' && t('fileBinary')}
              {f.kind === 'too_large' && t('fileTooLarge')}
              {f.kind === 'symlink' && t('fileSymlink', { target: f.target ?? '' })}
              {f.kind === 'submodule' && t('fileSubmodule')}
              {f.kind === 'directory' && t('filesEmpty')}
            </p>
            {(github || gh(f.submodule_url)) && (
              <a className="btn btn-secondary btn--md room-ext" href={(github ?? gh(f.submodule_url))!} target="_blank" rel="noopener noreferrer">
                {t('fileOpenGitHub')}
              </a>
            )}
          </div>
        )}
      </TabState>
    </>
  )
}
