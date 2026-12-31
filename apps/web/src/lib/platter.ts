/**
 * A turntable's platter, for the sound: stopped, it slows the song down to nothing, its pitch with it; started again, the song
 * gathers speed from there. The sound that comes in is kept, and read slower. Its own file, without imports: it runs in the audio thread
 * (`platterWorklet.ts`), as WebKit goes silent when an element itself plays this slowly.
 */
export class Platter {
  private kept: Float32Array[]
  /** Samples written so far, and where it reads. */
  private end = 0
  private at = 0
  private speed = 1
  private mode: 'plays' | 'slows' | 'starts' = 'plays'
  /** It has all it needs to stop: the song can be paused. */
  private told = false
  /** Where the song that comes back begins, once it keeps coming for `sure` samples. */
  private back = 0
  private sure: number
  /** It stopped coming since the record slowed down. */
  private cut = false
  /** Speed gained or lost in a sample. */
  private step: number

  /** `seconds`: how long it takes to stop, or to start. */
  constructor(rate: number, seconds: number, channels = 2) {
    this.step = 1 / (rate * seconds)
    this.sure = rate * 0.06
    this.kept = Array.from({ length: channels }, () => new Float32Array(2 ** Math.ceil(Math.log2(rate * 3 * seconds))))
  }

  /** How far the sound is behind what comes in (samples). */
  get behind() {
    return this.end - this.at
  }

  slow() {
    if (this.mode === 'slows') return
    this.mode = 'slows'
    this.told = false
  }
  /** `stopped`: the song was paused some other way, from which it starts too. */
  start(stopped: boolean) {
    if (stopped && this.mode !== 'slows') this.speed = 0
    this.mode = 'starts'
    this.back = this.end
    // Still: what the song sent on its way to its pause goes (some 15 ms), as where it's joined to the rest would be heard.
    if (!this.speed) this.at = this.end
  }
  /** The song as it comes, at once. */
  reset() {
    this.at = this.end
    this.speed = 1
    this.mode = 'plays'
  }

  /** Reads `input` (silence without any) into `output`. True once: the song can be paused, what's left to hear is here. */
  process(input: Float32Array[], output: Float32Array[]): boolean {
    let enough = false
    const size = this.kept[0]!.length
    // Paused, an element sends silence, which isn't the song's. Played again, it may send a scrap of the song (Chrome does), then a gap:
    // slowed down, that would be heard. The record starts with what comes after.
    const silent = !input.some((channel) => channel.some((value) => value))
    if (silent && this.mode !== 'plays') this.cut = true
    if (silent && this.mode === 'starts') this.end = this.back
    const written = silent ? this.mode === 'plays' && this.speed === 1 : this.mode !== 'slows' || this.speed > 0
    for (let i = 0; i < output[0]!.length; i++) {
      if (written) {
        this.kept.forEach((channel, c) => (channel[this.end % size] = (input[c] ?? input[0])?.[i] ?? 0))
        this.end++
        if (this.mode === 'starts' && this.end - this.back >= this.sure) {
          this.mode = 'plays'
          if (this.cut) this.join(size)
          this.cut = false
        }
      }
      if (this.mode !== 'plays') this.speed = Math.max(0, this.speed - this.step)
      else if (this.speed < 1 && !silent) this.speed = Math.min(1, this.speed + this.step)
      if (this.mode === 'slows' && !this.told && this.behind >= this.speed ** 2 / (2 * this.step)) this.told = enough = true
      // Behind since it started: 1% faster until it's back with the song, which nobody hears.
      this.at = Math.min(this.end, this.at + (this.mode === 'plays' && this.speed === 1 && this.behind > 1 ? 1.01 : this.speed))
      // A needle also gives less sound as the record slows.
      const gain = Math.min(1, this.speed * 2.5)
      this.kept.forEach((channel, c) => {
        if (output[c]) output[c][i] = gain && gain * this.read(channel, size)
      })
    }
    return enough
  }

  /** Fades the song out and in again where it was cut, 10 ms each: the two sides don't quite meet, which would click. */
  private join(size: number) {
    const long = Math.min(this.back, Math.round(this.sure / 6))
    for (const channel of this.kept)
      for (let i = 0; i < long; i++) {
        channel[(this.back + i) % size]! *= i / long
        channel[(this.back - 1 - i) % size]! *= i / long
      }
  }

  /** The sound just before `at`, on a curve through the four samples around it. */
  private read(channel: Float32Array, size: number): number {
    const whole = Math.floor(this.at)
    const sample = (n: number) => (n < 1 ? 0 : channel[(Math.min(n, this.end) - 1) % size]!)
    const t = this.at - whole
    const b = sample(whole)
    if (!t) return b
    const [a, c, d] = [sample(whole - 1), sample(whole + 1), sample(whole + 2)]
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  }
}
