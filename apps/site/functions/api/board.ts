import { type Row, rankBoard } from '../lib/board'
import { type Env, json } from '../lib/env'

// shortcut: ranks in JS over every visible row; move the grouping into SQL past a few thousand donations.
export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  const { results } = await env.DB.prepare(
    'SELECT name, message, amount_cents, currency, public, hidden, created_at FROM donations WHERE hidden = 0',
  ).all<Row>()
  return json(rankBoard(results), 200, { 'cache-control': 'public, max-age=300' })
}
