import { createServer } from 'node:http'

/** What a scripted model answers: a tool call, its last word, or JSON of the schema it was given. */
export const callTool = (name, args) => ({ tool_calls: [{ id: `call_${name}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } }] })
export const finish = (reply, { sections = [], actions = [] } = {}) => callTool('answer', { reply, sections, actions })
export const json = (value) => ({ content: JSON.stringify(value) })
/** A failure instead of an answer: an HTTP status and body, or silence (the request is left open). */
export const failure = (status, body) => ({ status, body })
export const silence = { silent: true }

/**
 * A stand-in AI model at an OpenAI-compatible address, for the server to ask. `answer(turn)` gets what
 * the server sent: `system`, the person's last `question`, the `results` of the tools called since it,
 * the names of the `tools` offered, the API `key` and the whole `messages`. What it throws is kept:
 * `check()` throws it in the script, as the server would only say the model failed.
 */
export async function fakeModel(answer) {
  const asked = []
  const problems = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    // Its model list, which the form that adds a model asks for.
    if (req.method === 'GET') return res.setHeader('content-type', 'application/json').end(JSON.stringify({ data: [{ id: 'fake-1' }] }))
    const { messages, tools } = JSON.parse(raw)
    const from = messages.findLastIndex((m) => m.role === 'user')
    const turn = {
      messages,
      system: messages.find((m) => m.role === 'system')?.content ?? '',
      question: messages[from].content,
      results: messages.slice(from).filter((m) => m.role === 'tool').map((m) => m.content),
      tools: (tools ?? []).map((t) => t.function.name),
      key: req.headers.authorization?.replace(/^Bearer /, '') ?? null,
    }
    asked.push(turn)
    let said
    try {
      said = await answer(turn)
    } catch (e) {
      problems.push(e)
      said = failure(500, { error: { message: 'the script’s check failed' } })
    }
    if (said.silent) return
    res.setHeader('content-type', 'application/json')
    res.statusCode = said.status ?? 200
    if (said.status) return res.end(typeof said.body === 'string' ? said.body : JSON.stringify(said.body))
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: null, ...said }, finish_reason: said.tool_calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } }))
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  return {
    url: `http://127.0.0.1:${server.address().port}/v1`,
    asked,
    check() {
      if (problems.length) throw problems[0]
    },
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}

/** Makes the model at `url` the one that answers everyone on the server of the admin's session `api`. */
export async function useModel(api, url, name = 'Fake model') {
  const model = await api.post('/models', { name, kind: 'openai_compatible', endpoint: url, model: 'fake-1', api_key: KEY, for_everyone: true })
  await api.put('/assistant/settings', { enabled: true, default_model: model.id })
}
export const KEY = 'sk-e2e-secret-key'
