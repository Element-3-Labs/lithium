<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Link2, Plus } from '@lucide/vue'
import { toast } from 'vue-sonner'

useHead({ title: 'Users · Lithium' })
const api = useApi()
const route = useRoute()
const { user: me } = useSession()
const users = ref<Schemas['User'][]>([])
const loaded = ref(false)
const adding = ref(route.query.add === '1')
const inviting = ref(route.query.invite === '1')
const invites = ref<Schemas['Invite'][]>([])
const revoking = ref<Schemas['Invite'] | null>(null)
const revokeOpen = computed({ get: () => !!revoking.value, set: (v) => !v && (revoking.value = null) })
const editing = ref<Schemas['User'] | null>(null)
const removing = ref<Schemas['User'] | null>(null)
const editOpen = computed({ get: () => !!editing.value, set: (v) => !v && (editing.value = null) })
const removeOpen = computed({ get: () => !!removing.value, set: (v) => !v && (removing.value = null) })
const roleLabel = { owner: 'Owner', admin: 'Manages', user: 'Watches' } as const

async function load() {
  const [list, pending] = await Promise.all([unwrap(api.GET('/api/v1/users')), unwrap(api.GET('/api/v1/invites'))])
  users.value = list
  invites.value = pending
  loaded.value = true
}

/** "Sam · Watches · 2 libraries" */
function inviteSummary(invite: Schemas['Invite']) {
  const access = invite.role === 'admin' ? 'Manages' : `Watches · ${plural(invite.library_ids.length, 'library', 'libraries')}`
  return `${access} · ${expiresIn(invite.expires_at).toLowerCase()} · from ${invite.created_by}`
}

async function revoke() {
  const invite = revoking.value
  if (!invite) return
  try {
    await unwrap(api.DELETE('/api/v1/invites/{id}', { params: { path: { id: invite.id } } }))
    toast.success('Invite link revoked. It no longer works.')
    await load()
  } catch (e) {
    toast.error((e as Error).message)
  }
}
onMounted(load)

async function remove() {
  const user = removing.value
  if (!user) return
  try {
    await unwrap(api.DELETE('/api/v1/users/{id}', { params: { path: { id: user.id } } }))
    toast.success(`${user.display_name} removed.`)
    await load()
  } catch (e) {
    toast.error((e as Error).message)
  }
}
</script>

<template>
  <div class="flex flex-col gap-10">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-3xl font-semibold tracking-tight">Users</h1>
        <p class="mt-2 text-muted-foreground">Everyone who can use this server. People who manage see everything; for the others, choose their libraries with Edit.</p>
      </div>
      <div class="flex flex-wrap gap-3">
        <Button size="lg" variant="secondary" @click="adding = true"><Plus /> Add a person</Button>
        <Button size="lg" @click="inviting = true"><Link2 /> Invite someone</Button>
      </div>
    </header>

    <div v-if="!loaded" class="flex flex-col gap-3"><Skeleton v-for="n in 3" :key="n" class="h-20 rounded-xl" /></div>
    <ul v-else class="flex flex-col gap-3">
      <li v-for="user in users" :key="user.id" class="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl bg-surface px-6 py-5">
        <UserAvatar :name="user.display_name" :seed="user.uid" :url="user.avatar_url" />
        <div class="min-w-0 flex-1">
          <p class="font-medium">{{ user.display_name }} <span v-if="user.id === me?.id" class="text-muted-foreground">(you)</span></p>
          <p class="text-sm text-muted-foreground">
            {{ roleLabel[user.role] }} · <template v-if="user.kind === 'remote'">from {{ user.home_name }}</template><template v-else>signs in as {{ user.username }}</template>
            <template v-if="user.email"> · {{ user.email }}</template>
            <template v-if="user.has_pin"> · has a PIN</template>
            <template v-if="user.max_age != null"> · kids profile, up to {{ user.max_age }}</template>
          </p>
        </div>
        <div class="flex gap-2">
          <Button variant="secondary" @click="editing = user">Edit</Button>
          <Button v-if="user.role !== 'owner' && user.id !== me?.id" variant="ghost" class="text-danger hover:text-danger" @click="removing = user">Remove</Button>
        </div>
      </li>
    </ul>

    <section v-if="invites.length" aria-labelledby="pending-invites" class="flex flex-col gap-4">
      <h2 id="pending-invites" class="text-xl font-semibold">Waiting to join</h2>
      <ul class="flex flex-col gap-3">
        <li v-for="invite in invites" :key="invite.id" class="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-dashed px-6 py-5">
          <span class="grid size-11 place-items-center rounded-full bg-surface text-muted-foreground" aria-hidden="true"><Link2 class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <p class="font-medium">{{ invite.note || 'Invite link' }}</p>
            <p class="text-sm text-muted-foreground">{{ inviteSummary(invite) }}</p>
          </div>
          <Button variant="ghost" class="text-danger hover:text-danger" @click="revoking = invite">Revoke</Button>
        </li>
      </ul>
    </section>

    <UserDialog v-model:open="adding" @saved="load" />
    <InviteDialog v-model:open="inviting" @created="load" />
    <UserDialog v-if="editing" v-model:open="editOpen" :user="editing" @saved="load" />
    <AlertDialog v-model:open="removeOpen">
      <AlertDialogContent class="p-8">
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {{ removing?.display_name }}?</AlertDialogTitle>
          <AlertDialogDescription>They’re signed out everywhere and their watch history is deleted. Your media is not touched.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep them</AlertDialogCancel>
          <AlertDialogAction class="bg-danger text-destructive-foreground hover:bg-danger/90" @click="remove">Remove</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog v-model:open="revokeOpen">
      <AlertDialogContent class="p-8">
        <AlertDialogHeader>
          <AlertDialogTitle>Revoke {{ revoking?.note ? `${revoking.note}’s` : 'this' }} invite?</AlertDialogTitle>
          <AlertDialogDescription>The link stops working right away. You can create a new one at any time.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction class="bg-danger text-destructive-foreground hover:bg-danger/90" @click="revoke">Revoke</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
