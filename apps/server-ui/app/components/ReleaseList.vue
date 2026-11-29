<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

/** Releases for a wanted movie, episode or season, judged by its profile, each grabbable. */
const props = defineProps<{ wantedId: number; season?: number | null; episode?: number | null }>()
const emit = defineEmits<{ grabbed: [] }>()
const api = useApi()
const releases = ref<Schemas['FoundRelease'][] | null>(null)
const error = ref('')
const grabbing = ref<string | null>(null)

onMounted(async () => {
  try {
    const query = { season: props.season ?? undefined, episode: props.episode ?? undefined }
    releases.value = await unwrap(api.GET('/api/v1/wanted/{id}/releases', { params: { path: { id: props.wantedId }, query } }))
  } catch (e) {
    error.value = (e as Error).message
  }
})

async function grab(r: Schemas['FoundRelease']) {
  if (!r.download) return
  grabbing.value = r.guid
  try {
    await unwrap(
      api.POST('/api/v1/downloads', {
        body: {
          link: r.download,
          protocol: r.protocol,
          release_title: r.title,
          indexer_id: r.indexer_id,
          size: r.size ?? undefined,
          guid: r.guid,
          wanted_id: props.wantedId,
          season: props.season ?? undefined,
          episodes: props.episode != null ? [props.episode] : undefined,
        },
      }),
    )
    toast.success('Added to Downloads.')
    emit('grabbed')
  } catch (e) {
    toast.error((e as Error).message)
  } finally {
    grabbing.value = null
  }
}
</script>

<template>
  <div class="flex flex-col gap-2" aria-live="polite">
    <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
    <div v-else-if="!releases" class="flex flex-col gap-2" aria-busy="true"><Skeleton v-for="n in 3" :key="n" class="h-12 rounded-md" /></div>
    <p v-else-if="!releases.length" class="text-sm text-muted-foreground">Your indexers have nothing for this.</p>
    <ul v-else class="flex flex-col gap-1 text-sm">
      <li v-for="r in releases.slice(0, 50)" :key="r.guid" class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-3 py-2 odd:bg-background">
        <span class="min-w-0 flex-1 break-all">{{ r.title }}</span>
        <span class="text-muted-foreground tabular-nums">{{ r.size ? formatBytes(r.size) : '' }}</span>
        <span v-if="r.seeders != null" class="text-muted-foreground tabular-nums">{{ plural(r.seeders, 'seeder') }}</span>
        <span class="text-muted-foreground">{{ r.indexer }}</span>
        <Button v-if="r.download && r.protocol === 'torrent'" type="button" :variant="r.decision?.accepted ? 'default' : 'secondary'" size="sm" :disabled="grabbing === r.guid" @click="grab(r)">Grab</Button>
        <span v-else class="text-xs text-muted-foreground">Usenet isn't supported yet</span>
        <span v-if="r.decision" class="w-full text-xs" :class="r.decision.accepted ? 'text-success' : 'text-muted-foreground'">
          {{ r.decision.accepted ? `Fits the profile · ${r.decision.quality}` : r.decision.rejections.join(' · ') }}
        </span>
      </li>
    </ul>
  </div>
</template>
