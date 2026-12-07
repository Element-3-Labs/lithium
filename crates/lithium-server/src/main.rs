use std::process::ExitCode;

use clap::Parser;
use lithium_server::config::{Cli, Command, Config};

#[tokio::main]
async fn main() -> ExitCode {
    let mut cli = Cli::parse();
    if cli.openapi {
        println!("{}", lithium_server::api::openapi_document());
        return ExitCode::SUCCESS;
    }
    let command = cli.command.take();
    let config = match Config::load(cli) {
        Ok(config) => config,
        Err(e) => {
            eprintln!("lithium-server: {e:#}");
            return ExitCode::FAILURE;
        }
    };
    if let Some(Command::Name { name }) = command {
        return match lithium_server::server_name(&config, name.as_deref()).await {
            Ok(name) => {
                println!("{name}");
                ExitCode::SUCCESS
            }
            Err(e) => {
                eprintln!("lithium-server: {e:#}");
                ExitCode::from(2)
            }
        };
    }
    if let Err(e) = lithium_server::init_logging(&config) {
        eprintln!("lithium-server: {e:#}");
        return ExitCode::FAILURE;
    }
    match lithium_server::run(config).await {
        Ok(lithium_server::Exit::Stopped) => ExitCode::SUCCESS,
        Ok(lithium_server::Exit::Restart) => {
            // The Lithium Server app, the desktop app and systemd (RestartForceExitStatus) start it
            // again on this code; by hand, someone has to.
            tracing::warn!("Restore ready: start the server again to finish");
            ExitCode::from(lithium_server::RESTART_CODE)
        }
        Err(e) => {
            tracing::error!("{e:#}");
            ExitCode::FAILURE
        }
    }
}
