<script setup lang="ts">
import { Menu } from '@lucide/vue'

const menuOpen = ref(false)
const { refresh, follow } = useLibraries()
onMounted(refresh)
follow()
</script>

<template>
  <div class="min-h-dvh lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)]">
    <aside class="sticky top-0 hidden h-dvh overflow-y-auto bg-surface [view-transition-name:nav] lg:block">
      <AppNav />
    </aside>

    <header class="sticky top-0 z-20 flex items-center gap-3 bg-surface/95 px-4 py-3 backdrop-blur lg:hidden">
      <Sheet v-model:open="menuOpen">
        <SheetTrigger as-child>
          <Button variant="ghost" size="icon" aria-label="Open menu"><Menu /></Button>
        </SheetTrigger>
        <SheetContent side="left" class="w-72 bg-surface p-0">
          <SheetTitle class="sr-only">Menu</SheetTitle>
          <AppNav @navigate="menuOpen = false" />
        </SheetContent>
      </Sheet>
      <NuxtLink to="/" class="text-lg font-semibold">Lithium</NuxtLink>
    </header>

    <main class="mx-auto w-full max-w-[1600px] px-5 py-8 sm:px-10 lg:px-14 lg:py-12">
      <slot />
    </main>
    <Toaster rich-colors position="bottom-right" />
  </div>
</template>
