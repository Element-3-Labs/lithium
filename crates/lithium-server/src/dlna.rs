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
    /// What it declares it plays (`GetProtocolInfo`'s sink), e.g. `http-get:*:video/mp4:*`.
    pub sinks: Vec<String>,
}

impl Renderer {
    /// Whether it declares a MIME type or codec, e.g. `video/x-matroska` or `hevc`.
    pub fn declares(&self, needle: &str) -> bool {
        let needle = needle.to_lowercase();
        self.sinks
            .iter()
            .any(|s| s.to_lowercase().contains(&needle))
    }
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
    found: Mutex<HashMap<String, Known>>,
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
            found: Mutex::default(),
            ids: Mutex::default(),
            next: AtomicI64::new(-1),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(5))
                .build()
                .expect("http client"),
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
        if let Some(manager) = connection_manager(&xml, &url).filter(|u| self.allowed(u))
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
fn leaves(xml: &str) -> Vec<(String, String)> {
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

/// The control URL of each service type (`AVTransport` → URL), resolved against the description.
fn services(xml: &str, location: &Url) -> (Vec<(String, String)>, HashMap<String, Url>) {
    let leaves = leaves(xml);
    let base = leaves
        .iter()
        .find(|(p, _)| p.ends_with("/URLBase"))
        .and_then(|(_, t)| Url::parse(t).ok())
        .unwrap_or_else(|| location.clone());
    let mut controls = HashMap::new();
    let mut current: Option<String> = None;
    for (path, text) in &leaves {
        if path.ends_with("service/serviceType") {
            current = text
                .strip_prefix("urn:schemas-upnp-org:service:")
                .and_then(|t| t.split(':').next())
                .map(str::to_owned);
        } else if path.ends_with("service/controlURL")
            && let (Some(kind), Ok(url)) = (current.take(), base.join(text))
        {
            controls.entry(kind).or_insert(url);
        }
    }
    (leaves, controls)
}

/// A media renderer's name, UDN and controls from its device description.
pub fn parse_description(xml: &str, location: &Url) -> Option<Renderer> {
    let (leaves, mut controls) = services(xml, location);
    let first = |name: &str| {
        leaves
            .iter()
            .find(|(p, _)| p.rsplit('/').next() == Some(name))
            .map(|(_, t)| t.clone())
    };
    Some(Renderer {
        udn: first("UDN")?,
        name: first("friendlyName").unwrap_or_else(|| "TV".into()),
        av_transport: controls.remove("AVTransport")?,
        rendering: controls.remove("RenderingControl"),
        sinks: Vec::new(),
    })
}

fn connection_manager(xml: &str, location: &Url) -> Option<Url> {
    services(xml, location).1.remove("ConnectionManager")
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

/// The DIDL-Lite metadata `SetAVTransportURI` carries: the title, and the stream's type.
pub fn didl(title: &str, url: &str, mime: &str, flags: &str) -> String {
    format!(
        "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\">\
<item id=\"0\" parentID=\"-1\" restricted=\"1\"><dc:title>{}</dc:title><upnp:class>object.item.videoItem</upnp:class>\
<res protocolInfo=\"http-get:*:{mime}:{flags}\">{}</res></item></DIDL-Lite>",
        escape(title),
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
            connection_manager(DESCRIPTION, &location).unwrap().as_str(),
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
            "Fast & <Furious>",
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
}
