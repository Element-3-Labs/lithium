<script setup lang="ts">
import { ImageUp, Trash2 } from '@lucide/vue'
import { toast } from 'vue-sonner'

/** Change or remove a profile photo. `endpoint` is `/api/v1/me/avatar` or `/api/v1/users/{id}/avatar`. */
const props = defineProps<{ name: string; seed: string | number; url?: string | null; endpoint: string }>()
const emit = defineEmits<{ changed: [] }>()
const input = ref<HTMLInputElement | null>(null)
const busy = ref(false)

async function send(method: 'PUT' | 'DELETE', file?: File) {
  busy.value = true
  try {
    const response = await fetch(props.endpoint, { method, body: file, headers: file ? { 'Content-Type': file.type } : undefined })
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      throw new Error(problemMessage(response.status, body))
    }
    emit('changed')
    toast.success(method === 'PUT' ? 'Photo updated.' : 'Photo removed.')
  } catch (e) {
    toast.error((e as Error).message)
  } finally {
    busy.value = false
    if (input.value) input.value.value = ''
  }
}

function picked(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) send('PUT', file)
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-5">
    <UserAvatar :name="name" :seed="seed" :url="url" size="lg" />
    <div class="flex flex-wrap gap-2">
      <input ref="input" type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" tabindex="-1" aria-hidden="true" @change="picked" />
      <Button type="button" variant="secondary" :disabled="busy" @click="input?.click()"><ImageUp /> {{ url ? 'Change photo' : 'Add a photo' }}</Button>
      <Button v-if="url" type="button" variant="ghost" :disabled="busy" @click="send('DELETE')"><Trash2 /> Remove</Button>
    </div>
  </div>
</template>
