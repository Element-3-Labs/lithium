import { useRef, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { Button } from '@/components/ui/button'
import { copyText } from '@/lib/clipboard'

type Harness = 'claude-code' | 'codex' | 'claude' | 'cursor' | 'vscode'

const HARNESSES: { value: Harness; label: string }[] = [
  { value: 'claude-code', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'claude', label: 'Claude Desktop & claude.ai' },
  { value: 'cursor', label: 'Cursor' },
  { value: 'vscode', label: 'VS Code' },
]

/** A text to copy, with its button. */
function Copyable({ label, text }: { label: string; text: string }) {
  const block = useRef<HTMLPreElement>(null)
  const copy = () =>
    void copyText(text).then((ok) => {
      // Without clipboard access (plain http on the network), the text is selected to copy by hand.
      if (!ok && block.current) {
        const range = document.createRange()
        range.selectNodeContents(block.current)
        getSelection()?.removeAllRanges()
        getSelection()?.addRange(range)
      }
      toast(ok ? 'Copied' : 'Press Ctrl+C (or ⌘C) to copy it.')
    })
  return (
    <div className="flex flex-col gap-2">
      <pre ref={block} className="overflow-x-auto rounded-md bg-surface-raised p-3 text-xs whitespace-pre-wrap break-all">
        {text}
      </pre>
      <Button variant="secondary" size="sm" className="self-start" onClick={copy}>
        {label}
      </Button>
    </div>
  )
}

/** How to add this server to an agent app: it then signs in through the browser, no token to paste. */
export default function ConnectAgent({ address }: { address: string }) {
  const [harness, setHarness] = useState<Harness>('claude-code')
  const url = `${address}/mcp`
  const secure = url.startsWith('https://')
  const cursorJson = JSON.stringify({ mcpServers: { lithium: { url } } }, null, 2)
  const vscodeJson = JSON.stringify({ servers: { lithium: { type: 'http', url } } }, null, 2)
  const cursorLink = `cursor://anysphere.cursor-deeplink/mcp/install?name=lithium&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`
  const vscodeLink = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: 'lithium', type: 'http', url }))}`
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Add Lithium with this server’s address. The first time the agent uses it, your browser opens: sign in, choose who it acts as and what it may do, and it’s connected.
      </p>
      <div className="flex flex-col gap-2" data-arrival>
        <span className="text-sm font-medium">Your agent</span>
        <Choice value={harness} onChange={(v) => setHarness(v as Harness)} options={HARNESSES} aria-label="Your agent" />
      </div>
      {harness === 'claude-code' && (
        <>
          <Copyable label="Copy command" text={`claude mcp add --transport http lithium ${url}`} />
          <p className="text-sm text-muted-foreground">Then type /mcp in Claude Code, pick lithium and choose Authenticate.</p>
        </>
      )}
      {harness === 'codex' && (
        <>
          <Copyable label="Copy commands" text={`codex mcp add lithium --url ${url}\ncodex mcp login lithium`} />
          <p className="text-sm text-muted-foreground">The second command opens your browser to connect it.</p>
        </>
      )}
      {harness === 'claude' && (
        <>
          <p className="text-sm">In Claude, open Settings › Connectors › Add custom connector, name it Lithium, and give it this address. Then press Connect.</p>
          <Copyable label="Copy address" text={url} />
          <p className={secure ? 'text-sm text-muted-foreground' : 'text-sm text-warning'} role={secure ? undefined : 'note'}>
            Claude connects from Anthropic’s servers, so this server must be reachable at a public https address.
            {secure ? '' : ' This address isn’t one: use the address of your domain or reverse proxy instead.'}
          </p>
        </>
      )}
      {harness === 'cursor' && (
        <>
          <Button asChild className="self-start">
            <a href={cursorLink}>Add to Cursor</a>
          </Button>
          <p className="text-sm text-muted-foreground">Or put this in ~/.cursor/mcp.json:</p>
          <Copyable label="Copy settings" text={cursorJson} />
        </>
      )}
      {harness === 'vscode' && (
        <>
          <Button asChild className="self-start">
            <a href={vscodeLink}>Add to VS Code</a>
          </Button>
          <p className="text-sm text-muted-foreground">Or put this in .vscode/mcp.json:</p>
          <Copyable label="Copy settings" text={vscodeJson} />
        </>
      )}
    </div>
  )
}
