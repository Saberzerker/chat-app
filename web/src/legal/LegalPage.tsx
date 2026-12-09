import { t } from '../lang/i18n'
import { Shell } from '../auth/Shell'
import { useFocusOnMount } from '../shared/focus'
import { BackIcon } from '../shared/icons'
import { Link } from '../shared/Link'

// DRAFT for Makarand to review (the wording is in en.ts). It must stay true to what the app stores.
const PAGES = {
  '/terms': { title: 'termsTitle', intro: 'termsIntro', sections: [['termsUseHead', 'termsUse'], ['termsContentHead', 'termsContent'], ['termsDemoHead', 'termsDemo'], ['termsNoWarrantyHead', 'termsNoWarranty']] },
  '/privacy': { title: 'privacyTitle', intro: 'privacyIntro', sections: [['privacyStoreHead', 'privacyStore'], ['privacyGithubHead', 'privacyGithub'], ['privacyCookieHead', 'privacyCookie'], ['privacyDemoHead', 'privacyDemo']] },
} as const

export const isLegalPath = (path: string): path is keyof typeof PAGES => path in PAGES

/** Terms and Privacy: plain text on the sign-in card, open without logging in. */
export function LegalPage({ path }: { path: keyof typeof PAGES }) {
  const page = PAGES[path]
  const heading = useFocusOnMount<HTMLHeadingElement>()
  return (
    <Shell step="signin">
      <Link to="/" className="legal-back">
        <BackIcon size={18} />
        {t('legalBack')}
      </Link>
      <h1 ref={heading} tabIndex={-1} className="title">
        {t(page.title)}
      </h1>
      <p className="lede">{t(page.intro)}</p>
      {page.sections.map(([head, body]) => (
        <section key={head} className="legal-section">
          <h2 className="legal-head">{t(head)}</h2>
          <p>{t(body)}</p>
        </section>
      ))}
      <p className="legal-contact">{t('legalContact')}</p>
    </Shell>
  )
}
