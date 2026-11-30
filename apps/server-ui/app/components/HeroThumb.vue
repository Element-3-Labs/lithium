<script setup lang="ts">
/** An episode thumbnail that moves into the episode's page when its row is opened. */
const props = defineProps<{ id: number; src: string }>()
const { named, claim } = useHeroTile(() => props.id)
defineExpose({ claim })
</script>

<template>
  <img :src="src" alt="" class="hidden aspect-video w-40 rounded-md object-cover sm:block" loading="lazy" :style="named ? { viewTransitionName: 'poster' } : undefined" />
</template>
