import { t } from '../lang/i18n'
import type { Provider } from '../session/remembered'

export const providerName = (p: Provider) => t(p === 'github' ? 'providerGithub' : 'providerGoogle')
