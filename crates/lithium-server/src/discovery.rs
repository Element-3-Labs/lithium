//! LAN discovery: advertises the server as `_lithium._tcp` over mDNS/DNS-SD.

use std::time::Duration;

use anyhow::{Context, Result};
use mdns_sd::{ServiceDaemon, ServiceInfo};

use crate::VERSION;
use crate::db::Identity;

pub const SERVICE_TYPE: &str = "_lithium._tcp.local.";

/// A running advertisement; withdraw it with [`Advertisement::stop`].
pub struct Advertisement {
    daemon: ServiceDaemon,
    fullname: String,
}

/// Starts advertising this server on `port`.
pub fn advertise(identity: &Identity, port: u16) -> Result<Advertisement> {
    let short_id: String = identity.server_id.chars().take(8).collect();
    let instance = format!("{} ({short_id})", identity.name);
    let host = format!("lithium-{short_id}.local.");
    let properties = [
        ("id", identity.server_id.as_str()),
        ("name", identity.name.as_str()),
        ("key", identity.public_key.as_str()),
        ("version", VERSION),
        ("api", "/api/v1"),
    ];
    let info = ServiceInfo::new(SERVICE_TYPE, &instance, &host, "", port, &properties[..])
        .context("invalid mDNS service")?
        .enable_addr_auto();
    let fullname = info.get_fullname().to_owned();
    let daemon = ServiceDaemon::new().context("cannot start mDNS")?;
    daemon
        .register(info)
        .context("cannot register mDNS service")?;
    Ok(Advertisement { daemon, fullname })
}

impl Advertisement {
    /// Withdraws the service from the network and stops the mDNS thread.
    pub fn stop(self) {
        if let Ok(done) = self.daemon.unregister(&self.fullname) {
            let _ = done.recv_timeout(Duration::from_secs(1));
        }
        if let Ok(done) = self.daemon.shutdown() {
            let _ = done.recv_timeout(Duration::from_secs(1));
        }
    }
}
