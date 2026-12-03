import { Component } from 'react'
import { Link } from 'react-router-dom'
import { AlertIcon, SparkleIcon } from './Icons.jsx'
import { isChunkLoadError } from './lazyWithRetry.js'
import './ErrorBoundary.css'

const keysChanged = (prev = [], next = []) =>
  prev.length !== next.length || prev.some((value, i) => !Object.is(value, next[i]))

const reloadPage = () => window.location.reload()

/**
 * Catches render errors below it so one failing component can't blank the page.
 *
 * - `variant="section"`: compact card in place of the failed widget.
 * - `variant="page"`: centered panel with a link home.
 * - `resetKeys`: the boundary clears its error when any of these values change.
 * - `fallback`: optional node, or `(error, reset) => node`, to replace the default UI.
 */
export class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info?.componentStack)
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && keysChanged(prevProps.resetKeys, this.props.resetKeys)) {
      this.reset()
    }
  }

  reset = () => {
    this.setState({ error: null })
    this.props.onReset?.()
  }

  render() {
    const { error } = this.state
    const { children, fallback, title, variant = 'section' } = this.props
    if (!error) return children

    if (typeof fallback === 'function') return fallback(error, this.reset)
    if (fallback !== undefined) return fallback

    const isPage = variant === 'page'
    const chunkError = isChunkLoadError(error)
    const Icon = chunkError ? SparkleIcon : AlertIcon

    return (
      <div className={`cv-errb cv-errb--${isPage ? 'page' : 'section'}`} role="alert">
        <span className="cv-errb__icon" aria-hidden="true">
          <Icon size={isPage ? 28 : 20} />
        </span>
        <div className="cv-errb__body">
          <p className="cv-errb__heading">
            {chunkError
              ? 'A new version of CityVoice is available'
              : isPage
                ? 'Something went wrong on this page'
                : "This section couldn't load"}
          </p>
          {title ? <p className="cv-errb__title">{title}</p> : null}
          <p className="cv-errb__text">
            {chunkError
              ? 'Reload the page to get the latest version.'
              : isPage
                ? 'Try again, or reload the page. The rest of CityVoice still works.'
                : 'The rest of the page still works. Try again, or reload the page.'}
          </p>
          <div className="cv-errb__actions">
            {chunkError ? (
              <button
                type="button"
                className="cv-errb__btn cv-errb__btn--primary"
                onClick={reloadPage}
              >
                Reload
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="cv-errb__btn cv-errb__btn--primary"
                  onClick={this.reset}
                >
                  Try again
                </button>
                <button type="button" className="cv-errb__btn" onClick={reloadPage}>
                  Reload page
                </button>
                {isPage ? (
                  <Link to="/" className="cv-errb__btn cv-errb__btn--link">
                    Go to home
                  </Link>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    )
  }
}
