// The API reference, read from the server's OpenAPI document (packages/api-client/openapi.json,
// committed and checked against the server in CI).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

type Schema = {
  $ref?: string
  type?: string | string[]
  items?: Schema
  enum?: unknown[]
  oneOf?: Schema[]
  anyOf?: Schema[]
  allOf?: Schema[]
  properties?: Record<string, Schema>
  required?: string[]
  description?: string
  format?: string
  additionalProperties?: Schema | boolean
}
type Parameter = { name: string; in: string; required?: boolean; description?: string; schema?: Schema }
type Operation = {
  tags?: string[]
  summary?: string
  description?: string
  operationId: string
  parameters?: Parameter[]
  requestBody?: { content?: Record<string, { schema?: Schema }>; required?: boolean }
  responses?: Record<string, { description?: string; content?: Record<string, { schema?: Schema }> }>
  security?: Record<string, string[]>[]
}
type Document = {
  info: { version: string }
  tags?: { name: string; description?: string }[]
  paths: Record<string, Record<string, Operation>>
  components: { schemas: Record<string, Schema> }
}

export type Field = { name: string; type: string; required: boolean; description: string; where?: string }
export type Entry = {
  id: string
  method: string
  path: string
  summary: string
  description: string
  public: boolean
  parameters: Field[]
  body?: { type: string; fields: Field[] }
  responses: { status: string; description: string; type: string }[]
}
export type Group = { tag: string; description: string; operations: Entry[] }

/** The document, read from the repository (the site is built from apps/site). */
export function readDocument(): Document {
  return JSON.parse(readFileSync(join(process.cwd(), '../../packages/api-client/openapi.json'), 'utf8'))
}

const refName = (ref: string) => ref.split('/').pop()!

/** A schema as a short type: `Item[]`, `string | null`, `"asc" | "desc"`. */
export function typeOf(schema: Schema | undefined): string {
  if (!schema) return ''
  if (schema.$ref) return refName(schema.$ref)
  const union = schema.oneOf ?? schema.anyOf
  if (union) return [...new Set(union.map(typeOf))].join(' | ')
  if (schema.allOf) return schema.allOf.map(typeOf).join(' & ')
  if (schema.enum) return schema.enum.map((v) => JSON.stringify(v)).join(' | ')
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : []
  return types.map((t) => (t === 'array' ? `${typeOf(schema.items) || 'any'}[]` : t)).join(' | ') || 'object'
}

/** The object fields of a body schema, following one `$ref` (and a nullable wrapper). */
function fields(doc: Document, schema: Schema | undefined): Field[] {
  let target = schema
  for (let i = 0; i < 3 && target; i++) {
    if (target.$ref) target = doc.components.schemas[refName(target.$ref)]
    else if (target.oneOf ?? target.anyOf) target = (target.oneOf ?? target.anyOf)!.find((s) => s.type !== 'null')
    else break
  }
  if (!target?.properties) return []
  return Object.entries(target.properties).map(([name, s]) => ({
    name,
    type: typeOf(s),
    required: target!.required?.includes(name) ?? false,
    description: s.description ?? '',
  }))
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']

/** Every operation, grouped by tag in the document's tag order. */
export function groups(doc: Document): Group[] {
  const byTag = new Map<string, Entry[]>((doc.tags ?? []).map((t) => [t.name, []]))
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of METHODS) {
      const op = item[method]
      if (!op) continue
      const content = op.requestBody?.content ? Object.values(op.requestBody.content)[0] : undefined
      const entry: Entry = {
        id: op.operationId,
        method: method.toUpperCase(),
        path,
        summary: op.summary ?? '',
        description: op.description ?? '',
        public: op.security?.some((s) => Object.keys(s).length === 0) ?? false,
        parameters: (op.parameters ?? []).map((p) => ({ name: p.name, type: typeOf(p.schema), required: !!p.required, description: p.description ?? '', where: p.in })),
        body: content ? { type: typeOf(content.schema), fields: fields(doc, content.schema) } : undefined,
        responses: Object.entries(op.responses ?? {}).map(([status, r]) => ({
          status,
          description: r.description ?? '',
          type: r.content ? typeOf(Object.values(r.content)[0]?.schema) : '',
        })),
      }
      const tag = op.tags?.[0] ?? 'other'
      if (!byTag.has(tag)) byTag.set(tag, [])
      byTag.get(tag)!.push(entry)
    }
  }
  const described = new Map((doc.tags ?? []).map((t) => [t.name, t.description ?? '']))
  return [...byTag].filter(([, ops]) => ops.length).map(([tag, operations]) => ({ tag, description: described.get(tag) ?? '', operations }))
}

/** Doc text as HTML: escaped, `code` spans, blank lines as paragraphs. */
export function textHtml(text: string): string {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  return escaped
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, ' ').replace(/`([^`]+)`/g, '<code>$1</code>')}</p>`)
    .join('')
}
