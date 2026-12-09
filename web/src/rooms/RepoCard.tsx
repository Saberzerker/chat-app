import { t } from '../lang/i18n'
import { RepoIcon } from '../shared/icons'
import { compact } from './format'
import type { RepoMeta } from './api'
import './rooms.css'

/** The repo as a card: name, language, description, stars and forks (screen 503). */
export function RepoCard({ repo }: { repo: RepoMeta }) {
  return (
    <div className="repo-card">
      <div className="repo-card-head">
        <span className="repo-card-icon" aria-hidden="true">
          <RepoIcon size={22} />
        </span>
        <span className="repo-card-who">
          <bdi className="repo-card-name mono" dir="ltr">{repo.full_name}</bdi>
          <span className="repo-card-sub">{repo.language ? t('repoPublicIn', { language: repo.language }) : t('repoPublic')}</span>
        </span>
      </div>
      {repo.description && (
        <p className="repo-card-text">
          <bdi>{repo.description}</bdi>
        </p>
      )}
      <div className="repo-card-stats">
        <span>{t('repoStars', { n: compact(repo.stars) })}</span>
        <span>{t('repoForks', { n: compact(repo.forks) })}</span>
      </div>
    </div>
  )
}
