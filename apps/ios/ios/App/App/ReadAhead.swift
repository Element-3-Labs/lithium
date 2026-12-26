import Foundation
import Network

// The same file is in apps/appletv/modules/read-ahead/ios/ReadAhead.swift (the Apple TV app): change both.

/**
 * A read-ahead cache for converted (HLS) streams. AVPlayer loads only a minute or so ahead whatever
 * it's asked, so a pause on the way from the server shows a spinner; it reads the stream from here
 * instead, on 127.0.0.1, while this keeps the next 10 minutes (1 GB at most) loaded from the server
 * in the app's cache folder.
 *
 * `http://127.0.0.1:<port>/<origin in hex>/<path on the server>?<query>` is the server's URL: the
 * playlists' relative segment URLs resolve here with no rewriting. Playlists pass through (a growing
 * one changes); `init.mp4` and the segments come from the cache, or from the server once (stored).
 * When AVPlayer asks for a segment, the ones after it are loaded in order, two at a time.
 */
final class ReadAhead {
  static let shared = ReadAhead()

  /** Seconds loaded past what AVPlayer last asked for. */
  static let aheadSeconds = 600.0
  /** Bytes on disk at most, per session. */
  static let maxBytes = 1_000_000_000
  /** Segments kept behind what AVPlayer last asked for (a short step back). */
  static let behindSeconds = 60.0
  /** Downloads at once, per session. */
  static let parallel = 2

  private let queue = DispatchQueue(label: "computer.lithium.read-ahead")
  private var listener: NWListener?
  private var port: UInt16 = 0
  private var streams: [String: Stream] = [:]
  private let root: URL
  private let http: URLSession

  private init() {
    root = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("read-ahead", isDirectory: true)
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 30
    config.httpMaximumConnectionsPerHost = 6
    http = URLSession(configuration: config)
    // What a crash or a kill left behind.
    try? FileManager.default.removeItem(at: root)
  }

  /** The port it listens on, starting it the first time; 0 if it can't listen. */
  func start() -> UInt16 {
    let ready = DispatchSemaphore(value: 0)
    var result: UInt16 = 0
    queue.async {
      if self.port != 0 {
        result = self.port
        ready.signal()
        return
      }
      do {
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: .any)
        params.allowLocalEndpointReuse = true
        let listener = try NWListener(using: params)
        listener.newConnectionHandler = { [weak self] connection in self?.accept(connection) }
        listener.stateUpdateHandler = { state in
          switch state {
          case .ready:
            self.port = listener.port?.rawValue ?? 0
            result = self.port
            ready.signal()
          case .failed, .cancelled:
            self.port = 0
            self.listener = nil
            ready.signal()
          default: break
          }
        }
        self.listener = listener
        listener.start(queue: self.queue)
      } catch {
        ready.signal()
      }
    }
    _ = ready.wait(timeout: .now() + 3)
    return result
  }

  /** Seconds held, in order, past `position` (seconds in the stream). */
  func held(session: String, position: Double) -> Double {
    queue.sync { streams[session]?.held(from: position) ?? 0 }
  }

  /** The player closed: that session's downloads stop and its files go. */
  func stop(session: String) {
    queue.async {
      guard let stream = self.streams.removeValue(forKey: session) else { return }
      stream.close()
    }
  }

  // MARK: - Requests

  private func accept(_ connection: NWConnection) {
    connection.start(queue: queue)
    readRequest(connection, Data())
  }

  private func readRequest(_ connection: NWConnection, _ buffer: Data) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 16_384) { [weak self] data, _, done, error in
      guard let self else { return }
      var buffer = buffer
      if let data { buffer.append(data) }
      if let end = buffer.range(of: Data("\r\n\r\n".utf8)) {
        self.handle(connection, String(decoding: buffer[..<end.lowerBound], as: UTF8.self))
      } else if error != nil || done || buffer.count > 32_768 {
        connection.cancel()
      } else {
        self.readRequest(connection, buffer)
      }
    }
  }

  private func handle(_ connection: NWConnection, _ head: String) {
    let lines = head.components(separatedBy: "\r\n")
    let parts = lines.first?.split(separator: " ") ?? []
    // A web page's preflight (the iPhone app's video element is cross-origin): any range may be asked.
    if parts.first == "OPTIONS" {
      return respond(connection, status: 204, body: Data(), type: "text/plain", head: true, extra: "Access-Control-Allow-Methods: GET, HEAD\r\nAccess-Control-Allow-Headers: Range\r\nAccess-Control-Max-Age: 86400\r\n")
    }
    guard parts.count >= 2, parts[0] == "GET" || parts[0] == "HEAD", let target = ReadAhead.upstream(String(parts[1])) else {
      return respond(connection, status: 400, body: Data(), type: "text/plain", head: false)
    }
    let headOnly = parts[0] == "HEAD"
    let range = lines.dropFirst().first { $0.lowercased().hasPrefix("range:") }.flatMap { ReadAhead.range(String($0.dropFirst(6))) }
    guard let (session, name) = ReadAhead.sessionFile(target.url) else {
      return passThrough(connection, target.url, headOnly: headOnly)
    }
    let stream = streams[session] ?? {
      let made = Stream(dir: root.appendingPathComponent(session, isDirectory: true), base: target.url.deletingLastPathComponent(), query: target.url.query, http: http, queue: queue)
      streams[session] = made
      return made
    }()
    if name.hasSuffix(".m3u8") {
      fetch(target.url) { result in
        switch result {
        case .success(let (data, type)):
          stream.learn(playlist: String(decoding: data, as: UTF8.self))
          self.respond(connection, status: 200, body: data, type: type ?? "application/vnd.apple.mpegurl", head: headOnly)
        case .failure(let failure):
          self.respond(connection, status: failure.status, body: Data(), type: "text/plain", head: headOnly)
        }
      }
      return
    }
    stream.file(name) { file in
      guard let file, let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
        return self.respond(connection, status: 502, body: Data(), type: "text/plain", head: headOnly)
      }
      let type = name.hasSuffix(".mp4") || name.hasSuffix(".m4s") ? "video/mp4" : "application/octet-stream"
      if let range, let slice = ReadAhead.slice(data.count, range) {
        self.respond(connection, status: 206, body: data.subdata(in: slice), type: type, head: headOnly, extra: "Content-Range: bytes \(slice.lowerBound)-\(slice.upperBound - 1)/\(data.count)\r\n")
      } else {
        self.respond(connection, status: 200, body: data, type: type, head: headOnly)
      }
    }
  }

  /** Anything else (subtitles, a poster): fetched from the server as it is. */
  private func passThrough(_ connection: NWConnection, _ url: URL, headOnly: Bool) {
    fetch(url) { result in
      switch result {
      case .success(let (data, type)): self.respond(connection, status: 200, body: data, type: type ?? "application/octet-stream", head: headOnly)
      case .failure(let failure): self.respond(connection, status: failure.status, body: Data(), type: "text/plain", head: headOnly)
      }
    }
  }

  private func fetch(_ url: URL, done: @escaping (Result<(Data, String?), Failure>) -> Void) {
    http.dataTask(with: url) { data, response, _ in
      let status = (response as? HTTPURLResponse)?.statusCode ?? 502
      let type = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Type")
      self.queue.async {
        if let data, status == 200 { done(.success((data, type))) } else { done(.failure(Failure(status: status == 200 ? 502 : status))) }
      }
    }.resume()
  }

  private func respond(_ connection: NWConnection, status: Int, body: Data, type: String, head: Bool, extra: String = "") {
    let reason = [200: "OK", 204: "No Content", 206: "Partial Content", 400: "Bad Request", 404: "Not Found", 416: "Range Not Satisfiable"][status] ?? "Error"
    let header = "HTTP/1.1 \(status) \(reason)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\n\(extra)Connection: close\r\n\r\n"
    var out = Data(header.utf8)
    if !head { out.append(body) }
    connection.send(content: out, completion: .contentProcessed { _ in connection.cancel() })
  }

  // MARK: - Parsing (static: unit-testable)

  /** `/<origin hex>/<path>?<query>` → the server's URL. */
  static func upstream(_ target: String) -> (url: URL, origin: String)? {
    let trimmed = target.hasPrefix("/") ? String(target.dropFirst()) : target
    guard let slash = trimmed.firstIndex(of: "/") else { return nil }
    let hex = String(trimmed[..<slash])
    guard hex.count % 2 == 0, !hex.isEmpty else { return nil }
    var bytes = [UInt8]()
    var index = hex.startIndex
    while index < hex.endIndex {
      let next = hex.index(index, offsetBy: 2)
      guard let byte = UInt8(hex[index..<next], radix: 16) else { return nil }
      bytes.append(byte)
      index = next
    }
    guard let origin = String(bytes: bytes, encoding: .utf8), origin.hasPrefix("http://") || origin.hasPrefix("https://"),
          let url = URL(string: origin + String(trimmed[slash...])) else { return nil }
    return (url, origin)
  }

  /** `…/api/v1/playback/{session}/{name}` → (session, name). */
  static func sessionFile(_ url: URL) -> (String, String)? {
    let parts = url.pathComponents
    guard let at = parts.firstIndex(of: "playback"), parts.count == at + 3 else { return nil }
    let name = parts[at + 2]
    guard name.hasSuffix(".m3u8") || name.hasSuffix(".m4s") || name.hasSuffix(".mp4") || name.hasSuffix(".ts") else { return nil }
    return (parts[at + 1], name)
  }

  /** `bytes=a-b`, `bytes=a-`, `bytes=-n` → (start, end inclusive or nil, suffix length or nil). */
  static func range(_ value: String) -> (Int?, Int?)? {
    let spec = value.trimmingCharacters(in: .whitespaces)
    guard spec.hasPrefix("bytes="), !spec.contains(",") else { return nil }
    let bounds = spec.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
    guard bounds.count == 2 else { return nil }
    return (Int(bounds[0]), Int(bounds[1]))
  }

  /** The bytes a range asks of `count`, or nil if it can't be met (then the whole file). */
  static func slice(_ count: Int, _ range: (Int?, Int?)) -> Range<Int>? {
    switch range {
    case let (start?, end):
      let last = min(end ?? count - 1, count - 1)
      return start <= last ? start..<(last + 1) : nil
    case let (nil, suffix?):
      return suffix > 0 ? max(0, count - suffix)..<count : nil
    default:
      return nil
    }
  }

  /** A playlist's segments, in order, with their seconds. */
  static func segments(_ playlist: String) -> [(name: String, seconds: Double)] {
    var out: [(String, Double)] = []
    var seconds: Double?
    for line in playlist.split(whereSeparator: \.isNewline) {
      if line.hasPrefix("#EXTINF:") {
        seconds = Double(line.dropFirst(8).split(separator: ",").first ?? "")
      } else if !line.hasPrefix("#"), let length = seconds {
        out.append((String(line.split(separator: "?").first ?? line), length))
        seconds = nil
      }
    }
    return out
  }
}

struct Failure: Error {
  let status: Int
}

/** One session's stream: what its playlist lists, what's on disk, what's loading. On the cache's queue. */
final class Stream {
  private let dir: URL
  private let base: URL
  private let query: String?
  private let http: URLSession
  private let queue: DispatchQueue
  private var list: [(name: String, seconds: Double)] = []
  private var index: [String: Int] = [:]
  private var stored: [String: Int] = [:]
  private var loading: [String: [(URL?) -> Void]] = [:]
  private var bytes = 0
  private var asked = 0
  private var closed = false

  init(dir: URL, base: URL, query: String?, http: URLSession, queue: DispatchQueue) {
    self.dir = dir
    self.base = base
    self.query = query
    self.http = http
    self.queue = queue
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
  }

  func learn(playlist: String) {
    let segments = ReadAhead.segments(playlist)
    guard !segments.isEmpty else { return }
    list = segments
    index = Dictionary(segments.enumerated().map { ($1.name, $0) }, uniquingKeysWith: { first, _ in first })
    fill()
  }

  /** The file for `name`: from disk, the download under way, or a new one. Nil if the server failed. */
  func file(_ name: String, done: @escaping (URL?) -> Void) {
    if let at = index[name] {
      asked = at
      evict()
    }
    defer { fill() }
    if stored[name] != nil { return done(dir.appendingPathComponent(name)) }
    if loading[name] != nil {
      loading[name]?.append(done)
      return
    }
    load(name, waiting: done)
  }

  /** Seconds held in order from the segment holding `position`. */
  func held(from position: Double) -> Double {
    var start = 0.0
    var total = 0.0
    var counting = false
    for segment in list {
      let end = start + segment.seconds
      if !counting, end > position { counting = true }
      if counting {
        guard stored[segment.name] != nil else { break }
        total += end - max(start, position)
      }
      start = end
    }
    return total
  }

  func close() {
    closed = true
    for waiters in loading.values { waiters.forEach { $0(nil) } }
    loading = [:]
    try? FileManager.default.removeItem(at: dir)
  }

  /** The next segments, in order, until 10 minutes past the one asked or 1 GB are held. */
  private func fill() {
    guard !closed, !list.isEmpty else { return }
    var seconds = 0.0
    var next = asked
    while next < list.count, seconds < ReadAhead.aheadSeconds, bytes < ReadAhead.maxBytes, loading.count < ReadAhead.parallel {
      let name = list[next].name
      if stored[name] == nil, loading[name] == nil { load(name, waiting: nil) }
      seconds += list[next].seconds
      next += 1
    }
  }

  /** Segments more than a minute behind the one asked: deleted. */
  private func evict() {
    var behind = 0.0
    var at = asked - 1
    while at >= 0 {
      behind += list[at].seconds
      let name = list[at].name
      if behind > ReadAhead.behindSeconds, let size = stored.removeValue(forKey: name) {
        bytes -= size
        try? FileManager.default.removeItem(at: dir.appendingPathComponent(name))
      }
      at -= 1
    }
  }

  private func load(_ name: String, waiting: ((URL?) -> Void)?, attempt: Int = 0) {
    if attempt == 0 { loading[name] = waiting.map { [$0] } ?? [] }
    var components = URLComponents(url: base.appendingPathComponent(name), resolvingAgainstBaseURL: false)
    components?.percentEncodedQuery = query
    guard let url = components?.url else { return finish(name, nil) }
    http.downloadTask(with: url) { temp, response, _ in
      let ok = (response as? HTTPURLResponse)?.statusCode == 200
      let target = self.dir.appendingPathComponent(name)
      var size = 0
      if ok, let temp {
        try? FileManager.default.removeItem(at: target)
        if (try? FileManager.default.moveItem(at: temp, to: target)) != nil {
          size = (try? FileManager.default.attributesOfItem(atPath: target.path)[.size] as? Int) ?? 0
        }
      }
      self.queue.async {
        guard !self.closed else { return }
        if size > 0 {
          self.stored[name] = size
          self.bytes += size
          return self.finish(name, target)
        }
        // Tried again with growing waits (1, 2, 4, 8 s): about 15 s before AVPlayer hears of it.
        guard attempt < 4 else { return self.finish(name, nil) }
        self.queue.asyncAfter(deadline: .now() + pow(2, Double(attempt))) {
          guard !self.closed, self.loading[name] != nil else { return }
          self.load(name, waiting: nil, attempt: attempt + 1)
        }
      }
    }.resume()
  }

  private func finish(_ name: String, _ file: URL?) {
    let waiters = loading.removeValue(forKey: name) ?? []
    waiters.forEach { $0(file) }
    fill()
  }
}
