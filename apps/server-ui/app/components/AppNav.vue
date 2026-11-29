<script setup lang="ts">
import { CalendarDays, Clapperboard, Download, Film, Radar, Folder, Home, LogOut, Music, Repeat, Settings, Tv, Users } from '@lucide/vue'

defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ navigate: [] }>()
const { user, isAdmin, serverName, signOut } = useSession()
const { libraries } = useLibraries()
const advanced = useAdvanced()
const route = useRoute()
const api = useApi()
/** Profiles this device can switch to (people with a PIN); the link shows only when there are some. */
const canSwitch = ref(false)
onMounted(async () => {
  if (user.value?.kind !== 'local') return
  const { data } = await api.GET('/api/v1/profiles')
  canSwitch.value = !!data?.length
})

const kindIcon = { movies: Film, shows: Tv, music: Music, other: Clapperboard } as const
const links = computed(() => [
  { to: '/', label: 'Home', icon: Home },
  ...(isAdmin.value
    ? [
        { to: '/libraries', label: 'Libraries', icon: Folder },
        { to: '/wanted', label: 'Wanted', icon: Radar },
        { to: '/calendar', label: 'Calendar', icon: CalendarDays },
        { to: '/downloads', label: 'Downloads', icon: Download },
        { to: '/users', label: 'Users', icon: Users },
      ]
    : []),
  { to: '/settings', label: 'Settings', icon: Settings },
])
// "Libraries" (admin) is only active on its own page; /libraries/:id belongs to the Browse list.
const active = (to: string) =>
  to === '/' || to === '/libraries' ? route.path === to : route.path === to || route.path.startsWith(`${to}/`)
</script>

<template>
  <nav class="flex h-full flex-col gap-1 px-4 py-6" aria-label="Main">
    <NuxtLink to="/" class="mb-1 px-3 text-xl font-semibold tracking-tight" @click="emit('navigate')">Lithium</NuxtLink>
    <p class="mb-6 px-3 text-sm text-muted-foreground">{{ serverName ? `Server “${serverName}”` : '' }}</p>

    <NuxtLink
      v-for="link in links"
      :key="link.to"
      :to="link.to"
      class="flex items-center gap-3 rounded-md px-3 py-2.5 text-[0.95rem] text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground"
      :class="{ 'bg-surface-raised font-medium text-foreground': active(link.to) }"
      :aria-current="active(link.to) ? 'page' : undefined"
      @click="emit('navigate')"
    >
      <component :is="link.icon" class="size-5" :class="{ 'text-primary': active(link.to) }" />
      {{ link.label }}
    </NuxtLink>

    <template v-if="libraries.length">
      <h2 class="mt-8 mb-2 px-3 text-sm font-medium text-muted-foreground">Browse</h2>
      <NuxtLink
        v-for="library in libraries"
        :key="library.id"
        :to="`/libraries/${library.id}`"
        class="flex items-center gap-3 rounded-md px-3 py-2.5 text-[0.95rem] text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground"
        :class="{ 'bg-surface-raised font-medium text-foreground': route.path === `/libraries/${library.id}` }"
        @click="emit('navigate')"
      >
        <component :is="kindIcon[library.kind]" class="size-5" />
        <span class="flex-1 truncate">{{ library.name }}</span>
        <span class="text-sm">{{ library.stats.item_count.toLocaleString('en-US') }}</span>
      </NuxtLink>
    </template>

    <div class="mt-auto flex flex-col gap-1 pt-8">
      <label class="flex cursor-pointer items-center justify-between rounded-md px-3 py-2.5 text-[0.95rem] text-muted-foreground">
        Advanced settings
        <Switch v-model="advanced" />
      </label>
      <NuxtLink
        v-if="user"
        to="/settings"
        class="mt-2 flex items-center gap-3 rounded-md px-3 py-2.5 text-[0.95rem] transition-colors hover:bg-surface-raised"
        @click="emit('navigate')"
      >
        <UserAvatar :name="user.display_name" :seed="user.uid" :url="user.avatar_url" size="sm" />
        <span class="min-w-0 flex-1 truncate font-medium">{{ user.display_name }}</span>
      </NuxtLink>
      <NuxtLink
        v-if="canSwitch"
        to="/profiles"
        class="flex items-center gap-3 rounded-md px-3 py-2.5 text-[0.95rem] text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground"
        @click="emit('navigate')"
      >
        <Repeat class="size-5" /> Switch profile
      </NuxtLink>
      <button
        type="button"
        class="flex items-center gap-3 rounded-md px-3 py-2.5 text-left text-[0.95rem] text-muted-foreground transition-colors hover:bg-surface-raised hover:text-foreground"
        @click="signOut"
      >
        <LogOut class="size-5" /> Sign out
      </button>
    </div>
  </nav>
</template>
