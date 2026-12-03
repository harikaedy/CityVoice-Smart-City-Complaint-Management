import { useState } from 'react'
import { cn } from '@/lib/utils'

function initialsFor(name, email) {
  const source = (name || '').trim() || (email || '').split('@')[0] || ''
  const parts = source.split(/[\s._-]+/).filter(Boolean)
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : source.slice(0, 2)
  return letters.toUpperCase() || '?'
}

const SIZES = { sm: 'size-7 text-[11px]', md: 'size-8 text-xs', lg: 'size-10 text-sm', xl: 'size-14 text-base' }

/**
 * The user's Google photo, with an initials fallback when there is no picture
 * or it fails to load. Decorative: the surrounding button or text carries the
 * name. (Plain elements rather than Radix Avatar, to stay in the light shell.)
 */
export function UserAvatar({ user, size = 'md', className }) {
  const [failedSrc, setFailedSrc] = useState(null)
  const picture = user?.picture
  const showImage = Boolean(picture) && failedSrc !== picture

  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-primary-soft font-semibold text-primary-text select-none',
        SIZES[size] ?? SIZES.md,
        className,
      )}
    >
      {showImage ? (
        <img
          src={picture}
          alt=""
          className="size-full object-cover"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(picture)}
        />
      ) : (
        initialsFor(user?.name, user?.email)
      )}
    </span>
  )
}

/** Back-compat name used by older components. */
export const Avatar = UserAvatar
