/**
 * A `fetch` for the API client that sends `body` with an XMLHttpRequest, which reports upload
 * progress (fetch doesn't). The request's method, address, headers (the sign-in token) and
 * credentials come from the client as usual; a network failure rejects, as fetch's does.
 */
export function uploadFetch(body: Blob, onProgress: (fraction: number) => void) {
  return (request: Request) =>
    new Promise<Response>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open(request.method, request.url)
      request.headers.forEach((value, name) => xhr.setRequestHeader(name, value))
      xhr.withCredentials = request.credentials === 'include'
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
      xhr.onload = () => {
        const headers = new Headers()
        for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
          const at = line.indexOf(':')
          if (at > 0) headers.append(line.slice(0, at).trim(), line.slice(at + 1).trim())
        }
        const empty = xhr.status === 204 || xhr.status === 205 || xhr.status === 304
        resolve(new Response(empty ? null : xhr.responseText, { status: xhr.status, statusText: xhr.statusText, headers }))
      }
      xhr.onerror = () => reject(new TypeError('Network request failed'))
      xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'))
      request.signal.addEventListener('abort', () => xhr.abort())
      xhr.send(body)
    })
}

/** "Uploading backup.zip… 42 %" while the size is known, else just the name. */
export function uploadingText(name: string, fraction: number | null): string {
  return fraction === null ? `Uploading ${name}…` : `Uploading ${name}… ${Math.floor(fraction * 100)} %`
}
