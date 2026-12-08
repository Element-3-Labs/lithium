import { useLocalSearchParams } from 'expo-router'
import { Placeholder } from '@/components/Placeholder'

export default function Screen() {
  const { kind } = useLocalSearchParams<{ kind?: string }>()
  return <Placeholder title={kind === 'issue' ? 'Declare an issue' : 'Request a feature'} />
}
