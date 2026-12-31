import Accelerate
import AVFoundation
import ExpoModulesCore
import MediaToolbox
import react_native_video

/**
 * The playing song's bass for the full player's cover (web `lib/membrane.ts`, `src/lib/membrane.ts`
 * here): react-native-video hands this plugin each of its players; while the page listens (`onBass`, or `onSpectrum` for all its sound),
 * the one that last started playing has its song tapped, read only.
 */
public class BassTapModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BassTap")
    Events("onBass", "onSpectrum")
    OnCreate {
      BassPlayers.shared.heard = { [weak self] level, place in self?.sendEvent("onBass", ["level": level, "place": place]) }
      BassPlayers.shared.heardBands = { [weak self] levels in self?.sendEvent("onSpectrum", ["levels": levels]) }
    }
    /** How much each 10 ms of the song at `url` sounds like a bass drum and like a snare, and how loud it is: see `SongReader`. */
    AsyncFunction("read") { (url: URL, weights: Data, edges: [Int], layers: [[Int]]) async -> Data? in
      await SongReader.read(url, DrumsNet(weights: weights, edges: edges, layers: layers))
    }
    /** The song is on the record of "Vinyl": it can slow down. */
    Function("record") { (on: Bool) in DispatchQueue.main.async { BassPlayers.shared.record = on } }
    /** Pauses the song as a record stops; answers once it's paused, at once when it can't slow down (then nothing is paused). */
    AsyncFunction("slowDown") { (promise: Promise) in BassPlayers.shared.slowDown { promise.resolve(nil) } }.runOnQueue(.main)
    /** Plays on a song that was slowing down. */
    AsyncFunction("speedUp") { BassPlayers.shared.speedUp() }.runOnQueue(.main)
    OnStartObserving("onBass") { DispatchQueue.main.async { BassPlayers.shared.bass = true } }
    OnStopObserving("onBass") { DispatchQueue.main.async { BassPlayers.shared.bass = false } }
    OnStartObserving("onSpectrum") { DispatchQueue.main.async { BassPlayers.shared.spectrum = true } }
    OnStopObserving("onSpectrum") { DispatchQueue.main.async { BassPlayers.shared.spectrum = false } }
  }
}

/** Registers the plugin at launch, before the first player is made. */
public class BassTapAppDelegate: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    ReactNativeVideoManager.shared.registerPlugin(plugin: BassPlayers.shared)
    return true
  }
}

/** react-native-video's players, and the song tapped while the page listens. Main thread only. */
final class BassPlayers: RNVAVPlayerPlugin {
  static let shared = BassPlayers()
  /** The level, and where the song is (s). */
  var heard: ((Float, Double) -> Void)?
  var heardBands: (([Float]) -> Void)?
  /** What the page listens for, one at a time (the spectrum before the bass). */
  var bass = false { didSet { if bass != oldValue { retap(anew: true) } } }
  var spectrum = false { didSet { if spectrum != oldValue { retap(anew: true) } } }
  var record = false {
    didSet {
      guard record != oldValue else { return }
      stop(back: Platter.seconds / 2)
      retap(anew: true)
    }
  }
  private var listening: Bool { bass || spectrum || record }
  private var platter: Platter?
  /** The current song is paused. */
  private var rested = false
  /** Slowing down: whom to tell once the song is paused. */
  private var slowing: (() -> Void)?
  /** Which slowdown is current: the wait for an older one is over. */
  private var waits = 0

  private var watches: [ObjectIdentifier: [NSKeyValueObservation]] = [:]
  /** The player that last started playing: the song's (a crossfade's newer song, a video's sound). */
  private weak var current: AVPlayer?
  private weak var tapped: AVPlayerItem?
  /** Which tap is current: one still being made for an older song is dropped. */
  private var asked = 0

  override func onInstanceCreated(id _: String, player: AVPlayer) {
    let watch = [
      player.observe(\.timeControlStatus) { [weak self] player, _ in
        DispatchQueue.main.async {
          guard let self else { return }
          if self.current === player {
            // However it was paused, the song gathers speed when it plays again. Not told before: a paused player still sends some of the song.
            let paused = player.timeControlStatus == .paused
            if self.rested, !paused { self.platter?.tell(.startStopped) }
            self.rested = paused
          }
          guard player.timeControlStatus == .playing, self.current !== player else { return }
          self.stop()
          self.current = player
          self.rested = false
          self.retap()
        }
      },
      player.observe(\.currentItem) { [weak self] player, _ in
        DispatchQueue.main.async { if let self, self.current === player { self.retap() } }
      },
    ]
    DispatchQueue.main.async { self.watches[ObjectIdentifier(player)] = watch }
  }

  override func onInstanceRemoved(id _: String, player: AVPlayer) {
    DispatchQueue.main.async {
      self.watches[ObjectIdentifier(player)] = nil
      if self.current === player { self.current = nil }
      self.retap()
    }
  }

  func slowDown(_ done: @escaping () -> Void) {
    stop()
    guard let platter, tapped != nil, let player = current, player.timeControlStatus == .playing else { return done() }
    slowing = done
    platter.still = { [weak self, weak player] heard, song in
      guard let player else { return }
      // What was worked on is heard a little later.
      let left = song - player.currentTime().seconds
      DispatchQueue.main.asyncAfter(deadline: .now() + (left.isFinite ? min(max(left, 0), 0.5) : 0)) { self?.stop(at: heard) }
    }
    platter.tell(.slow)
    // No sound comes to slow down (the song waits for data, or ended): paused all the same.
    waits += 1
    let call = waits
    DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Platter.seconds) { [weak self] in if self?.waits == call { self?.stop() } }
  }

  func speedUp() {
    guard let done = slowing else { return }
    slowing = nil
    platter?.tell(.start)
    done()
  }

  /** Ends a slowdown: the song is paused, `at` the last of it that was heard, or `back` from where it is (s). */
  private func stop(at heard: Double = .nan, back: Double = 0) {
    guard let done = slowing else { return }
    slowing = nil
    if let player = current {
      player.pause()
      let now = player.currentTime().seconds
      let place = heard.isFinite ? heard : now - back
      // Unless someone moved it elsewhere meanwhile.
      if abs(now - place) < 1.5 * Platter.seconds { player.seek(to: CMTime(seconds: max(0, place), preferredTimescale: 44_100), toleranceBefore: .zero, toleranceAfter: .zero) }
    }
    done()
  }

  /** Taps the current song while listening, and only it; `anew`: for something else than before. */
  private func retap(anew: Bool = false) {
    asked += 1
    let wanted = listening ? current?.currentItem : nil
    if anew || tapped !== wanted {
      tapped?.audioMix = nil
      tapped = nil
      platter = nil
    }
    guard let item = wanted, tapped == nil else { return }
    let call = asked
    Task { @MainActor [weak self] in
      // An HLS stream has no tracks here: nothing to tap.
      guard let track = try? await item.asset.loadTracks(withMediaType: .audio).first, let self, self.asked == call, self.listening, self.current?.currentItem === item else { return }
      let bass = Ear.bass { [weak self, weak item] level in
        if let self, let item, self.bass { self.heard?(level, item.currentTime().seconds) }
      }
      let bands = Ear.bands { [weak self] levels in
        if let self, self.spectrum { self.heardBands?(levels) }
      }
      let platter = self.record ? Platter() : nil
      item.audioMix = BassTap.mix(for: track, ear: self.spectrum ? bands : self.bass ? bass : nil, platter: platter)
      self.platter = platter
      self.tapped = item
    }
  }
}

/**
 * The bands of what plays, for the full player's spectrum, about 30 times a second: the same as core `spectrumBands`
 * (32, evenly spaced to the ear from 40 Hz to 12 kHz, the loudest of each). Its room is made once: nothing is
 * allocated on the audio thread but the list it sends. The same code is in the other app: keep both alike.
 */
final class SoundBands {
  private static let size = 4096
  private static let count = 32
  private let log = vDSP_Length(12)
  private let setup: FFTSetup
  private var window = [Float](repeating: 0, count: size)
  /** The last samples heard, round and round. */
  private var ring = [Float](repeating: 0, count: size)
  private var at = 0
  private var fresh = 0
  private let every: Int
  private var ranges: [Range<Int>] = []
  private var ordered = [Float](repeating: 0, count: size)
  private var real = [Float](repeating: 0, count: size / 2)
  private var imaginary = [Float](repeating: 0, count: size / 2)
  private var power = [Float](repeating: 0, count: size / 2)

  init?(rate: Float) {
    guard let setup = vDSP_create_fftsetup(log, FFTRadix(kFFTRadix2)) else { return nil }
    self.setup = setup
    every = max(1, Int(rate / 30))
    vDSP_hann_window(&window, vDSP_Length(Self.size), Int32(vDSP_HANN_DENORM))
    let bin = rate / Float(Self.size)
    let last = Self.size / 2
    let edge = { (band: Int) in min(last, Int((40 * pow(300, Float(band) / Float(Self.count)) / bin).rounded())) }
    // A low band may be narrower than a bin: the nearest one. One above what the sound holds has none.
    ranges = (0..<Self.count).map { edge($0)..<min(last, max(edge($0) + 1, edge($0 + 1))) }
  }

  deinit { vDSP_destroy_fftsetup(setup) }

  /** One more sample; the bands when they're due. */
  func hear(_ sample: Float) -> [Float]? {
    ring[at] = sample
    at = (at + 1) & (Self.size - 1)
    fresh += 1
    guard fresh >= every else { return nil }
    fresh = 0
    return bands()
  }

  private func bands() -> [Float] {
    for i in 0..<Self.size { ordered[i] = ring[(at + i) & (Self.size - 1)] * window[i] }
    let half = vDSP_Length(Self.size / 2)
    real.withUnsafeMutableBufferPointer { real in
      imaginary.withUnsafeMutableBufferPointer { imaginary in
        var split = DSPSplitComplex(realp: real.baseAddress!, imagp: imaginary.baseAddress!)
        ordered.withUnsafeBytes { vDSP_ctoz($0.bindMemory(to: DSPComplex.self).baseAddress!, 2, &split, 1, half) }
        vDSP_fft_zrip(setup, &split, 1, log, FFTDirection(FFT_FORWARD))
        vDSP_zvmags(&split, 1, &power, 1, half)
      }
    }
    return ranges.map { range in
      var most: Float = 0
      for bin in range { most = max(most, power[bin]) }
      return most.squareRoot() / Float(Self.size / 2)
    }
  }
}

/**
 * A turntable's platter, for the sound of "Vinyl" (web `lib/platter.ts`): the song slows down to nothing, its pitch with it, and
 * gathers speed from there. What comes in is kept, and read slower. Told on the main thread, it works on the audio thread. The same
 * code is in the other app: keep both alike.
 */
final class Platter {
  enum Command { case slow, start, startStopped, reset }
  /** How long it takes to stop, or to start (s): core `VINYL_SPIN_UP`. */
  static let seconds = 1.0
  /** It stopped: the last of the song that is heard, and where the song itself is by then (s). On the main thread, a little before it's heard. */
  var still: ((_ heard: Double, _ song: Double) -> Void)?

  private let lock = NSLock()
  private var told: Command?
  private var rate = 44_100.0
  private var kept: [[Float]] = []
  private var size = 0
  /** Samples written so far, and where it reads. */
  private var end = 0
  private var at = 0.0
  private var speed = 1.0
  private var slowing = false
  /** Started again, the song hasn't come back yet. */
  private var waiting = false

  func tell(_ command: Command) {
    lock.lock()
    told = command
    lock.unlock()
  }

  func prepare(rate: Double, channels: Int) {
    self.rate = rate
    size = 1
    while Double(size) < rate * 3 * Self.seconds { size *= 2 }
    kept = Array(repeating: [Float](repeating: 0, count: size), count: channels)
    end = 0
    at = 0
  }

  private func obey() {
    guard lock.try() else { return }
    let command = told
    told = nil
    lock.unlock()
    switch command {
    case .slow: slowing = true
    case .start: slowing = false
    case .startStopped, .reset:
      slowing = false
      waiting = command == .startStopped
      speed = waiting ? 0 : 1
      at = Double(end)
    case nil: break
    }
  }

  /** Turns the song in `buffers`, which goes on to `place` (s), into what the record gives. */
  func turn(_ buffers: UnsafeMutableAudioBufferListPointer, _ frames: Int, _ place: Double) {
    obey()
    guard size > 0 else { return }
    var channels: [(data: UnsafeMutablePointer<Float>, step: Int)] = []
    for buffer in buffers {
      guard let data = buffer.mData?.assumingMemoryBound(to: Float.self) else { continue }
      let step = Int(buffer.mNumberChannels)
      for channel in 0..<step where channels.count < kept.count { channels.append((data + channel, step)) }
    }
    // Played again, the player first sends silence, which isn't the song's.
    if waiting { waiting = !channels.contains { channel in (0..<frames).contains { channel.data[$0 * channel.step] != 0 } } }
    let change = 1 / (rate * Self.seconds)
    // Paused and played over and over, it only gets so far behind: the rest isn't kept.
    at = max(at, Double(end + frames + 4 - size))
    for i in 0..<frames {
      // Still, it keeps nothing more: the song goes back to here.
      if !waiting, !slowing || speed > 0 {
        for (c, channel) in channels.enumerated() { kept[c][end & (size - 1)] = channel.data[i * channel.step] }
        end += 1
      }
      if slowing, speed > 0 {
        speed = max(0, speed - change)
        if speed == 0 {
          let song = place - Double(frames - 1 - i) / rate
          let heard = song - (Double(end) - at) / rate
          DispatchQueue.main.async { [weak self] in self?.still?(heard, song) }
        }
      } else if !slowing, !waiting, speed < 1 { speed = min(1, speed + change) }
      // Behind since it started: 1% faster until it's back with the song, which nobody hears.
      at = min(Double(end), at + (!slowing && speed == 1 && Double(end) - at > 1 ? 1.01 : speed))
      // A needle also gives less sound as the record slows.
      let gain = Float(min(1, speed * 2.5))
      for (c, channel) in channels.enumerated() { channel.data[i * channel.step] = gain == 0 ? 0 : gain * read(c) }
    }
  }

  /** The sound just before `at`, on a curve through the four samples around it. */
  private func read(_ channel: Int) -> Float {
    let whole = Int(at)
    func sample(_ n: Int) -> Float { n < 1 ? 0 : kept[channel][(min(n, end) - 1) & (size - 1)] }
    let t = Float(at - Double(whole))
    let b = sample(whole)
    if t == 0 { return b }
    let (a, c, d) = (sample(whole - 1), sample(whole + 1), sample(whole + 2))
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  }
}

/** What a tap listens for: the bass's level, or the bands of all the sound. */
enum Ear {
  case bass((Float) -> Void)
  case bands(([Float]) -> Void)
}

/**
 * An audio tap that reads what plays (a one-pole lowpass at 150 Hz, then the RMS ~60 times a
 * second), and slows it down with a `Platter`. The same tap is in the iPhone app (`apps/ios/.../SceneDelegate.swift`):
 * keep both alike.
 * shortcut: AVPlayer gives a tap nothing for HLS (converted songs), so those don't move the cover; hearing them would need decoding the stream ourselves.
 */
final class BassTap {
  private let ear: Ear?
  private let platter: Platter?
  private var sound: SoundBands?
  private var float = false
  private var coefficient: Float = 0
  private var window = 1
  private var low: Float = 0
  private var sum: Float = 0
  private var count = 0

  private init(ear: Ear?, platter: Platter?) {
    self.ear = ear
    self.platter = platter
  }

  /** An audio mix that taps `track`, for its item's `audioMix`; nil if the tap can't be made. The `ear` is told on the main thread. */
  static func mix(for track: AVAssetTrack, ear: Ear?, platter: Platter?) -> AVAudioMix? {
    let listener = Unmanaged.passRetained(BassTap(ear: ear, platter: platter))
    var callbacks = MTAudioProcessingTapCallbacks(
      version: kMTAudioProcessingTapCallbacksVersion_0,
      clientInfo: listener.toOpaque(),
      init: { _, clientInfo, storage in storage.pointee = clientInfo },
      finalize: { tap in Unmanaged<BassTap>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).release() },
      prepare: { tap, _, format in BassTap.of(tap).prepare(format.pointee) },
      unprepare: nil,
      process: { tap, frames, _, buffers, framesOut, flagsOut in
        // The audio that plays; only the record of "Vinyl" changes it. What's heard is read after.
        var place = CMTimeRange.invalid
        guard MTAudioProcessingTapGetSourceAudio(tap, frames, buffers, flagsOut, &place, framesOut) == noErr else { return }
        let own = BassTap.of(tap)
        if own.float { own.platter?.turn(UnsafeMutableAudioBufferListPointer(buffers), Int(framesOut.pointee), place.end.seconds) }
        own.listen(buffers, Int(framesOut.pointee))
      }
    )
    var tap: MTAudioProcessingTap?
    guard MTAudioProcessingTapCreate(kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tap) == noErr, let tap else {
      listener.release()
      return nil
    }
    let parameters = AVMutableAudioMixInputParameters(track: track)
    parameters.audioTapProcessor = tap
    let mix = AVMutableAudioMix()
    mix.inputParameters = [parameters]
    return mix
  }

  private static func of(_ tap: MTAudioProcessingTap) -> BassTap { Unmanaged<BassTap>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).takeUnretainedValue() }

  private func prepare(_ format: AudioStreamBasicDescription) {
    float = format.mFormatFlags & kAudioFormatFlagIsFloat != 0 && format.mBitsPerChannel == 32
    let rate = Float(max(format.mSampleRate, 8000))
    coefficient = 1 - exp(-2 * .pi * 150 / rate)
    window = max(1, Int(rate / 60))
    platter?.prepare(rate: format.mSampleRate, channels: Int(format.mChannelsPerFrame))
    if case .bands = ear { sound = SoundBands(rate: rate) }
  }

  private func listen(_ list: UnsafeMutablePointer<AudioBufferList>, _ frames: Int) {
    // Not float samples (rare): no level, the cover stays still.
    guard float, let buffer = UnsafeMutableAudioBufferListPointer(list).first, let data = buffer.mData?.assumingMemoryBound(to: Float.self) else { return }
    // The first channel is enough for the bass; interleaved or not.
    let step = max(1, Int(buffer.mNumberChannels))
    let samples = min(frames * step, Int(buffer.mDataByteSize) / MemoryLayout<Float>.size)
    if case .bands(let heard) = ear {
      for i in stride(from: 0, to: samples, by: step) {
        if let bands = sound?.hear(data[i]) { DispatchQueue.main.async { heard(bands) } }
      }
      return
    }
    guard case .bass(let heard) = ear else { return }
    for i in stride(from: 0, to: samples, by: step) {
      low += coefficient * (data[i] - low)
      sum += low * low
      count += 1
      if count >= window {
        let level = (sum / Float(count)).squareRoot()
        sum = 0
        count = 0
        DispatchQueue.main.async { heard(level) }
      }
    }
  }
}
