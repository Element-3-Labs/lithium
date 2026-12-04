fn main() {
    // macOS notifications (see src/macos/notify.m).
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/macos/notify.m");
        cc::Build::new()
            .file("src/macos/notify.m")
            .flag("-fobjc-arc")
            .compile("lithium_notify");
        println!("cargo:rerun-if-changed=src/macos/voice.m");
        cc::Build::new()
            .file("src/macos/voice.m")
            .flag("-fobjc-arc")
            .compile("lithium_voice");
        println!("cargo:rerun-if-changed=src/macos/nowplaying.m");
        cc::Build::new()
            .file("src/macos/nowplaying.m")
            .flag("-fobjc-arc")
            .compile("lithium_nowplaying");
        println!("cargo:rustc-link-lib=framework=MediaPlayer");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=ApplicationServices");
        println!("cargo:rustc-link-lib=framework=Speech");
        println!("cargo:rustc-link-lib=framework=AVFoundation");
        println!("cargo:rustc-link-lib=framework=UserNotifications");
        println!("cargo:rustc-link-lib=framework=Foundation");
    }
    tauri_build::build()
}
