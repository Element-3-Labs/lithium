import type { Schemas } from '@lithium/api-client'
import { Platform } from 'react-native'

type Capabilities = Schemas['Capabilities']

/** What AVPlayer (Apple TV) plays without conversion. */
export const APPLE: Capabilities = {
  containers: ['mp4', 'm4v', 'mov'],
  video_codecs: ['h264', 'hevc'],
  audio_codecs: ['aac', 'ac3', 'eac3', 'alac', 'mp3', 'flac'],
  hls: true,
  hdr: true,
  max_height: 2160,
  max_audio_channels: 8,
}

/** What ExoPlayer (Android TV) plays without conversion. */
export const ANDROID: Capabilities = {
  containers: ['mp4', 'm4v', 'mkv', 'webm', 'mov'],
  video_codecs: ['h264', 'hevc', 'vp9', 'av1'],
  audio_codecs: ['aac', 'ac3', 'eac3', 'opus', 'flac', 'mp3', 'vorbis'],
  hls: true,
  hdr: false,
  max_height: 2160,
  max_audio_channels: 6,
}

export function capabilities(): Capabilities {
  return Platform.OS === 'ios' ? APPLE : ANDROID
}
