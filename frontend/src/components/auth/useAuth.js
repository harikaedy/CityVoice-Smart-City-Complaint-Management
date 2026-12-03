import { createContext, useContext } from 'react'

/**
 * Auth context value:
 * {
 *   user: {id, email, name, picture, role: 'citizen' | 'admin'} | null,
 *   status: 'loading' | 'ready',
 *   isAdmin: boolean,
 *   config: {googleClientId: string | null, devLoginEnabled: boolean},
 *   configError: boolean,           // true when /auth/config could not be loaded
 *   signInWithGoogle(credential): Promise<User>,
 *   devLogin(email, name): Promise<User>,
 *   signOut(): Promise<void>,       // immediate; navigates to /
 *   requestSignOut(): void,         // confirms first if a report draft is unsent — use this in UI
 *   refreshUser(): Promise<User | null>,
 * }
 */
export const AuthContext = createContext(null)

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
