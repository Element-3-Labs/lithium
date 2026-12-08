// The homepage's thanks to one sponsor: who is picked, and the line under their name.
export type Supporter = { name: string; avatar: string; url: string }
export type Board = { supporters: Supporter[]; private: number }

/** A public supporter at random, or none when the board lists nobody. */
export function pickSponsor(board: Board, random = Math.random): Supporter | null {
  const list = board.supporters ?? []
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))] ?? null
}

/** "One of 5 supporters who keep Lithium free." — public and private counted together. */
export function thanksLine(board: Board): string {
  const total = (board.supporters?.length ?? 0) + (board.private ?? 0)
  return total > 1 ? `One of ${total} supporters who keep Lithium free for everyone.` : 'Lithium’s first supporter, keeping it free for everyone.'
}
