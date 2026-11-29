<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'

/** Where a library keeps downloaded artwork, how much it is compressed, and NFO writing. */
const storage = defineModel<Schemas['ArtworkStorage']>('storage', { required: true })
const quality = defineModel<number | null>('quality', { required: true })
const writeNfo = defineModel<boolean>('writeNfo', { required: true })

const storages = [
  { value: 'cache', label: 'Keep on this server', hint: 'Recommended. Fast, and nothing is added to your folders.' },
  { value: 'media', label: 'Save next to your media files', hint: 'As poster.jpg and fanart.jpg, so Kodi, Jellyfin or Plex see them too.' },
  { value: 'none', label: 'Don’t keep', hint: 'Downloaded each time it’s shown. Uses no space; needs internet; slower.' },
] as const
const presets = [
  { value: 95, label: 'High', hint: 'about 350 KB per poster' },
  { value: 85, label: 'Balanced (recommended)', hint: 'about 200 KB per poster, looks the same' },
  { value: 70, label: 'Small', hint: 'about 120 KB per poster' },
  { value: null, label: 'Originals', hint: '1–3 MB per poster' },
] as const
const custom = ref(!presets.some((p) => p.value === quality.value))
</script>

<template>
  <section aria-labelledby="artwork-heading" class="flex flex-col gap-6 border-t pt-6">
    <div>
      <h3 id="artwork-heading" class="font-semibold">Artwork and info</h3>
      <p class="mt-1 text-sm text-muted-foreground">Artwork and .nfo files already in your folders are always used first, and never changed.</p>
    </div>
    <fieldset class="flex flex-col gap-2">
      <legend class="mb-2 text-sm font-medium">Downloaded artwork</legend>
      <label v-for="option in storages" :key="option.value" class="flex cursor-pointer items-start gap-3 rounded-md border p-4" :class="{ 'border-primary': storage === option.value }">
        <input v-model="storage" type="radio" :value="option.value" class="mt-1 accent-[var(--primary)]" />
        <span><span class="font-medium">{{ option.label }}</span><span class="block text-sm text-muted-foreground">{{ option.hint }}</span></span>
      </label>
    </fieldset>
    <fieldset v-if="storage !== 'none'" class="flex flex-col gap-2">
      <legend class="mb-2 text-sm font-medium">Image quality</legend>
      <div class="flex flex-wrap gap-2">
        <label
          v-for="preset in presets"
          :key="String(preset.value)"
          class="cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring"
          :title="preset.hint"
        >
          <input v-model="quality" type="radio" :value="preset.value" class="sr-only" @change="custom = false" />{{ preset.label }}
        </label>
        <label class="cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring">
          <input v-model="custom" type="checkbox" class="sr-only" @change="custom && (quality = quality ?? 85)" />Custom…
        </label>
      </div>
      <div v-if="custom" class="flex items-center gap-3">
        <Label for="artwork-quality">Quality</Label>
        <Input id="artwork-quality" :model-value="quality ?? 85" type="number" min="40" max="100" required class="h-10 w-24" @update:model-value="(v) => (quality = Number(v))" />
        <span class="text-sm text-muted-foreground">40 to 100</span>
      </div>
      <p class="text-sm text-muted-foreground">{{ presets.find((p) => p.value === quality)?.hint ?? 'Higher is sharper and larger.' }}. Changing it updates stored artwork in the background.</p>
    </fieldset>
    <label class="flex cursor-pointer items-start gap-3">
      <Switch v-model="writeNfo" class="mt-0.5" />
      <span><span class="font-medium">Also save info as .nfo files</span><span class="block text-sm text-muted-foreground">For Kodi, Jellyfin and others. Only where no .nfo exists yet.</span></span>
    </label>
  </section>
</template>
