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
class PageSlidePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PageSlidePlugin"
    let jsName = "PageSlide"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "cover", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
    ]
    /** The screen as it was, over the web view until the slide. */
    private var shot: UIView?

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
