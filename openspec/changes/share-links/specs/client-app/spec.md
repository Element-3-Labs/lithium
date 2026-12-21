## ADDED Requirements

### Requirement: Links to pages
The apps SHALL offer a link to a title (any kind), a person, a playlist (not Favorites or Later) or a collection, in the page's or the item's menu, when the server's address can be reached from outside the home. The link SHALL be `https://lithium.stream/open#<address><path>`, where `<path>` names the server by its key. On a TV the action SHALL show the link as a QR code instead of copying it.

#### Scenario: A server reached by its own domain
- **WHEN** a person signed in to `https://media.example.com` chooses "Copy link" on a film
- **THEN** the clipboard holds `https://lithium.stream/open#https://media.example.com/title/s-<key>-<id>` and a "Link copied" notice shows

#### Scenario: A server reached at a home address
- **WHEN** the server's address is a local name or a private IP (`localhost`, `den.local`, `192.168.1.10`, a Tailscale `100.64/10` address)
- **THEN** no link action shows

#### Scenario: On a TV
- **WHEN** a person on a TV chooses "Share link…"
- **THEN** a dialog shows the link as a QR code and as text

### Requirement: Opening a link
`lithium.stream/open` SHALL open the Lithium app where it's installed, and otherwise send the browser on to the page on its server. It SHALL load no analytics, and it SHALL NOT redirect anywhere when the address isn't a Lithium page. The apps SHALL open the page on a server the device is signed in to. For another server, they SHALL open Connect with its address, then sign-in, then the page.

#### Scenario: No app installed
- **WHEN** a browser without the Lithium app opens a link
- **THEN** it lands on the page at the server's address

#### Scenario: Not a Lithium page
- **WHEN** the part after `#` isn't an http(s) address of a Lithium page
- **THEN** the page says the link doesn't open a Lithium page and stays

#### Scenario: Signed in elsewhere
- **WHEN** the app opens a link to a server it isn't signed in to
- **THEN** Connect opens with the address filled in, and after sign-in the page opens
