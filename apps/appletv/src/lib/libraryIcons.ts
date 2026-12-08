import type { Schemas } from '@lithium/api-client'
import {
  Baby,
  BookOpen,
  Camera,
  Cat,
  Clapperboard,
  Disc3,
  Dog,
  Drama,
  Film,
  Folder,
  Gamepad2,
  Ghost,
  Globe,
  GraduationCap,
  Guitar,
  Headphones,
  Heart,
  Laugh,
  Leaf,
  type LucideIcon,
  Mic,
  Mountain,
  Music,
  Palette,
  Plane,
  Podcast,
  Popcorn,
  Radio,
  Rocket,
  Skull,
  Sparkles,
  Star,
  Swords,
  Trophy,
  Tv,
  TvMinimal,
  Video,
} from 'lucide-react-native'

type Kind = Schemas['Library']['kind']

// The web's lib/libraryIcons.ts with lucide's React Native icons (the same names).

/** Each kind's icon: a library's when it has none chosen. */
export const KIND_ICONS: Record<Kind, LucideIcon> = {
  movies: Film,
  shows: Tv,
  music: Music,
  other: Clapperboard,
  radio: Radio,
}

/** The icons a library may take, by the name the server keeps. */
export const LIBRARY_ICONS: {
  name: string
  label: string
  Icon: LucideIcon
}[] = [
  { name: 'film', label: 'Film', Icon: Film },
  { name: 'tv', label: 'TV', Icon: Tv },
  { name: 'music', label: 'Music', Icon: Music },
  { name: 'clapperboard', label: 'Clapperboard', Icon: Clapperboard },
  { name: 'popcorn', label: 'Popcorn', Icon: Popcorn },
  { name: 'baby', label: 'Baby', Icon: Baby },
  { name: 'ghost', label: 'Ghost', Icon: Ghost },
  { name: 'rocket', label: 'Rocket', Icon: Rocket },
  { name: 'drama', label: 'Theatre masks', Icon: Drama },
  { name: 'laugh', label: 'Laugh', Icon: Laugh },
  { name: 'skull', label: 'Skull', Icon: Skull },
  { name: 'swords', label: 'Swords', Icon: Swords },
  { name: 'sparkles', label: 'Sparkles', Icon: Sparkles },
  { name: 'star', label: 'Star', Icon: Star },
  { name: 'heart', label: 'Heart', Icon: Heart },
  { name: 'graduation-cap', label: 'Graduation cap', Icon: GraduationCap },
  { name: 'book-open', label: 'Book', Icon: BookOpen },
  { name: 'globe', label: 'Globe', Icon: Globe },
  { name: 'mountain', label: 'Mountain', Icon: Mountain },
  { name: 'leaf', label: 'Leaf', Icon: Leaf },
  { name: 'plane', label: 'Plane', Icon: Plane },
  { name: 'dog', label: 'Dog', Icon: Dog },
  { name: 'cat', label: 'Cat', Icon: Cat },
  { name: 'trophy', label: 'Trophy', Icon: Trophy },
  { name: 'gamepad-2', label: 'Game controller', Icon: Gamepad2 },
  { name: 'palette', label: 'Palette', Icon: Palette },
  { name: 'camera', label: 'Camera', Icon: Camera },
  { name: 'video', label: 'Video camera', Icon: Video },
  { name: 'tv-minimal', label: 'Screen', Icon: TvMinimal },
  { name: 'mic', label: 'Microphone', Icon: Mic },
  { name: 'podcast', label: 'Podcast', Icon: Podcast },
  { name: 'headphones', label: 'Headphones', Icon: Headphones },
  { name: 'radio', label: 'Radio', Icon: Radio },
  { name: 'disc-3', label: 'Disc', Icon: Disc3 },
  { name: 'guitar', label: 'Guitar', Icon: Guitar },
  { name: 'folder', label: 'Folder', Icon: Folder },
]

const BY_NAME = new Map(LIBRARY_ICONS.map((icon) => [icon.name, icon.Icon]))

/** A library's icon: the one chosen, else its kind's (also for a name this app doesn't know). */
export function libraryIcon(library: { kind: Kind; icon?: string | null }): LucideIcon {
  return (library.icon && BY_NAME.get(library.icon)) || KIND_ICONS[library.kind]
}
