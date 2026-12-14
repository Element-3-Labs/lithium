## Purpose

In the phone and tablet apps, pressing a control gives a light tap felt in the hand, like the system's own apps. Each device can turn this off from Appearance.

## ADDED Requirements

### Requirement: A light tap on every control
In the iOS app (iPhone, iPad) and in the Android app on a phone or tablet, each press on an enabled control SHALL give one light tap. A control is:
- a button or switch,
- a checkbox or radio button,
- a tab or menu item,
- a choice in a list,
- a media tile,
- a link that opens a page.

A press on anything else SHALL give no tap: text, images that are not tiles, empty space, scrolling.

A disabled control SHALL give no tap.

On iOS, the tap SHALL be the system's light impact. On Android, it SHALL be a short vibration.

#### Scenario: Pressing a button
- **WHEN** haptic feedback is on and a person presses the Play button in the iPhone app
- **THEN** they feel one light tap

#### Scenario: Pressing a link that opens a page
- **WHEN** haptic feedback is on and a person presses an artist's name in the Android phone app
- **THEN** they feel one light tap, and the artist's page opens

#### Scenario: Pressing a media tile
- **WHEN** haptic feedback is on and a person presses a poster
- **THEN** they feel one light tap, as before this change

#### Scenario: Not a control
- **WHEN** a person presses a title's description text, or scrolls a list
- **THEN** they feel nothing

#### Scenario: Disabled control
- **WHEN** a person presses a disabled Save button
- **THEN** they feel nothing

### Requirement: Haptic feedback switch in Appearance
Settings → Appearance → Look and feel SHALL have a **Haptic feedback** switch in the phone and tablet apps.

The switch:
- SHALL apply to this device only, like Navigation sound.
- SHALL be **on** by default.
- SHALL be kept across restarts.
- When turned off, SHALL stop every tap, the media tiles' included.
- When turned on, SHALL give one tap.

The card's summary SHALL name haptics when the switch is on.

The switch SHALL work by touch, keyboard and D-pad, with its name read by screen readers.

#### Scenario: On by default
- **WHEN** a person opens Appearance in the iPhone app for the first time
- **THEN** Haptic feedback is on, and pressing a control gives a tap

#### Scenario: Turned off
- **WHEN** a person turns Haptic feedback off, then presses buttons and posters
- **THEN** they feel nothing, and the switch is still off after the app restarts

#### Scenario: Turned on again
- **WHEN** a person turns Haptic feedback back on
- **THEN** they feel one tap at once, and controls tap again

### Requirement: Only where a device can vibrate
The Haptic feedback switch SHALL NOT be shown, and no tap SHALL be attempted, on a device without haptics:
- the Android app on a TV,
- the Tizen, webOS and Xbox apps,
- the desktop app,
- a web browser, including a phone browser,
- the Apple TV app.

#### Scenario: TV
- **WHEN** a person opens Appearance in the Android app on a TV
- **THEN** there is no Haptic feedback switch

#### Scenario: Browser
- **WHEN** a person opens Appearance in Chrome on a phone
- **THEN** there is no Haptic feedback switch, and pressing controls never vibrates
