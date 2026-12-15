import UIKit

#if os(tvOS)
  /**
   * Holding Down, Left or Right on the remote, sent to the app as react-native-tvos's own `longDown`,
   * `longLeft` and `longRight` events (Down: the music bar's Play/Pause; Right: the queue; Left: the
   * sidebar). React Native's recognizers for them also follow touches, so on a Siri Remote with a
   * clickpad the thumb resting on the pad cancels the hold: these count presses only.
   */
  final class HeldArrows: NSObject, UIGestureRecognizerDelegate {
    static let shared = HeldArrows()
    static let arrows: [(UIPress.PressType, String)] = [(.downArrow, "longDown"), (.leftArrow, "longLeft"), (.rightArrow, "longRight")]

    /// Adds the recognizers to each window as it becomes key (the app's window doesn't exist at launch yet).
    static func install() {
      NotificationCenter.default.addObserver(forName: UIWindow.didBecomeKeyNotification, object: nil, queue: .main) { note in
        guard let window = note.object as? UIWindow else { return }
        for (press, event) in arrows {
          let name = "computer.lithium.\(event)"
          if (window.gestureRecognizers ?? []).contains(where: { $0.name == name }) { continue }
          let hold = UILongPressGestureRecognizer(target: shared, action: #selector(held(_:)))
          hold.name = name
          hold.allowedPressTypes = [NSNumber(value: press.rawValue)]
          hold.allowedTouchTypes = []
          // Once it's a hold, the press is taken from the focus engine: holding an arrow otherwise keeps
          // moving focus, and could carry it off what the hold just focused.
          hold.cancelsTouchesInView = true
          hold.delegate = shared
          window.addGestureRecognizer(hold)
        }
      }
    }

    @objc func held(_ hold: UILongPressGestureRecognizer) {
      let action: Int
      switch hold.state {
      case .began: action = 0
      case .ended: action = 1
      default: return
      }
      guard let event = hold.name?.replacingOccurrences(of: "computer.lithium.", with: "") else { return }
      // RCTTVNavigationEventNotification: what RCTTVRemoteHandler posts and the JS `useTVEventHandler` receives.
      NotificationCenter.default.post(name: Notification.Name("RCTTVNavigationEventNotification"), object: ["eventType": event, "eventKeyAction": action])
    }

    /// Alongside React Native's recognizers and the focus engine, never instead of them.
    func gestureRecognizer(_: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith _: UIGestureRecognizer) -> Bool { true }
  }
#endif
