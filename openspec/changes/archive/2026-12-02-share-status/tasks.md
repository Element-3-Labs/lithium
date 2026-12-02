## 1. Share status
- [x] 1.1 `Health` per share in `Shares` (answered, failed with why, checking; `state()`), recorded where connections open and in `with`, every share call's path; `share.status` on a change of state
- [x] 1.2 `NetworkShare.status`, `POST /network-shares/{id}/check`, a check of every share at start, a new share counted as answered
- [x] 1.3 The page: a status line (dot and words), the libraries using it, Check now; live by the event
- [x] 1.4 Tests: state transitions (unit); a closed port goes offline with why, and needs signing in; Samba share online after a check, offline when paused (`LITHIUM_SMB_TESTS=1`); the status words (vitest); checked in a browser against a Samba container
