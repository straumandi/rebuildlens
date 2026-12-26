// First, so that its macros apply to every module.
#[macro_use]
mod output;
mod api;
mod assets;
mod brief;
mod bundle;
mod capture;
mod catalog;
mod folder;
mod history;
mod mcp;
mod model;
mod policy;
mod privacy;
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
    after_help = "Start: rebuildlens demo\nImports actual Turbo summaries (turbo run --summarize). Does not execute imported commands.\n\nKeep a summary with its provenance:\n  rebuildlens capture .turbo/runs/<id>.json --output before.capture\n  rebuildlens compare before.capture after.capture\n  rebuildlens open .   # choose captures in the browser\n\nEXIT CODES (compare)\n  0  compared; cache misses are normal outcomes\n  1  tasks matched the explicit --fail-on policy\n  2  invalid, incomplete or incomparable evidence, or an operational failure"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}
#[derive(Subcommand)]
enum Commands {
    /// Compare actual Turbo run summaries or capture bundles (not dry-run JSON)
    Compare {
        /// Earlier build. Without BEFORE and AFTER, the newest summary in .turbo/runs is
        /// compared with the previous one of the same tasks
        #[arg(requires = "after")]
        before: Option<PathBuf>,
        /// Later build
        after: Option<PathBuf>,
        /// Print a short JSON answer on stdout: only tasks that were not reused, causes first
        /// (schema: `rebuildlens schema --contract brief`)
        #[arg(long, conflicts_with = "json")]
        brief: bool,
        /// With --brief, show this one task in detail, for example web#build
        #[arg(long, requires = "brief")]
        task: Option<String>,
        /// Print the versioned report as JSON on stdout (schema: `rebuildlens schema`)
        #[arg(long)]
        json: bool,
        /// Then serve the report in the local inspector
        #[arg(long)]
        open: bool,
        /// Also save the report to this new file; existing files are never replaced
        #[arg(long)]
        output: Option<PathBuf>,
        /// Save --output as a self-contained HTML document instead of JSON
        #[arg(long)]
        html: bool,
        /// With --open, print the session link instead of opening a browser
        #[arg(long)]
        no_browser: bool,
        /// With --open, the local port (0 picks a free one)
        #[arg(long, default_value_t = 0)]
        port: u16,
        /// Exit 1 when tasks match this policy. Cache misses never fail by default
        #[arg(long, value_enum, default_value_t = policy::FailOn::None)]
        fail_on: policy::FailOn,
    },
    /// List the Turbo run summaries of a project, newest first
    Builds {
        /// Folder that contains .turbo/runs (the repository root)
        #[arg(default_value = ".")]
        project: PathBuf,
        /// How many builds to read, at most 50
        #[arg(long, default_value_t = brief::BUILDS_DEFAULT)]
        limit: usize,
        /// Print JSON on stdout (schema: `rebuildlens schema --contract builds`)
        #[arg(long)]
        json: bool,
    },
    /// Show which tasks keep running again over many recorded builds
    #[command(
        after_help = "Counts only builds with the same task names and Turbo version: those of the newest build, or of --like. Runs nothing. A task that ran again was not necessarily wrong to run."
    )]
    History {
        /// Folder that contains .turbo/runs (the repository root)
        #[arg(default_value = ".")]
        project: PathBuf,
        /// How many builds to read, at most 50
        #[arg(long, default_value_t = brief::BUILDS_MAX)]
        limit: usize,
        /// Count the builds with the same tasks and Turbo version as this summary
        #[arg(long, value_name = "SUMMARY")]
        like: Option<PathBuf>,
        /// Print JSON on stdout (schema: `rebuildlens schema --contract history`)
        #[arg(long)]
        json: bool,
    },
    /// Serve read-only tools to a coding agent over MCP (stdin and stdout)
    #[command(
        after_help = "Example:\n  claude mcp add rebuildlens -- rebuildlens mcp\n  codex mcp add rebuildlens -- rebuildlens mcp\n\nThe tools list and compare Turbo summaries inside the project folder. They run no build and write no file."
    )]
    Mcp {
        /// Project folder. Files outside it are never read. Without it: the folder that is open
        /// in the client if it says so, otherwise the current folder
        #[arg(long, env = "CLAUDE_PROJECT_DIR")]
        root: Option<PathBuf>,
    },
    /// Choose and compare capture bundles from a folder in the local inspector
    #[command(
        after_help = "Example:\n  rebuildlens record --output captures/before.capture --trust -- pnpm turbo run build\n  rebuildlens record --output captures/after.capture --trust -- pnpm turbo run build\n  rebuildlens open captures\n\nThe browser lists the bundles in the folder (not its subfolders) with their origin, status and completeness. Nothing in a capture is executed."
    )]
    Open {
        /// Folder whose subdirectories are capture bundles
        #[arg(default_value = ".")]
        folder: PathBuf,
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
        /// `report` is the portable report format, `brief`, `builds` and `history` are the
        /// short answers for agents, `api` covers local API payloads
        #[arg(long, default_value = "report", value_parser = ["report", "brief", "builds", "history", "api"])]
        contract: String,
    },
}
#[tokio::main]
async fn main() -> std::process::ExitCode {
    match run(Cli::parse()).await {
        Ok(code) => output::exit_code(code),
        Err(e) => {
            eprintln!(
                "\n  RebuildLens couldn't complete this request.\n\n  {}\n",
                safe(&format!("{e:#}"))
            );
            std::process::ExitCode::from(2)
        }
    }
}
async fn run(cli: Cli) -> Result<u8> {
    match cli.command {
        Commands::Schema { contract } => {
            let schema = match contract.as_str() {
                "api" => schemars::schema_for!(api::ApiContract),
                "brief" => schemars::schema_for!(brief::Brief),
                "builds" => schemars::schema_for!(brief::Builds),
                "history" => schemars::schema_for!(history::History),
                _ => schemars::schema_for!(model::Report),
            };
            println!("{}", serde_json::to_string_pretty(&schema)?);
            Ok(0)
        }
        Commands::Mcp { root } => {
            mcp::serve(root.as_deref()).await?;
            Ok(0)
        }
        Commands::Builds {
            project,
            limit,
            json,
        } => {
            anyhow::ensure!(
                project.is_dir(),
                "{} is not a folder.",
                safe(&project.display().to_string())
            );
            let list = brief::builds(&project, limit)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&list)?);
            } else {
                render_builds(&list);
            }
            Ok(0)
        }
        Commands::History {
            project,
            limit,
            like,
            json,
        } => {
            anyhow::ensure!(
                project.is_dir(),
                "{} is not a folder.",
                safe(&project.display().to_string())
            );
            let history = history::history(&project, limit, like.as_deref())?;
            if json {
                println!("{}", serde_json::to_string_pretty(&history)?);
            } else {
                render_history(&history);
            }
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
            let r: model::Report =
                serde_json::from_value(read(&assets::Assets::locate()?.sample)?)?;
            server::serve(server::Start {
                report: Some(r),
                captures: None,
                port,
                no_browser,
            })
            .await?;
            Ok(0)
        }
        Commands::Open {
            folder,
            no_browser,
            port,
        } => {
            let folder = folder.canonicalize().with_context(|| {
                format!(
                    "Capture folder {} could not be opened",
                    safe(&folder.display().to_string())
                )
            })?;
            anyhow::ensure!(
                folder.is_dir(),
                "{} is a file. Pass the folder that contains your capture bundles.",
                safe(&folder.display().to_string())
            );
            server::serve(server::Start {
                report: None,
                captures: Some(folder),
                port,
                no_browser,
            })
            .await?;
            Ok(0)
        }
        Commands::Compare {
            before,
            after,
            brief: short,
            task,
            json,
            open,
            output,
            html,
            no_browser,
            port,
            fail_on,
        } => {
            let project = PathBuf::from(".");
            let (before, after) = match (before, after) {
                (Some(before), Some(after)) => (before, after),
                _ => brief::latest_pair(&project)?,
            };
            let report =
                model::analyze_evidence(brief::evidence(&before)?, brief::evidence(&after)?)?;
            let short = short
                .then(|| {
                    let names = [&before, &after].map(|p| brief::shown(p, &project));
                    brief::brief(&report, names, task.as_deref())
                })
                .transpose()?;
            let violations: Vec<String> = policy::violations(&report, fail_on)
                .iter()
                .map(|t| safe(&t.id))
                .collect();
            if let Some(path) = output {
                let shown = safe(&path.display().to_string());
                write_report(&report, &path, html).map_err(|e| {
                    let exists = e.downcast_ref::<std::io::Error>().map(std::io::Error::kind)
                        == Some(std::io::ErrorKind::AlreadyExists);
                    if exists {
                        anyhow::anyhow!(
                            "The builds were compared, but {shown} already exists. Existing files are never replaced; choose a new --output path."
                        )
                    } else {
                        e.context(format!("The builds were compared, but the report could not be saved to {shown}"))
                    }
                })?;
                // stdout stays free for the comparison or its JSON.
                eprintln!("  Report saved to {shown}");
            }
            if let Some(short) = short {
                println!("{}", serde_json::to_string_pretty(&short)?)
            } else if json {
                println!("{}", serde_json::to_string_pretty(&report)?)
            } else {
                render(&report);
            }
            if !violations.is_empty() {
                eprintln!(
                    "\n  RebuildLens · --fail-on {} matched {} task(s): {}{}\n",
                    match fail_on {
                        policy::FailOn::None => "none",
                        policy::FailOn::Regression => "regression",
                        policy::FailOn::Miss => "miss",
                    },
                    violations.len(),
                    violations
                        .iter()
                        .take(10)
                        .cloned()
                        .collect::<Vec<_>>()
                        .join(", "),
                    if violations.len() > 10 { ", …" } else { "" }
                );
            }
            if open {
                server::serve(server::Start {
                    report: Some(report),
                    captures: None,
                    port,
                    no_browser,
                })
                .await?;
            }
            Ok(if violations.is_empty() { 0 } else { 1 })
        }
    }
}
fn render_builds(list: &brief::Builds) {
    println!(
        "\n  RebuildLens · {} recorded build(s)\n",
        list.builds.len()
    );
    for b in &list.builds {
        println!(
            "  {}\n    {} · {} tasks: {} reused, {} executed, {} failed · Turbo {}\n",
            b.path,
            b.task_names.join(", "),
            b.tasks,
            b.hits,
            b.misses,
            b.failed,
            b.turbo_version
        );
    }
    for s in &list.skipped {
        println!("  {} was skipped: {}\n", s.path, s.reason);
    }
    if list.omitted > 0 {
        println!("  {} older file(s) not read; see --limit.\n", list.omitted);
    }
    if let Some(hint) = &list.hint {
        println!("  {hint}\n");
    }
}
fn render_history(h: &history::History) {
    let Some(series) = &h.series else {
        println!("\n  RebuildLens · no build to count\n");
        for note in &h.notes {
            println!("  {note}\n");
        }
        return;
    };
    println!(
        "\n  RebuildLens · {} build(s) of {} · Turbo {}\n  from {}\n  to   {}\n",
        series.builds,
        series.task_names.join(", "),
        series.turbo_version,
        series.oldest.path,
        series.newest.path
    );
    for t in &h.tasks {
        let again = &t.ran_again;
        println!(
            "  {}\n    {} reused, {} executed, {} failed, {} unknown{}",
            t.id,
            t.reused,
            t.executed,
            t.failed,
            t.unknown,
            if t.cache_disabled {
                " · cache: false"
            } else {
                ""
            }
        );
        println!(
            "    ran again for {:.1} s: {} with the same key, {} with another key, {} with an unknown key",
            again.ms / 1000.,
            again.same_key,
            again.changed_key,
            again.unknown_key
        );
        match &t.last_reused {
            Some(build) => println!("    last reused in {}\n", build.path),
            None => println!("    never reused in these builds\n"),
        }
    }
    if h.tasks_omitted > 0 {
        println!("  {} more task(s) not shown.\n", h.tasks_omitted);
    }
    if h.other_tasks > 0 {
        println!(
            "  {} task(s) have nothing to report: reused, except when first seen.\n",
            h.other_tasks
        );
    }
    for other in &h.other_series {
        println!(
            "  Not counted: {} build(s) of {} with Turbo {}; use --like {}\n",
            other.builds,
            other.task_names.join(", "),
            other.turbo_version,
            other.newest
        );
    }
    if h.other_series_omitted > 0 {
        println!(
            "  {} more kind(s) of build not shown.\n",
            h.other_series_omitted
        );
    }
    for s in &h.skipped {
        println!("  {} was skipped: {}\n", s.path, s.reason);
    }
    if h.not_read > 0 {
        println!("  {} older file(s) not read; see --limit.\n", h.not_read);
    }
    for note in &h.notes {
        println!("  {note}\n");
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
        // Name the upstream tasks whose hashes changed; the next step points at them.
        if !t.changed_dependencies.is_empty() {
            let upstream: Vec<String> = t.changed_dependencies.iter().map(|d| safe(d)).collect();
            println!("    upstream changed: {}", upstream.join(", "));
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
