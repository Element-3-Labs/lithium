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
  private var listening: Bool { bass || spectrum }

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
          guard let self, player.timeControlStatus == .playing, self.current !== player else { return }
          self.current = player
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

  /** Taps the current song while listening, and only it; `anew`: for something else than before. */
  private func retap(anew: Bool = false) {
    asked += 1
    let wanted = listening ? current?.currentItem : nil
    if anew || tapped !== wanted {
      tapped?.audioMix = nil
      tapped = nil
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
      item.audioMix = BassTap.mix(for: track, ear: self.spectrum ? bands : bass)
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

/** What a tap listens for: the bass's level, or the bands of all the sound. */
enum Ear {
  case bass((Float) -> Void)
  case bands(([Float]) -> Void)
}

/**
 * An audio tap that only reads what plays (a one-pole lowpass at 150 Hz, then the RMS ~60 times a
 * second) and never changes it. The same tap is in the iPhone app (`apps/ios/.../SceneDelegate.swift`):
 * keep both alike.
 * shortcut: AVPlayer gives a tap nothing for HLS (converted songs), so those don't move the cover; hearing them would need decoding the stream ourselves.
 */
final class BassTap {
  private let ear: Ear
  private var sound: SoundBands?
  private var float = false
  private var coefficient: Float = 0
  private var window = 1
  private var low: Float = 0
  private var sum: Float = 0
  private var count = 0

  private init(ear: Ear) { self.ear = ear }

  /** An audio mix that taps `track`, for its item's `audioMix`; nil if the tap can't be made. The `ear` is told on the main thread. */
  static func mix(for track: AVAssetTrack, ear: Ear) -> AVAudioMix? {
    let listener = Unmanaged.passRetained(BassTap(ear: ear))
    var callbacks = MTAudioProcessingTapCallbacks(
      version: kMTAudioProcessingTapCallbacksVersion_0,
      clientInfo: listener.toOpaque(),
      init: { _, clientInfo, storage in storage.pointee = clientInfo },
      finalize: { tap in Unmanaged<BassTap>.fromOpaque(MTAudioProcessingTapGetStorage(tap)).release() },
      prepare: { tap, _, format in BassTap.of(tap).prepare(format.pointee) },
      unprepare: nil,
      process: { tap, frames, _, buffers, framesOut, flagsOut in
        // The audio that plays, untouched: it's only read after.
        guard MTAudioProcessingTapGetSourceAudio(tap, frames, buffers, flagsOut, nil, framesOut) == noErr else { return }
        BassTap.of(tap).listen(buffers, Int(framesOut.pointee))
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
