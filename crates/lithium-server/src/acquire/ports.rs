//! Opens the torrent port on the router (UPnP) so peers can reach this server, and says how it went.

use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

use igd_next::{AddPortError, PortMappingProtocol, SearchOptions};
use serde::Serialize;
use utoipa::ToSchema;

/// How long the router keeps a forward; it is renewed at half that.
pub const LEASE: Duration = Duration::from_secs(3600);
/// How many other ports to try when the router says ours is taken.
pub const MAX_MOVES: u32 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PortState {
    /// Not asked yet.
    Checking,
    /// The router forwards the port.
    Open,
    /// The router said no (see `detail`).
    Refused,
    /// No UPnP router answered.
    NoRouter,
    /// UPnP is turned off.
    Off,
}

/// The torrent port, and whether peers can reach it through the router.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct PortStatus {
    pub port: u16,
    pub state: PortState,
    /// Why the router refused, or why no router was found.
    pub detail: Option<String>,
    /// The router's public address, when it says.
    pub external_ip: Option<String>,
}

impl PortStatus {
    pub fn new(port: u16, state: PortState) -> Self {
        Self {
            port,
            state,
            detail: None,
            external_ip: None,
        }
    }
}

/// One attempt's result.
#[derive(Debug)]
pub enum Outcome {
    Open(Option<IpAddr>),
    /// Another device has this port on the router.
    Taken,
    Refused(String),
    NoRouter(String),
}

/// Asks the router to forward `port` (TCP and UDP) to this machine, with a permanent lease when the
/// router accepts only those.
pub async fn forward(port: u16) -> Outcome {
    let mut options = SearchOptions::default();
    options.timeout = Some(Duration::from_secs(5));
    let gateway = match igd_next::aio::tokio::search_gateway(options).await {
        Ok(gateway) => gateway,
        Err(e) => return Outcome::NoRouter(e.to_string()),
    };
    let local = match local_ip(gateway.addr) {
        Ok(ip) => SocketAddr::new(ip, port),
        Err(e) => return Outcome::NoRouter(format!("no route to the router: {e}")),
    };
    for protocol in [PortMappingProtocol::TCP, PortMappingProtocol::UDP] {
        let add = |lease: u32| gateway.add_port(protocol, port, local, lease, "Lithium");
        let mut result = add(LEASE.as_secs() as u32).await;
        if matches!(result, Err(AddPortError::OnlyPermanentLeasesSupported)) {
            result = add(0).await;
        }
        match result {
            Ok(()) => {}
            Err(AddPortError::PortInUse) => return Outcome::Taken,
            Err(e) => return Outcome::Refused(e.to_string()),
        }
    }
    Outcome::Open(gateway.get_external_ip().await.ok())
}

/// This machine's address on the router's network.
fn local_ip(gateway: SocketAddr) -> std::io::Result<IpAddr> {
    let socket = std::net::UdpSocket::bind(("0.0.0.0", 0))?;
    socket.connect(gateway)?;
    Ok(socket.local_addr()?.ip())
}

/// What to do after an attempt: the status to show, whether to move to another port, and when to
/// try again.
pub fn next(port: u16, outcome: Outcome, moves: u32) -> (PortStatus, bool, Duration) {
    let status = |state, detail: Option<String>| PortStatus {
        detail,
        ..PortStatus::new(port, state)
    };
    match outcome {
        Outcome::Open(ip) => (
            PortStatus {
                external_ip: ip.map(|ip| ip.to_string()),
                ..status(PortState::Open, None)
            },
            false,
            LEASE / 2,
        ),
        Outcome::Taken if moves < MAX_MOVES => {
            (status(PortState::Checking, None), true, Duration::ZERO)
        }
        Outcome::Taken => (
            status(
                PortState::Refused,
                Some("another device on your network uses this port".into()),
            ),
            false,
            Duration::from_secs(600),
        ),
        Outcome::Refused(why) => (
            status(PortState::Refused, Some(why)),
            false,
            Duration::from_secs(600),
        ),
        Outcome::NoRouter(why) => (
            status(PortState::NoRouter, Some(why)),
            false,
            Duration::from_secs(600),
        ),
    }
}

/// A free port to move to (high range, free on this machine).
pub fn free_port(avoid: u16) -> Option<u16> {
    let seed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.subsec_nanos());
    (0..50u32)
        .map(|i| 49152 + ((seed.wrapping_add(i * 7919)) % 16000) as u16)
        .find(|&p| p != avoid && std::net::TcpListener::bind(("0.0.0.0", p)).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decides_what_to_do_after_an_attempt() {
        let (status, moving, again) = next(6881, Outcome::Open(Some([1, 2, 3, 4].into())), 0);
        assert_eq!(
            (status.state, status.external_ip.as_deref(), moving),
            (PortState::Open, Some("1.2.3.4"), false)
        );
        assert_eq!(again, LEASE / 2);
        // Taken: move, until the moves run out.
        assert!(next(6881, Outcome::Taken, 0).1);
        let (status, moving, _) = next(6881, Outcome::Taken, MAX_MOVES);
        assert_eq!((status.state, moving), (PortState::Refused, false));
        let (status, ..) = next(6881, Outcome::Refused("not authorized".into()), 0);
        assert_eq!(
            (status.state, status.detail.as_deref()),
            (PortState::Refused, Some("not authorized"))
        );
        assert_eq!(
            next(6881, Outcome::NoRouter("timeout".into()), 0).0.state,
            PortState::NoRouter
        );
    }

    #[test]
    fn finds_a_free_port() {
        let port = free_port(6881).unwrap();
        assert!((49152..65152).contains(&port));
    }
}
