<script setup lang="ts">
import { toast } from 'vue-sonner'

useHead({ title: 'Settings · Lithium' })
const api = useApi()
const { user } = useSession()
const name = ref(user.value?.display_name ?? '')
const passwords = reactive({ current_password: '', new_password: '' })
const error = ref('')

async function saveName() {
  user.value = await unwrap(api.PATCH('/api/v1/me', { body: { display_name: name.value } }))
  toast.success('Name saved.')
}
async function changePassword() {
  error.value = ''
  try {
    await unwrap(api.PUT('/api/v1/me/password', { body: passwords }))
    Object.assign(passwords, { current_password: '', new_password: '' })
    toast.success('Password changed. Your other devices were signed out.')
  } catch (e) {
    error.value = (e as ApiError).status === 403 ? 'Your current password isn’t right.' : (e as Error).message
  }
}
</script>

<template>
  <SettingsLayout title="Your account" description="How you appear to others, and your password.">
    <form class="flex flex-col gap-3" @submit.prevent="saveName">
      <Label for="account-name">Name</Label>
      <div class="flex gap-3"><Input id="account-name" v-model="name" required maxlength="100" class="h-11" /><Button type="submit" variant="secondary" class="h-11">Save</Button></div>
    </form>
    <form class="mt-10 flex flex-col gap-5 border-t pt-10" @submit.prevent="changePassword">
      <h3 class="font-semibold">Change password</h3>
      <div class="flex flex-col gap-2"><Label for="current-password">Current password</Label><Input id="current-password" v-model="passwords.current_password" type="password" required autocomplete="current-password" class="h-11" /></div>
      <div class="flex flex-col gap-2"><Label for="new-password">New password</Label><Input id="new-password" v-model="passwords.new_password" type="password" required minlength="8" autocomplete="new-password" class="h-11" /></div>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <Button type="submit" class="self-start">Change password</Button>
    </form>
  </SettingsLayout>
</template>
