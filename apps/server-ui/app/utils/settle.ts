/**
 * Waits for `work` at most `ms`. Pages await this in setup, so a page transition shows them
 * with their content when it comes quickly, and with their loading state otherwise.
 */
export async function settleWithin(work: Promise<unknown>, ms = 400) {
  await Promise.race([work.catch(() => {}), new Promise((resolve) => setTimeout(resolve, ms))])
}
