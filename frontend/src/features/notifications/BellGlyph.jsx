import { Bell } from 'lucide-react'

/** The bell icon with its unread badge (hidden at 0). Decorative; the button carries the label. */
export function BellGlyph({ count }) {
  const badge = count > 99 ? '99+' : String(count)
  return (
    <>
      <Bell className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
      {count > 0 && (
        <span
          aria-hidden="true"
          data-numeric
          className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-critical px-1 text-[10px] leading-none font-semibold text-destructive-foreground ring-2 ring-background sm:top-0.5 sm:right-0.5"
        >
          {badge}
        </span>
      )}
    </>
  )
}
