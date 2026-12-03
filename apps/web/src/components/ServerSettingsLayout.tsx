import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Frame of one server settings section; the section links are in `ServerLayout`. With `cards`, the
 * children are cards of their own: the frame is only the title and its description.
 */
export default function ServerSettingsLayout({
  title,
  description,
  cards,
  children,
}: {
  title: string;
  description: string;
  cards?: boolean;
  children?: ReactNode;
}) {
  return (
    <section
      className={cn(
        cards ? "max-w-5xl" : "max-w-2xl rounded-xl bg-surface p-8 sm:p-10",
      )}
    >
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-2 mb-8 text-muted-foreground">{description}</p>
      {children}
    </section>
  );
}
