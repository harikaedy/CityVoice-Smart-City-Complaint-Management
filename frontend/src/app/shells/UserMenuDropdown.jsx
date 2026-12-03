import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Inbox, LayoutDashboard, LogOut, Monitor, Store, User } from 'lucide-react'
import { useTheme } from '@/app/theme/theme-context.js'
import { UserAvatar } from '@/components/auth/Avatar.jsx'
import { useAuth } from '@/components/auth/useAuth.js'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { notify } from '@/lib/notify.js'

/**
 * Avatar menu for a signed-in user. `workspace="official"` swaps the links
 * (citizen view instead of the official workspace).
 */
export default function UserMenuDropdown({ workspace = 'citizen' }) {
  const { t } = useTranslation('common')
  const { user, isAdmin, requestSignOut } = useAuth()
  const theme = useTheme()
  if (!user) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`${t('auth.accountMenu')}: ${user.name || user.email}`}
          className="grid size-11 place-items-center rounded-full sm:size-9"
        >
          <UserAvatar user={user} size="md" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-64 rounded-xl">
        <DropdownMenuLabel className="flex items-center gap-3 py-2 font-normal">
          <UserAvatar user={user} size="lg" />
          <span className="grid min-w-0">
            <span className="truncate text-sm font-medium">{user.name || user.email}</span>
            <span className="truncate text-xs text-muted-foreground">{user.email}</span>
          </span>
        </DropdownMenuLabel>
        <div className="px-2 pb-2">
          <Badge variant={isAdmin ? 'primary' : 'neutral'}>{isAdmin ? t('auth.roleAdmin') : t('auth.roleCitizen')}</Badge>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {workspace === 'citizen' ? (
            <>
              <DropdownMenuItem asChild>
                <Link to="/me">
                  <User aria-hidden="true" />
                  {t('nav.me')}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/mine">
                  <Inbox aria-hidden="true" />
                  {t('auth.myComplaints')}
                </Link>
              </DropdownMenuItem>
              {isAdmin && (
                <DropdownMenuItem asChild>
                  <Link to="/admin">
                    <LayoutDashboard aria-hidden="true" />
                    {t('nav.officialWorkspace')}
                  </Link>
                </DropdownMenuItem>
              )}
            </>
          ) : (
            <DropdownMenuItem asChild>
              <Link to="/">
                <Store aria-hidden="true" />
                {t('nav.citizenView')}
              </Link>
            </DropdownMenuItem>
          )}
          {theme.mode !== 'system' && (
            <DropdownMenuItem
              onSelect={() => {
                theme.followSystem()
                notify.info(t('toast.themeDevice'))
              }}
            >
              <Monitor aria-hidden="true" />
              {t('theme.useDevice')}
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={requestSignOut}>
          <LogOut aria-hidden="true" />
          {t('auth.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
