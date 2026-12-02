import { useRef } from 'react'
import { StyleSheet } from 'react-native'
import Video, { type VideoRef, SelectedTrackType, TextTrackType } from 'react-native-video'
import type { PlayerProps } from './types'

/** TV: AVPlayer (tvOS) or ExoPlayer (Android TV) with the platform's own transport controls. */
export function Player({ url, hls, seekTo, subtitle, paused, volume, seekRef, onTime, onPaused, onEnd, onError }: PlayerProps) {
  const ref = useRef<VideoRef>(null)
  if (seekRef) seekRef.current = (seconds) => ref.current?.seek(seconds)
  return (
    <Video
      ref={ref}
      source={{ uri: url, type: hls ? 'm3u8' : undefined }}
      style={StyleSheet.absoluteFill}
      resizeMode="contain"
      controls
      paused={paused}
      volume={volume}
      onLoad={() => seekTo > 0 && ref.current?.seek(seekTo)}
      onProgress={({ currentTime }) => onTime(currentTime)}
      onPlaybackStateChanged={({ isPlaying }) => onPaused?.(!isPlaying)}
      onEnd={onEnd}
      onError={(e) => onError(e.error?.errorString ?? 'Playback failed.')}
      textTracks={subtitle ? [{ title: 'Subtitles', language: (subtitle.language ?? 'und') as never, type: TextTrackType.VTT, uri: subtitle.url }] : undefined}
      selectedTextTrack={subtitle ? { type: SelectedTrackType.INDEX, value: 0 } : { type: SelectedTrackType.DISABLED }}
    />
  )
}
