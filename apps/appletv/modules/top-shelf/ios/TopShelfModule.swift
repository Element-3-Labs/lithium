import ExpoModulesCore
#if os(tvOS)
  import TVServices
#endif

struct ShelfItem: Record {
  @Field var title: String = ""
  /// The poster's address, and the headers it needs (the server's token).
  @Field var image: String = ""
  @Field var headers: [String: String] = [:]
  @Field var open: String = ""
  @Field var play: String = ""
}

private struct Saved: Encodable {
  let title: String
  let image: String
  let open: String
  let play: String
}

/// Leaves the newest titles in the app group's folder, posters downloaded (the system loads Top Shelf
/// images itself, without the token), then tells tvOS the Top Shelf changed.
public class TopShelfModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TopShelf")

    AsyncFunction("save") { (items: [ShelfItem]) async throws in
      guard
        let folder = FileManager.default
          .containerURL(forSecurityApplicationGroupIdentifier: "group.computer.lithium.client")?
          .appendingPathComponent("Library/Caches/TopShelf", isDirectory: true)
      else { throw Exception(name: "NoAppGroup", description: "The app group's folder is missing") }
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      // New names on each save: tvOS keeps images by address, so a reused name could show the old poster.
      let stamp = Int(Date().timeIntervalSince1970)
      var saved: [Saved] = []
      for (index, item) in items.enumerated() {
        guard let url = URL(string: item.image) else { continue }
        var request = URLRequest(url: url, timeoutInterval: 20)
        item.headers.forEach { request.setValue($1, forHTTPHeaderField: $0) }
        // A poster that doesn't load leaves its title out: the shelf has no empty tiles.
        guard let (data, response) = try? await URLSession.shared.data(for: request),
          (response as? HTTPURLResponse)?.statusCode == 200
        else { continue }
        let name = "\(stamp)-\(index).jpg"
        try data.write(to: folder.appendingPathComponent(name), options: .atomic)
        saved.append(Saved(title: item.title, image: name, open: item.open, play: item.play))
      }
      try JSONEncoder().encode(saved).write(to: folder.appendingPathComponent("shelf.json"), options: .atomic)
      // The posters of earlier saves go.
      let kept = Set(saved.map(\.image) + ["shelf.json"])
      for old in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where !kept.contains(old) {
        try? FileManager.default.removeItem(at: folder.appendingPathComponent(old))
      }
      #if os(tvOS)
        TVTopShelfContentProvider.topShelfContentDidChange()
      #endif
    }
  }
}
