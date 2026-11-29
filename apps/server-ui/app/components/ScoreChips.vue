<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'

/** Scores as labelled chips: "IMDb 8.7", "Rotten Tomatoes 88%". */
const props = defineProps<{ scores: Schemas['Score'][] }>()
const chips = computed(() => props.scores.map((score) => ({ ...formatScore(score), votes: score.votes })))
</script>

<template>
  <ul v-if="chips.length" class="flex flex-wrap gap-2" aria-label="Scores">
    <li
      v-for="chip in chips"
      :key="chip.source"
      class="flex items-baseline gap-1.5 rounded-full bg-surface-raised/80 px-3 py-1 text-sm"
      :title="chip.votes ? `${chip.votes.toLocaleString('en-US')} votes` : undefined"
    >
      <span class="text-muted-foreground">{{ chip.source }}</span>
      <span class="font-semibold tabular-nums">{{ chip.value }}</span>
    </li>
  </ul>
</template>
