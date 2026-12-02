/** The device's offline catalog, in IndexedDB: one store of records by key, written through. */
const NAME = 'lithium-offline'
const STORE = 'records'

let opened: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return opened
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const request = work(database.transaction(STORE, mode).objectStore(STORE))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      }),
  )
}

/** Every record whose key starts with `prefix`. */
export async function all<T>(prefix: string): Promise<T[]> {
  return run('readonly', (store) => store.getAll(IDBKeyRange.bound(prefix, `${prefix}￿`))) as Promise<T[]>
}
export const put = (key: string, value: unknown) => run('readwrite', (store) => store.put(value, key)).then(() => undefined)
export const remove = (key: string) => run('readwrite', (store) => store.delete(key)).then(() => undefined)
