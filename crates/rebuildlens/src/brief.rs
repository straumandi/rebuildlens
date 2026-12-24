//! Compact answers for coding agents: the builds Turbo has on record, and a comparison reduced
//! to the tasks that ran again. The CLI (`builds`, `compare --brief`) and the MCP server print
//! exactly these types. They carry the same facts as the full report and never more of them.
use crate::{
    bundle, capture,
    model::{self, CacheStatus, Difference, DifferenceKind, Report, Rule},
};
use anyhow::{Context, Result, bail, ensure};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::BTreeSet,
    path::{Path, PathBuf},
    time::SystemTime,
};

/// Where `turbo run --summarize` writes its summaries, relative to the repository root.
pub const RUNS: &str = ".turbo/runs";
pub const BUILDS_MAX: usize = 50;
pub const BUILDS_DEFAULT: usize = 10;
/// Directory entries looked at before choosing the newest summaries.
const SCAN_MAX: usize = 10_000;
pub const TASKS_MAX: usize = 40;
const CHANGES_MAX: usize = 15;
const CHANGES_SINGLE_MAX: usize = 300;
pub const NAMES_MAX: usize = 20;
const TEXT_MAX: usize = 300;

/// Removes Rust number formats such as `uint` from a schema. They are not part of JSON Schema,
/// and MCP clients that validate answers warn about each one.
pub fn standard_formats(schema: &mut schemars::Schema) {
    let properties = schema.get_mut("properties").and_then(Value::as_object_mut);
    for property in properties.into_iter().flat_map(|p| p.values_mut()) {
        if let Some(property) = property.as_object_mut() {
            property.remove("format");
            // An optional argument is left out; `null` is not a value of its type.
            if property.get("default").is_some_and(Value::is_null) {
                property.remove("default");
            }
            split_nullable(property);
        }
    }
}

/// Rewrites `"type": ["string", "null"]` as two branches with one type each: some clients
/// cannot read a list of types.
fn split_nullable(schema: &mut serde_json::Map<String, Value>) {
    let Some(types) = schema.get("type").and_then(Value::as_array) else {
        return;
    };
    let [kind, null] = types.as_slice() else {
        return;
    };
    if null != "null" {
        return;
    }
    let mut value = serde_json::Map::from_iter([("type".to_owned(), kind.clone())]);
    schema.remove("type");
    // Limits such as `minimum` belong to the branch that has the type.
    for key in schema.keys().cloned().collect::<Vec<_>>() {
        if !matches!(key.as_str(), "description" | "title" | "default") {
            value.extend(schema.remove(&key).map(|limit| (key, limit)));
        }
    }
    schema.insert(
        "anyOf".to_owned(),
        serde_json::json!([value, { "type": "null" }]),
    );
}

/// A counter that says nothing when it is zero, so it is left out of the answer.
pub fn is_zero(n: &usize) -> bool {
    *n == 0
}
/// Display-safe text with a length limit; a shortened value ends in `…`.
pub fn clip(text: &str) -> String {
    let text = crate::safe(text);
    if text.chars().count() <= TEXT_MAX {
        return text;
    }
    text.chars().take(TEXT_MAX - 1).collect::<String>() + "…"
}

/// One Turbo run summary on disk.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct Build {
    /// Path relative to the project, accepted by `compare`.
    pub path: String,
    pub turbo_version: String,
    /// Start of the build in milliseconds since the Unix epoch, as Turbo recorded it.
    pub started_at_ms: Option<f64>,
    pub duration_ms: Option<f64>,
    /// Distinct task names, for example `build` and `lint`. Compare builds of the same tasks.
    pub task_names: Vec<String>,
    pub tasks: usize,
    pub hits: usize,
    pub misses: usize,
    pub failed: usize,
}
/// A file in the runs folder that is not a usable summary, for example a dry-run plan.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Skipped {
    pub path: String,
    pub reason: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct Builds {
    /// Newest first.
    pub builds: Vec<Build>,
    pub skipped: Vec<Skipped>,
    /// Older summaries that exist but were not read.
    pub omitted: usize,
    /// What to do when there is nothing to compare yet.
    pub hint: Option<String>,
}

fn describe(path: String, v: &Value) -> Result<Build> {
    let described = capture::describe(v)?;
    let tasks = capture::summary_tasks(v)?;
    let count = |wanted| {
        tasks
            .iter()
            .filter(|t| model::status(Some(t)) == wanted)
            .count()
    };
    let names: BTreeSet<&str> = tasks.iter().filter_map(|t| t["task"].as_str()).collect();
    Ok(Build {
        path,
        turbo_version: clip(&described.tool_version),
        started_at_ms: v["execution"]["startTime"].as_f64(),
        duration_ms: model::elapsed(v),
        task_names: names.into_iter().take(NAMES_MAX).map(clip).collect(),
        tasks: described.task_count,
        hits: count(CacheStatus::Hit),
        misses: count(CacheStatus::Miss),
        failed: count(CacheStatus::Failed),
    })
}

/// What one pass over the runs folder found.
pub struct Scan<T> {
    pub found: Vec<T>,
    pub skipped: Vec<Skipped>,
    /// Older files that were not read.
    pub omitted: usize,
}
/// Reads the newest Turbo summaries of a project and keeps what `extract` returns for each path
/// and summary, one file at a time. Reads files only; symlinks are not followed.
pub fn scan<T>(
    project: &Path,
    limit: usize,
    extract: impl Fn(String, &Value) -> Result<T>,
) -> Result<Scan<T>> {
    let limit = limit.clamp(1, BUILDS_MAX);
    let folder = project.join(RUNS);
    let mut files: Vec<(SystemTime, String)> = Vec::new();
    match std::fs::read_dir(&folder) {
        Ok(entries) => {
            for entry in entries.take(SCAN_MAX) {
                let entry = entry?;
                let Ok(name) = entry.file_name().into_string() else {
                    continue;
                };
                if name.ends_with(".json") && entry.file_type()?.is_file() {
                    let modified = entry.metadata()?.modified()?;
                    files.push((modified, name));
                }
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e).with_context(|| format!("{RUNS} could not be read")),
    }
    files.sort_by(|a, b| b.cmp(a));
    let omitted = files.len().saturating_sub(limit);
    let (mut found, mut skipped) = (Vec::new(), Vec::new());
    for (_, name) in files.into_iter().take(limit) {
        let path = format!("{RUNS}/{name}");
        match crate::read(&folder.join(&name)).and_then(|v| extract(path.clone(), &v)) {
            Ok(item) => found.push(item),
            Err(e) => skipped.push(Skipped {
                path,
                reason: clip(&format!("{e:#}")),
            }),
        }
    }
    Ok(Scan {
        found,
        skipped,
        omitted,
    })
}

/// Lists the newest Turbo summaries of a project.
pub fn builds(project: &Path, limit: usize) -> Result<Builds> {
    let Scan {
        found: mut builds,
        skipped,
        omitted,
    } = scan(project, limit, describe)?;
    // The copy or checkout time of a file can differ from the time of the build.
    builds.sort_by(|a, b| {
        b.started_at_ms
            .unwrap_or(0.)
            .total_cmp(&a.started_at_ms.unwrap_or(0.))
    });
    let hint = (builds.len() < 2).then(|| {
        "A comparison needs two builds. Turbo writes a summary for each `turbo run <task> --summarize`. Run the same command twice, with the change to investigate in between.".into()
    });
    Ok(Builds {
        builds,
        skipped,
        omitted,
        hint,
    })
}

/// The newest build and the closest earlier build of the same tasks on the same Turbo version.
pub fn latest_pair(project: &Path) -> Result<(PathBuf, PathBuf)> {
    let list = builds(project, BUILDS_MAX)?;
    let Some((after, earlier)) = list.builds.split_first() else {
        bail!(
            "No usable Turbo summary in {RUNS}. Run your build with `--summarize`, or name two files to compare."
        );
    };
    let before = earlier
        .iter()
        .find(|b| b.task_names == after.task_names && b.turbo_version == after.turbo_version)
        .with_context(|| {
            format!(
                "The newest build ({}, tasks: {}) has no earlier build of the same tasks and Turbo version in {RUNS}. Run the same command again with `--summarize`, or name two files to compare.",
                after.path,
                after.task_names.join(", ")
            )
        })?;
    Ok((project.join(&before.path), project.join(&after.path)))
}

/// A capture bundle directory or a raw Turbo summary file.
pub fn evidence(path: &Path) -> Result<model::Evidence> {
    if path.is_dir() {
        let (manifest, summary) = bundle::open(path)?;
        Ok(model::Evidence {
            summary,
            recording: manifest.recording,
        })
    } else {
        Ok(model::Evidence {
            summary: crate::read(path)?,
            recording: None,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum ChangeType {
    Added,
    Removed,
    Modified,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct Change {
    /// Input file, or the name of the metadata that differs.
    pub field: String,
    pub kind: DifferenceKind,
    pub change: ChangeType,
    /// Only where the value says more than a fingerprint, such as a list of upstream tasks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "String")]
    pub before: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "String")]
    pub after: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct BriefTask {
    pub id: String,
    pub before_status: CacheStatus,
    pub after_status: CacheStatus,
    pub rule: Rule,
    /// `id` of the entry in `explanations` that applies to this task.
    pub explanation: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub changes: Vec<Change>,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub changes_omitted: usize,
    /// Upstream tasks whose own key changed. Look at these first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub changed_dependencies: Vec<String>,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub changed_dependencies_omitted: usize,
}
/// What a finding means. Tasks with the same finding share one entry.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Explanation {
    pub id: String,
    /// The conclusion, in one sentence.
    pub title: String,
    pub text: String,
    pub next_step: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct BriefRun {
    pub path: String,
    pub id: String,
    pub turbo_version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "f64")]
    pub duration_ms: Option<f64>,
}
/// Tasks of the second build, by outcome.
#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct Counts {
    pub reused: usize,
    pub executed: usize,
    pub failed: usize,
    pub unknown: usize,
    /// Present in only one of the two builds.
    pub unmatched: usize,
}
/// A comparison without the tasks that were reused. Causes come before the tasks that only
/// follow from them.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct Brief {
    pub before: BriefRun,
    pub after: BriefRun,
    pub counts: Counts,
    pub tasks: Vec<BriefTask>,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub tasks_omitted: usize,
    /// Each text once, in the order in which `tasks` first use it.
    pub explanations: Vec<Explanation>,
    /// Limits of this evidence. Mention the ones that matter for your answer.
    pub warnings: Vec<String>,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub warnings_omitted: usize,
}

fn change(d: &Difference) -> Change {
    let file = d.kind == DifferenceKind::File;
    let value = |v: &Option<String>| v.as_deref().filter(|_| !file).map(clip);
    Change {
        field: clip(&d.field),
        kind: d.kind,
        change: match (&d.before, &d.after) {
            (None, Some(_)) => ChangeType::Added,
            (Some(_), None) => ChangeType::Removed,
            _ => ChangeType::Modified,
        },
        before: value(&d.before),
        after: value(&d.after),
    }
}
/// Adds a task's explanation unless an earlier task has the same one, and returns its `id`.
/// The rule alone is not enough: some rules have more than one text, and the next one of the
/// same rule gets a number.
fn explain(t: &model::Task, explanations: &mut Vec<Explanation>) -> Result<String> {
    let (title, text, next_step) = (clip(&t.title), clip(&t.explanation), clip(&t.next_step));
    if let Some(known) = explanations
        .iter()
        .find(|e| e.title == title && e.text == text && e.next_step == next_step)
    {
        return Ok(known.id.clone());
    }
    let rule = serde_json::to_value(t.rule)?;
    let rule = rule.as_str().context("A rule has no name")?;
    let id = (1..)
        .map(|n| match n {
            1 => rule.to_owned(),
            n => format!("{rule}-{n}"),
        })
        .find(|id| explanations.iter().all(|e| e.id != *id))
        .context("No free explanation id")?;
    explanations.push(Explanation {
        id: id.clone(),
        title,
        text,
        next_step,
    });
    Ok(id)
}
/// Reading order: failures, then causes, then unknowns, then consequences.
fn order(rule: Rule) -> u8 {
    match rule {
        Rule::Failed => 0,
        Rule::ChangedInput | Rule::ChangedMetadata => 1,
        Rule::ChangedKey | Rule::SameKeyMiss => 2,
        Rule::MissingEvidence | Rule::Unknown => 3,
        Rule::UpstreamLink => 4,
        Rule::Unmatched => 5,
        Rule::Reused => 6,
    }
}

/// The name to show for a build: relative to the project where possible.
pub fn shown(path: &Path, project: &Path) -> String {
    path.strip_prefix(project)
        .unwrap_or(path)
        .display()
        .to_string()
}
/// Compares two builds and names them relative to the project where possible.
pub fn compare(before: &Path, after: &Path, project: &Path, task: Option<&str>) -> Result<Brief> {
    let report = model::analyze_evidence(evidence(before)?, evidence(after)?)?;
    brief(&report, [before, after].map(|p| shown(p, project)), task)
}

/// Reduces a report. With `task`, returns that task alone with more of its changes, also when
/// it was reused.
pub fn brief(report: &Report, paths: [String; 2], task: Option<&str>) -> Result<Brief> {
    let mut counts = Counts::default();
    for t in &report.tasks {
        *match t.rule {
            Rule::Unmatched => &mut counts.unmatched,
            _ => match t.after_status {
                CacheStatus::Hit => &mut counts.reused,
                CacheStatus::Miss => &mut counts.executed,
                CacheStatus::Failed => &mut counts.failed,
                CacheStatus::Unavailable | CacheStatus::Unknown => &mut counts.unknown,
            },
        } += 1;
    }
    let mut selected: Vec<&model::Task> = report
        .tasks
        .iter()
        .filter(|t| task.map_or(t.rule != Rule::Reused, |id| t.id == id))
        .collect();
    if let Some(id) = task {
        ensure!(
            !selected.is_empty(),
            "No task `{}` in these builds. Task IDs look like `package#task`, for example `{}`.",
            clip(id),
            report
                .tasks
                .first()
                .map_or_else(|| "web#build".into(), |t| clip(&t.id))
        );
    }
    selected.sort_by_key(|t| order(t.rule));
    let tasks_omitted = selected.len().saturating_sub(TASKS_MAX);
    let changes_max = if task.is_some() {
        CHANGES_SINGLE_MAX
    } else {
        CHANGES_MAX
    };
    let [before_path, after_path] = paths;
    let run = |path: String, r: &model::Run| BriefRun {
        path: clip(&path),
        id: clip(&r.id),
        turbo_version: clip(&r.version),
        duration_ms: r.duration_ms,
    };
    let mut explanations = Vec::new();
    let tasks = selected
        .into_iter()
        .take(TASKS_MAX)
        .map(|t| {
            // Metadata names a cause directly, so it is listed before files.
            let mut changes: Vec<&Difference> = t.changes.iter().collect();
            changes.sort_by_key(|d| d.kind == DifferenceKind::File);
            Ok(BriefTask {
                id: clip(&t.id),
                before_status: t.before_status,
                after_status: t.after_status,
                rule: t.rule,
                explanation: explain(t, &mut explanations)?,
                changes_omitted: changes.len().saturating_sub(changes_max),
                changes: changes.into_iter().take(changes_max).map(change).collect(),
                changed_dependencies: t
                    .changed_dependencies
                    .iter()
                    .take(NAMES_MAX)
                    .map(|d| clip(d))
                    .collect(),
                changed_dependencies_omitted: t
                    .changed_dependencies
                    .len()
                    .saturating_sub(NAMES_MAX),
            })
        })
        .collect::<Result<_>>()?;
    Ok(Brief {
        before: run(before_path, &report.before),
        after: run(after_path, &report.after),
        counts,
        tasks,
        tasks_omitted,
        explanations,
        warnings: report
            .warnings
            .iter()
            .take(NAMES_MAX)
            .map(|w| clip(w))
            .collect(),
        warnings_omitted: report.warnings.len().saturating_sub(NAMES_MAX),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;

    fn task(id: &str, hash: &str, status: &str, inputs: Value) -> Value {
        let (package, name) = id.split_once('#').unwrap();
        json!({
            "taskId": id, "task": name, "package": package, "hash": hash, "inputs": inputs,
            "hashOfExternalDependencies": "e", "dependencies": [], "resolvedTaskDefinition": {},
            "cache": {"status": status}, "execution": {"startTime": 1, "endTime": 2, "exitCode": 0},
        })
    }
    fn summary(start: u64, version: &str, tasks: Vec<Value>) -> Value {
        json!({
            "id": format!("run-{start}"), "version": "1", "turboVersion": version,
            "globalCacheInputs": {}, "tasks": tasks,
            "execution": {"startTime": start, "endTime": start + 5, "exitCode": 0},
        })
    }
    fn project() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("rebuildlens-brief-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(dir.join(RUNS)).unwrap();
        dir
    }
    fn save(dir: &Path, name: &str, v: &Value) {
        fs::write(dir.join(RUNS).join(name), v.to_string()).unwrap();
    }
    fn analyzed(a: Value, b: Value, task: Option<&str>) -> Result<Brief> {
        let report = model::analyze(json!({"before": a, "after": b}))?;
        brief(&report, ["a.json".into(), "b.json".into()], task)
    }

    #[test]
    fn latest_pair_skips_other_tasks_versions_and_unusable_files() {
        let dir = project();
        let build = |start, version: &str| {
            summary(
                start,
                version,
                vec![task("web#build", "1", "MISS", json!({"a": "1"}))],
            )
        };
        save(&dir, "one.json", &build(100, "2.11.10"));
        save(&dir, "two.json", &build(200, "2.10.13"));
        save(
            &dir,
            "three.json",
            &summary(
                300,
                "2.11.10",
                vec![task("web#lint", "1", "MISS", json!({}))],
            ),
        );
        save(&dir, "four.json", &build(400, "2.11.10"));
        fs::write(dir.join(RUNS).join("broken.json"), "{ not json").unwrap();
        let list = builds(&dir, 10).unwrap();
        let order: Vec<_> = list.builds.iter().map(|b| b.path.as_str()).collect();
        assert_eq!(
            order,
            [
                ".turbo/runs/four.json",
                ".turbo/runs/three.json",
                ".turbo/runs/two.json",
                ".turbo/runs/one.json"
            ]
        );
        assert_eq!(list.skipped.len(), 1);
        assert!(!list.skipped[0].reason.contains("not json"), "no file text");
        let (before, after) = latest_pair(&dir).unwrap();
        assert!(before.ends_with("one.json") && after.ends_with("four.json"));
        fs::remove_file(dir.join(RUNS).join("one.json")).unwrap();
        let error = latest_pair(&dir).unwrap_err().to_string();
        assert!(error.contains("no earlier build"), "{error}");
        assert_eq!(builds(&dir, 1).unwrap().omitted, 3);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_project_without_summaries_gets_a_next_step() {
        let dir = std::env::temp_dir().join(format!("rebuildlens-none-{}", uuid::Uuid::new_v4()));
        let list = builds(&dir, 10).unwrap();
        assert!(list.builds.is_empty());
        assert!(list.hint.unwrap().contains("--summarize"));
        assert!(latest_pair(&dir).is_err());
    }

    #[test]
    fn causes_come_first_and_every_limit_is_reported() {
        let files = |value: &str| -> Value {
            (0..CHANGES_MAX + 7)
                .map(|i| (format!("src/{i:03}.ts"), json!(value)))
                .collect::<serde_json::Map<_, _>>()
                .into()
        };
        let build = |start, value: &str, status: &str| {
            let mut tasks = vec![
                task("lib#build", value, status, files(value)),
                task("same#build", "s", "HIT", json!({"a": "1"})),
            ];
            for i in 0..TASKS_MAX + 2 {
                let mut t = task(
                    &format!("app{i:02}#build"),
                    value,
                    status,
                    json!({"a": "1"}),
                );
                t["dependencies"] = json!(["lib#build"]);
                tasks.push(t);
            }
            summary(start, "2.11.10", tasks)
        };
        let result = analyzed(build(1, "x", "HIT"), build(9, "y", "MISS"), None).unwrap();
        assert_eq!(result.tasks[0].id, "lib#build");
        assert_eq!(result.tasks[0].rule, Rule::ChangedInput);
        assert_eq!(result.tasks[0].changes.len(), CHANGES_MAX);
        assert_eq!(result.tasks[0].changes_omitted, 7);
        assert_eq!(result.tasks[0].changes[0].change, ChangeType::Modified);
        assert_eq!(result.tasks[0].changes[0].before, None, "no fingerprints");
        assert_eq!(result.tasks[1].changed_dependencies, ["lib#build"]);
        assert_eq!(result.tasks.len(), TASKS_MAX);
        assert_eq!(result.tasks_omitted, 3);
        assert_eq!((result.counts.reused, result.counts.executed), (1, 43));
        assert!(result.tasks.iter().all(|t| t.id != "same#build"));

        let one = analyzed(
            build(1, "x", "HIT"),
            build(9, "y", "MISS"),
            Some("lib#build"),
        )
        .unwrap();
        assert_eq!((one.tasks.len(), one.tasks[0].changes_omitted), (1, 0));
        let error = analyzed(build(1, "x", "HIT"), build(9, "y", "MISS"), Some("nope"))
            .unwrap_err()
            .to_string();
        assert!(error.contains("package#task"), "{error}");
    }

    #[test]
    fn every_explanation_is_sent_once_and_each_task_finds_its_own() {
        let build = |start, value: &str| {
            let mut configured = task("config#build", value, "MISS", json!({"a": "1"}));
            configured["resolvedTaskDefinition"] = json!({"outputs": [value]});
            let mut variable = task("env#build", value, "MISS", json!({"a": "1"}));
            variable["environmentVariables"] = json!({
                "configured": [format!("API_URL={}", value.repeat(64))], "inferred": []
            });
            let mut tasks = vec![configured, variable];
            tasks
                .extend(["one", "two", "three"].map(|name| {
                    task(&format!("{name}#build"), value, "MISS", json!({"a": value}))
                }));
            summary(start, "2.11.10", tasks)
        };
        let (a, b) = (build(1, "a"), build(9, "b"));
        let report = model::analyze(json!({"before": a, "after": b})).unwrap();
        let result = brief(&report, ["a".into(), "b".into()], None).unwrap();
        assert_eq!(result.tasks.len(), 5);
        assert_eq!(result.explanations.len(), 3, "{:?}", result.explanations);
        // One rule with two texts must not mix them up.
        let ids: BTreeSet<_> = result.explanations.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(
            ids,
            BTreeSet::from(["changed-input", "changed-metadata", "changed-metadata-2"])
        );
        for t in &result.tasks {
            let full = report.tasks.iter().find(|r| r.id == t.id).unwrap();
            let shown = result
                .explanations
                .iter()
                .find(|e| e.id == t.explanation)
                .unwrap();
            assert_eq!(
                (&shown.title, &shown.text, &shown.next_step),
                (&full.title, &full.explanation, &full.next_step)
            );
        }
        // Nothing was shortened, so the answer does not talk about omissions.
        let text = serde_json::to_string(&result).unwrap();
        assert!(
            !text.contains("Omitted\":") && !text.contains(":null"),
            "{text}"
        );
    }

    #[test]
    fn imported_text_is_shortened_and_cannot_hide_characters() {
        let name = format!("{}\u{202E}\u{1b}[2J", "n".repeat(TEXT_MAX * 2));
        let build = |value: &str| {
            summary(
                1,
                "2.11.10",
                vec![task(
                    "web#build",
                    value,
                    "MISS",
                    json!({name.clone(): value}),
                )],
            )
        };
        let result = analyzed(build("1"), build("2"), None).unwrap();
        let field = &result.tasks[0].changes[0].field;
        assert_eq!(field.chars().count(), TEXT_MAX);
        assert!(field.ends_with('…'));
    }
}
