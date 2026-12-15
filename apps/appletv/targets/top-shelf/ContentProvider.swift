import TVServices

/// The shared folder where the app leaves the shelf (modules/top-shelf): `shelf.json` and its posters.
private let shelfFolder = FileManager.default
  .containerURL(forSecurityApplicationGroupIdentifier: "group.computer.lithium.client")?
  .appendingPathComponent("Library/Caches/TopShelf", isDirectory: true)

private struct Entry: Decodable {
  let title: String
  /// The poster's file name in the shelf folder.
  let image: String
  /// `lithium://title/<ref>`, and the same with `?do=play`.
  let open: String
  let play: String
}

/// Lithium's Top Shelf: the newest movies and shows, as the app last saw them. Nothing saved
/// (never opened, signed out): tvOS shows the app's static top shelf image instead.
class ContentProvider: TVTopShelfContentProvider {
  override func loadTopShelfContent(completionHandler: @escaping (TVTopShelfContent?) -> Void) {
    guard let folder = shelfFolder,
      let data = try? Data(contentsOf: folder.appendingPathComponent("shelf.json")),
      let entries = try? JSONDecoder().decode([Entry].self, from: data), !entries.isEmpty
    else { return completionHandler(nil) }
    let items = entries.compactMap { entry -> TVTopShelfSectionedItem? in
      guard let open = URL(string: entry.open), let play = URL(string: entry.play) else { return nil }
      let item = TVTopShelfSectionedItem(identifier: entry.open)
      item.title = entry.title
      item.imageShape = .poster
      item.setImageURL(folder.appendingPathComponent(entry.image), for: [.screenScale1x, .screenScale2x])
      item.displayAction = TVTopShelfAction(url: open)
      item.playAction = TVTopShelfAction(url: play)
      return item
    }
    let section = TVTopShelfItemCollection(items: items)
    section.title = "Recently added"
    completionHandler(TVTopShelfSectionedContent(sections: [section]))
  }
}
