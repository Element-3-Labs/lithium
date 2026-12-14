/**
 * Waits until the page shown is the one at the address: right after the address changes, the page
 * before it still shows (and, kept underneath, goes inert); a locator resolved then waits on it forever.
 * After a load, the launch splash covers the page (a few seconds at most): a hover or a wheel would land on it.
 */
export const shown = (page) =>
  page.waitForFunction(() => {
    const top = document.querySelector('[data-page-top]')
    return !document.getElementById('splash') && (!top || top.getAttribute('data-path') === location.pathname)
  })
