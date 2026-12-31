import { Platter } from './platter'

// The audio thread's own globals, which the page's types don't have.
declare const sampleRate: number
declare const registerProcessor: (name: string, processor: unknown) => void
declare const AudioWorkletProcessor: new () => { port: MessagePort }

/** What the page asks for: see `Platter`. */
export type PlatterCommand = 'slow' | 'start' | 'start-stopped' | 'reset'

registerProcessor(
  'platter',
  class extends AudioWorkletProcessor {
    platter: Platter
    constructor({ processorOptions }: { processorOptions: { seconds: number } }) {
      super()
      this.platter = new Platter(sampleRate, processorOptions.seconds)
      this.port.onmessage = ({ data }: MessageEvent<PlatterCommand>) => {
        if (data === 'slow') this.platter.slow()
        else if (data === 'reset') this.platter.reset()
        else this.platter.start(data === 'start-stopped')
      }
      this.port.postMessage('ready')
    }
    process([input]: Float32Array[][], [output]: Float32Array[][]) {
      if (this.platter.process(input ?? [], output!)) this.port.postMessage('enough')
      return true
    }
  },
)
