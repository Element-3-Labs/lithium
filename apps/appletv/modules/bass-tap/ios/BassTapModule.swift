import AVFoundation
import ExpoModulesCore
import MediaToolbox
import react_native_video

/**
 * The playing song's bass for the full player's cover (web `lib/membrane.ts`, `src/lib/membrane.ts`
 * here): react-native-video hands this plugin each of its players; while the page listens (`onBass`),
 * the one that last started playing has its song tapped, read only.
 */
public class BassTapModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BassTap")
    Events("onBass")
    OnCreate {
      BassPlayers.shared.heard = { [weak self] level, place in self?.sendEvent("onBass", ["level": level, "place": place]) }
    }
    /** How much each 10 ms of the song at `url` sounds like a bass drum and like a snare, and how loud it is: see `SongReader`. */
    AsyncFunction("read") { (url: URL, weights: Data, edges: [Int], layers: [[Int]]) async -> Data? in
      await SongReader.read(url, DrumsNet(weights: weights, edges: edges, layers: layers))
    }
    OnStartObserving { DispatchQueue.main.async { BassPlayers.shared.listening = true } }
    OnStopObserving { DispatchQueue.main.async { BassPlayers.shared.listening = false } }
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
  var listening = false { didSet { if listening != oldValue { retap() } } }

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

  /** Taps the current song while listening, and only it. */
  private func retap() {
    asked += 1
    let wanted = listening ? current?.currentItem : nil
    if tapped !== wanted {
      tapped?.audioMix = nil
      tapped = nil
    }
    guard let item = wanted, tapped == nil else { return }
    let call = asked
    Task { @MainActor [weak self] in
      // An HLS stream has no tracks here: nothing to tap.
      guard let track = try? await item.asset.loadTracks(withMediaType: .audio).first, let self, self.asked == call, self.listening, self.current?.currentItem === item else { return }
      item.audioMix = BassTap.mix(for: track) { [weak self, weak item] level in
        if let self, let item, self.listening { self.heard?(level, item.currentTime().seconds) }
      }
      self.tapped = item
    }
  }
}

/**
 * An audio tap that only reads what plays (a one-pole lowpass at 150 Hz, then the RMS ~60 times a
 * second) and never changes it. The same tap is in the iPhone app (`apps/ios/.../SceneDelegate.swift`):
 * keep both alike.
 * shortcut: AVPlayer gives a tap nothing for HLS (converted songs), so those don't move the cover; hearing them would need decoding the stream ourselves.
 */
final class BassTap {
  private let heard: (Float) -> Void
  private var float = false
  private var coefficient: Float = 0
  private var window = 1
  private var low: Float = 0
  private var sum: Float = 0
  private var count = 0

  private init(heard: @escaping (Float) -> Void) { self.heard = heard }

  /** An audio mix that taps `track`, for its item's `audioMix`; nil if the tap can't be made. `heard` runs on the main thread. */
  static func mix(for track: AVAssetTrack, heard: @escaping (Float) -> Void) -> AVAudioMix? {
    let listener = Unmanaged.passRetained(BassTap(heard: heard))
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
  }

  private func listen(_ list: UnsafeMutablePointer<AudioBufferList>, _ frames: Int) {
    // Not float samples (rare): no level, the cover stays still.
    guard float, let buffer = UnsafeMutableAudioBufferListPointer(list).first, let data = buffer.mData?.assumingMemoryBound(to: Float.self) else { return }
    // The first channel is enough for the bass; interleaved or not.
    let step = max(1, Int(buffer.mNumberChannels))
    let samples = min(frames * step, Int(buffer.mDataByteSize) / MemoryLayout<Float>.size)
    for i in stride(from: 0, to: samples, by: step) {
      low += coefficient * (data[i] - low)
      sum += low * low
      count += 1
      if count >= window {
        let level = (sum / Float(count)).squareRoot()
        sum = 0
        count = 0
        let heard = self.heard
        DispatchQueue.main.async { heard(level) }
      }
    }
  }
}
