import Accelerate
import AVFoundation
import MediaPlayer
import MediaToolbox
import UIKit
import WebKit
import Capacitor
import CarPlay

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        PageWindow.phone = window
        PageWindow.settle(onPhone: true)
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func sceneWillEnterForeground(_ scene: UIScene) {
        PageWindow.settle(onPhone: true)
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        PageWindow.settle(onPhone: false)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

/**
 * Which window holds the app's one page: the phone's, or while CarPlay is on and the phone shows
 * something else (locked, another app, Lithium opened from the car only), one of the car's that
 * nobody sees. iOS suspends a page out of sight and won't start its music.
 */
enum PageWindow {
    static weak var phone: UIWindow?
    static var car: UIWindow? { didSet { settle(onPhone: phone?.windowScene.map { $0.activationState != .background } ?? false) } }

    static func settle(onPhone: Bool) {
        let page = MainViewController.shared
        guard let to = onPhone ? phone : car ?? phone, to.rootViewController !== page else { return }
        let from = to === phone ? car : phone
        if from?.rootViewController === page {
            // What the phone showed stays there, for the app switcher and until the page is back.
            let still = UIViewController()
            if from === phone, let picture = page.view.snapshotView(afterScreenUpdates: false) { still.view.addSubview(picture) }
            from?.rootViewController = still
        }
        to.rootViewController = page
        car?.isHidden = to !== car
    }
}

// The app's own native code lives in this file: the Xcode project lists its files by hand, and `cap sync` rewrites it.

/** Capacitor's view controller, with the app's plugins (and, in the simulator, a test sign-in). */
class MainViewController: CAPBridgeViewController, WKScriptMessageHandler {
    /** The app's one page: the phone's and CarPlay's (`PageWindow`). */
    static let shared = MainViewController()

    /** The launch screen again, over the web view until the page has drawn the same logo (splash.js): no blank between them. */
    private lazy var launchScreen = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()?.view

    override func viewDidLoad() {
        webView?.configuration.userContentController.add(self, name: "splashDrawn")
        if let launchScreen {
            launchScreen.frame = view.bounds
            launchScreen.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(launchScreen)
        }
        super.viewDidLoad()
        // Should the page never say so.
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in self?.launchScreen?.removeFromSuperview() }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        launchScreen?.removeFromSuperview()
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PageSlidePlugin())
        bridge?.registerPluginInstance(HapticPlugin())
        bridge?.registerPluginInstance(OfflinePlugin())
        bridge?.registerPluginInstance(CarPlugin())
        bridge?.registerPluginInstance(NativeAudioPlugin())
        bridge?.registerPluginInstance(ReadAheadPlugin())
        #if targetEnvironment(simulator)
        testSignIn()
        #endif
    }

    #if targetEnvironment(simulator)
    /**
     * Signs in without typing, for checks in the simulator (`xcrun simctl spawn <udid> defaults write
     * computer.lithium.app lithiumTestServer http://127.0.0.1:<port>` and `lithiumTestToken <token>`), and
     * runs `lithiumTestScript` once the page has loaded. Only on a first start: saved servers win.
     */
    private func testSignIn() {
        let settings = UserDefaults.standard
        guard let server = settings.string(forKey: "lithiumTestServer"), let token = settings.string(forKey: "lithiumTestToken"),
              let data = try? JSONSerialization.data(withJSONObject: [server, token]), let pair = String(data: data, encoding: .utf8) else { return }
        let content = webView?.configuration.userContentController
        let signIn = "(([s, t]) => { if (!localStorage.getItem('lithium-servers')) { localStorage.setItem('lithium-server', s); localStorage.setItem('lithium-token', t) } })(\(pair))"
        content?.addUserScript(WKUserScript(source: signIn, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let script = settings.string(forKey: "lithiumTestScript") {
            content?.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
    }
    #endif
}

/**
 * The phone's page slides, played natively (web `PageStack`): a web view can't slide two whole pages
 * smoothly on an older iPhone, and runs short of memory doing it. `cover` puts a snapshot of the screen
 * over the web view; the page then changes under it; `play` slides the new page in over it (`push`) or
 * the snapshot's page away (`back`), within `top`…`bottom` (CSS pixels): the bars below stay still.
 */
@objc(PageSlidePlugin)
class PageSlidePlugin: CAPPlugin, CAPBridgedPlugin, UIGestureRecognizerDelegate {
    let identifier = "PageSlidePlugin"
    let jsName = "PageSlide"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "cover", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "swipeable", returnType: CAPPluginReturnPromise),
    ]
    /** The screen as it was, over the web view until the slide. */
    private var shot: UIView?
    /** A drag from the left edge goes back (`swipeable`), the page following the finger natively. */
    private var edge: UIScreenEdgePanGestureRecognizer?
    /** Whether there's a page to go back to (`swipeable`). */
    private var canGoBack = false
    /** Where pages end (CSS pixels from the top): the bars below stay still. */
    private var pagesEnd: CGFloat?
    /** The page under the finger: a snapshot of it, cut to where pages show. */
    private var dragged: UIView?

    override func load() {
        DispatchQueue.main.async {
            guard let web = self.webView else { return }
            let edge = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(self.dragging(_:)))
            edge.edges = .left
            // Always on, refusing to start without a page to go back to: refused, it fails at once and the page scrolls.
            edge.delegate = self
            web.addGestureRecognizer(edge)
            web.scrollView.panGestureRecognizer.require(toFail: edge)
            self.edge = edge
        }
    }

    /** Whether a drag from the left edge goes back now, and where pages end (`bottom`). */
    @objc func swipeable(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        let bottom = call.getDouble("bottom").map { CGFloat($0) }
        DispatchQueue.main.async {
            self.canGoBack = on
            self.pagesEnd = bottom
            call.resolve()
        }
    }

    func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool { recognizer !== edge || canGoBack }

    /**
     * The drag back: the page follows the finger (a snapshot over the web view, which the web app has
     * switched to the page underneath: `swipe` `began`); let go past half the width or flung, it slides
     * away and the web app goes back (`ended`); else it springs back and the web app shows it again (`cancelled`).
     */
    @objc private func dragging(_ pan: UIScreenEdgePanGestureRecognizer) {
        guard let web = webView, let host = web.superview else { return }
        let width = web.bounds.width
        let x = max(0, pan.translation(in: web).x)
        switch pan.state {
        case .began:
            guard let snapshot = web.snapshotView(afterScreenUpdates: false) else { return }
            let region = CGRect(x: 0, y: 0, width: width, height: pagesEnd ?? web.bounds.height)
            let page = self.page(snapshot, region, in: web)
            host.addSubview(page)
            dragged = page
            notifyListeners("swipe", data: ["phase": "began"])
        case .changed:
            dragged?.transform = CGAffineTransform(translationX: x, y: 0)
        case .ended, .cancelled, .failed:
            guard let page = dragged else { return }
            dragged = nil
            let speed = pan.velocity(in: web).x
            let back = pan.state == .ended && (x > width / 2 || speed > 500) && speed > -300
            if back { notifyListeners("swipe", data: ["phase": "ended"]) }
            slide({ page.transform = back ? CGAffineTransform(translationX: width, y: 0) : .identity }) {
                if back { return page.removeFromSuperview() }
                self.notifyListeners("swipe", data: ["phase": "cancelled"])
                // Once the web app shows the page again under it.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { page.removeFromSuperview() }
            }
        default:
            break
        }
    }

    @objc func cover(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.shot?.removeFromSuperview()
            self.shot = nil
            guard let web = self.webView, let host = web.superview, let shot = web.snapshotView(afterScreenUpdates: false) else { return call.resolve() }
            shot.frame = web.frame
            host.addSubview(shot)
            self.shot = shot
            // Never left over the app: a slide that doesn't come takes it away.
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self, weak shot] in
                guard let shot, self?.shot === shot else { return }
                shot.removeFromSuperview()
                self?.shot = nil
            }
            call.resolve()
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        let back = call.getString("kind") == "back"
        let top = CGFloat(call.getDouble("top") ?? 0)
        let bottom = call.getDouble("bottom").map { CGFloat($0) }
        DispatchQueue.main.async {
            guard let web = self.webView, let host = web.superview, let old = self.shot else { return call.resolve() }
            self.shot = nil
            let region = CGRect(x: 0, y: top, width: web.bounds.width, height: max(0, (bottom ?? web.bounds.height) - top))
            if back {
                // The page leaving slides off to the right, over the one underneath (live in the web view).
                old.removeFromSuperview()
                let leaving = self.page(old, region, in: web)
                host.addSubview(leaving)
                self.slide { leaving.transform = CGAffineTransform(translationX: region.width, y: 0) } done: {
                    leaving.removeFromSuperview()
                    call.resolve()
                }
                return
            }
            // The page arriving (as the web view shows it now) slides in from the right over the screen as it was.
            web.takeSnapshot(with: nil) { image, _ in
                guard let image else {
                    old.removeFromSuperview()
                    return call.resolve()
                }
                let picture = UIImageView(image: image)
                let arriving = self.page(picture, region, in: web)
                arriving.transform = CGAffineTransform(translationX: region.width, y: 0)
                host.insertSubview(arriving, aboveSubview: old)
                self.slide { arriving.transform = .identity } done: {
                    arriving.removeFromSuperview()
                    old.removeFromSuperview()
                    call.resolve()
                }
            }
        }
    }

    /** `content` (the size of the web view) cut to `region`, with a shadow on its left edge, placed over the web view. */
    private func page(_ content: UIView, _ region: CGRect, in web: UIView) -> UIView {
        let frame = region.offsetBy(dx: web.frame.minX, dy: web.frame.minY)
        let shadowed = UIView(frame: frame)
        shadowed.layer.shadowColor = UIColor.black.cgColor
        shadowed.layer.shadowOpacity = 0.3
        shadowed.layer.shadowRadius = 12
        shadowed.layer.shadowOffset = CGSize(width: -8, height: 0)
        shadowed.layer.shadowPath = UIBezierPath(rect: CGRect(origin: .zero, size: frame.size)).cgPath
        let cut = UIView(frame: CGRect(origin: .zero, size: frame.size))
        cut.clipsToBounds = true
        content.frame = CGRect(x: 0, y: -region.minY, width: web.bounds.width, height: web.bounds.height)
        cut.addSubview(content)
        shadowed.addSubview(cut)
        return shadowed
    }

    /** The web's slide: 350 ms, easing as `cubic-bezier(0.32, 0.72, 0, 1)` (PageStack `SLIDE`). */
    private func slide(_ change: @escaping () -> Void, done: @escaping () -> Void) {
        let timing = UICubicTimingParameters(controlPoint1: CGPoint(x: 0.32, y: 0.72), controlPoint2: CGPoint(x: 0, y: 1))
        let animator = UIViewPropertyAnimator(duration: 0.35, timingParameters: timing)
        animator.addAnimations(change)
        animator.addCompletion { _ in done() }
        animator.startAnimation()
    }
}

/** The read-ahead cache for converted video (`ReadAhead.swift`; web `lib/readAhead.ts`). */
@objc(ReadAheadPlugin)
class ReadAheadPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "ReadAheadPlugin"
    let jsName = "ReadAhead"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "held", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnNone),
    ]

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.global().async { call.resolve(["port": Int(ReadAhead.shared.start())]) }
    }

    @objc func held(_ call: CAPPluginCall) {
        call.resolve(["seconds": ReadAhead.shared.held(session: call.getString("session") ?? "", position: call.getDouble("position") ?? 0)])
    }

    /** `gone`: the server no longer has that session; `stale` and `due`: see `ReadAhead.state`; `held`: seconds that still play past `position`. */
    @objc func state(_ call: CAPPluginCall) {
        let session = call.getString("session") ?? ""
        let state = ReadAhead.shared.state(session: session)
        call.resolve(["gone": state.gone, "stale": state.stale, "due": state.due, "held": ReadAhead.shared.held(session: session, position: call.getDouble("position") ?? 0)])
    }

    @objc func stop(_ call: CAPPluginCall) {
        ReadAhead.shared.stop(session: call.getString("session") ?? "")
    }
}

/** A light tap felt in the hand when a tile is pressed (the web view has no vibration on iOS). */
@objc(HapticPlugin)
class HapticPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "HapticPlugin"
    let jsName = "Haptic"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "tap", returnType: CAPPluginReturnNone)]
    private lazy var generator = UIImpactFeedbackGenerator(style: .light)

    @objc func tap(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.generator.impactOccurred() }
    }
}

/**
 * Titles kept offline: plain files in the app's own folder (as big as the disk allows, never in
 * iCloud backups), downloaded here and played by the web view from Capacitor's file URLs, which
 * answer range requests. The web view's own storage (OPFS) didn't keep them reliably on iPhone.
 * The web side is `CapacitorStore` (apps/web/src/lib/offline/store.ts).
 */
/**
 * Downloads of kept titles, on a background URLSession: they go on with the app in the background
 * (or ended by the system, which then relaunches it to finish). One per app, made at launch, so a
 * relaunch finds its tasks again; a task's `taskDescription` is the file's name.
 */
final class OfflineDownloads: NSObject, URLSessionDownloadDelegate {
    static let shared = OfflineDownloads()
    /** iOS's handler for a relaunch in the background, called once the session's events are in. */
    var finishEvents: (() -> Void)?
    weak var plugin: OfflinePlugin?

    private struct Waiting {
        let call: CAPPluginCall
        let size: Int64
        var told = Date.distantPast
        var failure: String?
    }
    /** The page's calls waiting on a download, by file name; read and changed on `queue` only. */
    private var waiting: [String: Waiting] = [:]
    let queue: OperationQueue = {
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        return queue
    }()
    lazy var session: URLSession = {
        let config = URLSessionConfiguration.background(withIdentifier: "computer.lithium.offline")
        config.isDiscretionary = false
        config.sessionSendsLaunchEvents = true
        return URLSession(configuration: config, delegate: self, delegateQueue: queue)
    }()

    static var folder: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("offline", isDirectory: true)
        if !FileManager.default.fileExists(atPath: dir.path) {
            try? FileManager.default.createDirectory(at: dir.appendingPathComponent("links"), withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            var url = dir
            try? url.setResourceValues(values)
        }
        try? FileManager.default.createDirectory(at: dir.appendingPathComponent("resume"), withIntermediateDirectories: true)
        return dir
    }
    /** Where a stopped download's resume data waits for the next try. */
    static func resume(_ name: String) -> URL { folder.appendingPathComponent("resume").appendingPathComponent(name) }

    /** Downloads `url` into `name` (`size` bytes), joining a download already running for it. */
    func start(_ name: String, url: URL, size: Int64, call: CAPPluginCall) {
        session.getAllTasks { tasks in
            self.queue.addOperation {
                self.waiting[name]?.call.reject("replaced")
                self.waiting[name] = Waiting(call: call, size: size)
                if tasks.contains(where: { $0.taskDescription == name && $0.state == .running }) { return }
                let task: URLSessionDownloadTask
                if let data = try? Data(contentsOf: Self.resume(name)) {
                    try? FileManager.default.removeItem(at: Self.resume(name))
                    task = self.session.downloadTask(withResumeData: data)
                } else {
                    task = self.session.downloadTask(with: url)
                }
                task.taskDescription = name
                task.resume()
            }
        }
    }

    /** Stops the download of `name`, keeping what it got for the next try unless `forget`. */
    func stop(_ name: String, forget: Bool, then: @escaping () -> Void) {
        session.getAllTasks { tasks in
            let running = tasks.compactMap { $0 as? URLSessionDownloadTask }.filter { $0.taskDescription == name }
            if running.isEmpty || forget {
                running.forEach { $0.cancel() }
                if forget { try? FileManager.default.removeItem(at: Self.resume(name)) }
                return then()
            }
            let group = DispatchGroup()
            for task in running {
                group.enter()
                task.cancel { data in
                    if let data { try? data.write(to: Self.resume(name)) }
                    group.leave()
                }
            }
            group.notify(queue: .global(), execute: then)
        }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData _: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite _: Int64) {
        guard let name = downloadTask.taskDescription, var wait = waiting[name] else { return }
        // The page hears of it a few times a second, not for every chunk.
        if Date().timeIntervalSince(wait.told) > 0.25 {
            wait.told = Date()
            waiting[name] = wait
            plugin?.progress(name, totalBytesWritten)
        }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let name = downloadTask.taskDescription else { return }
        let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 || status == 206 else {
            waiting[name]?.failure = "the server answered \(status)"
            return
        }
        // iOS deletes `location` when this returns: the file is moved now.
        let path = Self.folder.appendingPathComponent(name)
        try? FileManager.default.removeItem(at: path)
        do {
            try FileManager.default.moveItem(at: location, to: path)
        } catch {
            waiting[name]?.failure = "the file couldn't be written (is the device full?)"
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let name = task.taskDescription else { return }
        if let data = (error as NSError?)?.userInfo[NSURLSessionDownloadTaskResumeData] as? Data {
            try? data.write(to: Self.resume(name))
        }
        guard let wait = waiting.removeValue(forKey: name) else { return }
        let held = OfflinePlugin.size(Self.folder.appendingPathComponent(name))
        plugin?.progress(name, held)
        if let failure = wait.failure { return wait.call.reject(failure) }
        if let error = error as? URLError, error.code == .cancelled { return wait.call.reject("cancelled") }
        if let error { return wait.call.reject(error.localizedDescription) }
        if held != wait.size { return wait.call.reject("the download stopped early") }
        wait.call.resolve()
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        DispatchQueue.main.async {
            self.finishEvents?()
            self.finishEvents = nil
        }
    }
}

@objc(OfflinePlugin)
class OfflinePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "OfflinePlugin"
    let jsName = "Offline"
    let pluginMethods: [CAPPluginMethod] = ["put", "cancel", "bytes", "remove", "usage", "link"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private var folder: URL { OfflineDownloads.folder }

    override func load() {
        OfflineDownloads.shared.plugin = self
    }

    func progress(_ name: String, _ bytes: Int64) {
        notifyListeners("progress", data: ["name": name, "bytes": bytes])
    }

    /** The file `name` (the web's `fileName`: letters, digits, `.`, `_`, `-`), never outside the folder. */
    private func file(_ call: CAPPluginCall) -> (String, URL)? {
        guard let name = call.getString("name"), !name.isEmpty, name.range(of: "^[A-Za-z0-9_.-]+$", options: .regularExpression) != nil, !name.hasPrefix(".") else {
            call.reject("a file name is needed")
            return nil
        }
        return (name, folder.appendingPathComponent(name))
    }

    static func size(_ url: URL) -> Int64 {
        ((try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? NSNumber)?.int64Value ?? 0
    }
    private func size(_ url: URL) -> Int64 { Self.size(url) }

    /** Downloads `url` into `name`; "progress" events say the bytes held. A file there whole is done. */
    @objc func put(_ call: CAPPluginCall) {
        guard let (name, path) = file(call) else { return }
        guard let url = URL(string: call.getString("url") ?? ""), let size = call.getDouble("size").map({ Int64($0) }) else { return call.reject("a URL and a size are needed") }
        let held = self.size(path)
        if held == size {
            progress(name, held)
            return call.resolve()
        }
        // A part left by the earlier in-app downloads: the background download starts over.
        if held > 0 { try? FileManager.default.removeItem(at: path) }
        OfflineDownloads.shared.start(name, url: url, size: size, call: call)
    }

    @objc func cancel(_ call: CAPPluginCall) {
        guard let (name, _) = file(call) else { return }
        OfflineDownloads.shared.stop(name, forget: false) { call.resolve() }
    }

    @objc func bytes(_ call: CAPPluginCall) {
        guard let (_, path) = file(call) else { return }
        call.resolve(["bytes": size(path)])
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let (name, path) = file(call) else { return }
        OfflineDownloads.shared.stop(name, forget: true) {
            try? FileManager.default.removeItem(at: path)
            let links = self.folder.appendingPathComponent("links")
            for link in (try? FileManager.default.contentsOfDirectory(atPath: links.path)) ?? [] where (link as NSString).deletingPathExtension == name {
                try? FileManager.default.removeItem(at: links.appendingPathComponent(link))
            }
            call.resolve()
        }
    }

    /** Bytes the kept files take, and bytes still free on the device. */
    @objc func usage(_ call: CAPPluginCall) {
        let dir = folder
        let used = ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.fileSizeKey, .isRegularFileKey])) ?? [])
            .compactMap { try? $0.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey]) }
            .filter { $0.isRegularFile == true }
            .reduce(Int64(0)) { $0 + Int64($1.fileSize ?? 0) }
        let free = (try? dir.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]))?.volumeAvailableCapacityForImportantUsage
        call.resolve(["used": used, "free": free.map { $0 as Any } ?? NSNull()])
    }

    /**
     * A URL the web view plays file `name` from: Capacitor's file URL of a hard link to it named with
     * `ext` (the web view takes a file's type from its extension, and WebKit won't play media of no type).
     */
    @objc func link(_ call: CAPPluginCall) {
        guard let (name, path) = file(call) else { return }
        guard let ext = call.getString("ext"), ext.range(of: "^[a-z0-9]{1,5}$", options: .regularExpression) != nil else { return call.reject("an extension is needed") }
        guard FileManager.default.fileExists(atPath: path.path) else { return call.reject("not on this device") }
        let link = folder.appendingPathComponent("links").appendingPathComponent("\(name).\(ext)")
        if !FileManager.default.fileExists(atPath: link.path) {
            do {
                try FileManager.default.linkItem(at: path, to: link)
            } catch {
                return call.reject(error.localizedDescription)
            }
        }
        guard let url = bridge?.portablePath(fromLocalURL: link) else { return call.reject("no web view") }
        call.resolve(["url": url.absoluteString])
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
 * Listens to a song's bass for the full player's cover (web `lib/membrane.ts`): an audio tap that
 * reads what plays (a one-pole lowpass at 150 Hz, then the RMS ~60 times a second), and slows it down
 * with a `Platter`. The same code is in the Apple TV app (`apps/appletv/modules/bass-tap`): keep both alike.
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

/** One song the page loaded (web `playInApp`): its player, and what the page last asked of it. Main thread only. */
final class Song {
    let id: Int
    let load: Int
    /** The page's last command heard: said back with every event, so it drops those from before its next one. */
    var turn: Int
    let player: AVPlayer
    /** Asked to play (it may still be waiting for data). */
    private(set) var playing = false
    /** When iOS itself last paused it. */
    private(set) var stopped = Date.distantPast
    private var over = false
    private var said = 0.0
    private var watches: [NSKeyValueObservation] = []
    private var notes: [NSObjectProtocol] = []
    private var clock: Any?
    private let say: (Song, String, [String: Any]) -> Void

    init(id: Int, load: Int, turn: Int, url: URL, muted: Bool, say: @escaping (Song, String, [String: Any]) -> Void) {
        self.id = id
        self.load = load
        self.turn = turn
        self.say = say
        let item = AVPlayerItem(url: url)
        player = AVPlayer(playerItem: item)
        player.isMuted = muted
        watches.append(item.observe(\.status) { [weak self] _, _ in DispatchQueue.main.async { self?.status() } })
        watches.append(player.observe(\.timeControlStatus) { [weak self] _, _ in DispatchQueue.main.async { self?.control() } })
        notes.append(NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in self?.end() })
        notes.append(NotificationCenter.default.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main) { [weak self] note in
            self?.fail(note.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? NSError)
        })
        clock = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 4), queue: .main) { [weak self] time in self?.tick(time.seconds) }
    }

    /** Which tap is current: one still being made for an older one is dropped. */
    private var tapping = 0
    private var ear: Ear?
    /** The song is on the record of "Vinyl": it can slow down, and gathers speed when it plays again. */
    private var record = false
    private var platter: Platter?

    /** Taps the song for `ear` (nil: stops). Nothing changes in what plays. */
    func listen(_ ear: Ear?) {
        self.ear = ear
        tap()
    }

    func onRecord(_ on: Bool) {
        guard on != record else { return }
        stop(back: Platter.seconds / 2)
        record = on
        tap()
    }

    private func tap() {
        tapping += 1
        let asked = tapping
        platter = nil
        guard let item = player.currentItem else { return }
        guard ear != nil || record else { return item.audioMix = nil }
        Task { @MainActor [weak self] in
            // An HLS stream has no tracks here: nothing to tap.
            guard let track = try? await item.asset.loadTracks(withMediaType: .audio).first, let self, self.tapping == asked, self.player.currentItem === item else { return }
            self.platter = self.record ? Platter() : nil
            if self.stoppedMidway { self.platter?.tell(.startStopped) }
            item.audioMix = BassTap.mix(for: track, ear: self.ear, platter: self.platter)
        }
    }

    // ---------- the record of "Vinyl", which slows down before it stops ----------

    /** Slowing down to its pause: already paused, for everyone else. */
    private var slowing = false
    /** Which slowdown is current: the wait for an older one is over. */
    private var waits = 0
    private var stoppedMidway: Bool { player.timeControlStatus == .paused && !over && player.currentTime().seconds > 0 }

    private func slowDown(_ platter: Platter) {
        slowing = true
        platter.still = { [weak self] heard, song in
            guard let self else { return }
            // What was worked on is heard a little later.
            let left = song - self.player.currentTime().seconds
            DispatchQueue.main.asyncAfter(deadline: .now() + (left.isFinite ? min(max(left, 0), 0.5) : 0)) { [weak self] in self?.stop(at: heard) }
        }
        platter.tell(.slow)
        // No sound comes to slow down (the song waits for data): paused all the same.
        waits += 1
        let call = waits
        DispatchQueue.main.asyncAfter(deadline: .now() + 2 * Platter.seconds) { [weak self] in if self?.waits == call { self?.stop() } }
    }

    /** Ends a slowdown: the song is paused, `at` the last of it that was heard, or `back` from where it is (s). */
    private func stop(at heard: Double = .nan, back: Double = 0) {
        guard slowing else { return }
        slowing = false
        player.pause()
        let place = heard.isFinite ? heard : player.currentTime().seconds - back
        if place.isFinite { player.seek(to: CMTime(seconds: max(0, place), preferredTimescale: 44_100), toleranceBefore: .zero, toleranceAfter: .zero) }
    }

    func release() {
        slowing = false
        record = false
        listen(nil)
        playing = false
        watches.removeAll()
        notes.forEach(NotificationCenter.default.removeObserver)
        if let clock { player.removeTimeObserver(clock) }
        clock = nil
        player.pause()
        player.replaceCurrentItem(with: nil)
    }

    func play() {
        playing = true
        if slowing {
            slowing = false
            platter?.tell(.start)
            // It never paused: nothing else says that it plays.
            return tell("playing")
        }
        if player.timeControlStatus == .paused { platter?.tell(stoppedMidway ? .startStopped : .reset) }
        if over { player.seek(to: .zero) }
        over = false
        player.play()
    }

    /** `slowly`: as a record stops, when the song is on one. */
    func pause(slowly: Bool = false) {
        guard !slowing else { return }
        let sounds = playing && player.timeControlStatus == .playing
        playing = false
        if slowly, sounds, let platter { slowDown(platter) } else { player.pause() }
    }

    func seek(to seconds: Double) {
        over = false
        stop()
        player.seek(to: CMTime(seconds: seconds, preferredTimescale: 1000), toleranceBefore: .zero, toleranceAfter: .zero)
    }

    /** iOS's audio restarted (rare): every player is dead, and the page opens the song again. */
    func lost() { fail(nil) }

    private var facts: [String: Any] {
        var facts: [String: Any] = ["time": max(0, player.currentTime().seconds)]
        guard let item = player.currentItem else { return facts }
        if item.duration.isNumeric { facts["duration"] = item.duration.seconds }
        if let end = item.loadedTimeRanges.last?.timeRangeValue.end, end.isNumeric { facts["buffered"] = end.seconds }
        return facts
    }

    private func tell(_ type: String) { say(self, type, facts) }

    private func status() {
        guard let item = player.currentItem else { return }
        if item.status == .failed { return fail(item.error as NSError?) }
        guard item.status == .readyToPlay else { return }
        // The whole song ahead, as far as iOS allows: a tunnel doesn't stop it.
        if item.duration.isNumeric { item.preferredForwardBufferDuration = item.duration.seconds }
        tell("ready")
    }

    private func control() {
        guard playing else { return }
        switch player.timeControlStatus {
        case .playing: tell("playing")
        case .waitingToPlayAtSpecifiedRate: tell("waiting")
        default:
            // Stopped by iOS (a call, headphones unplugged), not by its end or a failure, which say so themselves.
            guard let item = player.currentItem, item.status != .failed else { return }
            if item.duration.isNumeric, item.duration.seconds - player.currentTime().seconds < 0.5 { return }
            playing = false
            stopped = Date()
            tell("paused")
        }
    }

    private func tick(_ seconds: Double) {
        guard playing, seconds.isFinite else { return }
        // Out of sight, once a second is enough.
        if UIApplication.shared.applicationState == .background, abs(seconds - said) < 0.9 { return }
        said = seconds
        tell("time")
    }

    private func end() {
        // Paused in its last second: it stays there.
        if slowing { return stop(back: Platter.seconds / 2) }
        playing = false
        over = true
        tell("ended")
    }

    private func fail(_ error: NSError?) {
        playing = false
        // As `MediaError.code`: the network's, or data that can't be read (the page then asks the server which).
        let network = error == nil || error?.domain == NSURLErrorDomain
        say(self, "error", ["code": network ? 2 : 3, "message": error.map { "\($0.domain) \($0.code)" } ?? "audio was reset"])
    }
}

/**
 * Songs play here, in the app's own process, not in the web view (web `lib/nativeAudio.ts`): iOS keeps
 * an app running locked or in the background only while the app itself plays, and the web view's sound
 * is another process's. While one plays the page is kept awake too, for its queue to go on. It also
 * fills the lock screen, Control Center and CarPlay's player, and answers their buttons.
 */
@objc(NativeAudioPlugin)
class NativeAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NativeAudioPlugin"
    let jsName = "NativeAudio"
    let pluginMethods: [CAPPluginMethod] = ["load", "play", "pause", "seek", "mute", "release", "reset", "update", "stop", "startBass", "stopBass", "startSpectrum", "stopSpectrum", "startRecord", "stopRecord"].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private var songs: [Int: Song] = [:]
    /** The last song asked to play: what the lock screen's Play and Pause act on. */
    private weak var current: Song?
    /** A call stopped it: it goes on after. */
    private weak var interrupted: Song?
    private var sounding: Bool { songs.values.contains { $0.playing } }

    override func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interruption(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { [weak self] _ in
            self?.songs.values.forEach { $0.lost() }
        }
        DispatchQueue.main.async { self.listenToControls() }
    }

    // ---------- the songs ----------

    /** Runs `work` on the main thread with the call's song, then answers. */
    private func on(_ call: CAPPluginCall, _ work: @escaping (Song) -> Void) {
        guard let id = call.getInt("id") else { return call.reject("an id is needed") }
        let turn = call.getInt("turn")
        DispatchQueue.main.async {
            if let song = self.songs[id] {
                if let turn { song.turn = turn }
                work(song)
            }
            call.resolve()
        }
    }

    @objc func load(_ call: CAPPluginCall) {
        guard let id = call.getInt("id"), let load = call.getInt("load"), let url = URL(string: call.getString("url") ?? "") else { return call.reject("an id and a URL are needed") }
        let turn = call.getInt("turn") ?? 0
        let muted = call.getBool("muted") ?? false
        // A song kept on this device: Capacitor's address for a file of the app's.
        let kept = "/_capacitor_file_"
        let source = url.path.hasPrefix(kept) ? URL(fileURLWithPath: String(url.path.dropFirst(kept.count))) : url
        DispatchQueue.main.async {
            self.songs[id]?.release()
            self.songs[id] = Song(id: id, load: load, turn: turn, url: source, muted: muted) { [weak self] song, type, facts in self?.heard(song, type, facts) }
            // The song listened to loaded again (another song in its element): heard from the start.
            if let heard = self.heard, heard.id == id { self.songs[id]?.listen(self.ear(id, heard.hearing)) }
            if self.record == id { self.songs[id]?.onRecord(true) }
            call.resolve()
        }
    }

    // ---------- the bass or the whole sound, for the full player's cover ----------

    private enum Hearing { case bass, spectrum }
    /** The song the page listens to, and for what (one at a time). */
    private var heard: (id: Int, hearing: Hearing)?

    private func ear(_ id: Int, _ hearing: Hearing) -> Ear {
        switch hearing {
        case .bass: return .bass { [weak self] level in self?.notifyListeners("bass", data: ["id": id, "level": level]) }
        case .spectrum: return .bands { [weak self] levels in self?.notifyListeners("spectrum", data: ["id": id, "levels": levels]) }
        }
    }

    private func start(_ hearing: Hearing, _ call: CAPPluginCall) {
        guard let id = call.getInt("id") else { return call.reject("an id is needed") }
        DispatchQueue.main.async {
            if let was = self.heard, was.id != id { self.songs[was.id]?.listen(nil) }
            self.heard = (id, hearing)
            self.songs[id]?.listen(self.ear(id, hearing))
            call.resolve()
        }
    }

    private func stop(_ hearing: Hearing, _ call: CAPPluginCall) {
        DispatchQueue.main.async {
            // Asked for the other one since: that goes on.
            if let heard = self.heard, heard.hearing == hearing {
                self.songs[heard.id]?.listen(nil)
                self.heard = nil
            }
            call.resolve()
        }
    }

    @objc func startBass(_ call: CAPPluginCall) { start(.bass, call) }
    @objc func stopBass(_ call: CAPPluginCall) { stop(.bass, call) }
    @objc func startSpectrum(_ call: CAPPluginCall) { start(.spectrum, call) }
    @objc func stopSpectrum(_ call: CAPPluginCall) { stop(.spectrum, call) }

    /** The song on the record of "Vinyl", one at a time: the page says which. */
    private var record: Int?

    @objc func startRecord(_ call: CAPPluginCall) {
        guard let id = call.getInt("id") else { return call.reject("an id is needed") }
        DispatchQueue.main.async {
            if let was = self.record, was != id { self.songs[was]?.onRecord(false) }
            self.record = id
            self.songs[id]?.onRecord(true)
            call.resolve()
        }
    }

    @objc func stopRecord(_ call: CAPPluginCall) {
        let id = call.getInt("id")
        DispatchQueue.main.async {
            // Another song is on it since: that one stays.
            if let was = self.record, was == id {
                self.songs[was]?.onRecord(false)
                self.record = nil
            }
            call.resolve()
        }
    }

    @objc func play(_ call: CAPPluginCall) { on(call) { self.start($0) } }
    @objc func pause(_ call: CAPPluginCall) {
        let slowly = call.getBool("slowly") ?? false
        on(call) { $0.pause(slowly: slowly); self.rest() }
    }

    @objc func seek(_ call: CAPPluginCall) {
        let to = call.getDouble("to") ?? 0
        on(call) { $0.seek(to: max(0, to)) }
    }

    @objc func mute(_ call: CAPPluginCall) {
        let muted = call.getBool("muted") ?? false
        on(call) { $0.player.isMuted = muted }
    }

    @objc func release(_ call: CAPPluginCall) {
        on(call) { song in
            song.release()
            self.songs[song.id] = nil
            self.rest()
        }
    }

    @objc func reset(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.songs.values.forEach { $0.release() }
            self.songs = [:]
            self.heard = nil
            self.record = nil
            self.clearControls()
            call.resolve()
        }
    }

    private func start(_ song: Song) {
        current = song
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default)
        try? session.setActive(true)
        song.play()
        stayAwake()
    }

    private func heard(_ song: Song, _ type: String, _ facts: [String: Any]) {
        notifyListeners("audio", data: facts.merging(["id": song.id, "load": song.load, "turn": song.turn, "type": type]) { $1 })
        if ["ended", "paused", "error"].contains(type) { rest() }
    }

    @objc private func interruption(_ note: Notification) {
        let info = note.userInfo ?? [:]
        guard let type = (info[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init) else { return }
        let options = AVAudioSession.InterruptionOptions(rawValue: info[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0)
        DispatchQueue.main.async {
            if type == .began {
                // iOS may have paused it just before saying so.
                self.interrupted = self.songs.values.first { $0.playing || Date().timeIntervalSince($0.stopped) < 2 }
            } else {
                if options.contains(.shouldResume), let song = self.interrupted, self.songs[song.id] === song { self.start(song) }
                self.interrupted = nil
            }
        }
    }

    // ---------- the page, awake while a song plays ----------

    private var awake = false
    private var resting: DispatchWorkItem?
    private var between: UIBackgroundTaskIdentifier = .invalid

    /** WebKit puts a page out of sight to sleep, but not while it answers the app: this call is answered once the music is over. */
    private func stayAwake() {
        resting?.cancel()
        resting = nil
        endBetween()
        guard !awake, let web = webView else { return }
        awake = true
        // (The `__` name is Objective-C's: Swift's needs a library iOS 18 doesn't have, and the app wouldn't start.)
        // Kept on `window`: a promise nothing holds is collected, and the call answered.
        web.__callAsyncJavaScript("await new Promise((done) => { window.lithiumRest = done })", arguments: [:], inFrame: nil, in: .page) { [weak self] _, _ in
            self?.awake = false
            // The page was loaded again meanwhile.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if self?.sounding == true { self?.stayAwake() } }
        }
    }

    /** Nothing plays now: the app and the page stay up a moment, for the next song to start, then sleep. */
    private func rest() {
        guard !sounding else { return }
        resting?.cancel()
        if between == .invalid { between = UIApplication.shared.beginBackgroundTask { [weak self] in self?.endBetween() } }
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.sounding else { return }
            self.webView?.evaluateJavaScript("window.lithiumRest?.()")
            self.endBetween()
        }
        resting = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 20, execute: work)
    }

    private func endBetween() {
        guard between != .invalid else { return }
        UIApplication.shared.endBackgroundTask(between)
        between = .invalid
    }

    // ---------- the lock screen, Control Center, headphones and CarPlay's player ----------

    private var cover: (source: String, art: MPMediaItemArtwork)?
    /** The cover asked for last. */
    private var wanted: String?

    private func listenToControls() {
        let center = MPRemoteCommandCenter.shared()
        // Play and Pause act at once, here; the page follows. Without a song loaded, they're the page's.
        let play = { [weak self] in self?.control(true) ?? .commandFailed }
        let pause = { [weak self] in self?.control(false) ?? .commandFailed }
        center.playCommand.addTarget { _ in play() }
        center.pauseCommand.addTarget { _ in pause() }
        center.togglePlayPauseCommand.addTarget { [weak self] _ in self?.current?.playing == true ? pause() : play() }
        center.nextTrackCommand.addTarget { [weak self] _ in self?.act("nexttrack") ?? .commandFailed }
        center.previousTrackCommand.addTarget { [weak self] _ in self?.act("previoustrack") ?? .commandFailed }
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            return self?.act("seekto", ["seekTime": event.positionTime]) ?? .commandFailed
        }
        clearControls()
    }

    private func control(_ play: Bool) -> MPRemoteCommandHandlerStatus {
        guard let song = current, songs[song.id] === song else { return act(play ? "play" : "pause") }
        interrupted = nil
        if play { start(song) } else if song.playing {
            song.pause(slowly: true)
            heard(song, "paused", [:])
        }
        return .success
    }

    private func act(_ action: String, _ more: [String: Any] = [:]) -> MPRemoteCommandHandlerStatus {
        notifyListeners("action", data: more.merging(["action": action]) { $1 })
        return .success
    }

    /** What plays, from the page (web `createAndroidMirror`), as it changes. */
    @objc func update(_ call: CAPPluginCall) {
        let actions = call.getArray("actions", String.self) ?? []
        let position = call.getDouble("position") ?? 0
        let duration = call.getDouble("duration") ?? 0
        let playing = call.getBool("playing") ?? false
        let source = call.getString("artwork")
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: call.getString("title") ?? "",
            MPMediaItemPropertyArtist: call.getString("artist") ?? "",
            MPMediaItemPropertyAlbumTitle: call.getString("album") ?? "",
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: 1.0,
        ]
        if duration > 0 { info[MPMediaItemPropertyPlaybackDuration] = duration } else { info[MPNowPlayingInfoPropertyIsLiveStream] = true }
        DispatchQueue.main.async {
            let center = MPRemoteCommandCenter.shared()
            for command in [center.playCommand, center.pauseCommand, center.togglePlayPauseCommand] { command.isEnabled = true }
            center.nextTrackCommand.isEnabled = actions.contains("nexttrack")
            center.previousTrackCommand.isEnabled = actions.contains("previoustrack")
            center.changePlaybackPositionCommand.isEnabled = actions.contains("seekto")
            if let cover = self.cover, cover.source == source { info[MPMediaItemPropertyArtwork] = cover.art }
            MPNowPlayingInfoCenter.default().nowPlayingInfo = info
            if let source, self.wanted != source { self.fetch(source) }
            self.wanted = source
            call.resolve()
        }
    }

    /** The cover, shown once it's there if it's still the song's. */
    private func fetch(_ source: String) {
        guard let url = URL(string: source) else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data, let image = UIImage(data: data) else { return }
            let art = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
            DispatchQueue.main.async {
                guard let self, self.wanted == source else { return }
                self.cover = (source, art)
                MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPMediaItemPropertyArtwork] = art
            }
        }.resume()
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.clearControls()
            call.resolve()
        }
    }

    private func clearControls() {
        let center = MPRemoteCommandCenter.shared()
        for command in [center.playCommand, center.pauseCommand, center.togglePlayPauseCommand, center.nextTrackCommand, center.previousTrackCommand, center.changePlaybackPositionCommand] as [MPRemoteCommand] { command.isEnabled = false }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    }
}

/**
 * CarPlay's lists and picks, passed to the web app (`lib/car.ts`), which answers from the active
 * server and plays through its queue. `CarPlaySceneDelegate` is the car's side.
 */
@objc(CarPlugin)
class CarPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "CarPlugin"
    let jsName = "Car"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "answer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "player", returnType: CAPPluginReturnPromise),
    ]
    /** The loaded plugin: nil until the app's page runs. */
    static weak var shared: CarPlugin?

    /** The page's answer: a list, or why there's none. `token` signs in to `origin`, for the covers. */
    struct Answer {
        var items: [[String: Any]] = []
        var error: String?
        var origin: String?
        var token: String?
    }
    /** What the car waits for, by request; on the main thread only. */
    private var pending: [String: (Answer) -> Void] = [:]
    /** The page starts, reaches the server and answers within this, or the car says it can't. */
    private static let patience: TimeInterval = 20

    override func load() {
        CarPlugin.shared = self
    }

    /** Asks the page for `event` (on the main thread), kept for it if it's still starting; `done` gets its answer, always. */
    private func ask(_ event: String, _ data: [String: Any], _ done: @escaping (Answer) -> Void) {
        let request = UUID().uuidString
        pending[request] = done
        notifyListeners(event, data: data.merging(["request": request]) { $1 }, retainUntilConsumed: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + CarPlugin.patience) { [weak self] in
            self?.pending.removeValue(forKey: request)?(Answer(error: "Lithium isn’t answering. Try again, or open it on your iPhone."))
        }
    }

    /** `parent`'s children. */
    func children(_ parent: String, _ done: @escaping (Answer) -> Void) {
        ask("children", ["parent": parent], done)
    }

    /** The driver picked `id`: answered once it plays, or with why it can't. */
    func play(_ id: String, _ done: @escaping (Answer) -> Void) {
        ask("play", ["id": id], done)
    }

    /** The playing artist's list (`artist:<id>`) and name, opened from the player. */
    private(set) var artist: (id: String, name: String)?
    /** The car's side opens the equalizer's presets. */
    var openEqualizer: (() -> Void)?

    /** The player's buttons, each left out when it doesn't apply, its Up next and its artist. */
    @objc func player(_ call: CAPPluginCall) {
        let shuffled = call.getBool("shuffled")
        let `repeat` = call.getString("repeat")
        let favorite = call.getBool("favorite")
        let equalizer = call.getBool("equalizer")
        let artist = call.getObject("artist").flatMap { node in (node["id"] as? String).map { (id: $0, name: node["title"] as? String ?? "") } }
        let next = call.getArray("queue")?.isEmpty == false
        DispatchQueue.main.async {
            let press = { (id: String) in { [weak self] in self?.notifyListeners("play", data: ["id": id]) ?? () } }
            let button = { (symbol: String, on: Bool, action: @escaping () -> Void) -> CPNowPlayingButton in
                let button = CPNowPlayingImageButton(image: UIImage(systemName: symbol) ?? UIImage()) { _ in action() }
                button.isSelected = on
                return button
            }
            var buttons: [CPNowPlayingButton] = []
            if let shuffled { buttons.append(button("shuffle", shuffled, press("shuffle"))) }
            if let favorite { buttons.append(button(favorite ? "heart.fill" : "heart", favorite, press("favorite"))) }
            if let equalizer { buttons.append(button("slider.vertical.3", equalizer) { [weak self] in self?.openEqualizer?() }) }
            if let `repeat` { buttons.append(button(`repeat` == "one" ? "repeat.1" : "repeat", `repeat` != "off", press("repeat"))) }
            self.artist = artist
            let player = CPNowPlayingTemplate.shared
            player.updateNowPlayingButtons(buttons)
            player.isUpNextButtonEnabled = next
            player.isAlbumArtistButtonEnabled = artist != nil
            call.resolve()
        }
    }

    @objc func answer(_ call: CAPPluginCall) {
        let request = call.getString("request") ?? ""
        let answer = Answer(items: call.options["items"] as? [[String: Any]] ?? [], error: call.getString("error"), origin: call.getString("origin"), token: call.getString("token"))
        DispatchQueue.main.async {
            self.pending.removeValue(forKey: request)?(answer)
            call.resolve()
        }
    }
}

/** CarPlay: Lithium's music as tabs (Recently played, Playlists, Artists, Radios), then Now Playing. */
class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate, CPTabBarTemplateDelegate, CPNowPlayingTemplateObserver {
    private var interface: CPInterfaceController?
    private static let icons = ["recent": "clock", "playlists": "music.note.list", "artists": "music.mic", "radios": "dot.radiowaves.left.and.right"]

    func templateApplicationScene(_ scene: CPTemplateApplicationScene, didConnect interfaceController: CPInterfaceController) {
        interface = interfaceController
        // The lists come from the app's page: started here when the car opens the app before the phone does.
        PageWindow.car = UIWindow(frame: UIScreen.main.bounds)
        CPNowPlayingTemplate.shared.upNextTitle = "Up Next"
        CPNowPlayingTemplate.shared.add(self)
        CarPlugin.shared?.openEqualizer = { [weak self] in self?.open("equalizer", titled: "Equalizer") }
        start()
    }

    func templateApplicationScene(_ scene: CPTemplateApplicationScene, didDisconnectInterfaceController interfaceController: CPInterfaceController) {
        interface = nil
        CPNowPlayingTemplate.shared.remove(self)
        PageWindow.settle(onPhone: true)
        PageWindow.car = nil
    }

    func nowPlayingTemplateUpNextButtonTapped(_ nowPlayingTemplate: CPNowPlayingTemplate) {
        open("queue", titled: "Up Next")
    }

    func nowPlayingTemplateAlbumArtistButtonTapped(_ nowPlayingTemplate: CPNowPlayingTemplate) {
        guard let artist = CarPlugin.shared?.artist else { return }
        open(artist.id, titled: artist.name)
    }

    /** `parent`'s list, over what shows. */
    private func open(_ parent: String, titled title: String) {
        let list = CPListTemplate(title: title, sections: [])
        fill(list, with: parent)
        interface?.pushTemplate(list, animated: true, completion: nil)
    }

    /** The tabs; a message with "Try again" while there's no server to list. */
    private func start() {
        let waiting = CPListTemplate(title: "Lithium", sections: [])
        waiting.emptyViewSubtitleVariants = ["Loading…"]
        interface?.setRootTemplate(waiting, animated: false, completion: nil)
        CarPlugin.shared?.children("root") { [weak self] answer in
            guard let self else { return }
            if let error = answer.error { return self.show(error, in: waiting) { [weak self] in self?.start() } }
            let tabs = answer.items.prefix(CPTabBarTemplate.maximumTabCount).map { node -> CPListTemplate in
                let id = node["id"] as? String ?? ""
                let title = node["title"] as? String ?? ""
                let tab = CPListTemplate(title: title, sections: [])
                // Four tabs share the width of a small car screen.
                tab.tabTitle = id == "recent" ? "Recent" : title
                tab.tabImage = CarPlaySceneDelegate.icons[id].flatMap { UIImage(systemName: $0) }
                tab.userInfo = id
                return tab
            }
            let bar = CPTabBarTemplate(templates: tabs)
            bar.delegate = self
            self.interface?.setRootTemplate(bar, animated: false, completion: nil)
        }
    }

    /** A tab read each time it's opened: what was played lately changes as one drives. */
    func tabBarTemplate(_ tabBarTemplate: CPTabBarTemplate, didSelect selectedTemplate: CPTemplate) {
        guard let tab = selectedTemplate as? CPListTemplate, let id = tab.userInfo as? String else { return }
        fill(tab, with: id)
    }

    /** Reads `parent`'s children into `template`. */
    private func fill(_ template: CPListTemplate, with parent: String) {
        if template.sections.isEmpty { template.emptyViewSubtitleVariants = ["Loading…"] }
        CarPlugin.shared?.children(parent) { [weak self, weak template] answer in
            guard let self, let template else { return }
            if let error = answer.error { return self.show(error, in: template) { [weak self, weak template] in template.map { self?.fill($0, with: parent) } } }
            template.emptyViewTitleVariants = ["Nothing here yet"]
            template.emptyViewSubtitleVariants = []
            let rows = answer.items.prefix(CPListTemplate.maximumItemCount).map { self.row($0, answer) }
            template.updateSections(rows.isEmpty ? [] : [CPListSection(items: Array(rows))])
        }
    }

    private func show(_ error: String, in template: CPListTemplate, retry: @escaping () -> Void) {
        let again = CPListItem(text: "Try again", detailText: error)
        again.handler = { _, done in
            retry()
            done()
        }
        template.updateSections([CPListSection(items: [again])])
    }

    private func row(_ node: [String: Any], _ answer: CarPlugin.Answer) -> CPListItem {
        let id = node["id"] as? String ?? ""
        let title = node["title"] as? String ?? ""
        let row = CPListItem(text: title, detailText: node["subtitle"] as? String)
        if let artwork = (node["artwork"] as? String).flatMap({ URL(string: $0) }) {
            // Until it loads, and if it can't: the rows keep their place.
            row.setImage(UIImage(systemName: "music.note"))
            load(artwork, answer) { row.setImage($0) }
        }
        // The preset in use.
        if node["current"] as? Bool ?? false { row.setAccessoryImage(UIImage(systemName: "checkmark")) }
        if node["browsable"] as? Bool ?? false {
            row.accessoryType = .disclosureIndicator
            row.handler = { [weak self] _, done in
                defer { done() }
                self?.open(id, titled: title)
            }
        } else {
            // The row shows it's busy until `done`.
            row.handler = { [weak self] _, done in
                guard let plugin = CarPlugin.shared else { return done() }
                plugin.play(id) { answer in
                    done()
                    if let error = answer.error {
                        let close = CPAlertAction(title: "OK", style: .cancel) { _ in self?.interface?.dismissTemplate(animated: true, completion: nil) }
                        self?.interface?.presentTemplate(CPAlertTemplate(titleVariants: [error], actions: [close]), animated: true, completion: nil)
                    } else if let interface = self?.interface, interface.topTemplate != CPNowPlayingTemplate.shared {
                        // A list opened from the player goes back to it: CarPlay refuses a template already in its stack.
                        if interface.templates.contains(CPNowPlayingTemplate.shared) {
                            interface.pop(to: CPNowPlayingTemplate.shared, animated: true, completion: nil)
                        } else {
                            interface.pushTemplate(CPNowPlayingTemplate.shared, animated: true, completion: nil)
                        }
                    }
                }
            }
        }
        return row
    }

    /** A cover, signed in on the server's own addresses only: other sites' pictures never get its token. */
    private func load(_ url: URL, _ answer: CarPlugin.Answer, _ done: @escaping (UIImage) -> Void) {
        var request = URLRequest(url: url)
        if let origin = answer.origin, let token = answer.token, url.absoluteString.hasPrefix(origin + "/") {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        URLSession.shared.dataTask(with: request) { data, _, _ in
            guard let data, let image = UIImage(data: data) else { return }
            DispatchQueue.main.async { done(image) }
        }.resume()
    }
}
