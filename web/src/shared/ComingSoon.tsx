import { closeModal, type SoonTopic } from '../app/route'
import { t } from '../lang/i18n'
import { Button } from './Button'
import { Modal } from './Modal'

const NAMES = {
  inviteLink: 'openInviteLink',
  startRepoRoom: 'startRepoRoom',
  newGroup: 'newGroup',
  newRepoRoom: 'newRepoRoom',
  repoRooms: 'repoRooms',
} as const

/** The one dialog for everything that is shown but not built yet. */
export function ComingSoon({ topic }: { topic: SoonTopic }) {
  const feature = t(NAMES[topic])
  return (
    <Modal variant="small" title={t('soonTitle')} onClose={closeModal}>
      <p className="soon-text">{t('soonBody', { feature })}</p>
      <Button variant="primary" size="md" data-autofocus onClick={closeModal}>
        {t('gotIt')}
      </Button>
    </Modal>
  )
}
