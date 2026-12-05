import type { ReactNode } from 'react'
import logo from '@/assets/logo.png'
import { Badge } from '@/components/ui/badge'
import FocusBackdrop from '@/components/FocusBackdrop'
import { Toaster } from '@/components/ui/sonner'

export default function BareLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-10 px-5 py-12">
      <FocusBackdrop item={null} fallback />
      <div className="flex flex-col items-center gap-3">
        <img src={logo} alt="Lithium" className="size-16" />
        <Badge variant="outline" className="border-primary/40 font-sans text-primary">Beta</Badge>
      </div>
      {children}
      <Toaster richColors position="bottom-right" />
    </div>
  )
}
