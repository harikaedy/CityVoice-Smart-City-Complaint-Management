import { Component } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, RefreshCw, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { isChunkLoadError } from './lazyWithRetry.js'

const keysChanged = (prev = [], next = []) =>
  prev.length !== next.length || prev.some((value, i) => !Object.is(value, next[i]))

const reloadPage = () => window.location.reload()

/** Default fallback UI (a function component so it can translate). */
function ErrorFallback({ error, reset, title, variant }) {
  const { t } = useTranslation('common')
  const isPage = variant === 'page'
  const chunkError = isChunkLoadError(error)
  const Icon = chunkError ? Sparkles : AlertTriangle

  const heading = chunkError
    ? t('errors.boundary.newVersionTitle')
    : isPage
      ? t('errors.boundary.pageTitle')
      : t('errors.boundary.sectionTitle')
  const body = chunkError
    ? t('errors.boundary.newVersionBody')
    : isPage
      ? t('errors.boundary.pageBody')
      : t('errors.boundary.sectionBody')

  return (
    <div
      role="alert"
      className={cn(
        'flex gap-4 rounded-xl border bg-card text-card-foreground shadow-card',
        isPage ? 'mx-auto my-8 w-full max-w-lg flex-col items-center p-8 text-center' : 'items-start p-4',
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'grid shrink-0 place-items-center rounded-xl',
          chunkError ? 'bg-primary-soft text-primary-text' : 'bg-critical-bg text-critical-text',
          isPage ? 'size-12' : 'size-9',
        )}
      >
        <Icon className={isPage ? 'size-6' : 'size-4'} strokeWidth={1.75} />
      </span>
      <div className={cn('grid gap-1', isPage && 'justify-items-center')}>
        <p className={cn('font-semibold', isPage ? 'text-lg' : 'text-sm')}>{heading}</p>
        {title ? <p className="text-sm text-muted-foreground">{title}</p> : null}
        <p className="text-sm text-muted-foreground">{body}</p>
        <div className={cn('mt-3 flex flex-wrap gap-2', isPage && 'justify-center')}>
          {chunkError ? (
            <Button type="button" variant="primary" onClick={reloadPage}>
              <RefreshCw aria-hidden="true" />
              {t('actions.reload')}
            </Button>
          ) : (
            <>
              <Button type="button" variant={isPage ? 'primary' : 'default'} size={isPage ? 'default' : 'sm'} onClick={reset}>
                {t('actions.retry')}
              </Button>
              <Button type="button" variant="outline" size={isPage ? 'default' : 'sm'} onClick={reloadPage}>
                {t('actions.reloadPage')}
              </Button>
              {isPage ? (
                <Button asChild variant="ghost">
                  <Link to="/">{t('actions.goHome')}</Link>
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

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

    return <ErrorFallback error={error} reset={this.reset} title={title} variant={variant} />
  }
}
