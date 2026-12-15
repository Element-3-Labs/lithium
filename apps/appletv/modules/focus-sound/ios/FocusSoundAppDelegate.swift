import ExpoModulesCore
import ObjectiveC
import UIKit

/**
 * Lithium's navigation tick (web lib/navSound.ts) as tvOS's own focus sound: tvOS plays it with each
 * focus move, in step with it, in place of its click (and not at all when Navigation Clicks is off in
 * the TV's settings). The app's switch (Settings → Appearance) writes `navSound` to the user defaults.
 */
public class FocusSoundAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    #if os(tvOS)
      FocusSound.install()
      HeldArrows.install()
    #endif
    return true
  }
}

#if os(tvOS)
  enum FocusSound {
    static let tick = UIFocusSoundIdentifier("computer.lithium.tick")

    /// Registers the tick and answers every view's and screen's "which sound" with it (or none).
    static func install() {
      guard let url = Bundle.main.url(forResource: "tick", withExtension: "wav") else { return }
      UIFocusSystem.register(url, forSoundIdentifier: tick)
      let answer: @convention(block) (AnyObject, UIFocusUpdateContext) -> NSString = { _, _ in
        let off = UserDefaults.standard.string(forKey: "navSound") == "off"
        return (off ? UIFocusSoundIdentifier.none : tick).rawValue as NSString
      }
      let selector = #selector(UIFocusEnvironment.soundIdentifierForFocusUpdate(in:))
      let imp = imp_implementationWithBlock(answer)
      // The focus engine asks the newly focused view, then its ancestors: every one answers the same.
      for type in [UIView.self, UIViewController.self] {
        // Added to the class (an inherited or missing answer), else its own answer is replaced.
        if !class_addMethod(type, selector, imp, "@@:@"), let own = class_getInstanceMethod(type, selector) {
          method_setImplementation(own, imp)
        }
      }
    }
  }
#endif
