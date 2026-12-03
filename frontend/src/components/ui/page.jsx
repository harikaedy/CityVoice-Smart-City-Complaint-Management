import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

/**
 * Page header used by citizen and official pages: one <h1> per page.
 *
 *   <PageHeader title={t('mine.title')} description={…} actions={<Button …/>} />
 */
function PageHeader({ eyebrow, title, description, actions, className, ...props }) {
  return (
    <header
      data-slot="page-header"
      className={cn("flex flex-wrap items-end justify-between gap-x-4 gap-y-3", className)}
      {...props}
    >
      <div className="grid min-w-0 gap-1">
        {eyebrow ? (
          <p className="text-xs font-medium tracking-wide text-primary-text uppercase">{eyebrow}</p>
        ) : null}
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
        {description ? <p className="max-w-prose text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}

/** Generic page skeleton: the shells use it as the route <Suspense> fallback. */
function PageSkeleton({ className }) {
  return (
    <div className={cn("grid gap-6", className)} aria-hidden="true">
      <div className="grid gap-2">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-40 rounded-xl" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
    </div>
  )
}

/** Empty / error state with a next action (spec §8.7). */
function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div
      className={cn(
        "grid justify-items-center gap-2 rounded-xl border border-dashed bg-card px-6 py-12 text-center",
        className
      )}
    >
      {Icon ? (
        <span className="mb-1 grid size-12 place-items-center rounded-xl bg-primary-soft text-primary-text" aria-hidden="true">
          <Icon className="size-6" strokeWidth={1.75} />
        </span>
      ) : null}
      <p className="text-base font-semibold">{title}</p>
      {description ? <p className="max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  )
}

export { PageHeader, PageSkeleton, EmptyState }
