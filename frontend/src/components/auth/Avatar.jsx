import { useState } from 'react'
import './auth.css'

function initialsFor(name, email) {
  const source = (name || '').trim() || (email || '').split('@')[0] || ''
  const parts = source.split(/[\s._-]+/).filter(Boolean)
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : source.slice(0, 2)
  return letters.toUpperCase() || '?'
}

/** Profile photo with an initials fallback (no picture, or the image fails to load). */
export function Avatar({ user, size = 32 }) {
  const [failedSrc, setFailedSrc] = useState(null)
  const displayName = user?.name || user?.email || 'User'
  const picture = user?.picture
  const showImage = Boolean(picture) && failedSrc !== picture

  return (
    <span className="cv-avatar" style={{ '--cv-avatar-size': `${size}px` }}>
      {showImage ? (
        <img
          src={picture}
          alt={`${displayName}'s profile photo`}
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(picture)}
        />
      ) : (
        <span role="img" aria-label={`${displayName}'s initials`}>
          <span aria-hidden="true">{initialsFor(user?.name, user?.email)}</span>
        </span>
      )}
    </span>
  )
}
