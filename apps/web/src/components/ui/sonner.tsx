import * as React from "react"
import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon, XIcon } from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

import { cn } from "@/lib/utils"

export { toast } from "sonner"

export function Toaster({ className, style, ...props }: ToasterProps) {
  return (
    // Notes stay usable over an open dialog (the full-screen player is one): it turns the mouse off for the
    // rest of the page, and would take a press or a focus here for one outside it, and close or grab it back.
    <div className="contents" onPointerDown={(event) => event.stopPropagation()} onFocus={(event) => event.stopPropagation()}>
      <Sonner
        theme="dark"
        // Narrow windows put notes full width along the top: clear of a phone's notch and of the Mac app's window buttons.
        mobileOffset={{ top: "var(--toast-top)" }}
        className={cn("toaster group pointer-events-auto", className)}
        style={{
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
          ...style,
        } as React.CSSProperties}
        icons={{
          success: <CircleCheckIcon className="size-4" />,
          info: <InfoIcon className="size-4" />,
          warning: <TriangleAlertIcon className="size-4" />,
          error: <OctagonXIcon className="size-4" />,
          loading: (
            <div>
              <Loader2Icon className="size-4 animate-spin" />
            </div>
          ),
          close: <XIcon className="size-4" />,
        }}
        {...props}
      />
    </div>
  )
}
