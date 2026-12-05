import { createStore } from './store'

/** `.torrent` files dropped anywhere in the app, waiting for the Downloads page to add them. */
export const droppedTorrents = createStore<File[]>([])

export const isTorrent = (file: File) => file.name.toLowerCase().endsWith('.torrent')
