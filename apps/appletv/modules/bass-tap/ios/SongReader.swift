import Accelerate
import AVFoundation
import UniformTypeIdentifiers

/**
 * Reads a song's file whole, for its drums (web `lib/songDrums.ts`): fetched to a temporary file
 * (AVFoundation reads samples from the device only), decoded to one channel at 8 kHz, then heard by
 * `DrumsNet`. Nil when it can't be: too long, too large, a format the TV can't read.
 */
enum SongReader {
  private static let longest = 10.0 * 60
  private static let largest: Int64 = 250 * 1024 * 1024
  private static let rate = 8000

  static func read(_ url: URL, _ net: DrumsNet) async -> Data? {
    guard let (fetched, response) = try? await URLSession.shared.download(from: url) else { return nil }
    // Its name says its format to AVFoundation.
    let named = response.suggestedFilename.map { ($0 as NSString).pathExtension } ?? ""
    let type = response.mimeType.flatMap { UTType(mimeType: $0)?.preferredFilenameExtension } ?? (named.isEmpty ? "audio" : named)
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("bass-\(UUID().uuidString).\(type)")
    defer {
      try? FileManager.default.removeItem(at: fetched)
      try? FileManager.default.removeItem(at: file)
    }
    guard (response as? HTTPURLResponse).map({ $0.statusCode == 200 }) ?? true, response.expectedContentLength <= largest,
      (try? FileManager.default.moveItem(at: fetched, to: file)) != nil
    else { return nil }
    guard let samples = await samples(AVURLAsset(url: file)) else { return nil }
    return net.hear(samples).withUnsafeBytes { Data($0) }
  }

  private static func samples(_ asset: AVURLAsset) async -> [Float]? {
    guard let duration = try? await asset.load(.duration), duration.seconds <= longest,
      let track = try? await asset.loadTracks(withMediaType: .audio).first, let reader = try? AVAssetReader(asset: asset)
    else { return nil }
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
      AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: rate, AVNumberOfChannelsKey: 1,
      AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
    ])
    reader.add(output)
    guard reader.startReading() else { return nil }
    var samples: [Float] = []
    while let buffer = output.copyNextSampleBuffer() {
      guard let block = CMSampleBufferGetDataBuffer(buffer) else { continue }
      var part = [Int16](repeating: 0, count: CMBlockBufferGetDataLength(block) / 2)
      CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: part.count * 2, destination: &part)
      for sample in part { samples.append(Float(sample) / 32768) }
    }
    return reader.status == .completed ? samples : nil
  }
}

/** core `hearDrums`, natively (keep both alike): a small network over the song's sound, 10 ms at a time. Its numbers come from there. */
struct DrumsNet {
  private let weights: [Float]
  private let edges: [Int]
  /** Each from, to, wide, apart. */
  private let layers: [[Int]]
  private static let hop = 80
  private static let size = 512

  init(weights: Data, edges: [Int], layers: [[Int]]) {
    var numbers = [Float](repeating: 0, count: weights.count / 4)
    _ = numbers.withUnsafeMutableBytes { weights.copyBytes(to: $0) }
    self.weights = numbers
    self.edges = edges
    self.layers = layers
  }

  /** For each frame, how much it sounds like a bass drum, then like a snare (0 to 1), then how loud it is: whole, under 110 Hz, over 170 Hz and over 940 Hz. */
  func hear(_ samples: [Float]) -> [Float] {
    guard weights.count == layers.reduce(0, { $0 + $1[0] * $1[1] * $1[2] + $1[1] }) else { return [] }
    let frames = samples.count / Self.hop + 1
    var bands = edges.count - 1
    var sound = [Float](repeating: 0, count: frames * bands)
    var loud = [Float](repeating: 0, count: frames * 4)
    guard let fft = vDSP.DFT(count: Self.size, direction: .forward, transformType: .complexComplex, ofType: Float.self) else { return [] }
    let hann = (0..<Self.size).map { Float(0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(Self.size))) }
    let zeros = [Float](repeating: 0, count: Self.size)
    var part = zeros
    var (re, im) = (zeros, zeros)
    for f in 0..<frames {
      let start = f * Self.hop - Self.size / 2
      for i in 0..<Self.size { part[i] = start + i >= 0 && start + i < samples.count ? samples[start + i] * hann[i] : 0 }
      fft.transform(inputReal: part, inputImaginary: zeros, outputReal: &re, outputImaginary: &im)
      for b in 0..<bands {
        var sum: Float = 0
        for bin in edges[b]..<edges[b + 1] { sum += re[bin] * re[bin] + im[bin] * im[bin] }
        loud[f * 4] += sum
        if edges[b] < 8 { loud[f * 4 + 1] += sum }
        if edges[b] >= 11 { loud[f * 4 + 2] += sum }
        if edges[b] >= 60 { loud[f * 4 + 3] += sum }
        sound[f * bands + b] = sum / Float(edges[b + 1] - edges[b])
      }
    }
    // Against the song's own loudness.
    let mean = Float(sound.reduce(0.0) { $0 + Double($1) } / Double(sound.count)) + 1e-9
    for i in 0..<sound.count { sound[i] = log10(sound[i] / mean + 1e-4) }
    var at = 0
    for layer in layers {
      let (from, to, wide, apart) = (layer[0], layer[1], layer[2], layer[3])
      let biases = at + from * to * wide
      var next = [Float](repeating: 0, count: frames * to)
      weights.withUnsafeBufferPointer { weights in
        sound.withUnsafeBufferPointer { sound in
          for f in 0..<frames {
            for o in 0..<to {
              var sum = weights[biases + o]
              for k in 0..<wide {
                let place = f + (k - wide / 2) * apart
                if place < 0 || place >= frames { continue }
                for i in 0..<from { sum += weights[at + (o * from + i) * wide + k] * sound[place * from + i] }
              }
              next[f * to + o] = to == 2 ? 1 / (1 + exp(-sum)) : max(0, sum)
            }
          }
        }
      }
      at = biases + to
      sound = next
      bands = to
    }
    var heard: [Float] = []
    heard.reserveCapacity(frames * 6)
    for f in 0..<frames {
      heard.append(sound[2 * f])
      heard.append(sound[2 * f + 1])
      for k in 0..<4 { heard.append(loud[f * 4 + k].squareRoot()) }
    }
    return heard
  }
}
