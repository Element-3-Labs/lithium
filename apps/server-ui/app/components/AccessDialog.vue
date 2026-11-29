<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

/** Chooses which users (role "user") can see a library. Owner and admins always can. */
const props = defineProps<{ library: Schemas['Library'] }>()
const open = defineModel<boolean>('open', { required: true })
const api = useApi()
const users = ref<Schemas['User'][]>([])
const granted = ref<Set<number>>(new Set())
const saving = ref(false)

// Immediate: the dialog can be mounted already open.
watch(open, async (isOpen) => {
  if (!isOpen) return
  const [all, access] = await Promise.all([
    unwrap(api.GET('/api/v1/users')),
    unwrap(api.GET('/api/v1/libraries/{id}/access', { params: { path: { id: props.library.id } } })),
  ])
  users.value = all.filter((u) => u.role === 'user')
  granted.value = new Set(access.user_ids)
}, { immediate: true })

function toggle(id: number, on: boolean) {
  const next = new Set(granted.value)
  if (on) next.add(id)
  else next.delete(id)
  granted.value = next
}

async function save() {
  saving.value = true
  try {
    await unwrap(api.PUT('/api/v1/libraries/{id}/access', { params: { path: { id: props.library.id } }, body: { user_ids: [...granted.value] } }))
    toast.success('Access saved.')
    open.value = false
  } catch (e) {
    toast.error((e as Error).message)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="p-8 sm:max-w-lg">
      <DialogHeader>
        <DialogTitle class="text-xl">Who can see {{ library.name }}</DialogTitle>
        <DialogDescription>Owner and admins always can. Choose the other people who can.</DialogDescription>
      </DialogHeader>
      <ul class="flex flex-col gap-1 py-2">
        <li v-for="user in users" :key="user.id">
          <label class="flex cursor-pointer items-center justify-between rounded-md px-3 py-3 hover:bg-surface-raised">
            <span>{{ user.display_name }}</span>
            <Switch :model-value="granted.has(user.id)" @update:model-value="toggle(user.id, $event)" />
          </label>
        </li>
        <li v-if="!users.length" class="py-6 text-center text-sm text-muted-foreground">
          No one else yet. <NuxtLink to="/users?add=1" class="text-primary underline underline-offset-4">Add a person</NuxtLink>
        </li>
      </ul>
      <DialogFooter>
        <Button variant="ghost" @click="open = false">Cancel</Button>
        <Button :disabled="saving" @click="save">Save</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
