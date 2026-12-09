## ADDED Requirements

### Requirement: Profile menu order and the About page
The profile menu SHALL list, from the top: "About {app version}"; the servers the person manages (under "Servers you manage", only for owners and admins); Settings, Customize the sidebar, Offline and Your other apps when they apply; Request a feature and Declare an issue; and Switch profile last, when other profiles exist.

"About {app version}" SHALL open the About page, which shows the app's version, the commit and time it was built, the platform it runs on and its build mode; each signed-in server's version and OS (or that it can't be reached); and links to what's new in this version, the source code and the license. Opened with the keyboard or a remote, the page SHALL focus its first link.

#### Scenario: Servers first, Switch profile last
- **WHEN** an owner whose account has other profiles opens the profile menu
- **THEN** the first item is "About 0.5.2", then their server under "Servers you manage", and the last is Switch profile

#### Scenario: About shows the build
- **WHEN** a person chooses "About 0.5.2" in the profile menu
- **THEN** the About page opens, showing version 0.5.2, the build's commit and time, the platform, and each signed-in server with its version
