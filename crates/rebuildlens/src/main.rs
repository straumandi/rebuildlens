mod api;
mod bundle;
mod capture;
mod model;
mod record;
mod server;
include!("common.rs");
use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use std::path::PathBuf;
#[derive(Parser)]
#[command(
    version,
    about = "Find out why your build rebuilt.",
    after_help = "Start: rebuildlens demo\nSource preview: pnpm install && pnpm build:web\nImports actual Turbo summaries (turbo run --summarize). Does not execute imported commands.\n\nKeep a summary with its provenance:\n  rebuildlens capture .turbo/runs/<id>.json --output before.capture\n  rebuildlens compare before.capture after.capture"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}
#[derive(Subcommand)]
enum Commands {
    /// Compare actual Turbo run summaries or capture bundles (not dry-run JSON)
    Compare {
        before: PathBuf,
        after: PathBuf,
        #[arg(long)]
        json: bool,
        #[arg(long)]
        open: bool,
        #[arg(long)]
        output: Option<PathBuf>,
        #[arg(long)]
        html: bool,
        #[arg(long)]
        no_browser: bool,
        #[arg(long, default_value_t = 0)]
        port: u16,
    },
    /// Save a Turbo run summary as an immutable capture bundle with a provenance manifest
    Capture {
        summary: PathBuf,
        /// New directory for the bundle; an existing path is never replaced
        #[arg(long)]
        output: PathBuf,
        #[arg(long)]
        json: bool,
    },
    /// Run your Turbo build unchanged and save it as a capture bundle
    #[command(
        after_help = "Example:\n  rebuildlens record --output before.capture --trust -- pnpm turbo run build\n  # make your change\n  rebuildlens record --output after.capture --trust -- pnpm turbo run build\n  rebuildlens compare before.capture after.capture --open\n\nThe command runs exactly as given (no shell), with TURBO_RUN_SUMMARY=true so Turbo writes its run summary. Ctrl+C interrupts only the processes the build started, then stops them after --grace seconds.\n\nExit: 0 recorded; the build's own code if it failed; 130 cancelled; 124 timed out; 2 if no comparable evidence was captured."
    )]
    Record {
        /// New directory for the capture bundle; an existing path is never replaced
        #[arg(long)]
        output: PathBuf,
        /// Folder to run the build in (the repository root for Turbo)
        #[arg(long, default_value = ".")]
        cwd: PathBuf,
        /// Confirm that you reviewed the command: it and your build tooling will run
        #[arg(long)]
        trust: bool,
        /// Stop the build after this many seconds (at most 21600)
        #[arg(long, default_value_t = 3600)]
        timeout: u64,
        /// Seconds between interrupting the build and forcing it to stop
        #[arg(long, default_value_t = 10)]
        grace: u64,
        #[arg(last = true, required = true, value_name = "COMMAND")]
        command: Vec<String>,
    },
    /// Open a recorded real-build fixture comparison
    Demo {
        #[arg(long)]
        no_browser: bool,
        #[arg(long, default_value_t = 0)]
        port: u16,
    },
    /// Emit a versioned JSON Schema for frontend and tooling contracts
    Schema {
        /// `report` is the portable report format; `api` covers local API payloads
        #[arg(long, default_value = "report", value_parser = ["report", "api"])]
        contract: String,
    },
}
#[tokio::main]
async fn main() -> std::process::ExitCode {
    match run(Cli::parse()).await {
        Ok(code) => std::process::ExitCode::from(code),
        Err(e) => {
            eprintln!(
                "\n  RebuildLens couldn't compare these builds.\n\n  {}\n",
                safe(&format!("{e:#}"))
            );
            std::process::ExitCode::from(2)
        }
    }
}
async fn run(cli: Cli) -> Result<u8> {
    match cli.command {
        Commands::Schema { contract } => {
            let schema = if contract == "api" {
                schemars::schema_for!(api::ApiContract)
            } else {
                schemars::schema_for!(model::Report)
            };
            println!("{}", serde_json::to_string_pretty(&schema)?);
            Ok(0)
        }
        Commands::Capture {
            summary,
            output,
            json,
        } => {
            let manifest = bundle::create(&summary, &output)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&manifest)?);
            } else {
                let c = manifest
                    .capture
                    .as_ref()
                    .context("A saved capture always describes its summary")?;
                println!(
                    "\n  ◈ RebuildLens · capture saved\n\n  {}\n  {} {} · {} tasks · imported summary (Turbo's own record of the build)\n",
                    safe(&output.display().to_string()),
                    c.tool,
                    safe(&c.tool_version),
                    c.task_count
                );
                let gaps = c.completeness.gaps();
                if gaps.is_empty() {
                    println!("  Every evidence capability is complete.\n");
                }
                for (name, completeness) in gaps {
                    println!("  {name}: {}", completeness.as_str());
                }
            }
            Ok(0)
        }
        Commands::Record {
            output,
            cwd,
            trust,
            timeout,
            grace,
            command,
        } => {
            anyhow::ensure!(
                trust,
                "Recording runs `{}` and your project's build tooling. Review the command, then repeat with --trust.",
                safe(&command.join(" "))
            );
            let outcome = record::record(record::Options {
                argv: command,
                cwd,
                output: output.clone(),
                timeout: std::time::Duration::from_secs(timeout),
                grace: std::time::Duration::from_secs(grace.min(120)),
            })
            .await?;
            let code = record::exit_code(&outcome);
            let shown = safe(&output.display().to_string());
            match (&outcome.manifest.capture, &outcome.manifest.missing_reason) {
                (Some(c), _) => eprintln!(
                    "\n  RebuildLens · build {}; capture saved to {shown}\n  {} {} · {} tasks\n",
                    outcome.status.as_str(),
                    c.tool,
                    safe(&c.tool_version),
                    c.task_count
                ),
                (None, reason) => eprintln!(
                    "\n  RebuildLens · build {}; {shown} records the run but has no comparable evidence.\n  {}\n",
                    outcome.status.as_str(),
                    safe(reason.as_deref().unwrap_or(""))
                ),
            }
            if outcome.status == capture::RecordingStatus::StopFailed {
                eprintln!(
                    "  The build's processes did not stop after a forced stop. Check for remaining processes before running another build.\n"
                );
            }
            Ok(code)
        }
        Commands::Demo { no_browser, port } => {
            let r: model::Report = serde_json::from_value(read(
                &server::workspace().join("packages/contracts/demo.json"),
            )?)?;
            server::serve(r, port, no_browser).await?;
            Ok(0)
        }
        Commands::Compare {
            before,
            after,
            json,
            open,
            output,
            html,
            no_browser,
            port,
        } => {
            let report = model::analyze_evidence(evidence(&before)?, evidence(&after)?)?;
            if let Some(path) = output {
                write_report(&report, &path, html)?;
            }
            if json {
                println!("{}", serde_json::to_string_pretty(&report)?)
            } else {
                render(&report);
            }
            if open {
                server::serve(report, port, no_browser).await?;
            }
            Ok(0)
        }
    }
}
/// A capture bundle directory or a raw Turbo summary file.
fn evidence(path: &std::path::Path) -> Result<model::Evidence> {
    if path.is_dir() {
        let (manifest, summary) = bundle::open(path)?;
        Ok(model::Evidence {
            summary,
            recording: manifest.recording,
        })
    } else {
        Ok(model::Evidence {
            summary: read(path)?,
            recording: None,
        })
    }
}
fn render(r: &model::Report) {
    use std::io::IsTerminal;
    let color = std::io::stdout().is_terminal() && std::env::var_os("NO_COLOR").is_none();
    let accent = if color { "\x1b[38;5;215m" } else { "" };
    let reset = if color { "\x1b[0m" } else { "" };
    println!(
        "\n  {accent}◈ RebuildLens{reset} · task cache comparison\n\n  {} → {}\n",
        safe(&r.before.id),
        safe(&r.after.id)
    );
    for t in &r.tasks {
        println!(
            "  {:<32} {} → {}\n  {}\n",
            safe(&t.id),
            t.before_status.as_str(),
            t.after_status.as_str(),
            t.title
        );
        for d in &t.changes {
            println!(
                "    {}  {} → {}",
                safe(&d.field),
                safe(d.before.as_deref().unwrap_or("unavailable")),
                safe(d.after.as_deref().unwrap_or("unavailable"))
            );
        }
        println!("  {}\n  Next: {}\n", t.explanation, t.next_step);
    }
    println!(
        "  Evidence limits\n  {}\n",
        r.warnings
            .iter()
            .map(|s| safe(s))
            .collect::<Vec<_>>()
            .join("\n  ")
    );
}
