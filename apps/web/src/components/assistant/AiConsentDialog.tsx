import { AI_CONSENT } from '@lithium/core'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { consentAsked } from '@/lib/aiConsent'

/** Asks before the first question goes to an AI model (one, in the default layout). */
export default function AiConsentDialog() {
  const asked = consentAsked.use()
  return (
    <AlertDialog open={!!asked} onOpenChange={(open) => !open && asked?.answer(false)}>
      <AlertDialogContent className="p-8">
        <AlertDialogHeader>
          <AlertDialogTitle>{AI_CONSENT.title(asked?.model ?? 'the AI model')}</AlertDialogTitle>
          <AlertDialogDescription>
            {AI_CONSENT.body} {AI_CONSENT.withdraw}{' '}
            <a href="https://lithium.stream/privacy/" target="_blank" rel="noopener" className="text-primary underline underline-offset-2">
              Privacy policy
            </a>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Don’t send</AlertDialogCancel>
          <AlertDialogAction onClick={() => asked?.answer(true)}>Allow</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
