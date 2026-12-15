//! DLNA/UPnP media renderers (most smart TVs, game consoles, Kodi): found with SSDP on the local
//! network, and driven with AVTransport and RenderingControl SOAP calls (see `api::cast`).

use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use quick_xml::Reader;
use quick_xml::events::Event;
use reqwest::Url;
use tracing::{debug, info, warn};

const SSDP_ADDR: Ipv4Addr = Ipv4Addr::new(239, 255, 255, 250);
const SSDP_PORT: u16 = 1900;
const RENDERER: &str = "urn:schemas-upnp-org:device:MediaRenderer:1";
/// How often the network is searched again.
const SEARCH_EVERY: Duration = Duration::from_secs(5 * 60);
/// How long answers to a search are collected.
const SEARCH_WAIT: Duration = Duration::from_secs(3);
/// A renderer missing from this many searches in a row is gone.
const MISSED_SEARCHES: u32 = 2;

/// A media renderer on the network.
#[derive(Debug, Clone)]
pub struct Renderer {
    pub udn: String,
    pub name: String,
    pub av_transport: Url,
    pub rendering: Option<Url>,
    pub manager: Option<Url>,
    /// What it declares it plays (`GetProtocolInfo`'s sink), e.g. `http-get:*:video/mp4:*`.
    pub sinks: Vec<String>,
    /// A Sonos player.
    pub sonos: Option<Sonos>,
}

/// A Sonos player: its id in the household's groups, and where to read them.
#[derive(Debug, Clone)]
pub struct Sonos {
    /// `RINCON_…`, its root device's UDN.
    pub player: String,
    /// `ZoneGroupTopology`'s control URL.
    pub topology: Url,
}

impl Renderer {
    /// Whether it declares a MIME type or codec, e.g. `video/x-matroska` or `hevc`.
    pub fn declares(&self, needle: &str) -> bool {
        let needle = needle.to_lowercase();
        self.sinks
            .iter()
            .any(|s| s.to_lowercase().contains(&needle))
    }

    /// The first of `mimes` it declares exactly (a sink's third field), e.g. `audio/x-flac`.
    pub fn declared_mime<'a>(&self, mimes: &[&'a str]) -> Option<&'a str> {
        mimes.iter().copied().find(|mime| {
            self.sinks.iter().any(|s| {
                s.split(':')
                    .nth(2)
                    .is_some_and(|m| m.trim().eq_ignore_ascii_case(mime))
            })
        })
    }

    /// A speaker: a Sonos, or a renderer that declares no video.
    pub fn speaker(&self) -> bool {
        self.sonos.is_some() || (!self.sinks.is_empty() && !self.declares("video/"))
    }
}

/// A Sonos group: its coordinator (which plays for the group) and its rooms.
#[derive(Debug, Clone, PartialEq)]
pub struct Group {
    pub coordinator: String,
    /// Each member's player id, and its room when it is visible (not a bonded sub or surround).
    pub members: Vec<(String, Option<String>)>,
}

struct Known {
    id: i64,
    location: String,
    renderer: Arc<Renderer>,
    missed: u32,
}

/// The renderers found on the network. Their ids are negative (device sessions are positive) and
/// stay the same for a device while the server runs.
pub struct Dlna {
    /// Tests run fake renderers on loopback; the server only talks to LAN addresses.
    allow_loopback: bool,
    /// Description URLs added without SSDP (`LITHIUM_DLNA_RENDERERS`).
    fixed: Vec<String>,
    found: Mutex<HashMap<String, Known>>,
    /// The Sonos groups, as last read.
    groups: Mutex<Vec<Group>>,
    ids: Mutex<HashMap<String, i64>>,
    next: AtomicI64,
    http: reqwest::Client,
}

impl Default for Dlna {
    fn default() -> Self {
        Self::new(false)
    }
}

impl Dlna {
    pub fn new(allow_loopback: bool) -> Self {
        Self {
            allow_loopback,
            fixed: Vec::new(),
            found: Mutex::default(),
            groups: Mutex::default(),
            ids: Mutex::default(),
            next: AtomicI64::new(-1),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(5))
                .build()
                .expect("http client"),
        }
    }

    /// With the renderers `LITHIUM_DLNA_RENDERERS` names (description URLs, comma-separated):
    /// for tests and networks where SSDP doesn't reach them. Naming any lets the server talk to
    /// loopback renderers too.
    pub fn from_env() -> Self {
        let fixed: Vec<String> = std::env::var("LITHIUM_DLNA_RENDERERS")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(str::to_owned)
            .collect();
        Self {
            fixed,
            ..Self::new(std::env::var_os("LITHIUM_DLNA_RENDERERS").is_some())
        }
    }

    /// Adds the renderers named in `LITHIUM_DLNA_RENDERERS`.
    async fn add_fixed(&self) {
        for location in &self.fixed {
            if let Err(e) = self.add_location(location).await {
                warn!(
                    location,
                    error = format!("{e:#}"),
                    "DLNA renderer unreadable"
                );
            }
        }
    }

    /// Adds the renderers named in `LITHIUM_DLNA_RENDERERS` now (with or without discovery).
    pub fn spawn_fixed(self: &Arc<Self>) {
        if self.fixed.is_empty() {
            return;
        }
        let this = Arc::clone(self);
        tokio::spawn(async move { this.add_fixed().await });
    }

    /// The renderers to offer, by id, with the name to show: one per Sonos group (on its
    /// coordinator, named after its rooms), every other renderer as itself.
    pub fn listed(&self) -> Vec<(i64, Arc<Renderer>, String)> {
        let list = self.list();
        let groups = self.groups.lock().expect("dlna lock");
        let known: HashSet<&str> = list
            .iter()
            .filter_map(|(_, r)| r.sonos.as_ref().map(|s| s.player.as_str()))
            .collect();
        list.iter()
            .filter_map(|(id, r)| {
                let Some(sonos) = &r.sonos else {
                    return Some((*id, Arc::clone(r), r.name.clone()));
                };
                let group = groups
                    .iter()
                    .find(|g| g.members.iter().any(|(p, _)| *p == sonos.player));
                let rooms = match group {
                    // Grouped under another speaker that is listed: that one plays for both.
                    Some(g) if g.coordinator != sonos.player => {
                        if known.contains(g.coordinator.as_str()) {
                            return None;
                        }
                        r.name.clone()
                    }
                    Some(g) => {
                        let mut rooms: Vec<&str> = Vec::new();
                        for room in g.members.iter().filter_map(|(_, room)| room.as_deref()) {
                            if !rooms.contains(&room) {
                                rooms.push(room);
                            }
                        }
                        if rooms.is_empty() {
                            r.name.clone()
                        } else {
                            rooms.join(" + ")
                        }
                    }
                    None => r.name.clone(),
                };
                Some((*id, Arc::clone(r), format!("Sonos · {rooms}")))
            })
            .collect()
    }

    /// Reads the Sonos groups again from one of the players (kept as they were when it fails).
    pub async fn refresh_groups(&self) {
        let Some(topology) = self
            .list()
            .into_iter()
            .find_map(|(_, r)| r.sonos.as_ref().map(|s| s.topology.clone()))
        else {
            return;
        };
        match self
            .action(&topology, "ZoneGroupTopology", "GetZoneGroupState", &[])
            .await
        {
            Ok(answer) => {
                let groups = answer
                    .get("ZoneGroupState")
                    .map(|xml| parse_zone_groups(xml))
                    .unwrap_or_default();
                *self.groups.lock().expect("dlna lock") = groups;
            }
            Err(e) => debug!(error = format!("{e:#}"), "Sonos groups unreadable"),
        }
    }

    /// The renderers found now, by id.
    pub fn list(&self) -> Vec<(i64, Arc<Renderer>)> {
        self.found
            .lock()
            .expect("dlna lock")
            .values()
            .map(|k| (k.id, Arc::clone(&k.renderer)))
            .collect()
    }

    pub fn get(&self, id: i64) -> Option<Arc<Renderer>> {
        self.found
            .lock()
            .expect("dlna lock")
            .values()
            .find(|k| k.id == id)
            .map(|k| Arc::clone(&k.renderer))
    }

    /// Whether the server may talk to `url`: a private (LAN) address only, so a forged SSDP
    /// answer can't make it fetch anything else.
    fn allowed(&self, url: &Url) -> bool {
        let Some(host) = url.host_str() else {
            return false;
        };
        let host = host.trim_start_matches('[').trim_end_matches(']');
        host.parse::<IpAddr>().is_ok_and(|ip| {
            crate::api::cast::is_lan(ip) || (self.allow_loopback && ip.is_loopback())
        }) && matches!(url.scheme(), "http" | "https")
    }

    /// Reads the device description at `location` and adds the renderer (or refreshes it).
    /// `None` when it isn't a media renderer with AVTransport, or the address isn't allowed.
    pub async fn add_location(&self, location: &str) -> Result<Option<i64>> {
        let url = Url::parse(location).context("bad LOCATION")?;
        if !self.allowed(&url) {
            debug!(location, "SSDP location outside the LAN: ignored");
            return Ok(None);
        }
        let xml = self.http.get(url.clone()).send().await?.text().await?;
        let Some(mut renderer) = parse_description(&xml, &url) else {
            return Ok(None);
        };
        if !self.allowed(&renderer.av_transport)
            || renderer
                .rendering
                .as_ref()
                .is_some_and(|u| !self.allowed(u))
        {
            return Ok(None);
        }
        if renderer
            .sonos
            .as_ref()
            .is_some_and(|s| !self.allowed(&s.topology))
        {
            renderer.sonos = None;
        }
        if let Some(manager) = renderer.manager.clone().filter(|u| self.allowed(u))
            && let Ok(answer) = self
                .action(&manager, "ConnectionManager", "GetProtocolInfo", &[])
                .await
        {
            renderer.sinks = answer
                .get("Sink")
                .map(|s| s.split(',').map(|p| p.trim().to_owned()).collect())
                .unwrap_or_default();
        }
        let id = *self
            .ids
            .lock()
            .expect("dlna lock")
            .entry(renderer.udn.clone())
            .or_insert_with(|| self.next.fetch_sub(1, Ordering::Relaxed));
        let mut found = self.found.lock().expect("dlna lock");
        if !found.contains_key(&renderer.udn) {
            info!(name = renderer.name, "DLNA renderer found");
        }
        found.insert(
            renderer.udn.clone(),
            Known {
                id,
                location: location.to_owned(),
                renderer: Arc::new(renderer),
                missed: 0,
            },
        );
        Ok(Some(id))
    }

    /// Handles an SSDP message (a search answer or a `NOTIFY`): returns the location to read
    /// when it announces a renderer not known yet (or known at another address); forgets one
    /// that says goodbye.
    pub fn handle_ssdp(&self, message: &str) -> Option<String> {
        let ssdp = parse_ssdp(message);
        let udn = ssdp.udn()?;
        let mut found = self.found.lock().expect("dlna lock");
        if ssdp.nts.as_deref() == Some("ssdp:byebye") {
            if found.remove(&udn).is_some() {
                info!(udn, "DLNA renderer left");
            }
            return None;
        }
        if !ssdp
            .target
            .as_deref()
            .is_some_and(|t| t.contains("MediaRenderer") || t.contains("AVTransport"))
        {
            return None;
        }
        let location = ssdp.location?;
        match found.get_mut(&udn) {
            Some(known) if known.location == location => {
                known.missed = 0;
                None
            }
            _ => Some(location),
        }
    }

    /// After a search: renderers that didn't answer `MISSED_SEARCHES` times in a row are gone.
    fn end_search(&self, seen: &HashSet<String>) {
        self.found.lock().expect("dlna lock").retain(|udn, known| {
            if seen.contains(udn) {
                known.missed = 0;
            } else {
                known.missed += 1;
            }
            known.missed < MISSED_SEARCHES
        });
    }

    /// Searches the network now and every 5 minutes, and listens for announcements.
    pub fn spawn(self: &Arc<Self>) {
        let this = Arc::clone(self);
        tokio::spawn(async move {
            let mut tick = tokio::time::interval(SEARCH_EVERY);
            loop {
                tick.tick().await;
                if let Err(e) = this.search().await {
                    warn!(error = format!("{e:#}"), "DLNA search failed");
                }
            }
        });
        let this = Arc::clone(self);
        tokio::spawn(async move {
            if let Err(e) = this.listen().await {
                warn!(error = format!("{e:#}"), "DLNA announcements unavailable");
            }
        });
    }

    async fn search(&self) -> Result<()> {
        let socket = tokio::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).await?;
        let request = format!(
            "M-SEARCH * HTTP/1.1\r\nHOST: {SSDP_ADDR}:{SSDP_PORT}\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: {RENDERER}\r\n\r\n"
        );
        socket
            .send_to(request.as_bytes(), SocketAddr::from((SSDP_ADDR, SSDP_PORT)))
            .await?;
        let mut seen = HashSet::new();
        let mut buffer = [0u8; 4096];
        let deadline = tokio::time::Instant::now() + SEARCH_WAIT;
        while let Ok(Ok((n, _))) =
            tokio::time::timeout_at(deadline, socket.recv_from(&mut buffer)).await
        {
            let message = String::from_utf8_lossy(&buffer[..n]).into_owned();
            if let Some(udn) = parse_ssdp(&message).udn() {
                seen.insert(udn);
            }
            if let Some(location) = self.handle_ssdp(&message)
                && let Err(e) = self.add_location(&location).await
            {
                debug!(location, error = format!("{e:#}"), "DLNA device unreadable");
            }
        }
        self.end_search(&seen);
        // Named renderers don't answer searches: they stay.
        self.add_fixed().await;
        Ok(())
    }

    /// `NOTIFY` announcements on the SSDP group (shared port: other apps listen too).
    async fn listen(&self) -> Result<()> {
        let socket = socket2::Socket::new(
            socket2::Domain::IPV4,
            socket2::Type::DGRAM,
            Some(socket2::Protocol::UDP),
        )?;
        socket.set_reuse_address(true)?;
        #[cfg(unix)]
        socket.set_reuse_port(true)?;
        socket.set_nonblocking(true)?;
        socket.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, SSDP_PORT)).into())?;
        socket.join_multicast_v4(&SSDP_ADDR, &Ipv4Addr::UNSPECIFIED)?;
        let socket = tokio::net::UdpSocket::from_std(socket.into())?;
        let mut buffer = [0u8; 4096];
        loop {
            let (n, _) = socket.recv_from(&mut buffer).await?;
            let message = String::from_utf8_lossy(&buffer[..n]).into_owned();
            if !message.starts_with("NOTIFY") {
                continue;
            }
            if let Some(location) = self.handle_ssdp(&message)
                && let Err(e) = self.add_location(&location).await
            {
                debug!(location, error = format!("{e:#}"), "DLNA device unreadable");
            }
        }
    }

    /// Calls a UPnP action: the answer's fields by name, or the device's error.
    pub async fn action(
        &self,
        url: &Url,
        service: &str,
        action: &str,
        args: &[(&str, String)],
    ) -> Result<HashMap<String, String>> {
        let response = self
            .http
            .post(url.clone())
            .header("Content-Type", "text/xml; charset=\"utf-8\"")
            .header(
                "SOAPACTION",
                format!("\"urn:schemas-upnp-org:service:{service}:1#{action}\""),
            )
            .body(envelope(service, action, args))
            .send()
            .await?;
        let ok = response.status().is_success();
        let body = response.text().await?;
        let fields = leaves(&body)
            .into_iter()
            .map(|(path, text)| (path.rsplit('/').next().unwrap_or_default().to_owned(), text))
            .collect::<HashMap<_, _>>();
        if !ok {
            bail!("{}", fault(&fields));
        }
        Ok(fields)
    }
}

/// The device's own words for a failed action.
fn fault(fields: &HashMap<String, String>) -> String {
    match (fields.get("errorDescription"), fields.get("errorCode")) {
        (Some(d), Some(c)) => format!("{d} (UPnP error {c})"),
        (None, Some(c)) => format!("UPnP error {c}"),
        (Some(d), None) => d.clone(),
        (None, None) => "the device refused".into(),
    }
}

/// An SSDP message's useful headers.
#[derive(Debug, Default, PartialEq)]
pub struct Ssdp {
    pub location: Option<String>,
    pub usn: Option<String>,
    /// `ssdp:alive` or `ssdp:byebye` (announcements only).
    pub nts: Option<String>,
    /// `ST` (search answers) or `NT` (announcements).
    pub target: Option<String>,
}

impl Ssdp {
    /// The device's UDN (`uuid:…`), from `USN` (`uuid:…::urn:…`).
    pub fn udn(&self) -> Option<String> {
        let usn = self.usn.as_deref()?;
        let udn = usn.split("::").next()?.trim();
        udn.starts_with("uuid:").then(|| udn.to_owned())
    }
}

pub fn parse_ssdp(message: &str) -> Ssdp {
    let mut ssdp = Ssdp::default();
    for line in message.lines().skip(1) {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = Some(value.trim().to_owned());
        match name.trim().to_ascii_lowercase().as_str() {
            "location" => ssdp.location = value,
            "usn" => ssdp.usn = value,
            "nts" => ssdp.nts = value,
            "st" | "nt" => ssdp.target = value,
            _ => {}
        }
    }
    ssdp
}

/// Every text element of `xml`, with its path of local names (`root/device/friendlyName`).
pub(crate) fn leaves(xml: &str) -> Vec<(String, String)> {
    let mut reader = Reader::from_str(xml);
    let mut path: Vec<String> = Vec::new();
    let mut text = String::new();
    let mut out = Vec::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                path.push(String::from_utf8_lossy(e.local_name().as_ref()).into_owned());
                text.clear();
            }
            Ok(Event::Text(e)) => text.push_str(&e.decode().unwrap_or_default()),
            Ok(Event::CData(e)) => text.push_str(&e.decode().unwrap_or_default()),
            Ok(Event::GeneralRef(e)) => {
                text.push_str(match e.decode().unwrap_or_default().as_ref() {
                    "amp" => "&",
                    "lt" => "<",
                    "gt" => ">",
                    "quot" => "\"",
                    "apos" => "'",
                    _ => "",
                })
            }
            Ok(Event::End(_)) => {
                if !text.trim().is_empty() {
                    out.push((path.join("/"), text.trim().to_owned()));
                }
                text.clear();
                path.pop();
            }
            Ok(Event::Eof) | Err(_) => return out,
            _ => {}
        }
    }
}

/// A service: its device's UDN, its type (`AVTransport`) and its control URL.
type Service = (String, String, Url);

/// Every service's device (the UDN before it), type (`AVTransport`) and control URL, resolved
/// against the description. A device's UDN comes before its services, and its own services
/// before its embedded devices (a Sonos keeps its renderer in one).
fn services(xml: &str, location: &Url) -> (Vec<(String, String)>, Vec<Service>) {
    let leaves = leaves(xml);
    let base = leaves
        .iter()
        .find(|(p, _)| p.ends_with("/URLBase"))
        .and_then(|(_, t)| Url::parse(t).ok())
        .unwrap_or_else(|| location.clone());
    let mut controls = Vec::new();
    let mut device = String::new();
    let mut current: Option<String> = None;
    for (path, text) in &leaves {
        if path.ends_with("device/UDN") {
            device = text.clone();
        } else if path.ends_with("service/serviceType") {
            current = text
                .strip_prefix("urn:schemas-upnp-org:service:")
                .and_then(|t| t.split(':').next())
                .map(str::to_owned);
        } else if path.ends_with("service/controlURL")
            && let (Some(kind), Ok(url)) = (current.take(), base.join(text))
        {
            controls.push((device.clone(), kind, url));
        }
    }
    (leaves, controls)
}

/// A media renderer's name, UDN and controls from its device description: the device with
/// AVTransport, its other services, and a Sonos player's room and groups.
pub fn parse_description(xml: &str, location: &Url) -> Option<Renderer> {
    let (leaves, controls) = services(xml, location);
    let first = |name: &str| {
        leaves
            .iter()
            .find(|(p, _)| p.rsplit('/').next() == Some(name))
            .map(|(_, t)| t.clone())
    };
    let (udn, _, av_transport) = controls.iter().find(|(_, k, _)| k == "AVTransport")?;
    // The renderer's own service first, else the first anywhere.
    let control = |kind: &str| {
        controls
            .iter()
            .find(|(d, k, _)| d == udn && k == kind)
            .or_else(|| controls.iter().find(|(_, k, _)| k == kind))
            .map(|(_, _, url)| url.clone())
    };
    let sonos = control("ZoneGroupTopology").and_then(|topology| {
        Some(Sonos {
            player: first("UDN")?.trim_start_matches("uuid:").to_owned(),
            topology,
        })
    });
    let name = sonos
        .as_ref()
        .and_then(|_| first("roomName"))
        .or_else(|| first("friendlyName"))
        .unwrap_or_else(|| "TV".into());
    Some(Renderer {
        udn: if udn.is_empty() {
            first("UDN")?
        } else {
            udn.clone()
        },
        name,
        av_transport: av_transport.clone(),
        rendering: control("RenderingControl"),
        manager: control("ConnectionManager"),
        sinks: Vec::new(),
        sonos,
    })
}

/// The groups in Sonos's `ZoneGroupState` (the XML inside `GetZoneGroupState`'s answer).
pub fn parse_zone_groups(xml: &str) -> Vec<Group> {
    let mut reader = Reader::from_str(xml);
    let mut groups: Vec<Group> = Vec::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(e) | Event::Empty(e)) => {
                let attr = |name: &str| {
                    e.attributes()
                        .flatten()
                        .find(|a| a.key.local_name().as_ref() == name.as_bytes())
                        .and_then(|a| a.normalized_value(quick_xml::XmlVersion::Implicit1_0).ok())
                        .map(|v| v.into_owned())
                };
                match e.local_name().as_ref() {
                    b"ZoneGroup" => {
                        if let Some(coordinator) = attr("Coordinator") {
                            groups.push(Group {
                                coordinator,
                                members: Vec::new(),
                            });
                        }
                    }
                    b"ZoneGroupMember" => {
                        if let (Some(group), Some(player)) = (groups.last_mut(), attr("UUID")) {
                            let visible = attr("Invisible").as_deref() != Some("1");
                            let room = attr("ZoneName").filter(|_| visible);
                            // The coordinator's room first.
                            if player == group.coordinator {
                                group.members.insert(0, (player, room));
                            } else {
                                group.members.push((player, room));
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) | Err(_) => return groups,
            _ => {}
        }
    }
}

/// Text for XML content and attributes.
pub fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn envelope(service: &str, action: &str, args: &[(&str, String)]) -> String {
    let args: String = args
        .iter()
        .map(|(name, value)| format!("<{name}>{}</{name}>", escape(value)))
        .collect();
    format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\
<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\">\
<s:Body><u:{action} xmlns:u=\"urn:schemas-upnp-org:service:{service}:1\">{args}</u:{action}></s:Body></s:Envelope>"
    )
}

/// DLNA flags for a stream that can't be seeked by bytes or time (a conversion).
pub const STREAMING_FLAGS: &str =
    "DLNA.ORG_OP=00;DLNA.ORG_CI=1;DLNA.ORG_FLAGS=01700000000000000000000000000000";
/// DLNA flags for a file served with byte ranges (direct play).
pub const FILE_FLAGS: &str =
    "DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000";

/// What `SetAVTransportURI`'s metadata says about a title.
#[derive(Debug, Default)]
pub struct Metadata<'a> {
    pub title: &'a str,
    /// A music track (else a video).
    pub music: bool,
    pub artist: Option<&'a str>,
    pub album: Option<&'a str>,
    /// The cover's URL, readable by the renderer.
    pub cover: Option<&'a str>,
    /// Seconds.
    pub duration: Option<f64>,
}

/// The DIDL-Lite metadata `SetAVTransportURI` carries: the title (a music track's artist,
/// album and cover), and the stream's type and length.
pub fn didl(meta: &Metadata, url: &str, mime: &str, flags: &str) -> String {
    let tag = |name: &str, value: Option<&str>| {
        value
            .map(|v| format!("<{name}>{}</{name}>", escape(v)))
            .unwrap_or_default()
    };
    let (class, music) = if meta.music {
        (
            "object.item.audioItem.musicTrack",
            [
                tag("dc:creator", meta.artist),
                tag("upnp:artist", meta.artist),
                tag("upnp:album", meta.album),
                tag("upnp:albumArtURI", meta.cover),
            ]
            .concat(),
        )
    } else {
        ("object.item.videoItem", String::new())
    };
    let duration = meta
        .duration
        .filter(|d| *d > 0.0)
        .map(|d| format!(" duration=\"{}.000\"", time(d)))
        .unwrap_or_default();
    format!(
        "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">\
<item id=\"0\" parentID=\"-1\" restricted=\"1\"><dc:title>{}</dc:title>{music}<upnp:class>{class}</upnp:class>\
<res protocolInfo=\"http-get:*:{}:{flags}\"{duration}>{}</res></item></DIDL-Lite>",
        escape(meta.title),
        escape(mime),
        escape(url)
    )
}

/// `H:MM:SS` (UPnP's time) in seconds; `None` for `NOT_IMPLEMENTED` and the like.
pub fn seconds(time: &str) -> Option<f64> {
    let mut total = 0.0;
    for part in time.trim().split(':') {
        total = total * 60.0 + part.parse::<f64>().ok()?;
    }
    Some(total)
}

/// Seconds as UPnP's `H:MM:SS`.
pub fn time(seconds: f64) -> String {
    let s = seconds.max(0.0).round() as u64;
    format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DESCRIPTION: &str = r#"<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <specVersion><major>1</major><minor>0</minor></specVersion>
  <device>
    <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
    <friendlyName>[TV] Living room &amp; kitchen</friendlyName>
    <UDN>uuid:0a1b2c3d-1111-2222-3333-444455556666</UDN>
    <serviceList>
      <service>
        <serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>
        <controlURL>/upnp/control/RenderingControl1</controlURL>
      </service>
      <service>
        <serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType>
        <controlURL>/upnp/control/ConnectionManager1</controlURL>
      </service>
      <service>
        <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
        <controlURL>upnp/control/AVTransport1</controlURL>
      </service>
    </serviceList>
  </device>
</root>"#;

    #[test]
    fn a_description_gives_the_name_udn_and_controls() {
        let location = Url::parse("http://192.168.1.40:9197/dmr").unwrap();
        let r = parse_description(DESCRIPTION, &location).unwrap();
        assert_eq!(r.name, "[TV] Living room & kitchen");
        assert_eq!(r.udn, "uuid:0a1b2c3d-1111-2222-3333-444455556666");
        assert_eq!(
            r.av_transport.as_str(),
            "http://192.168.1.40:9197/upnp/control/AVTransport1"
        );
        assert_eq!(
            r.rendering.unwrap().as_str(),
            "http://192.168.1.40:9197/upnp/control/RenderingControl1"
        );
        assert_eq!(
            r.manager.as_ref().unwrap().as_str(),
            "http://192.168.1.40:9197/upnp/control/ConnectionManager1"
        );
        // URLBase wins over the location.
        let based = DESCRIPTION.replace(
            "<specVersion>",
            "<URLBase>http://192.168.1.40:7676/</URLBase><specVersion>",
        );
        let r = parse_description(&based, &location).unwrap();
        assert_eq!(
            r.av_transport.as_str(),
            "http://192.168.1.40:7676/upnp/control/AVTransport1"
        );
        // Not a renderer: no AVTransport.
        let server = DESCRIPTION.replace("AVTransport", "ContentDirectory");
        assert!(parse_description(&server, &location).is_none());
    }

    #[test]
    fn ssdp_answers_and_announcements() {
        let answer = "HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=1800\r\nLocation: http://192.168.1.40:9197/dmr\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\nUSN: uuid:0a1b::urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n";
        let ssdp = parse_ssdp(answer);
        assert_eq!(
            ssdp.location.as_deref(),
            Some("http://192.168.1.40:9197/dmr")
        );
        assert_eq!(ssdp.udn().as_deref(), Some("uuid:0a1b"));
        let bye = "NOTIFY * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nNT: urn:schemas-upnp-org:device:MediaRenderer:1\r\nNTS: ssdp:byebye\r\nUSN: uuid:0a1b::urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n";
        assert_eq!(parse_ssdp(bye).nts.as_deref(), Some("ssdp:byebye"));

        let dlna = Dlna::new(false);
        assert_eq!(
            dlna.handle_ssdp(answer).as_deref(),
            Some("http://192.168.1.40:9197/dmr")
        );
        // A printer's answer isn't a renderer.
        assert!(
            dlna.handle_ssdp(&answer.replace("MediaRenderer", "Printer"))
                .is_none()
        );
    }

    #[test]
    fn only_lan_addresses_are_contacted() {
        let dlna = Dlna::new(false);
        for (url, ok) in [
            ("http://192.168.1.40:9197/dmr", true),
            ("http://10.0.0.8/d.xml", true),
            ("http://127.0.0.1:8080/admin", false),
            ("http://8.8.8.8/x", false),
            ("http://router.local/x", false),
            ("file:///etc/passwd", false),
        ] {
            assert_eq!(dlna.allowed(&Url::parse(url).unwrap()), ok, "{url}");
        }
    }

    #[test]
    fn soap_requests_and_answers() {
        let body = envelope(
            "AVTransport",
            "SetAVTransportURI",
            &[
                ("InstanceID", "0".into()),
                ("CurrentURI", "http://a/b?c=1&d=2".into()),
            ],
        );
        assert!(
            body.contains(
                "<u:SetAVTransportURI xmlns:u=\"urn:schemas-upnp-org:service:AVTransport:1\">"
            ),
            "{body}"
        );
        assert!(
            body.contains("<CurrentURI>http://a/b?c=1&amp;d=2</CurrentURI>"),
            "{body}"
        );

        let answer = r#"<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:GetPositionInfoResponse xmlns:u="urn:schemas-upnp-org:service:AVTransport:1"><Track>1</Track><TrackDuration>1:52:03</TrackDuration><RelTime>0:40:00.500</RelTime></u:GetPositionInfoResponse></s:Body></s:Envelope>"#;
        let fields: HashMap<String, String> = leaves(answer)
            .into_iter()
            .map(|(p, t)| (p.rsplit('/').next().unwrap().to_owned(), t))
            .collect();
        assert_eq!(seconds(&fields["RelTime"]), Some(2400.5));
        assert_eq!(seconds(&fields["TrackDuration"]), Some(6723.0));
        assert_eq!(seconds("NOT_IMPLEMENTED"), None);
        assert_eq!(time(2400.4), "0:40:00");

        let error = r#"<s:Envelope><s:Body><s:Fault><detail><UPnPError><errorCode>714</errorCode><errorDescription>Illegal MIME-type</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>"#;
        let fields: HashMap<String, String> = leaves(error)
            .into_iter()
            .map(|(p, t)| (p.rsplit('/').next().unwrap().to_owned(), t))
            .collect();
        assert_eq!(fault(&fields), "Illegal MIME-type (UPnP error 714)");
    }

    #[test]
    fn didl_metadata_is_escaped() {
        let d = didl(
            &Metadata {
                title: "Fast & <Furious>",
                ..Metadata::default()
            },
            "http://10.0.0.5:8096/api/v1/playback/a/stream.ts",
            "video/mp2t",
            STREAMING_FLAGS,
        );
        assert!(
            d.contains("<dc:title>Fast &amp; &lt;Furious&gt;</dc:title>"),
            "{d}"
        );
        assert!(
            d.contains("protocolInfo=\"http-get:*:video/mp2t:DLNA.ORG_OP=00;"),
            "{d}"
        );
        // Sent as a SOAP argument, the whole document is escaped once more.
        assert!(
            envelope(
                "AVTransport",
                "SetAVTransportURI",
                &[("CurrentURIMetaData", d)]
            )
            .contains("&lt;DIDL-Lite")
        );
    }

    #[test]
    fn music_metadata_names_the_artist_album_and_cover() {
        let d = didl(
            &Metadata {
                title: "One <More> Time",
                music: true,
                artist: Some("Daft & Punk"),
                album: Some("Discovery"),
                cover: Some("http://10.0.0.5:8096/api/v1/playback/a/poster.jpg?x=1&y=2"),
                duration: Some(320.4),
            },
            "http://10.0.0.5:8096/api/v1/playback/a/file.flac",
            "audio/flac",
            FILE_FLAGS,
        );
        for part in [
            "<dc:title>One &lt;More&gt; Time</dc:title>",
            "<upnp:artist>Daft &amp; Punk</upnp:artist>",
            "<dc:creator>Daft &amp; Punk</dc:creator>",
            "<upnp:album>Discovery</upnp:album>",
            "<upnp:albumArtURI>http://10.0.0.5:8096/api/v1/playback/a/poster.jpg?x=1&amp;y=2</upnp:albumArtURI>",
            "<upnp:class>object.item.audioItem.musicTrack</upnp:class>",
            "protocolInfo=\"http-get:*:audio/flac:DLNA.ORG_OP=01;",
            "duration=\"0:05:20.000\"",
        ] {
            assert!(d.contains(part), "{part} in {d}");
        }
    }

    const SONOS: &str = r#"<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><device>
<deviceType>urn:schemas-upnp-org:device:ZonePlayer:1</deviceType>
<friendlyName>192.168.1.50 - Sonos One - RINCON_A01400</friendlyName><roomName>Living room</roomName>
<UDN>uuid:RINCON_A01400</UDN>
<serviceList>
<service><serviceType>urn:schemas-upnp-org:service:ZoneGroupTopology:1</serviceType><controlURL>/ZoneGroupTopology/Control</controlURL></service>
</serviceList>
<deviceList>
<device><deviceType>urn:schemas-upnp-org:device:MediaServer:1</deviceType><UDN>uuid:RINCON_A01400_MS</UDN>
<serviceList><service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><controlURL>/MediaServer/ConnectionManager/Control</controlURL></service></serviceList></device>
<device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><UDN>uuid:RINCON_A01400_MR</UDN>
<serviceList>
<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/MediaRenderer/RenderingControl/Control</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:ConnectionManager:1</serviceType><controlURL>/MediaRenderer/ConnectionManager/Control</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/MediaRenderer/AVTransport/Control</controlURL></service>
</serviceList></device>
</deviceList></device></root>"#;

    #[test]
    fn a_sonos_is_its_embedded_renderer_named_after_its_room() {
        let location = Url::parse("http://192.168.1.50:1400/xml/device_description.xml").unwrap();
        let r = parse_description(SONOS, &location).unwrap();
        assert_eq!(r.name, "Living room");
        assert_eq!(r.udn, "uuid:RINCON_A01400_MR");
        assert_eq!(
            r.av_transport.as_str(),
            "http://192.168.1.50:1400/MediaRenderer/AVTransport/Control"
        );
        // The renderer's connection manager, not the media server's.
        assert_eq!(
            r.manager.unwrap().as_str(),
            "http://192.168.1.50:1400/MediaRenderer/ConnectionManager/Control"
        );
        let sonos = r.sonos.unwrap();
        assert_eq!(sonos.player, "RINCON_A01400");
        assert_eq!(
            sonos.topology.as_str(),
            "http://192.168.1.50:1400/ZoneGroupTopology/Control"
        );
    }

    #[test]
    fn zone_groups_list_rooms_coordinator_first() {
        let state = r#"<ZoneGroupState><ZoneGroups>
<ZoneGroup Coordinator="RINCON_B01400" ID="RINCON_B01400:1">
<ZoneGroupMember UUID="RINCON_A01400" ZoneName="Living room" Location="http://192.168.1.50:1400/xml/device_description.xml"/>
<ZoneGroupMember UUID="RINCON_B01400" ZoneName="Kitchen &amp; bar"><Satellite UUID="RINCON_S01400" ZoneName="Kitchen &amp; bar" Invisible="1"/></ZoneGroupMember>
<ZoneGroupMember UUID="RINCON_C01400" ZoneName="Living room" Invisible="1"/>
</ZoneGroup>
<ZoneGroup Coordinator="RINCON_D01400" ID="RINCON_D01400:2"><ZoneGroupMember UUID="RINCON_D01400" ZoneName="Office"/></ZoneGroup>
</ZoneGroups></ZoneGroupState>"#;
        let groups = parse_zone_groups(state);
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].coordinator, "RINCON_B01400");
        assert_eq!(
            groups[0].members,
            [
                ("RINCON_B01400".into(), Some("Kitchen & bar".into())),
                ("RINCON_A01400".into(), Some("Living room".into())),
                ("RINCON_C01400".into(), None),
            ]
        );
        assert_eq!(
            groups[1].members,
            [("RINCON_D01400".into(), Some("Office".into()))]
        );
    }

    #[test]
    fn speakers_declare_no_video() {
        let location = Url::parse("http://192.168.1.40:9197/dmr").unwrap();
        let mut r = parse_description(DESCRIPTION, &location).unwrap();
        assert!(!r.speaker(), "unknown sinks: a TV");
        r.sinks = vec![
            "http-get:*:audio/x-flac:*".into(),
            "http-get:*:audio/mpeg:*".into(),
        ];
        assert!(r.speaker());
        assert_eq!(
            r.declared_mime(&["audio/flac", "audio/x-flac"]),
            Some("audio/x-flac")
        );
        assert_eq!(r.declared_mime(&["audio/mp4"]), None);
        r.sinks.push("http-get:*:video/mp4:*".into());
        assert!(!r.speaker());
    }
}
