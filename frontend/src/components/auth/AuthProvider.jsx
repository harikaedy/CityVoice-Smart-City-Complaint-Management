import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  devLogin as apiDevLogin,
  getAuthConfig,
  getMe,
  logout,
  signInWithGoogle as apiSignInWithGoogle,
} from '@/api/client.js'
import { lazyWithRetry } from '@/components/lazyWithRetry.js'
import { hasUnsentDraft } from '@/lib/draft.js'
import { notify } from '@/lib/notify.js'
import { AuthContext } from './useAuth.js'

const DEFAULT_CONFIG = { googleClientId: null, devLoginEnabled: false }

const SignOutConfirmDialog = lazyWithRetry(() => import('./SignOutConfirmDialog.jsx'))

/**
 * Holds the signed-in user. The session itself is an httpOnly cookie, so the
 * frontend never sees or stores a token; it only asks the backend who it is.
 */
export function AuthProvider({ children }) {
  const { t } = useTranslation('common')
  const navigate = useNavigate()
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')
  const [config, setConfig] = useState(DEFAULT_CONFIG)
  const [configError, setConfigError] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmRequested, setConfirmRequested] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.allSettled([getAuthConfig(), getMe()]).then(([configResult, meResult]) => {
      if (cancelled) return
      if (configResult.status === 'fulfilled' && configResult.value) {
        setConfig({
          googleClientId: configResult.value.googleClientId || null,
          devLoginEnabled: Boolean(configResult.value.devLoginEnabled),
        })
        setConfigError(false)
      } else {
        setConfigError(true)
      }
      // 401 means "signed out". Any other failure (network, 5xx) also leaves us
      // signed out; protected pages then send the user to /login.
      setUser(meResult.status === 'fulfilled' ? meResult.value : null)
      setStatus('ready')
    })
    return () => {
      cancelled = true
    }
  }, [])

  const signInWithGoogle = useCallback(async (credential) => {
    const signedIn = await apiSignInWithGoogle(credential)
    setUser(signedIn)
    return signedIn
  }, [])

  const devLogin = useCallback(async (email, name) => {
    const signedIn = await apiDevLogin(email, name)
    setUser(signedIn)
    return signedIn
  }, [])

  /** Sign out immediately (no confirmation). */
  const signOut = useCallback(async () => {
    setConfirmOpen(false)
    try {
      await logout()
    } catch {
      // Even if the request fails, drop the local user; the cookie expires anyway.
    }
    navigate('/', { replace: true })
    setUser(null)
    notify.info(t('auth.signedOutToast'))
  }, [navigate, t])

  /** Sign out, confirming first when an unsent report draft exists (spec §8.6). */
  const requestSignOut = useCallback(() => {
    if (hasUnsentDraft()) {
      setConfirmRequested(true)
      setConfirmOpen(true)
    } else {
      signOut()
    }
  }, [signOut])

  /** Re-check the session (e.g. after a 401 from some other call). */
  const refreshUser = useCallback(async () => {
    try {
      const me = await getMe()
      setUser(me)
      return me
    } catch {
      setUser(null)
      return null
    }
  }, [])

  const value = useMemo(
    () => ({
      user,
      status,
      config,
      configError,
      isAdmin: user?.role === 'admin',
      signInWithGoogle,
      devLogin,
      signOut,
      requestSignOut,
      refreshUser,
    }),
    [user, status, config, configError, signInWithGoogle, devLogin, signOut, requestSignOut, refreshUser],
  )

  return (
    <AuthContext.Provider value={value}>
      {children}
      {confirmRequested && (
        <Suspense fallback={null}>
          <SignOutConfirmDialog open={confirmOpen} onOpenChange={setConfirmOpen} onConfirm={signOut} />
        </Suspense>
      )}
    </AuthContext.Provider>
  )
}
