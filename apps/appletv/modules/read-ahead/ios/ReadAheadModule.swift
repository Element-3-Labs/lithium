import ExpoModulesCore

/**
 * The read-ahead cache for the video player (`src/lib/readAhead.ts`): AVPlayer reads a converted
 * stream from 127.0.0.1, where `ReadAhead` keeps the next 10 minutes loaded from the server.
 */
public class ReadAheadModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReadAhead")
    /** The port the cache answers on, started (again) when it doesn't (0 if it can't listen). */
    AsyncFunction("start") { () -> Int in
      Int(ReadAhead.shared.start())
    }
    /** Seconds held past `position` (seconds in the stream) for that session. */
    Function("held") { (session: String, position: Double) -> Double in
      ReadAhead.shared.held(session: session, position: position)
    }
    /** `gone`: the server no longer has that session; `ended`: its stream is whole; `stale` and `due`: see `ReadAhead.state`. */
    Function("state") { (session: String) -> [String: Bool] in
      let state = ReadAhead.shared.state(session: session)
      return ["gone": state.gone, "ended": state.ended, "stale": state.stale, "due": state.due]
    }
    /** `failed`: files its player didn't get; `idle`: seconds since it last asked for one. */
    Function("answers") { (session: String) -> [String: Double] in
      let answers = ReadAhead.shared.answers(session: session)
      return ["failed": Double(answers.failed), "idle": answers.idle]
    }
    /** The player closed: that session's files go. */
    Function("stop") { (session: String) in
      ReadAhead.shared.stop(session: session)
    }
  }
}
