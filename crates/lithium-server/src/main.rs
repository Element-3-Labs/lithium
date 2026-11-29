use std::process::ExitCode;

use clap::Parser;
use lithium_server::config::{Cli, Config};

#[tokio::main]
async fn main() -> ExitCode {
    let config = match Config::load(Cli::parse()) {
        Ok(config) => config,
        Err(e) => {
            eprintln!("lithium-server: {e:#}");
            return ExitCode::FAILURE;
        }
    };
    println!(
        "lithium-server {} (data: {})",
        lithium_server::VERSION,
        config.data_dir.display()
    );
    ExitCode::SUCCESS
}
