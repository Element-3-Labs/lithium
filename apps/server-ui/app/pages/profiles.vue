<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Delete } from '@lucide/vue'

definePageMeta({ layout: 'bare' })
useHead({ title: 'Who’s watching? · Lithium' })

const api = useApi()
const { user } = useSession()
const { refresh } = useLibraries()
const profiles = ref<Schemas['Profile'][] | null>(null)
const chosen = ref<Schemas['Profile'] | null>(null)
const pin = ref('')
const error = ref('')
const busy = ref(false)
const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const display = ref<HTMLElement | null>(null)

onMounted(async () => {
  profiles.value = await unwrap(api.GET('/api/v1/profiles'))
})

async function choose(profile: Schemas['Profile']) {
  error.value = ''
  pin.value = ''
  if (profile.has_pin) {
    chosen.value = profile
    await nextTick()
    document.querySelector<HTMLElement>('[data-pin-key="1"]')?.focus()
  } else await switchTo(profile)
}

async function switchTo(profile: Schemas['Profile']) {
  busy.value = true
  // Not `unwrap`: here a 401 means a wrong PIN, not an expired session.
  const { data, response } = await api
    .POST('/api/v1/auth/switch', { body: { user_id: profile.id, pin: pin.value || undefined } })
    .catch(() => ({ data: undefined, response: { ok: false, status: 0 } as Response }))
  busy.value = false
  if (response.ok && data) {
    user.value = data.user
    await refresh()
    await navigateTo('/')
    return
  }
  pin.value = ''
  error.value =
    response.status === 401
      ? 'That PIN isn’t right.'
      : response.status === 429
        ? 'Too many wrong tries. Wait a few minutes and try again.'
        : problemMessage(response.status, null)
}

function press(key: string) {
  error.value = ''
  if (pin.value.length < 8) pin.value += key
}

function onKey(event: KeyboardEvent) {
  if (!chosen.value) return
  if (/^[0-9]$/.test(event.key)) {
    // Typed on a keyboard: leave the keypad so Enter submits instead of pressing a key.
    press(event.key)
    display.value?.focus()
  }
  else if (event.key === 'Backspace') pin.value = pin.value.slice(0, -1)
  else if (event.key === 'Enter' && pin.value.length >= 4 && !(event.target instanceof HTMLButtonElement)) switchTo(chosen.value)
  else if (event.key === 'Escape') {
    event.preventDefault()
    chosen.value = null
  }
}
onMounted(() => addEventListener('keydown', onKey))
onBeforeUnmount(() => removeEventListener('keydown', onKey))
</script>

<template>
  <div class="flex w-full max-w-4xl flex-col items-center gap-12 text-center">
    <template v-if="!chosen">
      <h1 class="text-3xl font-semibold tracking-tight sm:text-4xl">Who’s watching?</h1>
      <div v-if="!profiles" class="flex gap-8" aria-busy="true"><Skeleton v-for="n in 3" :key="n" class="size-32 rounded-full" /></div>
      <ul v-else class="flex flex-wrap justify-center gap-8">
        <li v-for="profile in profiles" :key="profile.id">
          <button type="button" class="group flex w-40 flex-col items-center gap-4 rounded-xl p-3 transition-colors hover:bg-surface" :disabled="busy" @click="choose(profile)">
            <UserAvatar :name="profile.display_name" :seed="profile.uid" :url="profile.avatar_url" size="xl" />
            <span class="text-lg font-medium">{{ profile.display_name }}</span>
          </button>
        </li>
      </ul>
      <p v-if="profiles && !profiles.length" class="max-w-md text-muted-foreground">Nobody else can be switched to yet. People appear here once they set a profile PIN in Settings.</p>
      <Button as-child variant="ghost" size="lg"><NuxtLink to="/">Back to {{ user?.display_name ?? 'Lithium' }}</NuxtLink></Button>
    </template>

    <section v-else class="flex flex-col items-center gap-8" aria-labelledby="pin-title">
      <UserAvatar :name="chosen.display_name" :seed="chosen.uid" :url="chosen.avatar_url" size="lg" />
      <div>
        <h1 id="pin-title" class="text-2xl font-semibold tracking-tight">Enter {{ chosen.display_name }}’s PIN</h1>
        <p class="mt-2 h-6 text-danger" role="alert">{{ error }}</p>
      </div>
      <p ref="display" tabindex="-1" class="flex h-4 gap-3 outline-none" :aria-label="`${pin.length} digits entered`">
        <span v-for="n in Math.max(4, pin.length)" :key="n" class="size-4 rounded-full border-2" :class="n <= pin.length ? 'border-primary bg-primary' : 'border-muted-foreground'" />
      </p>
      <div class="grid grid-cols-3 gap-3">
        <Button v-for="key in keys" :key="key" :data-pin-key="key" variant="secondary" class="size-16 text-2xl" :disabled="busy" @click="press(key)">{{ key }}</Button>
        <Button variant="ghost" class="size-16" aria-label="Delete last digit" :disabled="busy || !pin" @click="pin = pin.slice(0, -1)"><Delete class="size-6" /></Button>
        <Button data-pin-key="0" variant="secondary" class="size-16 text-2xl" :disabled="busy" @click="press('0')">0</Button>
        <Button class="size-16 text-lg" :disabled="busy || pin.length < 4" @click="switchTo(chosen)">OK</Button>
      </div>
      <Button variant="ghost" @click="chosen = null">Choose someone else</Button>
    </section>
  </div>
</template>
