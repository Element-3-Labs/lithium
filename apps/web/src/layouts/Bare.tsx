import type { ReactNode } from 'react'
import logo from '@/assets/logo.png'
import { Toaster } from '@/components/ui/sonner'

export default function BareLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-10 px-5 py-12">
      <img src={logo} alt="Lithium" className="size-16" />
      {children}
      <Toaster richColors position="bottom-right" />
    </div>
  )
}
