import UIKit
import WebKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = MainViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

// The app's own native code lives in this file: the Xcode project lists its files by hand, and `cap sync` rewrites it.

/** Capacitor's view controller, with the app's plugins (and, in the simulator, a test sign-in). */
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PageSlidePlugin())
        bridge?.registerPluginInstance(HapticPlugin())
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
