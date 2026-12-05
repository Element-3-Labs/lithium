// Rebuild when migrations change: `sqlx::migrate!()` embeds them at compile time.
fn main() {
    println!("cargo:rerun-if-changed=migrations");
    // The platform it's built for: which FFmpeg build it downloads (src/tools.rs).
    println!(
        "cargo:rustc-env=LITHIUM_TARGET={}",
        std::env::var("TARGET").expect("cargo sets TARGET")
    );
}
