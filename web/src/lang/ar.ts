import type { Label, en } from './en'

// Arabic, right to left. Plural labels need all six forms. Anything left out shows in English.
export const ar: Partial<Record<keyof typeof en, Label>> = {
  loading: 'جارٍ التحميل…',

  languageTitle: 'اختر لغتك',
  languageGroup: 'لغة التطبيق',
  languageDevice: 'لغة الجهاز',
  languageRtl: 'من اليمين إلى اليسار',
  continue: 'متابعة',

  signInLabel: 'تسجيل الدخول',
  signInTitle: 'تحدّث مع من تبني معهم',
  signInIntro: 'الرسائل والمجموعات وغرف الـ repo في مكان واحد.',
  withGithub: 'المتابعة باستخدام GitHub',
  withGoogle: 'المتابعة باستخدام Google',
  googleNote: 'يمكن لحسابات Google الدردشة الآن وربط GitHub لاحقًا لاستخدام غرف الـ repo.',
  tryDivider: 'جرّبه بدون حساب',
  tryAs: 'جرّب كـ {name}',
  demoSigningIn: 'جارٍ الدخول باسم {name}…',
  demoFailed: 'تعذّر بدء العرض التجريبي.',
  demoFailedHelp: 'تحقق من اتصالك وحاول مرة أخرى.',
  demoBusy: 'العرض التجريبي مشغول حاليًا.',
  demoWait: {
    zero: 'يمكنك المحاولة بعد {n} ثانية.',
    one: 'يمكنك المحاولة بعد ثانية واحدة.',
    two: 'يمكنك المحاولة بعد ثانيتين.',
    few: 'يمكنك المحاولة بعد {n} ثوانٍ.',
    many: 'يمكنك المحاولة بعد {n} ثانية.',
    other: 'يمكنك المحاولة بعد {n} ثانية.',
  },

  waitingFor: 'بانتظار {provider}…',
  waitingNote: 'جارٍ فتح {provider}…',
  cancel: 'إلغاء',

  failedTitle: 'لم يكتمل تسجيل الدخول عبر {provider}',
  failedTitleAny: 'لم يكتمل تسجيل الدخول',
  failedBody: 'ربما ألغيت العملية أو حدث خطأ ما. حاول مرة أخرى أو اختر طريقة أخرى.',
  tryAgain: 'حاول مجددًا عبر {provider}',

  expiredLabel: 'تسجيل الدخول مجددًا',
  welcomeBack: 'مرحبًا بعودتك، {name}',
  expiredBody: 'انتهت جلستك، لذلك تم تسجيل خروجك. سجّل الدخول مرة أخرى لترى محادثاتك. لم يُحذف أي شيء.',
  continueAs: 'المتابعة باسم {name}',
  useAnother: 'استخدام حساب آخر',

  offlineLabel: 'تعذّر الوصول إلى الخادم',
  offlineTitle: 'لا يمكننا الوصول إلى خادمنا',
  offlineBody: 'اتصالك بالإنترنت يعمل. المشكلة من جانبنا. محادثاتك محفوظة، وأي شيء كتبته سيُرسل عندما نعود.',
  offlineDevice: 'يبدو أنك غير متصل بالإنترنت. سنعيد المحاولة فور عودة الاتصال.',
  retryIn: {
    zero: 'نعيد المحاولة بعد {n} ثانية',
    one: 'نعيد المحاولة بعد ثانية واحدة',
    two: 'نعيد المحاولة بعد ثانيتين',
    few: 'نعيد المحاولة بعد {n} ثوانٍ',
    many: 'نعيد المحاولة بعد {n} ثانية',
    other: 'نعيد المحاولة بعد {n} ثانية',
  },
  tryingNow: 'جارٍ المحاولة…',
  tryNow: 'حاول الآن',

  homeSignedIn: 'تم تسجيل دخولك باسم {name}',
  logout: 'تسجيل الخروج',
  loggingOut: 'جارٍ تسجيل الخروج…',
  logoutFailed: 'تعذّر تسجيل الخروج. تحقق من اتصالك وحاول مرة أخرى.',
}
