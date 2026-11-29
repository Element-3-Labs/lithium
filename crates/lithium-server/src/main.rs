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
    if let Err(e) = lithium_server::init_logging(&config) {
        eprintln!("lithium-server: {e:#}");
        return ExitCode::FAILURE;
    }
    match lithium_server::run(config).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            tracing::error!("{e:#}");
            ExitCode::FAILURE
        }
    }
}
