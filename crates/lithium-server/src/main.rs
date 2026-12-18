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
    // Before an update moves the running program aside.
    let _ = lithium_server::api::server_update::install_dir();
    if let Err(e) = lithium_server::init_logging(&config) {
        eprintln!("lithium-server: {e:#}");
        return ExitCode::FAILURE;
    }
    match lithium_server::run(config).await {
        Ok(lithium_server::Exit::Stopped) => {
            match lithium_server::api::server_update::installed_program() {
                Some(program) => start_again(&program),
                None => ExitCode::SUCCESS,
            }
        }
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

/// Starts the updated program in this process's place, with the same arguments (same PID, so a
/// service manager keeps watching it).
fn start_again(program: &std::path::Path) -> ExitCode {
    tracing::info!("starting the updated server");
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let e = std::process::Command::new(program)
            .args(std::env::args_os().skip(1))
            .exec();
        tracing::error!("the updated server didn't start: {e}");
        ExitCode::FAILURE
    }
    #[cfg(not(unix))]
    {
        // shortcut: no exec on Windows (no self-update there either, see server_update::how).
        let _ = program;
        ExitCode::from(lithium_server::RESTART_CODE)
    }
}
