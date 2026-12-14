import { type PlayMenu, playMenu as rows } from '@lithium/core'
import { Cast, Clapperboard, RotateCcw, Server, Shuffle, SlidersHorizontal, SkipBack } from 'lucide-react-native'
import type { MenuAction } from '@/components/ItemMenu'

const ICONS = { start: RotateCcw, first: SkipBack, random: Shuffle, copy: Server, with: SlidersHorizontal, server: Server, on: Cast, trailer: Clapperboard }

/** The ways to play behind the Play button's ▾ (core `playMenu`; web lib/playMenu.ts), with their icons. */
export const playMenu = (m: PlayMenu): MenuAction[] => rows(m).map(({ kind, ...row }) => ({ ...row, icon: ICONS[kind] }))
