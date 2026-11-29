<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

useHead({ title: 'Devices · Lithium' })
const api = useApi()
const devices = ref<Schemas['Device'][]>([])
const load = async () => (devices.value = await unwrap(api.GET('/api/v1/me/devices')))
onMounted(load)

async function signOut(device: Schemas['Device']) {
  await unwrap(api.DELETE('/api/v1/me/devices/{id}', { params: { path: { id: device.id } } }))
  toast.success(`${device.name} signed out.`)
  await load()
}

async function signOutOthers() {
  await unwrap(api.DELETE('/api/v1/me/devices'))
  toast.success('Every other device is signed out.')
  await load()
}
</script>

<template>
  <SettingsLayout title="Your devices" description="Everywhere you’re signed in. Sign out anything you don’t recognize. Devices unused for 90 days are signed out on their own.">
    <ul class="flex flex-col gap-2">
      <li v-for="device in devices" :key="device.id" class="flex items-center gap-4 rounded-lg bg-background px-5 py-4">
        <div class="min-w-0 flex-1">
          <p class="font-medium">{{ device.name }} <span v-if="device.current" class="text-muted-foreground">(this one)</span></p>
          <p class="text-sm text-muted-foreground">Last used {{ timeAgo(device.last_used_at) }}</p>
        </div>
        <Button v-if="!device.current" variant="ghost" @click="signOut(device)">Sign out</Button>
      </li>
    </ul>
    <Button v-if="devices.length > 1" variant="secondary" class="mt-6" @click="signOutOthers">Sign out all other devices</Button>
  </SettingsLayout>
</template>
