## ADDED Requirements

### Requirement: Asking signed-in devices
`POST /api/v1/auth/requests` with a username or email and an optional device name SHALL answer `202` with a request id, a one-time poll secret, a two-digit code and an expiry, the same way whether or not the account exists. When the account exists, is a local account and the method is on, the server SHALL send the request to every live session of that account (for a kids profile, to every live session of the server's admins instead), with the requesting device's name, its IP address and three numbers, one of them the code.

#### Scenario: No account
- **WHEN** someone asks for "nobody"
- **THEN** the reply is `202` with the same fields as for a real account, and no device is asked

#### Scenario: Kids profile
- **WHEN** a request is made for a kids profile
- **THEN** only admins' devices are asked, and the kid's own devices are not

### Requirement: Approving with the matching code
A device asked SHALL approve only by choosing the number shown on the requesting device (`POST /api/v1/auth/requests/{id}/approve` with that number). A wrong number SHALL deny the request and count as a failed sign-in for that account. Deny (`POST …/deny`) SHALL end the request. Only sessions of the asked account (or admins, for a kids profile) SHALL be able to answer (`404` otherwise).

#### Scenario: Wrong number
- **WHEN** the person picks a number that isn't on the new device's screen
- **THEN** the request is denied, and the new device says so

#### Scenario: Someone else's request
- **WHEN** a session of another account tries to approve a request
- **THEN** the server responds `404`

### Requirement: Handing over the session
On approval the server SHALL create a device session for the account, named after the requesting device, and give it once, through `POST /api/v1/auth/requests/{id}/wait` with the poll secret, as `/auth/login` does (token, user, session cookie). Without the poll secret nothing SHALL be returned. The wait SHALL hold up to 25 seconds before answering "pending".

#### Scenario: TV signs in
- **WHEN** a TV asks, and the person picks the TV's number on their phone
- **THEN** the TV is signed in as them, and the phone stays signed in

#### Scenario: Request id alone
- **WHEN** someone who knows the request id but not the poll secret waits on it
- **THEN** the server responds `404`

### Requirement: Limits
A request SHALL expire 2 minutes after it was made. An account SHALL have at most 3 open requests. An IP address SHALL make at most 10 requests in 15 minutes, then get `429` with `Retry-After`. Requests for an account under sign-in throttling SHALL not reach its devices.

#### Scenario: Spam
- **WHEN** one address sends an 11th request within 15 minutes
- **THEN** the server responds `429`, and no device is asked

#### Scenario: Nobody answers
- **WHEN** 2 minutes pass without an answer
- **THEN** the request expires, and waiting on it says so

### Requirement: Approval in device management
A session created by an approval SHALL record the name of the device that approved it and when, and device management SHALL show it.

#### Scenario: Seen in the list
- **WHEN** a TV signed in by approval from "Edgar's iPhone"
- **THEN** the device list shows the TV as approved from Edgar's iPhone, with the date
