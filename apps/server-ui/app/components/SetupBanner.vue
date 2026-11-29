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
    class="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-lg border border-primary/50 bg-surface px-6 py-5"
    aria-label="Setup"
  >
    <div class="min-w-56">
      <p class="font-semibold">Setup · {{ done }} of {{ steps.length }}</p>
      <p class="text-sm text-muted-foreground">Next: {{ next.label.toLowerCase() }}</p>
    </div>
    <ol class="flex flex-1 flex-wrap gap-x-6 gap-y-2 text-sm">
      <li v-for="step in steps" :key="step.id" class="flex items-center gap-2" :class="step.done ? 'text-muted-foreground' : step === next ? 'font-medium' : ''">
        <span class="grid size-5 place-items-center rounded-full border" :class="step.done ? 'border-transparent bg-primary text-primary-foreground' : 'border-muted-foreground'">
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
