import { router } from 'expo-router'
import { Placeholder } from '@/components/Placeholder'
import { Button } from '@/components/ui'
import { useSession } from '@/lib/session'

export default function Settings() {
  const { signOut } = useSession()
  return (
    <Placeholder title="Your account">
      <Button
        label="Sign out"
        onPress={async () => {
          await signOut()
          router.replace('/sign-in')
        }}
      />
    </Placeholder>
  )
}
