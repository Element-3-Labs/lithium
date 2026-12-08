const FORMATS: Record<string, string> = { mp3: 'MP3', flac: 'FLAC', aac: 'AAC', alac: 'ALAC', opus: 'Opus', vorbis: 'Vorbis', wmav2: 'WMA', ape: 'APE', wavpack: 'WavPack' }

/** "FLAC", "MP3"… from a probed codec; empty when unknown. */
export function audioFormat(codec: string | null | undefined): string {
  return codec ? (FORMATS[codec] ?? (codec.startsWith('pcm_') ? 'WAV' : codec.toUpperCase())) : ''
}

const CHANNELS: Record<number, string> = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' }

/** "1,411 kbps · 44.1 kHz · Stereo" from a file's probed bitrate (bits/s), sample rate (Hz) and channels; unknowns left out. */
export function audioDetails(bitrate: number | null | undefined, sampleRate: number | null | undefined, channels: number | null | undefined): string {
  return [
    bitrate && bitrate > 0 && `${Math.round(bitrate / 1000).toLocaleString('en-US')} kbps`,
    sampleRate && sampleRate > 0 && `${(sampleRate / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} kHz`,
    channels && channels > 0 && (CHANNELS[channels] ?? `${channels} channels`),
  ]
    .filter(Boolean)
    .join(' · ')
}
