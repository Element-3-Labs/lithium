import { useRef } from 'react'
import { StyleSheet } from 'react-native'
import Video, { type VideoRef } from 'react-native-video'
import type { PlayerProps } from './types'

/**
 * TV: AVPlayer (tvOS) or ExoPlayer (Android TV), the picture only: the controls and subtitles are
 * the app's own (components/player), as the web draws its own over the video element.
 */
export function Player({ url, hls, seekTo, paused, title, volume, seekRef, onTime, onLoading, onEnd, onError, onPlayingChange }: PlayerProps) {
  const ref = useRef<VideoRef>(null)
  seekRef.current = (seconds) => ref.current?.seek(seconds)
  return (
    <Video
      ref={ref}
      source={{ uri: url, type: hls ? 'm3u8' : undefined, metadata: { title } }}
      style={StyleSheet.absoluteFill}
      resizeMode="contain"
      controls={false}
      paused={paused}
      // Media commands (a universal remote's Play/Pause, which isn't a Siri Remote press; Now Playing)
      // play or pause the player itself, as music's (MusicPlayer): the screen follows.
      showNotificationControls
      onPlaybackStateChanged={({ isPlaying, isSeeking }) => !isSeeking && isPlaying === paused && onPlayingChange(isPlaying)}
      volume={volume}
      progressUpdateInterval={250}
      // About 10 minutes loaded ahead, so a dropped connection plays on from it (the web's hls.js too).
      preferredForwardBufferDuration={600}
      onLoadStart={() => onLoading(true)}
      onLoad={() => seekTo > 0 && ref.current?.seek(seekTo)}
      onReadyForDisplay={() => onLoading(false)}
      onBuffer={({ isBuffering }) => onLoading(isBuffering)}
      onProgress={({ currentTime, playableDuration }) => onTime(currentTime, playableDuration)}
      onEnd={onEnd}
      onError={(e) => onError(e.error?.errorString ?? 'Playback failed.')}
    />
  )
}
