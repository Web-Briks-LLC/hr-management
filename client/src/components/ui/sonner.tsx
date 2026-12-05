"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ style, ...props }: ToasterProps) => {
  const { resolvedTheme } = useTheme()

  return (
    <Sonner
      theme={resolvedTheme === "dark" ? "dark" : resolvedTheme === "light" ? "light" : "system"}
      toastOptions={{
        classNames: {
          content: "min-w-0 whitespace-normal [overflow-wrap:anywhere]",
          title: "leading-relaxed [overflow-wrap:anywhere]",
          description: "leading-relaxed [overflow-wrap:anywhere]",
        },
        actionButtonStyle: {
          background: "var(--primary)",
          color: "var(--primary-foreground)",
        },
        cancelButtonStyle: {
          background: "var(--muted)",
          color: "var(--muted-foreground)",
        },
      }}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin text-primary" />,
      }}
      style={
        {
          fontFamily: "inherit",
          "--normal-bg": "var(--card)",
          "--normal-text": "var(--card-foreground)",
          "--normal-border": "var(--border)",
          "--normal-bg-hover": "var(--accent)",
          "--normal-border-hover": "var(--border)",
          "--success-bg": "var(--status-success)",
          "--success-text": "var(--status-success-foreground)",
          "--success-border": "color-mix(in srgb, var(--status-success-foreground) 22%, var(--status-success))",
          "--info-bg": "var(--status-info)",
          "--info-text": "var(--status-info-foreground)",
          "--info-border": "color-mix(in srgb, var(--status-info-foreground) 22%, var(--status-info))",
          "--warning-bg": "var(--status-warning)",
          "--warning-text": "var(--status-warning-foreground)",
          "--warning-border": "color-mix(in srgb, var(--status-warning-foreground) 22%, var(--status-warning))",
          "--error-bg": "var(--status-danger)",
          "--error-text": "var(--status-danger-foreground)",
          "--error-border": "color-mix(in srgb, var(--status-danger-foreground) 22%, var(--status-danger))",
          "--border-radius": "var(--radius)",
          ...style,
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
