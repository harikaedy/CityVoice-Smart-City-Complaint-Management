import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import enCommon from './locales/en/common.json'
import taCommon from './locales/ta/common.json'

/**
 * i18n setup (spec §9).
 *
 * Namespaces:
 * - `common`   — shell, nav, theme/language, auth, errors, toasts, notifications,
 *                status / urgency / category / department labels. Bundled.
 * - `citizen`  — citizen pages (Wave 2 citizen-ui lane). Loaded on first use.
 * - `official` — official workspace (Wave 2 official-ui lane). Loaded on first use.
 *
 * `useTranslation('citizen')` suspends until that namespace has loaded, so call it
 * inside the route's <Suspense> (every routed page already is). Keys missing from
 * a feature namespace fall back to `common` (fallbackNS).
 */

export const LANG_STORAGE_KEY = 'cv-lang'
export const SUPPORTED_LANGUAGES = ['en', 'ta']
export const NAMESPACES = ['common', 'citizen', 'official']

/** BCP 47 locale used for Intl date/number formatting. */
export const INTL_LOCALE = { en: 'en-IN', ta: 'ta-IN' }

// Feature namespaces become their own small chunks.
const lazyLocales = import.meta.glob(['./locales/*/*.json', '!./locales/*/common.json'])

const lazyBackend = {
  type: 'backend',
  init() {},
  read(language, namespace, callback) {
    const load = lazyLocales[`./locales/${language}/${namespace}.json`]
    if (!load) {
      callback(null, {})
      return
    }
    load()
      .then((mod) => callback(null, mod.default ?? mod))
      .catch((error) => callback(error, null))
  },
}

function isTamilBrowser() {
  if (typeof navigator === 'undefined') return false
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language]
  return /^ta(-|_|$)/i.test(languages[0] || '')
}

/** Stored choice, else Tamil for Tamil browsers, else English. Mirrors index.html. */
export function detectLanguage() {
  try {
    const stored = window.localStorage.getItem(LANG_STORAGE_KEY)
    if (SUPPORTED_LANGUAGES.includes(stored)) return stored
  } catch {
    // storage blocked
  }
  return isTamilBrowser() ? 'ta' : 'en'
}

/** Switch the UI language and remember it. */
export function setLanguage(language) {
  const next = SUPPORTED_LANGUAGES.includes(language) ? language : 'en'
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, next)
  } catch {
    // storage blocked: lasts for this page only
  }
  return i18n.changeLanguage(next)
}

/** Current language as 'en' | 'ta'. */
export function currentLanguage() {
  return i18n.resolvedLanguage === 'ta' || i18n.language === 'ta' ? 'ta' : 'en'
}

function syncHtmlLang(language) {
  if (typeof document !== 'undefined') document.documentElement.lang = language === 'ta' ? 'ta' : 'en'
}

i18n.on('languageChanged', syncHtmlLang)

i18n
  .use(lazyBackend)
  .use(initReactI18next)
  .init({
    lng: detectLanguage(),
    fallbackLng: 'en',
    supportedLngs: SUPPORTED_LANGUAGES,
    ns: ['common'],
    defaultNS: 'common',
    fallbackNS: 'common',
    resources: {
      en: { common: enCommon },
      ta: { common: taCommon },
    },
    partialBundledLanguages: true,
    // Bundled `common` is ready synchronously, so the shell renders on first paint.
    initAsync: false,
    interpolation: { escapeValue: false }, // React escapes
    returnNull: false,
    react: { useSuspense: true },
  })

syncHtmlLang(i18n.language)

export default i18n
