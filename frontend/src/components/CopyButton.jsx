import { useEffect, useRef, useState } from 'react'
import { CheckIcon, CopyIcon } from './Icons.jsx'
import './CopyButton.css'

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text)
    return
  }
  // Fallback for non-secure contexts (e.g. demo over a LAN IP).
  const el = document.createElement('textarea')
  el.value = text
  el.setAttribute('readonly', '')
  el.className = 'sr-only'
  document.body.appendChild(el)
  el.select()
  const ok = document.execCommand('copy')
  document.body.removeChild(el)
  if (!ok) throw new Error('Copy failed')
}

/** Icon-only copy button with an accessible label and a polite "copied" announcement. */
export function CopyButton({ text, label = 'Copy to clipboard' }) {
  const [state, setState] = useState('idle') // idle | copied | failed
  const timer = useRef(null)

  useEffect(() => () => clearTimeout(timer.current), [])

  async function handleClick() {
    try {
      await copyText(text)
      setState('copied')
    } catch {
      setState('failed')
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), 2000)
  }

  return (
    <span className="cv-copy">
      <button
        type="button"
        className={`cv-copy__btn${state === 'copied' ? ' is-copied' : ''}`}
        onClick={handleClick}
        aria-label={label}
        title={label}
      >
        {state === 'copied' ? <CheckIcon size={20} /> : <CopyIcon size={20} />}
      </button>
      <span className="cv-copy__status" role="status" aria-live="polite">
        {state === 'copied' ? 'Copied!' : state === 'failed' ? 'Press Ctrl+C to copy' : ''}
      </span>
    </span>
  )
}
