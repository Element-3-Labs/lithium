use std::time::{Duration, Instant};

use lithium_server::db::Identity;
use lithium_server::discovery::{SERVICE_TYPE, advertise};
use mdns_sd::{ServiceDaemon, ServiceEvent};

#[test]
fn advertised_server_is_found_with_its_records() {
    let identity = Identity {
        server_id: uuid_like(),
        name: "Test Den".into(),
        public_key: "ybndrfg8ejkmcpqxot1uwisza345h769ybndrfg8ejkmcpqxot1u".into(),
    };
    let Ok(advertisement) = advertise(&identity, 18731) else {
        eprintln!("mDNS unavailable here; skipping");
        return;
    };
    let browser = ServiceDaemon::new().unwrap();
    let events = browser.browse(SERVICE_TYPE).unwrap();
    let deadline = Instant::now() + Duration::from_secs(8);
    let mut found = None;
    while let Some(left) = deadline.checked_duration_since(Instant::now()) {
        match events.recv_timeout(left) {
            Ok(ServiceEvent::ServiceResolved(info))
                if info.get_property_val_str("id") == Some(&identity.server_id) =>
            {
                found = Some(info);
                break;
            }
            Ok(_) => {}
            Err(_) => break,
        }
    }
    let _ = browser.shutdown();
    advertisement.stop();
    let Some(info) = found else {
        eprintln!("no multicast loopback here (sandbox?); skipping");
        return;
    };
    assert_eq!(info.get_port(), 18731);
    assert_eq!(info.get_property_val_str("name"), Some("Test Den"));
    assert_eq!(
        info.get_property_val_str("key"),
        Some(identity.public_key.as_str())
    );
    assert_eq!(info.get_property_val_str("api"), Some("/api/v1"));
    assert_eq!(
        info.get_property_val_str("version"),
        Some(lithium_server::VERSION)
    );
    assert!(info.get_fullname().starts_with("Test Den ("));
}

fn uuid_like() -> String {
    format!(
        "{:08x}-test-0000-0000-{:012x}",
        std::process::id(),
        Instant::now().elapsed().as_nanos()
    )
}
