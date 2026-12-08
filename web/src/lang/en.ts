// English is the source of truth: every label exists here. Other languages may leave labels out (English shows instead).
// A label is text, or an object by plural form ({n} picks it). {name}-style placeholders are filled in by t() and rich().
export type Label = string | ({ other: string } & Partial<Record<Intl.LDMLPluralRule, string>>)

export const en = {
  loading: 'Loading…',

  languageTitle: 'Choose your language',
  languageGroup: 'App language',
  languageDevice: 'Device language',
  languageRtl: 'Right to left',
  continue: 'Continue',

  signInLabel: 'Sign in',
  signInTitle: 'Chat with the people you build with',
  signInIntro: 'Messages, groups and repo rooms, all in one place.',
  withGithub: 'Continue with GitHub',
  withGoogle: 'Continue with Google',
  googleNote: 'Google accounts can chat now and link GitHub later for repo rooms.',
  tryDivider: 'Try it without an account',
  tryAs: 'Try as {name}',
  demoSigningIn: 'Signing in as {name}…',
  demoFailed: 'We couldn’t start the demo.',
  demoFailedHelp: 'Check your connection and try again.',
  demoBusy: 'The demo is busy right now.',
  demoWait: {
    one: 'You can try again in {n} second.',
    other: 'You can try again in {n} seconds.',
  },

  providerGithub: 'GitHub',
  providerGoogle: 'Google',
  waitingFor: 'Waiting for {provider}…',
  waitingNote: 'Opening {provider}…',
  cancel: 'Cancel',

  failedTitle: '{provider} sign-in didn’t finish',
  failedTitleAny: 'Sign-in didn’t finish',
  failedBody: 'You may have cancelled, or something went wrong. Try again, or choose another way.',
  tryAgain: 'Try {provider} again',

  expiredLabel: 'Sign in again',
  welcomeBack: 'Welcome back, {name}',
  expiredBody: 'Your session ended, so you were signed out. Sign in again to see your chats. Nothing was deleted.',
  continueAs: 'Continue as {name}',
  useAnother: 'Use another account',

  offlineLabel: 'Can’t reach the server',
  offlineTitle: 'We can’t reach our server',
  offlineBody:
    'Your internet works. The problem is on our side. Your chats are saved, and anything you wrote will send when we’re back.',
  offlineDevice: 'You seem to be offline. We’ll try again as soon as your connection is back.',
  retryIn: {
    one: 'Trying again in {n} second',
    other: 'Trying again in {n} seconds',
  },
  tryingNow: 'Trying now…',
  tryNow: 'Try now',

  homeSignedIn: 'Signed in as {name}',
  logout: 'Log out',
  loggingOut: 'Logging out…',
  logoutFailed: 'We couldn’t log you out. Check your connection and try again.',
} satisfies Record<string, Label>
