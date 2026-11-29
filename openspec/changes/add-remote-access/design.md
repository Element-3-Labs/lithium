## Decisions

### Endpoint

`Endpoint::builder(presets::N0)` sets:
- `.secret_key(SecretKey::from_bytes(identity))`;
- `.alpns(vec![b"lithium/1"])`;
- `.relay_mode(Custom(url) | Default)`.

The N0 preset brings the default relays and pkarr publish/resolve through n0's DNS, which is how a server is dialed by key alone. iroh's z-base-32 form of the key (`to_z32`) is the same text Lithium already shows.

Tests build endpoints with `presets::Minimal`, relays disabled, bound to `127.0.0.1:0`, and dial with explicit addresses, so tests never touch the network.

### HTTP over QUIC streams

For each accepted connection, the server reads `conn.remote_id()` once, then loops on `accept_bi()`. Each stream pair is joined into one `AsyncRead + AsyncWrite` (`tokio::io::join`), wrapped in `hyper_util::rt::TokioIo`, and served with `hyper::server::conn::http1` using a service that:
1. inserts `RemotePeer(<z32 key>)` into the request's extensions;
2. calls the axum router.

The router is the same one served over TCP. LAN-only features keep working, since they check auth and not the transport.

The client opens one bi-stream per request, performs an http1 handshake, and sends the request. Connections are not pooled (server-to-server calls are rare).

`shortcut:` one QUIC connection per request; a pool per peer would save handshakes for chatty clients.

### Lifecycle

`Remote` holds the endpoint and the accept task.
- `start` binds and spawns the accept loop.
- `stop` closes the endpoint and aborts the task.
- A settings change runs stop then start.
- A failure to bind is reported in the status, and the server keeps running without remote access.

### Status

- `node_id`;
- `relay`: the home relay URL from the endpoint's address;
- `addresses`: the direct IP addresses;
- `port_mapped`: true when a direct address is the mapped public one, as reported by the port mapper;
- `online`: true once the relay connection is up;
- `error`.
