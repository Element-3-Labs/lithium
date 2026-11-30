<script setup lang="ts">
/** Settings page frame with its section links. */
defineProps<{ title: string; description: string }>()
const { isAdmin, user } = useSession()
const sections = computed(() => [
  { to: '/settings', label: 'Account' },
  { to: '/settings/devices', label: 'Devices' },
  ...(user.value?.kind === 'remote' ? [] : [{ to: '/settings/connections', label: 'Shared with me' }]),
  ...(isAdmin.value
    ? [
        { to: '/settings/server', label: 'Server' },
        { to: '/settings/metadata', label: 'Posters and info' },
        { to: '/settings/indexers', label: 'Indexers' },
        { to: '/settings/quality', label: 'Quality' },
        { to: '/settings/downloads', label: 'Downloads' },
        { to: '/settings/subtitles', label: 'Subtitles' },
      ]
    : []),
])
</script>

<template>
  <div class="flex flex-col gap-10">
    <header>
      <h1 class="text-3xl font-semibold tracking-tight">Settings</h1>
      <nav class="mt-6 flex flex-wrap gap-2" aria-label="Settings sections">
        <NuxtLink v-for="s in sections" :key="s.to" :to="s.to" class="rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground" exact-active-class="bg-surface-raised text-foreground font-medium">
          {{ s.label }}
        </NuxtLink>
      </nav>
    </header>
    <section class="max-w-2xl rounded-xl bg-surface p-8 sm:p-10">
      <h2 class="text-xl font-semibold">{{ title }}</h2>
      <p class="mt-2 mb-8 text-muted-foreground">{{ description }}</p>
      <slot />
    </section>
  </div>
</template>
