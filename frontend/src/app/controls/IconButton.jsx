import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Icon-only button with an accessible name and a CSS hover/focus tooltip
 * (`data-tip`, see index.css; no JS, so it stays in the light first-load bundle).
 * Extra props (onClick, aria-*, ref) go to the button, so it also works as a
 * Radix `asChild` trigger (React 19 passes `ref` as a prop).
 * `tipAlign` ('end' | 'start') and `tipSide` ('bottom' | 'top' | 'right') place the tooltip.
 */
export function IconButton({ label, tooltip, tipAlign = 'end', tipSide = 'bottom', className, children, ...props }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      data-tip={tooltip ?? label}
      data-tip-align={tipAlign}
      data-tip-side={tipSide}
      className={cn('relative text-muted-foreground hover:text-foreground', className)}
      {...props}
    >
      {children}
    </Button>
  )
}
