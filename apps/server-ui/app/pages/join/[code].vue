<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'

definePageMeta({ layout: 'bare' })
useHead({ title: 'Join · Lithium' })

const api = useApi()
const session = useSession()
const route = useRoute()
const code = computed(() => String(route.params.code))
const invite = ref<Schemas['InviteInfo'] | null>(null)
const problem = ref<'gone' | 'used' | 'error' | null>(null)
const form = reactive({ display_name: '', username: '', password: '' })
const error = ref('')
const busy = ref(false)

onMounted(async () => {
  try {
    invite.value = await unwrap(api.GET('/api/v1/join/{code}', { params: { path: { code: code.value } } }))
  } catch (e) {
    const status = (e as ApiError).status
    problem.value = status === 404 ? 'gone' : status === 409 ? 'used' : 'error'
  }
})

async function join() {
  busy.value = true
  error.value = ''
  try {
    const result = await unwrap(
      api.POST('/api/v1/join/{code}', { params: { path: { code: code.value } }, body: { ...form, device_name: 'Web browser' } }),
    )
    session.user.value = result.user
    await navigateTo('/')
  } catch (e) {
    const status = (e as ApiError).status
    if (status === 404) problem.value = 'gone'
    else error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex w-full max-w-sm flex-col gap-6 rounded-xl bg-surface p-8 sm:p-10">
    <div v-if="!invite && !problem" class="flex flex-col gap-4" aria-busy="true">
      <Skeleton class="h-8 w-3/4" /><Skeleton class="h-4 w-full" /><Skeleton class="h-11 w-full" />
    </div>

    <template v-else-if="problem">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight">{{ problem === 'used' ? 'This invite was already used' : problem === 'gone' ? 'This invite link no longer works' : 'Can’t open this invite' }}</h1>
        <p class="mt-2 text-muted-foreground">
          <template v-if="problem === 'used'">If you made an account with it, sign in with your username and password.</template>
          <template v-else-if="problem === 'gone'">It may have expired or been revoked. Ask the person who sent it for a new link.</template>
          <template v-else>The server didn’t answer as expected. Try again in a moment.</template>
        </p>
      </div>
      <Button as-child size="lg"><NuxtLink to="/login">Go to sign in</NuxtLink></Button>
    </template>

    <form v-else-if="invite" class="flex flex-col gap-6" @submit.prevent="join">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight">Join {{ invite.server_name }}</h1>
        <p class="mt-2 text-muted-foreground">
          {{ invite.invited_by }} invited you to
          <template v-if="invite.role === 'admin'">watch and help manage this Lithium server.</template>
          <template v-else>watch {{ plural(invite.library_count, 'library', 'libraries') }} on this Lithium server.</template>
          Pick the name and password you’ll sign in with.
        </p>
      </div>
      <p v-if="session.user.value" class="rounded-md bg-surface-raised px-4 py-3 text-sm">You’re signed in as {{ session.user.value.display_name }}. Joining signs this browser in as the new account.</p>
      <div class="flex flex-col gap-2">
        <Label for="join-name">Your name</Label>
        <Input id="join-name" v-model="form.display_name" required maxlength="100" autocomplete="name" autofocus class="h-11" />
      </div>
      <div class="flex flex-col gap-2">
        <Label for="join-username">Username</Label>
        <Input id="join-username" v-model="form.username" required pattern="[A-Za-z0-9._\-]{1,64}" title="Letters, digits, dots, dashes or underscores" autocomplete="username" class="h-11" />
      </div>
      <div class="flex flex-col gap-2">
        <Label for="join-password">Password</Label>
        <Input id="join-password" v-model="form.password" type="password" required minlength="8" autocomplete="new-password" class="h-11" />
        <p class="text-sm text-muted-foreground">At least 8 characters.</p>
      </div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <Button type="submit" size="lg" :disabled="busy">Create account</Button>
    </form>
  </div>
</template>
