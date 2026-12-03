import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner } from "sonner"
import { useTheme } from "@/app/theme/theme-context.js"

/**
 * Themed sonner toaster. Mounted once (AppProviders); fire toasts with
 * `notify` from @/lib/notify. On phones toasts sit above the citizen bottom tabs.
 */
const Toaster = ({ ...props }) => {
  const { resolved } = useTheme()

  return (
    <Sonner
      theme={resolved}
      className="toaster group"
      position="bottom-right"
      closeButton
      offset={16}
      mobileOffset={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom))", left: 12, right: 12 }}
      icons={{
        success: <CircleCheckIcon className="size-4 text-success" />,
        info: <InfoIcon className="size-4 text-primary" />,
        warning: <TriangleAlertIcon className="size-4 text-warning" />,
        error: <OctagonXIcon className="size-4 text-critical" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={{
        "--normal-bg": "var(--popover)",
        "--normal-text": "var(--popover-foreground)",
        "--normal-border": "var(--border)",
        "--border-radius": "12px",
      }}
      toastOptions={{
        classNames: {
          toast: "font-sans shadow-lg",
          actionButton: "!bg-primary !text-primary-foreground !font-medium",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
