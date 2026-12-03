import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  devLogin as apiDevLogin,
  getAuthConfig,
  getMe,
  logout,
  signInWithGoogle as apiSignInWithGoogle,
} from '../../api/client.js'
import { AuthContext } from './useAuth.js'

const DEFAULT_CONFIG = { googleClientId: null, devLoginEnabled: false }

/**
 * Holds the signed-in user. The session itself is an httpOnly cookie, so the
 * frontend never sees or stores a token; it only asks the backend who it is.
 */
export function AuthProvider({ children }) {
  const navigate = useNavigate()
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('loading')
  const [config, setConfig] = useState(DEFAULT_CONFIG)
  const [configError, setConfigError] = useState(false)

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

  const signOut = useCallback(async () => {
    try {
      await logout()
    } catch {
      // Even if the request fails, drop the local user; the cookie expires anyway.
    }
    navigate('/', { replace: true })
    setUser(null)
  }, [navigate])

  const value = useMemo(
    () => ({ user, status, config, configError, signInWithGoogle, devLogin, signOut }),
    [user, status, config, configError, signInWithGoogle, devLogin, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
