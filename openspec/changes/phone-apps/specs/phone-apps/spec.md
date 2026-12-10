## ADDED Requirements

### Requirement: Phone and tablet apps run the web UI
An iOS app (iPhone, iPad) and the Android app on phones and tablets SHALL run the web UI build in a thin platform shell. They SHALL show the web UI's phone layout on a phone and its tablet or desktop layout on a tablet, chosen by screen width as in a browser, never TV mode. Every screen SHALL work by touch.

#### Scenario: iPhone layout
- **WHEN** a person opens the iOS app on an iPhone, signed in
- **THEN** they see the bottom tab bar and the same screens and labels as the web UI in a phone browser

#### Scenario: Android phone is not a TV
- **WHEN** the Android app starts on a phone
- **THEN** the web UI is not in TV mode, and touch works everywhere

#### Scenario: Same APK on a TV
- **WHEN** the same Android app starts on an Android TV
- **THEN** the web UI starts in TV mode, as before

### Requirement: Connecting to a server at home
The phone apps SHALL connect to a Lithium server by its address on the local network over plain HTTP, as well as over HTTPS. They SHALL sign in with a device token like the other app shells, and remember the server and the sign-in across restarts.

#### Scenario: Plain HTTP on the home network
- **WHEN** a person types `192.168.1.20` in the iOS app's server address
- **THEN** the app reaches `http://192.168.1.20:8730`, and its sign-in works

#### Scenario: Remembered
- **WHEN** the app is closed and opened again
- **THEN** it opens on Home, signed in to the same server

### Requirement: Music in the background with system controls
On the phone apps, music and radio SHALL keep playing when the screen locks or another app comes to the front. The system's media controls SHALL show the title, the artist, the artwork, the position and the duration of what plays: the lock screen and Control Center on iOS, the media notification and lock screen on Android. Play, pause, next, previous and seeking from those controls SHALL act on the app's player. A live station SHALL offer no seeking.

#### Scenario: Locked iPhone
- **WHEN** an album plays in the iOS app and the person locks the phone
- **THEN** the music keeps playing, and the lock screen shows the song, its artist and cover with play/pause, next and previous

#### Scenario: Next from the notification
- **WHEN** a person presses next in the Android media notification
- **THEN** the app plays the queue's next song, and the notification shows it

#### Scenario: Stopped
- **WHEN** the person stops the music in the app
- **THEN** the system's controls and the Android notification go away

### Requirement: Video playback on phones
On iOS, video SHALL play in the web player, which can go full screen, keep playing in Picture in Picture and play to AirPlay devices. On Android phones and tablets, video SHALL play in the app's native player, as on Android TV, with touch controls. Both SHALL start at the saved position and report progress.

#### Scenario: AirPlay from the iPhone
- **WHEN** a person plays a film in the iOS app and chooses an Apple TV in AirPlay
- **THEN** the film plays on the Apple TV, and the app shows it as playing there

#### Scenario: Resume on Android phone
- **WHEN** a person resumes an episode on an Android phone
- **THEN** the native player starts at the saved position, and progress is saved as it plays

### Requirement: Casting from phones
The iOS app SHALL offer AirPlay for music and video. The Android app SHALL offer Chromecast on phones and tablets as on TV. Both SHALL offer the server's speakers and DLNA devices, as the web UI does.

#### Scenario: Speaker from Android
- **WHEN** a person chooses a Sonos speaker in "Play on…" on an Android phone
- **THEN** the queue plays on the speaker, as from the web UI

### Requirement: Device names
In the person's signed-in devices, the phone apps SHALL be named for what they run on: "iPhone", "iPad", "Android phone" or "Android tablet". The Android app on a TV SHALL stay "Android TV".

#### Scenario: Devices list
- **WHEN** a person signs in from the iOS app on an iPad
- **THEN** their devices list shows the new device as "iPad"
