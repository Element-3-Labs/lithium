<script setup lang="ts">
import { Check, X } from '@lucide/vue'

const { user, isAdmin, updatePreferences } = useSession()
const { libraries, loaded } = useLibraries()
const api = useApi()
const dismissed = computed(() => user.value?.setup_dismissed ?? false)
const tmdbKeySet = ref(true)
const accounts = ref(2)

onMounted(async () => {
  if (!isAdmin.value || dismissed.value) return
  const [settings, users] = await Promise.all([
    unwrap(api.GET('/api/v1/settings/metadata')),
    unwrap(api.GET('/api/v1/users')),
  ])
  tmdbKeySet.value = settings.tmdb_api_key_set
  accounts.value = users.length
})

const steps = computed(() =>
  setupSteps({ libraries: libraries.value.length, tmdbKeySet: tmdbKeySet.value, accounts: accounts.value }),
)
const next = computed(() => nextStep(steps.value))
const action = computed(
  () =>
    ({
      owner: { label: 'Create account', to: '/setup' },
      library: { label: 'Add a library', to: '/libraries?add=1' },
      tmdb: { label: 'Add TMDB key', to: '/settings/metadata' },
      household: { label: 'Add a person', to: '/users?add=1' },
    })[next.value?.id ?? 'owner'],
)
const done = computed(() => steps.value.filter((s) => s.done).length)
</script>

<template>
  <section
    v-if="isAdmin && loaded && next && !dismissed"
    class="flex flex-col gap-4 rounded-lg border border-primary/50 bg-surface px-6 py-5 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-8"
    aria-label="Setup"
  >
    <p class="min-w-40 font-semibold">Setup · {{ done }} of {{ steps.length }}</p>
    <ol class="flex flex-1 flex-col gap-2 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6 sm:gap-y-2">
      <li v-for="step in steps" :key="step.id" class="flex items-center gap-2" :class="step.done ? 'text-muted-foreground' : step === next ? 'font-medium' : ''">
        <span class="grid size-5 shrink-0 place-items-center rounded-full border" :class="step.done ? 'border-transparent bg-primary text-primary-foreground' : 'border-muted-foreground'">
          <Check v-if="step.done" class="size-3.5" />
        </span>
        {{ step.label }}
      </li>
    </ol>
    <div class="flex items-center gap-2">
      <Button as-child><NuxtLink :to="action.to">{{ action.label }}</NuxtLink></Button>
      <Button variant="ghost" size="icon" aria-label="Hide setup checklist" @click="updatePreferences({ setup_dismissed: true })"><X /></Button>
    </div>
  </section>
</template>
