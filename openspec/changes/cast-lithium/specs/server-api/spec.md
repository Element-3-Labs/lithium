## MODIFIED Requirements

### Requirement: Real-time event stream
The server SHALL accept WebSocket connections at `/api/v1/events`. On connect it SHALL send a `hello` message with the server version and server ID.

It SHALL then deliver every server event to every connected client as a JSON text message of the form `{"type": <string>, "data": <object>}`, except **targeted** events. A targeted event SHALL be delivered only to the connections of the device sessions it names (casting commands and state, see `casting`), and to no other client.

A client MAY send `{"type": "receiver", "data": {"name": <string>}}` to announce that its device accepts casting, and `{"type": "receiver", "data": null}` to withdraw it. The announcement lasts while the connection is open.

The server SHALL send pings so idle connections stay open. A client that cannot keep up SHALL NOT slow down other clients or the server: the server SHALL close that client's connection once its backlog exceeds a fixed limit, and the client is expected to reconnect.

#### Scenario: Hello on connect
- **WHEN** a client opens a WebSocket to `/api/v1/events`
- **THEN** the first message it receives is `{"type": "hello", "data": {"version": ..., "server_id": ...}}`

#### Scenario: Broadcast to all clients
- **WHEN** two clients are connected and the server publishes an event
- **THEN** both clients receive that event

#### Scenario: Targeted event
- **WHEN** two devices are connected and the server publishes an event targeted at the first device's session
- **THEN** only the first device receives it

#### Scenario: Slow client
- **WHEN** a connected client stops reading messages while events keep being published
- **THEN** other clients keep receiving events without delay
