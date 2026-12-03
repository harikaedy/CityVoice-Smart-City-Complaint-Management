import { ThemeProvider } from '@/app/theme/ThemeProvider.jsx'
import { ToasterHost } from '@/app/ToasterHost.jsx'
import { AuthProvider } from '@/components/auth/AuthProvider.jsx'
import { CommandPaletteProvider } from '@/features/command/index.js'
import { NotificationsProvider } from '@/features/notifications/index.js'

/**
 * App-wide providers (spec §12), inside <BrowserRouter> because auth sign-out
 * and the palette navigate. i18n is initialised by importing '@/i18n' in main.jsx.
 */
export function AppProviders({ children }) {
  return (
    <ThemeProvider>
      <AuthProvider>
        <NotificationsProvider>
          <CommandPaletteProvider>
            {children}
            <ToasterHost />
          </CommandPaletteProvider>
        </NotificationsProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}
