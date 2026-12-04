//! Nearby devices: Lithium apps on the same network find each other and hand servers over.
//!
//! The app announces `_lithium-app._tcp` over mDNS and answers two requests on a small LAN
//! listener: `GET /offer` (its device name and server names, never tokens) and `POST /request`
//! (another device asks for the servers with a 4-digit code). A request waits until the person
//! accepts or declines it in this app's window; only then is the bundle (minted by the web UI)
//! returned to that requester. It also browses for servers (`_lithium._tcp`) and other apps.

use std::collections::HashMap;
use std::io::Read;
use std::net::IpAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{SyncSender, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tiny_http::{Header, Method, Request, Response, Server};

const APP_TYPE: &str = "_lithium-app._tcp.local.";
const SERVER_TYPE: &str = "_lithium._tcp.local.";
/// How long a request waits for the person to accept it.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_BODY: u64 = 4096;

/// What this app tells others: its name and its servers' names.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Offer {
    pub device: String,
    pub servers: Vec<String>,
}

/// A request from another device, shown to the person here.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Incoming {
    pub id: u64,
    pub device: String,
    pub code: String,
}

/// What the app's window is told: a new request, or one that expired unanswered (close its prompt).
#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    Request(Incoming),
    Expired(u64),
}

/// Another app, or a server, found on the network.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Found {
    pub name: String,
    /// `http://ip:port`
    pub url: String,
    /// Servers only: their public key.
    pub key: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Snapshot {
    pub device: String,
    /// This computer's address on the home network, for servers it runs (`localhost` reaches nobody else).
    pub address: Option<String>,
    pub apps: Vec<Found>,
    pub servers: Vec<Found>,
}

#[derive(Deserialize)]
struct RequestBody {
    device: String,
    code: String,
}

struct Inner {
    offer: Mutex<Offer>,
    pending: Mutex<HashMap<u64, SyncSender<Option<Value>>>>,
    apps: Mutex<HashMap<String, Found>>,
    servers: Mutex<HashMap<String, Found>>,
    next: AtomicU64,
    /// This app's mDNS instance, to leave itself out of the apps it finds.
    instance: String,
    notify: Box<dyn Fn(Event) + Send + Sync>,
}

/// The running service; dropping it doesn't stop it (it lives as long as the app).
#[derive(Clone)]
pub struct Nearby {
    inner: Arc<Inner>,
    #[cfg(test)]
    port: u16,
    _daemon: Option<ServiceDaemon>,
}

impl Nearby {
    /// Starts listening and announcing. `notify` is told of each incoming request and each expiry.
    /// A network without multicast still gets a working listener; the lists stay empty.
    pub fn start(
        device: &str,
        notify: impl Fn(Event) + Send + Sync + 'static,
    ) -> std::io::Result<Self> {
        let server = Server::http("0.0.0.0:0").map_err(std::io::Error::other)?;
        let port = server
            .server_addr()
            .to_ip()
            .map(|a| a.port())
            .unwrap_or_default();
        let instance = format!("{} {:04x}", clean(device), rand_suffix());
        let inner = Arc::new(Inner {
            offer: Mutex::new(Offer {
                device: device.to_owned(),
                servers: Vec::new(),
            }),
            pending: Mutex::default(),
            apps: Mutex::default(),
            servers: Mutex::default(),
            next: AtomicU64::new(1),
            instance: instance.clone(),
            notify: Box::new(notify),
        });
        let listener = Arc::clone(&inner);
        std::thread::spawn(move || serve(server, listener));
        let daemon = announce_and_browse(&inner, &instance, port).ok();
        Ok(Self {
            inner,
            #[cfg(test)]
            port,
            _daemon: daemon,
        })
    }

    #[cfg(test)]
    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn set_offer(&self, offer: Offer) {
        *self.inner.offer.lock().expect("offer lock") = offer;
    }

    /// Accepts (with the servers to send) or declines (`None`) an incoming request.
    pub fn answer(&self, id: u64, bundle: Option<Value>) -> bool {
        match self.inner.pending.lock().expect("pending lock").remove(&id) {
            Some(sender) => sender.try_send(bundle).is_ok(),
            None => false,
        }
    }

    pub fn state(&self) -> Snapshot {
        let sorted = |map: &Mutex<HashMap<String, Found>>| {
            let mut list: Vec<Found> = map.lock().expect("found lock").values().cloned().collect();
            list.sort_by(|a, b| a.name.cmp(&b.name));
            list
        };
        Snapshot {
            device: self.inner.offer.lock().expect("offer lock").device.clone(),
            address: lan_address().map(|ip| ip.to_string()),
            apps: sorted(&self.inner.apps),
            servers: sorted(&self.inner.servers),
        }
    }
}

/// mDNS instance names: letters, digits, spaces and dashes, at most 40 characters.
fn clean(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-')
        .take(40)
        .collect();
    if cleaned.trim().is_empty() {
        "Lithium".into()
    } else {
        cleaned.trim().to_owned()
    }
}

fn rand_suffix() -> u16 {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0);
    (nanos ^ std::process::id()) as u16
}

fn announce_and_browse(
    inner: &Arc<Inner>,
    instance: &str,
    port: u16,
) -> Result<ServiceDaemon, mdns_sd::Error> {
    let daemon = ServiceDaemon::new()?;
    let host = format!("{}.local.", instance.replace(' ', "-"));
    let device = inner.offer.lock().expect("offer lock").device.clone();
    let info = ServiceInfo::new(
        APP_TYPE,
        instance,
        &host,
        "",
        port,
        [("name", device.as_str())].as_slice(),
    )?
    .enable_addr_auto();
    daemon.register(info)?;
    for (kind, apps) in [(APP_TYPE, true), (SERVER_TYPE, false)] {
        let events = daemon.browse(kind)?;
        let inner = Arc::clone(inner);
        std::thread::spawn(move || {
            while let Ok(event) = events.recv() {
                let map = if apps { &inner.apps } else { &inner.servers };
                match event {
                    ServiceEvent::ServiceResolved(found) => {
                        let fullname = found.get_fullname().to_owned();
                        if apps && fullname.starts_with(&format!("{}.", inner.instance)) {
                            continue;
                        }
                        let Some(ip) = pick_address(
                            found
                                .get_addresses_v4()
                                .into_iter()
                                .map(IpAddr::V4)
                                .collect(),
                        ) else {
                            continue;
                        };
                        let name = found
                            .get_property_val_str("name")
                            .unwrap_or_else(|| found.get_fullname())
                            .to_owned();
                        let key = found.get_property_val_str("key").map(str::to_owned);
                        let url = format!("http://{ip}:{}", found.get_port());
                        map.lock()
                            .expect("found lock")
                            .insert(fullname, Found { name, url, key });
                    }
                    ServiceEvent::ServiceRemoved(_, fullname) => {
                        map.lock().expect("found lock").remove(&fullname);
                    }
                    _ => {}
                }
            }
        });
    }
    Ok(daemon)
}

/// The address this computer uses on the network: the source of a route outside (no packet is sent).
fn lan_address() -> Option<IpAddr> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    let ip = socket.local_addr().ok()?.ip();
    (!ip.is_loopback() && !ip.is_unspecified()).then_some(ip)
}

/// A LAN address other devices can reach: not loopback, not link-local. A server announces every
/// address of its computer, virtual bridges included (Docker, OrbStack, VPNs): the one on this
/// device's own network (same /24) comes first.
fn pick_address(addresses: Vec<IpAddr>) -> Option<IpAddr> {
    pick_address_near(addresses, lan_address())
}

fn pick_address_near(addresses: Vec<IpAddr>, near: Option<IpAddr>) -> Option<IpAddr> {
    let usable: Vec<IpAddr> = addresses
        .into_iter()
        .filter(|ip| match ip {
            IpAddr::V4(v4) => !v4.is_loopback() && !v4.is_link_local(),
            IpAddr::V6(_) => false,
        })
        .collect();
    let same_network = |ip: &IpAddr| match (ip, near) {
        (IpAddr::V4(a), Some(IpAddr::V4(b))) => a.octets()[..3] == b.octets()[..3],
        _ => false,
    };
    usable
        .iter()
        .find(|ip| same_network(ip))
        .or(usable.first())
        .copied()
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("static header")
}

/// Responses carry CORS headers: requests come from another app's web view (another origin).
fn json(status: u16, body: &Value) -> Response<std::io::Cursor<Vec<u8>>> {
    Response::from_string(body.to_string())
        .with_status_code(status)
        .with_header(header("Content-Type", "application/json"))
        .with_header(header("Access-Control-Allow-Origin", "*"))
}

fn serve(server: Server, inner: Arc<Inner>) {
    for request in server.incoming_requests() {
        let inner = Arc::clone(&inner);
        // Each request on its own thread: `/request` waits for the person's answer.
        std::thread::spawn(move || handle(request, &inner));
    }
}

fn handle(mut request: Request, inner: &Inner) {
    let path = request
        .url()
        .split('?')
        .next()
        .unwrap_or_default()
        .to_owned();
    let response = match (request.method(), path.as_str()) {
        (Method::Options, _) => Response::from_string("")
            .with_status_code(204)
            .with_header(header("Access-Control-Allow-Origin", "*"))
            .with_header(header("Access-Control-Allow-Methods", "GET, POST"))
            .with_header(header("Access-Control-Allow-Headers", "Content-Type")),
        (Method::Get, "/offer") => json(
            200,
            &serde_json::to_value(&*inner.offer.lock().expect("offer lock")).unwrap_or_default(),
        ),
        (Method::Post, "/request") => {
            let mut body = String::new();
            let read = request.as_reader().take(MAX_BODY).read_to_string(&mut body);
            match read
                .ok()
                .and_then(|_| serde_json::from_str::<RequestBody>(&body).ok())
            {
                Some(asked)
                    if asked.code.len() == 4
                        && asked.code.chars().all(|c| c.is_ascii_digit())
                        && !asked.device.trim().is_empty() =>
                {
                    match wait_for_answer(inner, asked) {
                        Some(bundle) => json(200, &bundle),
                        None => json(403, &serde_json::json!({ "detail": "declined" })),
                    }
                }
                _ => json(
                    400,
                    &serde_json::json!({ "detail": "a device name and a 4-digit code are required" }),
                ),
            }
        }
        _ => json(404, &serde_json::json!({ "detail": "not found" })),
    };
    let _ = request.respond(response);
}

fn wait_for_answer(inner: &Inner, asked: RequestBody) -> Option<Value> {
    let id = inner.next.fetch_add(1, Ordering::Relaxed);
    let (sender, receiver) = sync_channel(1);
    inner
        .pending
        .lock()
        .expect("pending lock")
        .insert(id, sender);
    (inner.notify)(Event::Request(Incoming {
        id,
        device: asked.device.chars().take(100).collect(),
        code: asked.code,
    }));
    let answer = receiver.recv_timeout(ANSWER_TIMEOUT).ok().flatten();
    // Still pending: nobody answered in time. The prompt closes; a late answer sends nothing.
    if inner
        .pending
        .lock()
        .expect("pending lock")
        .remove(&id)
        .is_some()
    {
        (inner.notify)(Event::Expired(id));
    }
    answer
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_address_on_this_network_wins_over_bridges() {
        let ip = |s: &str| s.parse::<IpAddr>().unwrap();
        let announced = vec![
            ip("127.0.0.1"),
            ip("192.168.107.0"),
            ip("192.168.1.101"),
            ip("100.96.0.2"),
        ];
        assert_eq!(
            pick_address_near(announced.clone(), Some(ip("192.168.1.40"))),
            Some(ip("192.168.1.101"))
        );
        assert_eq!(
            pick_address_near(announced, None),
            Some(ip("192.168.107.0")),
            "else the first usable one"
        );
    }

    use super::*;
    use std::io::Write;
    use std::net::TcpStream;

    /// A raw HTTP/1.1 request to the listener on `port`; returns (status, body).
    fn http(port: u16, method: &str, path: &str, body: &str) -> (u16, String) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(stream, "{method} {path} HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        let status = response[9..12].parse().unwrap();
        let body = response
            .split("\r\n\r\n")
            .nth(1)
            .unwrap_or_default()
            .to_owned();
        (status, body)
    }

    #[test]
    fn offer_shows_names_only_and_requests_wait_for_the_answer() {
        let (tx, rx) = std::sync::mpsc::channel();
        let nearby = Nearby::start("Edgar's MacBook", move |event| {
            if let Event::Request(incoming) = event {
                tx.send(incoming).unwrap();
            }
        })
        .unwrap();
        nearby.set_offer(Offer {
            device: "Edgar's MacBook".into(),
            servers: vec!["Claudy".into(), "Home".into()],
        });

        let (status, body) = http(nearby.port(), "GET", "/offer", "");
        assert_eq!(status, 200);
        assert_eq!(
            serde_json::from_str::<Offer>(&body).unwrap().servers,
            ["Claudy", "Home"]
        );
        assert!(!body.contains("token"));

        // Bad requests never reach the person.
        assert_eq!(
            http(
                nearby.port(),
                "POST",
                "/request",
                r#"{"device":"TV","code":"12"}"#
            )
            .0,
            400
        );

        // Accepted: the requester gets the bundle.
        let port = nearby.port();
        let asking = std::thread::spawn(move || {
            http(
                port,
                "POST",
                "/request",
                r#"{"device":"Living room TV","code":"4821"}"#,
            )
        });
        let incoming = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!(
            (incoming.device.as_str(), incoming.code.as_str()),
            ("Living room TV", "4821")
        );
        assert!(nearby.answer(
            incoming.id,
            Some(serde_json::json!({ "servers": [{ "name": "Claudy" }] }))
        ));
        let (status, body) = asking.join().unwrap();
        assert_eq!(status, 200);
        assert!(body.contains("Claudy"));
        // Answered requests can't be answered again.
        assert!(!nearby.answer(incoming.id, None));

        // Declined: nothing is sent.
        let asking = std::thread::spawn(move || {
            http(
                port,
                "POST",
                "/request",
                r#"{"device":"Kitchen","code":"1111"}"#,
            )
        });
        let incoming = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(nearby.answer(incoming.id, None));
        let (status, body) = asking.join().unwrap();
        assert_eq!(status, 403);
        assert!(!body.contains("Claudy"));
    }

    #[test]
    fn instance_names_are_safe() {
        assert_eq!(clean("Edgar's MacBook"), "Edgars MacBook");
        assert_eq!(clean("💻"), "Lithium");
    }

    /// Two apps on this machine find each other over mDNS. Needs multicast on the network;
    /// run with `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn apps_find_each_other() {
        let a = Nearby::start("Device A", |_| {}).unwrap();
        let b = Nearby::start("Device B", |_| {}).unwrap();
        for _ in 0..100 {
            let found_by_a = a.state().apps.iter().any(|f| f.name == "Device B");
            let found_by_b = b.state().apps.iter().any(|f| f.name == "Device A");
            if found_by_a && found_by_b {
                return;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        panic!("not found: {:?} / {:?}", a.state().apps, b.state().apps);
    }
}
