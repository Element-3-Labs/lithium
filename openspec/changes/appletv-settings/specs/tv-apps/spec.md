## ADDED Requirements

### Requirement: Apple TV Who's watching? matches the web's
The Apple TV app's profile picker SHALL show "Who's watching?" and the account's family except whoever is in now, each as their photo or initial (the web's `UserAvatar xl`) with their name, focus starting on the first. A profile with a PIN SHALL open the web's keypad (the profile's avatar, "Enter <name>'s PIN", the entered-digit dots, keys 1 to 9, Delete last digit, 0 and OK, which needs 4 digits) with focus on "1", and "Choose someone else". A wrong PIN SHALL say "That PIN isn't right." Opening a profile SHALL replace this TV's session and start again at Home. With no profiles it SHALL say to add them in Settings → Profiles, and "Back to <name>" SHALL return.

#### Scenario: A profile with a PIN
- **WHEN** the person selects a profile that has a PIN
- **THEN** the keypad opens with focus on "1"

#### Scenario: A profile without a PIN
- **WHEN** the person selects a profile without a PIN
- **THEN** the TV opens that profile's Home

### Requirement: Apple TV settings match the web's TV mode
Settings SHALL have the web's frame: "Settings", the "Advanced settings" switch, the section links in the web's order (Account, Profiles for an account holder, Languages, Playback, Notifications, Appearance, Devices, Music apps, Servers), and each page's title and description. Settings SHALL be grouped in the web's cards, each showing its icon, name, where it applies and a one-line status, and opening to its settings. Each page SHALL offer the web's settings that apply on a TV, with its labels, in its order: Account (Profile, Privacy, Sign-in, Sign out), Profiles (the family, Add a profile, the profile editor), Languages (Your languages), Playback (Crossfade between songs and Equalizer, unavailable on tvOS with a reason), Notifications (What you get, for the person), Appearance (Navigation sound, Ratings, Sidebar), Devices (Signed in, Casting to this screen), Music apps (Sign-in details) and Servers (the server this TV knows). Agents & API SHALL NOT be offered. No setting or notification for admins SHALL appear.

#### Scenario: Turning the navigation sound off
- **WHEN** the person turns Navigation sound off in Appearance
- **THEN** moving the focus no longer ticks, on this TV

#### Scenario: Rearranging the sidebar
- **WHEN** the person moves a library up in Appearance → Sidebar
- **THEN** the sidebar shows it one place higher at once, and the person's other apps follow

### Requirement: Apple TV feedback form
"Request a feature" and "Declare an issue" SHALL open the web's feedback dialog, with its fields and words: a feature's Title and "What would it do for you?", an issue's "What happened?", "Your email" (filled with the account's), and for an issue "Include diagnostics" with "See what's sent". Send SHALL post to the app-feedback endpoint the web uses; an issue SHALL say its platform is "Apple TV" and its version the app's. Cancel SHALL close it without sending.

#### Scenario: Cancelling
- **WHEN** the person opens Declare an issue and selects Cancel
- **THEN** the dialog closes and nothing is sent
