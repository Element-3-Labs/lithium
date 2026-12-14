import { swallowNextClick } from '@/lib/outsideTap'
import * as React from 'react'
import { ContextMenu as ContextMenuPrimitive } from 'radix-ui'
import { itemClass } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

// The dropdown menu's look, opened by right-click or a long press (see lib/longPress).
export const ContextMenu = ContextMenuPrimitive.Root
export const ContextMenuTrigger = ContextMenuPrimitive.Trigger

export function ContextMenuContent({ className, onPointerDownOutside, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        data-slot="context-menu-content"
        collisionPadding={12}
        className={cn(
          'z-50 max-h-(--radix-context-menu-content-available-height) min-w-[12rem] w-max max-w-(--radix-context-menu-content-available-width) origin-(--radix-context-menu-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border bg-popover p-1 pointer-coarse:rounded-xl pointer-coarse:p-1.5 backdrop-blur-xl text-popover-foreground shadow-md data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0',
          className,
        )}
        onPointerDownOutside={(event) => (swallowNextClick(event), onPointerDownOutside?.(event))}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  )
}

export function ContextMenuItem({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Item>) {
  return <ContextMenuPrimitive.Item className={cn(itemClass, className)} {...props} />
}

export function ContextMenuSeparator({ className, ...props }: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return <ContextMenuPrimitive.Separator className={cn('-mx-1 my-1 h-px bg-border pointer-coarse:-mx-1.5 pointer-coarse:my-1.5', className)} {...props} />
}
