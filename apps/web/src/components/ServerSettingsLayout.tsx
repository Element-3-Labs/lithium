import type { ReactNode } from 'react'

/** Frame of one server settings section; the section links are in `ServerLayout`. */
export default function ServerSettingsLayout({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return (
    <section className="max-w-2xl rounded-xl bg-surface p-8 sm:p-10">
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-2 mb-8 text-muted-foreground">{description}</p>
      {children}
    </section>
  )
}
