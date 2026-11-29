<script setup lang="ts">
definePageMeta({ layout: 'bare' })
useHead({ title: 'Sign in · Lithium' })

const api = useApi()
const session = useSession()
const route = useRoute()
const form = reactive({ username: '', password: '' })
const error = ref('')
const busy = ref(false)

async function signIn() {
  busy.value = true
  error.value = ''
  try {
    const result = await unwrap(api.POST('/api/v1/auth/login', { body: { ...form, device_name: 'Web browser' } }))
    session.user.value = result.user
    const next = typeof route.query.next === 'string' && route.query.next.startsWith('/') ? route.query.next : '/'
    await navigateTo(next)
  } catch (e) {
    const status = (e as ApiError).status
    error.value = status === 401 ? 'That username and password don’t match.' : (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="flex w-full max-w-sm flex-col gap-6 rounded-xl bg-surface p-8 sm:p-10" @submit.prevent="signIn">
    <div>
      <h1 class="text-2xl font-semibold tracking-tight">Sign in to Lithium</h1>
      <p class="mt-2 text-sm text-muted-foreground">Use the account the owner made for you.</p>
    </div>
    <div class="flex flex-col gap-2">
      <Label for="login-username">Username</Label>
      <Input id="login-username" v-model="form.username" required autocomplete="username" autofocus class="h-11" />
    </div>
    <div class="flex flex-col gap-2">
      <Label for="login-password">Password</Label>
      <Input id="login-password" v-model="form.password" type="password" required autocomplete="current-password" class="h-11" />
    </div>
    <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    <Button type="submit" size="lg" :disabled="busy">Sign in</Button>
  </form>
</template>
