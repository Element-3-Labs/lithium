<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

useHead({ title: 'Shared with me · Lithium' })
const api = useApi()
const connections = ref<Schemas['Connection'][] | null>(null)
const link = ref('')
const adding = ref(false)
const error = ref('')
const removing = ref<Schemas['Connection'] | null>(null)
const removeOpen = computed({ get: () => !!removing.value, set: (v) => !v && (removing.value = null) })

async function load() {
  connections.value = await unwrap(api.GET('/api/v1/connections'))
  // Refresh each status in the background: revoked access shows without a click.
  for (const c of connections.value) {
    unwrap(api.POST('/api/v1/connections/{id}/check', { params: { path: { id: c.id } } }))
      .then((checked) => connections.value?.splice(connections.value.findIndex((x) => x.id === checked.id), 1, checked))
      .catch(() => {})
  }
}
onMounted(load)

async function add() {
  adding.value = true
  error.value = ''
  try {
    const added = await unwrap(api.POST('/api/v1/connections', { body: { link: link.value.trim() } }))
    link.value = ''
    toast.success(`You’re in. ${added.server_name} now shares with you.`)
    await load()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    adding.value = false
  }
}

async function remove() {
  const c = removing.value
  if (!c) return
  await unwrap(api.DELETE('/api/v1/connections/{id}', { params: { path: { id: c.id } } }))
  toast.success(`${c.server_name} removed.`)
  await load()
}
</script>

<template>
  <SettingsLayout title="Shared with me" description="Lithium servers of friends who invited you. Your apps show their libraries next to this server’s.">
    <form class="flex flex-col gap-3" @submit.prevent="add">
      <Label for="friend-link-input">Accept an invite</Label>
      <div class="flex gap-3">
        <Input id="friend-link-input" v-model="link" required placeholder="lithium://join/…" spellcheck="false" autocomplete="off" class="h-11 font-mono text-sm" />
        <Button type="submit" class="h-11" :disabled="adding || !link.trim()">{{ adding ? 'Joining…' : 'Join' }}</Button>
      </div>
      <p class="text-sm text-muted-foreground">Paste the friend link you were sent. This server joins for you, peer to peer; you keep your own account and password.</p>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    </form>

    <section aria-labelledby="shared-heading" class="mt-10 flex flex-col gap-4 border-t pt-10">
      <h3 id="shared-heading" class="font-semibold">Servers</h3>
      <div v-if="!connections" class="flex flex-col gap-2" aria-busy="true"><Skeleton v-for="n in 2" :key="n" class="h-16 rounded-lg" /></div>
      <p v-else-if="!connections.length" class="text-muted-foreground">None yet. When a friend shares their Lithium server with you, it appears here.</p>
      <ul v-else class="flex flex-col gap-2">
        <li v-for="c in connections" :key="c.id" class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-surface-raised px-5 py-4">
          <span class="min-w-0 flex-1">
            <span class="block font-medium">{{ c.server_name }}</span>
            <span class="block truncate text-sm text-muted-foreground">{{ c.public_name ?? c.server_key }}</span>
          </span>
          <span class="text-sm" :class="c.status === 'revoked' ? 'text-danger' : c.error ? 'text-warning' : 'text-success'">
            {{ c.status === 'revoked' ? 'Access removed by its owner' : c.error ? 'Can’t be reached right now' : 'Connected' }}
          </span>
          <Button variant="ghost" size="sm" class="text-danger hover:text-danger" @click="removing = c">Remove</Button>
        </li>
      </ul>
    </section>

    <AlertDialog v-model:open="removeOpen">
      <AlertDialogContent class="p-8">
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {{ removing?.server_name }}?</AlertDialogTitle>
          <AlertDialogDescription>Your apps stop showing its libraries. To get access again, you’ll need a new invite.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction class="bg-danger text-destructive-foreground hover:bg-danger/90" @click="remove">Remove</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </SettingsLayout>
</template>
