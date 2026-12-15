import UIKit

#if os(tvOS)
  /**
   * Holding Down on the remote, sent to the app as react-native-tvos's own `longDown` event (MusicPlayer
   * focuses the music bar's Play/Pause). React Native's recognizer for it also follows touches, so on a
   * Siri Remote with a clickpad the thumb resting on the pad cancels the hold: this one counts presses only.
   */
  final class HoldDown: NSObject, UIGestureRecognizerDelegate {
    static let shared = HoldDown()
    static let name = "computer.lithium.holdDown"

    /// Adds the recognizer to each window as it becomes key (the app's window doesn't exist at launch yet).
    static func install() {
      NotificationCenter.default.addObserver(forName: UIWindow.didBecomeKeyNotification, object: nil, queue: .main) { note in
        guard let window = note.object as? UIWindow, !(window.gestureRecognizers ?? []).contains(where: { $0.name == name }) else { return }
        let hold = UILongPressGestureRecognizer(target: shared, action: #selector(held(_:)))
        hold.name = name
        hold.allowedPressTypes = [NSNumber(value: UIPress.PressType.downArrow.rawValue)]
        hold.allowedTouchTypes = []
        // Once it's a hold, the press is taken from the focus engine: holding an arrow otherwise keeps
        // moving focus, and could carry it off the Play/Pause the hold just focused.
        hold.cancelsTouchesInView = true
        hold.delegate = shared
        window.addGestureRecognizer(hold)
      }
    }

    @objc func held(_ hold: UILongPressGestureRecognizer) {
      let action: Int
      switch hold.state {
      case .began: action = 0
      case .ended: action = 1
      default: return
      }
      // RCTTVNavigationEventNotification: what RCTTVRemoteHandler posts and the JS `useTVEventHandler` receives.
      NotificationCenter.default.post(name: Notification.Name("RCTTVNavigationEventNotification"), object: ["eventType": "longDown", "eventKeyAction": action])
    }

    /// Alongside React Native's recognizers and the focus engine, never instead of them.
    func gestureRecognizer(_: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith _: UIGestureRecognizer) -> Bool { true }
  }
#endif
