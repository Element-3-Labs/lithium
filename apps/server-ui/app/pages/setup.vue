<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Check } from '@lucide/vue'

definePageMeta({ layout: 'bare' })
useHead({ title: 'Set up Lithium' })

const api = useApi()
const session = useSession()
const step = ref<'account' | 'library' | 'tmdb' | 'done'>(session.user.value ? 'library' : 'account')
const error = ref('')
const busy = ref(false)

const account = reactive({ display_name: '', username: '', password: '' })
const kind = ref<Schemas['LibraryKind']>('movies')
const name = ref('Movies')
const folders = ref<string[]>([])
const tmdbKey = ref('')
const steps = [
  { id: 'account', label: 'Your account' },
  { id: 'library', label: 'First library' },
  { id: 'tmdb', label: 'Posters' },
] as const
const index = computed(() => steps.findIndex((s) => s.id === step.value))
// An error only describes the current state; any change clears it.
watch([step, kind, folders, () => ({ ...account }), tmdbKey], () => (error.value = ''), { deep: true })

async function run(action: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try {
    await action()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

const createAccount = () =>
  run(async () => {
    const session_ = await unwrap(api.POST('/api/v1/setup', { body: { ...account, device_name: 'Web browser' } }))
    session.user.value = session_.user
    session.needsSetup.value = false
    step.value = 'library'
  })

const addLibrary = () =>
  run(async () => {
    if (!folders.value.length) throw new Error('Choose the folder where this media lives.')
    await unwrap(api.POST('/api/v1/libraries', { body: { kind: kind.value, name: name.value, folders: folders.value } }))
    step.value = 'tmdb'
  })

const saveKey = () =>
  run(async () => {
    if (tmdbKey.value.trim()) await unwrap(api.PUT('/api/v1/settings/metadata', { body: { tmdb_api_key: tmdbKey.value.trim() } }))
    step.value = 'done'
  })
</script>

<template>
  <div class="w-full max-w-2xl">
    <h1 class="mb-2 text-3xl font-semibold tracking-tight">{{ step === 'done' ? 'You’re all set' : 'Welcome to Lithium' }}</h1>
    <p class="mb-10 text-muted-foreground">
      {{ step === 'done' ? 'Your library is being scanned. Posters appear as Lithium finds them.' : 'Three short steps and your media is ready to watch. You can invite your household afterwards.' }}
    </p>

    <ol v-if="step !== 'done'" class="mb-10 flex gap-3" aria-label="Setup steps">
      <li v-for="(s, i) in steps" :key="s.id" class="flex flex-1 flex-col gap-2 text-sm" :aria-current="i === index ? 'step' : undefined">
        <span class="h-1 rounded-full" :class="i <= index ? 'bg-primary' : 'bg-surface-raised'" />
        <span :class="i === index ? 'font-medium' : 'text-muted-foreground'">
          <Check v-if="i < index" class="mr-1 inline size-4 text-primary" />{{ s.label }}
        </span>
      </li>
    </ol>

    <section class="rounded-xl bg-surface p-8 sm:p-10">
      <form v-if="step === 'account'" class="flex flex-col gap-6" @submit.prevent="createAccount">
        <h2 class="text-xl font-semibold">Create your account</h2>
        <p class="-mt-3 text-sm text-muted-foreground">You’ll own this server. You can add the rest of the household later.</p>
        <div class="flex flex-col gap-2">
          <Label for="display-name">Your name</Label>
          <Input id="display-name" v-model="account.display_name" required autocomplete="name" class="h-11" />
        </div>
        <div class="flex flex-col gap-2">
          <Label for="username">Username</Label>
          <Input id="username" v-model="account.username" required autocomplete="username" pattern="[A-Za-z0-9._\-]{1,64}" title="Letters, digits, dots, dashes or underscores" class="h-11" />
        </div>
        <div class="flex flex-col gap-2">
          <Label for="password">Password</Label>
          <Input id="password" v-model="account.password" type="password" required minlength="8" autocomplete="new-password" class="h-11" />
          <p class="text-sm text-muted-foreground">At least 8 characters.</p>
        </div>
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <Button type="submit" size="lg" class="self-end" :disabled="busy">Continue</Button>
      </form>

      <form v-else-if="step === 'library'" class="flex flex-col gap-6" @submit.prevent="addLibrary">
        <h2 class="text-xl font-semibold">Add your first library</h2>
        <LibraryFields v-model:kind="kind" v-model:name="name" v-model:folders="folders" />
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <Button type="submit" size="lg" class="self-end" :disabled="busy">Add library</Button>
      </form>

      <form v-else-if="step === 'tmdb'" class="flex flex-col gap-6" @submit.prevent="saveKey">
        <h2 class="text-xl font-semibold">Get posters for your movies</h2>
        <p class="-mt-3 text-muted-foreground">
          Lithium finds TV and music artwork on its own. Movie posters and descriptions come from TMDB, which needs a free key.
          <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener" class="text-primary underline underline-offset-4">Get a key from TMDB</a>
          and paste it here.
        </p>
        <div class="flex flex-col gap-2">
          <Label for="tmdb-key">TMDB API key</Label>
          <Input id="tmdb-key" v-model="tmdbKey" autocomplete="off" spellcheck="false" class="h-11" />
        </div>
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <div class="flex justify-end gap-3">
          <Button type="button" variant="ghost" size="lg" @click="step = 'done'">Skip for now</Button>
          <Button type="submit" size="lg" :disabled="busy || !tmdbKey.trim()">Save key</Button>
        </div>
      </form>

      <div v-else class="flex flex-col items-start gap-6">
        <p class="text-muted-foreground">Next, you can add the rest of your household and choose which libraries they can see.</p>
        <Button size="lg" as-child><NuxtLink to="/libraries">Go to my libraries</NuxtLink></Button>
      </div>
    </section>
  </div>
</template>
