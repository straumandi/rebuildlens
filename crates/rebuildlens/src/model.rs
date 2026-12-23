use crate::capture::{self, Capture, EvidenceOrigin, Recording, RecordingStatus};
use anyhow::{Context, Result, ensure};
use schemars::{JsonSchema, Schema, SchemaGenerator, json_schema};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;
use std::{
    borrow::Cow,
    collections::{BTreeMap, BTreeSet},
};

/// Report format version. Readers must reject any other value instead of guessing a shape.
pub const REPORT_SCHEMA_VERSION: u32 = 1;

/// Serializes as the literal report version and refuses every other version when read.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ReportVersion;
impl Serialize for ReportVersion {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u32(REPORT_SCHEMA_VERSION)
    }
}
impl<'de> Deserialize<'de> for ReportVersion {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let version = u32::deserialize(deserializer)?;
        if version == REPORT_SCHEMA_VERSION {
            Ok(Self)
        } else {
            Err(serde::de::Error::custom(format!(
                "unsupported report schema version {version}; this build reads version {REPORT_SCHEMA_VERSION}"
            )))
        }
    }
}
impl JsonSchema for ReportVersion {
    fn inline_schema() -> bool {
        true
    }
    fn schema_name() -> Cow<'static, str> {
        "ReportVersion".into()
    }
    fn json_schema(_: &mut SchemaGenerator) -> Schema {
        json_schema!({ "type": "integer", "const": REPORT_SCHEMA_VERSION })
    }
}

/// Task outcome in one build. `UNAVAILABLE` means the task is absent from that build;
/// `UNKNOWN` means Turbo reported a cache status this adapter does not interpret.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CacheStatus {
    Hit,
    Miss,
    Failed,
    Unavailable,
    Unknown,
}
impl CacheStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Hit => "HIT",
            Self::Miss => "MISS",
            Self::Failed => "FAILED",
            Self::Unavailable => "UNAVAILABLE",
            Self::Unknown => "UNKNOWN",
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum DifferenceKind {
    File,
    Dependencies,
    Configuration,
}
/// Explanation rule chosen for a task; each has its own title and next step.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "kebab-case")]
pub enum Rule {
    Unmatched,
    Reused,
    Failed,
    Unknown,
    ChangedInput,
    ChangedMetadata,
    UpstreamLink,
    ChangedKey,
    SameKeyMiss,
    MissingEvidence,
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Run {
    #[schemars(length(max = ID_MAX))]
    pub id: String,
    #[schemars(length(max = SHORT_MAX))]
    pub tool: String,
    #[schemars(length(max = SHORT_MAX))]
    pub version: String,
    #[schemars(range(min = 0))]
    pub duration_ms: Option<f64>,
    /// Provenance and per-capability completeness of this build's evidence.
    pub capture: Capture,
    /// What RebuildLens observed when it ran this build itself; absent for imported summaries.
    pub recording: Option<Recording>,
}
/// One build's evidence: Turbo's summary, plus RebuildLens's own observations if it recorded
/// the build.
pub struct Evidence {
    pub summary: Value,
    pub recording: Option<Recording>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Difference {
    #[schemars(length(max = FIELD_MAX))]
    pub field: String,
    #[schemars(length(max = FIELD_MAX))]
    pub before: Option<String>,
    #[schemars(length(max = FIELD_MAX))]
    pub after: Option<String>,
    pub kind: DifferenceKind,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Task {
    #[schemars(length(max = ID_MAX))]
    pub id: String,
    #[schemars(length(max = ID_MAX))]
    pub package: String,
    #[schemars(length(max = ID_MAX))]
    pub name: String,
    pub before_status: CacheStatus,
    pub after_status: CacheStatus,
    #[schemars(length(max = SHORT_MAX))]
    pub before_hash: Option<String>,
    #[schemars(length(max = SHORT_MAX))]
    pub after_hash: Option<String>,
    #[schemars(range(min = 0))]
    pub duration_ms: Option<f64>,
    #[schemars(length(max = CHANGES_MAX))]
    pub changes: Vec<Difference>,
    #[schemars(length(max = DEPENDENCIES_MAX))]
    pub dependencies: Vec<String>,
    #[schemars(length(max = DEPENDENCIES_MAX))]
    pub changed_dependencies: Vec<String>,
    pub rule: Rule,
    pub title: String,
    pub explanation: String,
    pub next_step: String,
    pub evidence: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Report {
    pub schema_version: ReportVersion,
    #[schemars(length(max = 64))]
    pub product: String,
    #[schemars(length(max = 1024))]
    pub source: String,
    pub before: Run,
    pub after: Run,
    #[schemars(length(max = 20000))]
    pub tasks: Vec<Task>,
    #[schemars(length(max = 20002))]
    pub warnings: Vec<String>,
}
/// Contract bounds in UTF-16 code units, the unit the generated browser validators measure.
/// The schema annotations above use the same constants; `analyze` enforces them in Rust.
pub const ID_MAX: usize = 1024;
pub const SHORT_MAX: usize = 256;
pub const FIELD_MAX: usize = 4096;
pub const CHANGES_MAX: usize = 100_000;
pub const DEPENDENCIES_MAX: usize = 10_000;
fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}
fn within(field: &str, value: &str, max: usize) -> Result<()> {
    ensure!(
        utf16_len(value) <= max,
        "Summary field `{field}` exceeds {max} characters"
    );
    Ok(())
}
/// Rejects a comparison whose imported identifiers the report contract cannot carry.
/// Identifiers are never shortened: a truncated task ID or hash would misidentify evidence.
fn check_bounds(r: &Report) -> Result<()> {
    for run in [&r.before, &r.after] {
        within("id", &run.id, ID_MAX)?;
        within("turboVersion", &run.version, SHORT_MAX)?;
    }
    for t in &r.tasks {
        within("tasks[].taskId", &t.id, ID_MAX)?;
        within("tasks[].package", &t.package, ID_MAX)?;
        within("tasks[].task", &t.name, ID_MAX)?;
        for hash in [&t.before_hash, &t.after_hash].into_iter().flatten() {
            within("tasks[].hash", hash, SHORT_MAX)?;
        }
        ensure!(
            t.changes.len() <= CHANGES_MAX,
            "Task {} has more than {CHANGES_MAX} changed inputs",
            t.id
        );
        for d in &t.changes {
            within("tasks[].inputs key", &d.field, FIELD_MAX)?;
            for value in [&d.before, &d.after].into_iter().flatten() {
                within("tasks[].inputs value", value, FIELD_MAX)?;
            }
        }
        ensure!(
            t.dependencies.len() <= DEPENDENCIES_MAX,
            "Task {} lists more than {DEPENDENCIES_MAX} dependencies",
            t.id
        );
        for d in &t.dependencies {
            within("tasks[].dependencies", d, ID_MAX)?;
        }
    }
    Ok(())
}
/// Elapsed time from summary timestamps; overflowing or reversed spans become unavailable.
pub fn elapsed(v: &Value) -> Option<f64> {
    v["execution"]["endTime"]
        .as_f64()
        .zip(v["execution"]["startTime"].as_f64())
        .map(|(e, s)| e - s)
        .filter(|d| d.is_finite() && *d >= 0.)
}
fn text(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::to_owned)
}
fn task_map(v: &Value) -> Result<BTreeMap<String, &Value>> {
    let mut map = BTreeMap::new();
    for task in capture::summary_tasks(v)? {
        let id = task["taskId"].as_str().context("Task has no taskId")?;
        ensure!(
            map.insert(id.to_owned(), task).is_none(),
            "Duplicate task identity: {id}"
        );
    }
    Ok(map)
}
pub fn status(v: Option<&Value>) -> CacheStatus {
    let Some(v) = v else {
        return CacheStatus::Unavailable;
    };
    if v["cache"]["status"].as_str() == Some("HIT") {
        return CacheStatus::Hit;
    }
    if !capture::execution_present(&v["execution"]) {
        return CacheStatus::Unknown;
    }
    if v["execution"]["exitCode"].as_i64().is_some_and(|x| x != 0) {
        return CacheStatus::Failed;
    }
    match v["cache"]["status"].as_str() {
        Some("HIT") => CacheStatus::Hit,
        Some("MISS") => CacheStatus::Miss,
        _ => CacheStatus::Unknown,
    }
}
fn edge_set(value: &Value) -> Option<BTreeSet<Option<&str>>> {
    value
        .as_array()
        .map(|edges| edges.iter().map(Value::as_str).collect())
}
fn changed_map(a: &Value, b: &Value, key: &str, kind: DifferenceKind, out: &mut Vec<Difference>) {
    if key == "inputs" && (!capture::inputs_present(&a[key]) || !capture::inputs_present(&b[key])) {
        return;
    }
    if let (Some(a), Some(b)) = (a[key].as_object(), b[key].as_object()) {
        let keys: BTreeSet<_> = a.keys().chain(b.keys()).collect();
        for k in keys {
            if a.get(k) != b.get(k) {
                out.push(Difference {
                    field: k.clone(),
                    before: a.get(k).and_then(Value::as_str).map(str::to_owned),
                    after: b.get(k).and_then(Value::as_str).map(str::to_owned),
                    kind,
                });
            }
        }
    }
}
/// Variables Turbo recorded as task or global inputs: name to value hash (`NAME=<sha256>`, or
/// `NAME=` for an empty value; an unset variable is absent). `None` when either list is missing
/// or holds an entry in another form, so an unreadable record is never read as "not set".
fn environment(v: &Value) -> Option<BTreeMap<&str, &str>> {
    let mut map = BTreeMap::new();
    for list in ["configured", "inferred"] {
        for entry in v["environmentVariables"][list].as_array()? {
            let (name, hash) = entry.as_str()?.split_once('=')?;
            let native = hash.is_empty()
                || (hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()));
            if name.is_empty() || !native {
                return None;
            }
            map.insert(name, hash);
        }
    }
    Some(map)
}
/// Names of variables whose recorded value differs, with whether each build recorded one.
/// The value hashes stay out of the report: a short value can be guessed from its hash.
fn changed_environment<'a>(a: &'a Value, b: &'a Value) -> Vec<(&'a str, bool, bool)> {
    let Some((a, b)) = environment(a).zip(environment(b)) else {
        return Vec::new();
    };
    let names: BTreeSet<_> = a.keys().chain(b.keys()).copied().collect();
    names
        .into_iter()
        .filter(|name| a.get(name) != b.get(name))
        .map(|name| (name, a.contains_key(name), b.contains_key(name)))
        .collect()
}
const ENVIRONMENT_FIELD: &str = "Environment variable ";
/// Names the global cache inputs that differ. Values are never included.
fn changed_globals(a: &Value, b: &Value) -> Vec<String> {
    let mut names = Vec::new();
    if let (Some(x), Some(y)) = (a["files"].as_object(), b["files"].as_object()) {
        let paths: BTreeSet<_> = x.keys().chain(y.keys()).collect();
        names.extend(
            paths
                .into_iter()
                .filter(|path| x.get(*path) != y.get(*path))
                .map(|path| format!("file {path}")),
        );
    }
    names.extend(
        changed_environment(a, b)
            .into_iter()
            .map(|(name, ..)| format!("environment variable {name}")),
    );
    if let (Some(x), Some(y)) = (a.get("engines"), b.get("engines"))
        && x != y
    {
        names.push("package.json engines".into());
    }
    names
}
// Compare keys only when both summaries supply nonempty string fingerprints.
fn hash(v: &Value) -> Option<&str> {
    v["hash"].as_str().filter(|key| !key.is_empty())
}
fn key_changed(a: &Value, b: &Value) -> bool {
    hash(a).zip(hash(b)).is_some_and(|(a, b)| a != b)
}
fn run(v: &Value, recording: Option<Recording>) -> Result<Run> {
    let mut capture = capture::describe(v)?;
    if recording.is_some() {
        capture.origin = EvidenceOrigin::Recorded;
    }
    Ok(Run {
        id: text(v, "id").unwrap_or("unnamed".into()),
        tool: "Turborepo task cache".into(),
        version: text(v, "turboVersion").unwrap_or_default(),
        duration_ms: elapsed(v),
        capture,
        recording,
    })
}
/// Keeps a joined list within the report's 4096-character difference bound.
fn joined(items: &[&str]) -> String {
    let mut text = items.join(", ");
    if text.encode_utf16().count() > 4096 {
        let mut used = 0;
        text = text
            .chars()
            .take_while(|c| {
                used += c.len_utf16();
                used <= 4080
            })
            .collect();
        text.push_str(" … [truncated]");
    }
    text
}
/// Analyzes two imported summaries (`{"before": …, "after": …}`), as the local API receives them.
pub fn analyze(mut value: Value) -> Result<Report> {
    analyze_evidence(
        Evidence {
            summary: value["before"].take(),
            recording: None,
        },
        Evidence {
            summary: value["after"].take(),
            recording: None,
        },
    )
}
pub fn analyze_evidence(before: Evidence, after: Evidence) -> Result<Report> {
    let a = &before.summary;
    let b = &after.summary;
    let am = task_map(a)?;
    let bm = task_map(b)?;
    let comparability = capture::comparability(a, b)?;
    let (before_run, after_run) = (run(a, before.recording)?, run(b, after.recording)?);
    let mut warnings=vec!["Task cache evidence only. Inner Next.js compiler/runtime caches were not observed. Input fingerprints do not reveal file text or prove an input is unnecessary.".into()];
    warnings.extend(comparability);
    // Both builds share one Turbo version (checked by `comparability`).
    if let Some(warning) = capture::unverified_turbo(&before_run.capture.tool_version) {
        warnings.push(warning);
    }
    for (label, r) in [("First", &before_run), ("Second", &after_run)] {
        if let Some(recording) = &r.recording
            && recording.status != RecordingStatus::Completed
        {
            warnings.push(format!(
                "{label} build {} under RebuildLens recording. Its summary covers only what Turbo recorded before it ended.",
                recording.status.as_str()
            ));
        }
    }
    if let (Some(x), Some(y)) = (&before_run.recording, &after_run.recording)
        && x.command_fingerprint != y.command_fingerprint
    {
        warnings.push(
            "The recorded builds ran different command lines (text not stored). Compare builds of the same command.".into(),
        );
    }
    for (label, capture) in [
        ("First", &before_run.capture),
        ("Second", &after_run.capture),
    ] {
        for (name, completeness) in capture.completeness.gaps() {
            warnings.push(format!(
                "{label} build: {name} are {}. Comparisons that need them stay unknown.",
                completeness.as_str()
            ));
        }
    }
    // Absent global metadata is unavailable, not a difference.
    let global_changed = a["globalCacheInputs"].is_object()
        && b["globalCacheInputs"].is_object()
        && a["globalCacheInputs"] != b["globalCacheInputs"];
    if global_changed {
        const SHOWN: usize = 20;
        let names = changed_globals(&a["globalCacheInputs"], &b["globalCacheInputs"]);
        let mut named = names
            .iter()
            .take(SHOWN)
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join(", ");
        if names.len() > SHOWN {
            named.push_str(&format!(" and {} more", names.len() - SHOWN));
        }
        warnings.push(format!(
            "Global cache metadata differs{}. Environment values and command text are deliberately omitted from this report; inspect original summaries locally.",
            if named.is_empty() { String::new() } else { format!(": {named}") }
        ));
    }
    let ids: BTreeSet<_> = am.keys().chain(bm.keys()).cloned().collect();
    // Only two recorded hashes can show a change; a missing hash is unknown, not different.
    let changed_ids: BTreeSet<_> = bm
        .iter()
        .filter(|(id, t)| am.get(*id).is_some_and(|p| key_changed(p, t)))
        .map(|(id, _)| id.clone())
        .collect();
    let mut tasks = Vec::new();
    for id in ids {
        let av = am.get(&id).copied();
        let bv = bm.get(&id).copied();
        let a = av.unwrap_or(&Value::Null);
        let b = bv.unwrap_or(&Value::Null);
        let t = bv.or(av).unwrap();
        let mut changes = Vec::new();
        let mut task_warnings = Vec::new();
        changed_map(a, b, "inputs", DifferenceKind::File, &mut changes);
        let paired = av.is_some() && bv.is_some();
        // Fingerprints and definitions are compared only when both builds recorded them.
        if let (Some(x), Some(y)) = (
            a["hashOfExternalDependencies"].as_str(),
            b["hashOfExternalDependencies"].as_str(),
        ) && !x.is_empty()
            && !y.is_empty()
            && x != y
        {
            changes.push(Difference {
                field: "External dependency fingerprint".into(),
                before: text(a, "hashOfExternalDependencies"),
                after: text(b, "hashOfExternalDependencies"),
                kind: DifferenceKind::Dependencies,
            });
        }
        if a["resolvedTaskDefinition"].is_object()
            && b["resolvedTaskDefinition"].is_object()
            && a["resolvedTaskDefinition"] != b["resolvedTaskDefinition"]
        {
            changes.push(Difference {
                field: "Task definition".into(),
                before: Some("Previous definition (values omitted)".into()),
                after: Some("Changed definition (values omitted)".into()),
                kind: DifferenceKind::Configuration,
            });
        }
        for (name, was_set, is_set) in changed_environment(a, b) {
            let shown =
                |set: bool, value: &str| Some(if set { value.into() } else { "Not set".into() });
            changes.push(Difference {
                field: format!("{ENVIRONMENT_FIELD}{name}"),
                before: shown(was_set, "Previous value (omitted)"),
                after: shown(is_set, "Changed value (omitted)"),
                kind: DifferenceKind::Configuration,
            });
        }
        if capture::graph_present(&a["dependencies"]) && capture::graph_present(&b["dependencies"])
        {
            let (x, y) = (
                a["dependencies"].as_array().unwrap(),
                b["dependencies"].as_array().unwrap(),
            );
            let names = |list: &Vec<Value>| -> BTreeSet<String> {
                list.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_owned)
                    .collect()
            };
            let (x, y) = (names(x), names(y));
            if x != y {
                let removed: Vec<&str> = x.difference(&y).map(String::as_str).collect();
                let added: Vec<&str> = y.difference(&x).map(String::as_str).collect();
                changes.push(Difference {
                    field: "Upstream tasks (removed → added)".into(),
                    before: Some(joined(&removed)),
                    after: Some(joined(&added)),
                    kind: DifferenceKind::Dependencies,
                });
            }
        }
        let dependencies: Vec<String> = t["dependencies"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect();
        let changed_dependencies: Vec<String> = dependencies
            .iter()
            .filter(|dep| {
                **dep != id
                    && changed_ids.contains(*dep)
                    && a["dependencies"].as_array().is_some_and(|edges| {
                        edges.iter().any(|edge| edge.as_str() == Some(dep.as_str()))
                    })
            })
            .cloned()
            .collect();
        let before_status = status(av);
        let after_status = status(bv);
        let hashes_known =
            capture::fingerprint_present(&a["hash"]) && capture::fingerprint_present(&b["hash"]);
        let inputs_known =
            capture::inputs_present(&a["inputs"]) && capture::inputs_present(&b["inputs"]);
        let key_changed = key_changed(a, b);
        let files = changes
            .iter()
            .filter(|c| c.kind == DifferenceKind::File)
            .count();
        let (rule, title, explanation, next_step) = if av.is_none() || bv.is_none() {
            (
                Rule::Unmatched,
                "This task exists in only one build.",
                "No paired observation is available. A rename is not assumed.",
                "Check package/task selection and topology in both builds.",
            )
        } else if after_status == CacheStatus::Hit {
            (
                Rule::Reused,
                "This task reused its cached result.",
                "Turbo reported a task cache HIT. Changed evidence is still shown if present.",
                "No cache miss to investigate in the second build.",
            )
        } else if after_status == CacheStatus::Failed {
            (
                Rule::Failed,
                "The task failed during this build.",
                "Execution failure is separate from cache reuse. The tool-provided exit status is nonzero.",
                "Inspect the original build output before investigating cache behavior.",
            )
        } else if after_status != CacheStatus::Miss {
            (
                Rule::Unknown,
                "The cache outcome is unavailable.",
                "This adapter does not interpret the supplied status as an execution or cache hit.",
                "Inspect native evidence and adapter compatibility.",
            )
        } else if files > 0 {
            (
                Rule::ChangedInput,
                "Declared file inputs changed.",
                "Turbo recorded different input fingerprints. These changes are evidence relevant to its task hash; no file content or precise exclusive cause is inferred.",
                "Review the changed paths. Keep correctness-critical inputs declared.",
            )
        } else if !changes.is_empty()
            && changes.iter().all(|c| {
                c.kind == DifferenceKind::Configuration && c.field.starts_with(ENVIRONMENT_FIELD)
            })
        {
            (
                Rule::ChangedMetadata,
                "Declared environment variables changed.",
                "Turbo recorded different values for environment variables that are part of this task's key. Names are listed; values are omitted. No exclusive cause is inferred.",
                "Check why these variables differ between the two builds. Keep variables that affect the output declared.",
            )
        } else if !changes.is_empty() {
            (
                Rule::ChangedMetadata,
                "Task or dependency metadata changed.",
                "Captured task configuration or external dependency fingerprints differ.",
                "Inspect the metadata changes alongside the native summary.",
            )
        } else if !hashes_known {
            (
                Rule::MissingEvidence,
                "Task hashes are unavailable.",
                "At least one build did not record this task's hash, so a changed or unchanged key cannot be established. Missing evidence is not treated as equal.",
                "Capture both builds with `turbo run --summarize` so each task records its hash.",
            )
        } else if !inputs_known {
            (
                Rule::MissingEvidence,
                "The file fingerprints are unavailable.",
                "At least one build did not record usable file input fingerprints. Missing evidence cannot establish changed or unchanged files, or attribute this miss to an upstream task.",
                "Capture both builds with file input fingerprints, then compare again.",
            )
        } else if !changed_dependencies.is_empty() && key_changed {
            (
                Rule::UpstreamLink,
                "An upstream task hash changed.",
                "A recorded dependency edge connects this task to a changed upstream hash. Propagation is an investigation path, not proof of changed output bytes.",
                "Open the linked task and inspect its input changes.",
            )
        } else if key_changed {
            (
                Rule::ChangedKey,
                "The task key changed; the full cause is unknown.",
                "The summaries have different hashes without a supported finer-grained explanation. Global inputs and unexposed tool evidence may be relevant.",
                "Inspect native global cache metadata and tool diagnostics.",
            )
        } else {
            (
                Rule::SameKeyMiss,
                "Same task key. No cache reuse.",
                "Turbo reported MISS for the same key. These summaries cannot establish eviction, cache availability, permissions, or an absent remote entry.",
                "Check cache configuration and storage diagnostics. Do not delete correctness inputs.",
            )
        };
        if paired && !inputs_known {
            task_warnings.push(format!(
                "{id}: file fingerprints unavailable in one or both summaries."
            ));
        }
        if paired && !hashes_known {
            task_warnings.push(format!(
                "{id}: task hash unavailable in one or both summaries."
            ));
        }
        if after_status == CacheStatus::Hit
            && b["execution"]["exitCode"]
                .as_i64()
                .is_some_and(|code| code != 0)
        {
            task_warnings.push(format!("{id}: native HIT conflicts with nonzero execution metadata; inspect the original summary."));
        }
        // Edge order is not topology; compare as sets, keeping invalid entries distinct.
        if paired && edge_set(&a["dependencies"]) != edge_set(&b["dependencies"]) {
            task_warnings.push(format!("{id}: dependency topology differs; only persistent captured edges support upstream links."));
        }
        if !task_warnings.is_empty() {
            warnings.push(task_warnings.join(" "));
        }
        tasks.push(Task {
            id,
            package: text(t, "package").unwrap_or("root".into()),
            name: text(t, "task").unwrap_or("task".into()),
            before_status,
            after_status,
            before_hash: hash(a).map(str::to_owned),
            after_hash: hash(b).map(str::to_owned),
            duration_ms: elapsed(b),
            changes,
            dependencies,
            changed_dependencies,
            rule,
            title: title.into(),
            explanation: explanation.into(),
            next_step: next_step.into(),
            evidence:
                "Turbo run summary schema 1 · tasks[].inputs/hash/cache/execution/dependencies"
                    .into(),
        });
    }
    tasks.sort_by_key(|t| (t.rule == Rule::Reused, t.changes.is_empty(), t.id.clone()));
    let report = Report {
        schema_version: ReportVersion,
        product: "RebuildLens".into(),
        source: "imported Turbo summaries".into(),
        before: before_run,
        after: after_run,
        tasks,
        warnings,
    };
    check_bounds(&report)?;
    Ok(report)
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn summary(hash: &str, input: &str, status: &str) -> Value {
        json!({"version":"1","turboVersion":"2.10.13","id":"run","execution":{"startTime":1,"endTime":10},"tasks":[{"taskId":"web#build","task":"build","package":"web","hash":hash,"inputs":{"src/a.ts":input},"cache":{"status":status},"execution":{"startTime":1,"endTime":10,"exitCode":0},"dependencies":[]}]})
    }
    fn pair(a: Value, b: Value) -> Value {
        json!({"before":a,"after":b})
    }
    #[test]
    fn redacted_empty_and_unfinished_native_evidence_is_not_a_known_miss() {
        for field in ["hash", "inputs", "execution"] {
            let mut a = summary("a", "x", "MISS");
            a["tasks"][0][field] = match field {
                "hash" => json!(""),
                "inputs" => json!({"redacted":null}),
                _ => json!({}),
            };
            let r = analyze(pair(a.clone(), a)).unwrap();
            assert!(matches!(
                r.tasks[0].rule,
                Rule::MissingEvidence | Rule::Unknown
            ));
            assert!(r.tasks[0].changes.is_empty());
        }
    }
    #[test]
    fn empty_upstream_hash_is_not_linked_and_missing_inputs_do_not_claim_a_changed_key() {
        let mut a = summary("a", "x", "MISS");
        a["tasks"][0]["inputs"] = json!({"redacted":null});
        let report = analyze(pair(a.clone(), a)).unwrap();
        assert_eq!(report.tasks[0].rule, Rule::MissingEvidence);
        assert!(!report.tasks[0].title.contains("key changed"));
        let mut a = summary("web-a", "x", "MISS");
        let mut b = summary("web-b", "x", "MISS");
        let mut upstream = a["tasks"][0].clone();
        upstream["taskId"] = json!("lib#build");
        upstream["hash"] = json!("");
        a["tasks"].as_array_mut().unwrap().push(upstream.clone());
        upstream["hash"] = json!("known");
        b["tasks"].as_array_mut().unwrap().push(upstream);
        for v in [&mut a, &mut b] {
            v["tasks"][0]["dependencies"] = json!(["lib#build"]);
        }
        let report = analyze(pair(a, b)).unwrap();
        let web = report.tasks.iter().find(|t| t.id == "web#build").unwrap();
        assert!(web.changed_dependencies.is_empty());
        assert_eq!(web.rule, Rule::ChangedKey);
    }
    #[test]
    fn unverified_turbo_versions_are_named_in_the_report() {
        let verified = analyze(pair(summary("a", "x", "HIT"), summary("b", "y", "MISS"))).unwrap();
        assert!(
            !verified
                .warnings
                .iter()
                .any(|w| w.contains("not in the verified set"))
        );
        let (mut a, mut b) = (summary("a", "x", "HIT"), summary("b", "y", "MISS"));
        a["turboVersion"] = json!("2.8.0");
        b["turboVersion"] = json!("2.8.0");
        let report = analyze(pair(a, b)).unwrap();
        assert!(
            report
                .warnings
                .iter()
                .any(|w| w.contains("Turbo 2.8.0 is not in the verified set"))
        );
    }
    #[test]
    fn files_explain_changed_evidence() {
        let r = analyze(pair(summary("a", "x", "HIT"), summary("b", "y", "MISS"))).unwrap();
        assert_eq!(r.tasks[0].rule, Rule::ChangedInput);
        assert_eq!(r.tasks[0].changes[0].field, "src/a.ts");
    }
    #[test]
    fn same_key_miss_does_not_invent_eviction() {
        let r = analyze(pair(summary("a", "x", "HIT"), summary("a", "x", "MISS"))).unwrap();
        assert_eq!(r.tasks[0].rule, Rule::SameKeyMiss);
    }
    #[test]
    fn hit_is_not_wasted_work() {
        let r = analyze(pair(summary("a", "x", "MISS"), summary("a", "x", "HIT"))).unwrap();
        assert_eq!(r.tasks[0].rule, Rule::Reused);
    }
    #[test]
    fn dry_run_is_rejected() {
        let mut v = summary("a", "x", "HIT");
        v["tasks"][0].as_object_mut().unwrap().remove("execution");
        assert!(analyze(pair(v.clone(), v)).is_err());
    }
    #[test]
    fn incompatible_versions_rejected() {
        let a = summary("a", "x", "HIT");
        let mut b = a.clone();
        b["turboVersion"] = json!("2.11.0");
        assert!(analyze(pair(a, b)).is_err());
    }
    #[test]
    fn secrets_are_not_copied() {
        let mut a = summary("a", "x", "HIT");
        a["tasks"][0]["environmentVariables"] = json!({"SECRET":"private-value"});
        let s = serde_json::to_string(&analyze(pair(a.clone(), a)).unwrap()).unwrap();
        assert!(!s.contains("private-value"));
    }
    fn with_env(mut v: Value, configured: Value, inferred: Value) -> Value {
        v["tasks"][0]["environmentVariables"] =
            json!({"configured": configured, "inferred": inferred});
        v
    }
    #[test]
    fn a_changed_declared_variable_is_named_without_its_value_or_hash() {
        let (x, y) = ("a1".repeat(32), "b2".repeat(32));
        let a = with_env(
            summary("a", "x", "MISS"),
            json!([format!("API_URL={x}"), format!("SAME={x}"), "EMPTY="]),
            json!([]),
        );
        let b = with_env(
            summary("b", "x", "MISS"),
            json!([format!("API_URL={y}"), format!("SAME={x}")]),
            json!([format!("NEXT_PUBLIC_ID={y}")]),
        );
        let r = analyze(pair(a, b)).unwrap();
        let task = &r.tasks[0];
        assert_eq!(task.rule, Rule::ChangedMetadata);
        assert_eq!(task.title, "Declared environment variables changed.");
        let rows: Vec<_> = task
            .changes
            .iter()
            .map(|c| {
                (
                    c.field.as_str(),
                    c.before.as_deref().unwrap(),
                    c.after.as_deref().unwrap(),
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                (
                    "Environment variable API_URL",
                    "Previous value (omitted)",
                    "Changed value (omitted)"
                ),
                (
                    "Environment variable EMPTY",
                    "Previous value (omitted)",
                    "Not set"
                ),
                (
                    "Environment variable NEXT_PUBLIC_ID",
                    "Not set",
                    "Changed value (omitted)"
                ),
            ]
        );
        let text = serde_json::to_string(&r).unwrap();
        assert!(!text.contains(&x) && !text.contains(&y));
    }
    #[test]
    fn unreadable_environment_evidence_is_not_a_change() {
        let known = json!([format!("API_URL={}", "a1".repeat(32))]);
        for other in [
            Value::Null,
            json!("API_URL"),
            json!(["API_URL"]),
            json!([7]),
            json!(["API_URL=plain-value"]),
            json!([format!("={}", "a1".repeat(32))]),
        ] {
            let a = with_env(summary("a", "x", "MISS"), known.clone(), json!([]));
            let b = with_env(summary("b", "x", "MISS"), other, json!([]));
            let r = analyze(pair(a, b)).unwrap();
            assert_eq!(r.tasks[0].rule, Rule::ChangedKey);
            assert!(r.tasks[0].changes.is_empty());
            assert!(!serde_json::to_string(&r).unwrap().contains("plain-value"));
        }
    }
    #[test]
    fn a_changed_file_outranks_a_changed_variable_and_a_hit_stays_reused() {
        let env = |c: &str| json!([format!("API_URL={}", c.repeat(64))]);
        let a = with_env(summary("a", "x", "MISS"), env("a"), json!([]));
        for (input, status, rule) in [
            ("y", "MISS", Rule::ChangedInput),
            ("x", "HIT", Rule::Reused),
        ] {
            let b = with_env(summary("b", input, status), env("b"), json!([]));
            let r = analyze(pair(a.clone(), b)).unwrap();
            assert_eq!(r.tasks[0].rule, rule);
            assert!(
                r.tasks[0]
                    .changes
                    .iter()
                    .any(|c| c.field == "Environment variable API_URL")
            );
        }
    }
    #[test]
    fn changed_global_inputs_are_named_but_the_task_cause_stays_unknown() {
        let global = |file: &str, hash: &str, node: &str| {
            json!({
                "files": {"global.txt": file, "same.txt": "s"},
                "engines": {"node": node},
                "environmentVariables": {"configured": [format!("CI={}", hash.repeat(64))], "inferred": []},
            })
        };
        let mut a = summary("a", "x", "MISS");
        let mut b = summary("b", "x", "MISS");
        a["globalCacheInputs"] = global("1", "a", ">=20");
        b["globalCacheInputs"] = global("2", "b", ">=24");
        let r = analyze(pair(a.clone(), b)).unwrap();
        assert_eq!(r.tasks[0].rule, Rule::ChangedKey);
        assert!(r.warnings.iter().any(|w| w.starts_with(
            "Global cache metadata differs: file global.txt, environment variable CI, package.json engines."
        )));
        assert!(!serde_json::to_string(&r).unwrap().contains(&"b".repeat(64)));
        // A long list is shortened and says so.
        let mut many = a.clone();
        many["globalCacheInputs"]["files"] =
            (0..30).map(|i| (format!("f{i:02}"), json!("x"))).collect();
        let r = analyze(pair(a, many)).unwrap();
        assert!(r.warnings.iter().any(|w| w.contains(" and 12 more.")));
    }
    #[test]
    fn missing_fingerprints_are_visible() {
        let a = summary("a", "x", "HIT");
        let mut b = a.clone();
        b["tasks"][0].as_object_mut().unwrap().remove("inputs");
        assert!(
            analyze(pair(a, b))
                .unwrap()
                .warnings
                .iter()
                .any(|s| s.contains("unavailable"))
        );
    }
    #[test]
    fn missing_hashes_are_unknown_not_an_unchanged_key() {
        for side in [0, 1, 2] {
            let mut a = summary("a", "x", "HIT");
            let mut b = summary("a", "x", "MISS");
            for (i, s) in [&mut a, &mut b].into_iter().enumerate() {
                if side == i || side == 2 {
                    s["tasks"][0].as_object_mut().unwrap().remove("hash");
                }
            }
            let r = analyze(pair(a, b)).unwrap();
            assert_eq!(r.tasks[0].rule, Rule::MissingEvidence, "side {side}");
            assert!(r.warnings.iter().any(|w| w.contains("task hashes are")));
        }
    }
    #[test]
    fn a_changed_key_without_file_fingerprints_is_not_attributed() {
        let a = summary("a", "x", "HIT");
        let mut b = summary("b", "x", "MISS");
        b["tasks"][0].as_object_mut().unwrap().remove("inputs");
        let r = analyze(pair(a, b)).unwrap();
        assert_eq!(r.tasks[0].rule, Rule::MissingEvidence);
        assert!(
            r.tasks[0]
                .title
                .contains("file fingerprints are unavailable")
        );
    }
    fn two_tasks(lib_hash: Option<&str>, web_deps: &[&str]) -> Value {
        let mut v = summary("w", "x", "MISS");
        v["tasks"][0]["dependencies"] = json!(web_deps);
        let mut lib = v["tasks"][0].clone();
        lib["taskId"] = "lib#build".into();
        lib["dependencies"] = json!([]);
        match lib_hash {
            Some(h) => lib["hash"] = h.into(),
            None => {
                lib.as_object_mut().unwrap().remove("hash");
            }
        }
        v["tasks"].as_array_mut().unwrap().push(lib);
        v
    }
    #[test]
    fn an_upstream_link_needs_two_recorded_hashes() {
        let r = analyze(pair(
            two_tasks(Some("l1"), &["lib#build"]),
            two_tasks(None, &["lib#build"]),
        ))
        .unwrap();
        let web = r.tasks.iter().find(|t| t.id == "web#build").unwrap();
        assert!(web.changed_dependencies.is_empty());
        let r = analyze(pair(
            two_tasks(Some("l1"), &["lib#build"]),
            two_tasks(Some("l2"), &["lib#build"]),
        ))
        .unwrap();
        let web = r.tasks.iter().find(|t| t.id == "web#build").unwrap();
        assert_eq!(web.changed_dependencies, ["lib#build"]);
    }
    #[test]
    fn invalid_graph_entries_do_not_establish_removed_edges() {
        for invalid in [json!([null]), json!([""]), json!([23]), Value::Null] {
            let mut a = summary("a", "x", "MISS");
            a["tasks"][0]["dependencies"] = json!(["lib#build"]);
            let mut b = a.clone();
            b["tasks"][0]["dependencies"] = invalid;
            let r = analyze(pair(a, b)).unwrap();
            assert!(
                !r.tasks[0]
                    .changes
                    .iter()
                    .any(|c| c.field.starts_with("Upstream tasks"))
            );
            assert_ne!(r.tasks[0].rule, Rule::ChangedMetadata);
            assert_ne!(
                r.after.capture.completeness.task_graph,
                capture::Completeness::Complete
            );
        }
    }
    #[test]
    fn task_graph_changes_are_recorded_differences() {
        let r = analyze(pair(
            two_tasks(Some("l"), &[]),
            two_tasks(Some("l"), &["lib#build"]),
        ))
        .unwrap();
        let web = r.tasks.iter().find(|t| t.id == "web#build").unwrap();
        let change = &web.changes[0];
        assert_eq!(change.kind, DifferenceKind::Dependencies);
        assert_eq!(change.after.as_deref(), Some("lib#build"));
        assert_eq!(web.rule, Rule::ChangedMetadata);
    }
    #[test]
    fn a_fingerprint_recorded_in_one_build_only_is_not_a_change() {
        let mut a = summary("a", "x", "HIT");
        a["tasks"][0]["hashOfExternalDependencies"] = "d".into();
        let b = summary("a", "x", "MISS");
        let r = analyze(pair(a, b)).unwrap();
        assert!(r.tasks[0].changes.is_empty());
        assert_eq!(r.tasks[0].rule, Rule::SameKeyMiss);
        assert!(
            r.warnings
                .iter()
                .any(|w| w.contains("external dependency fingerprints are"))
        );
    }
    #[test]
    fn reports_carry_each_capture_and_reject_unrelated_builds() {
        let r = analyze(pair(summary("a", "x", "HIT"), summary("b", "y", "MISS"))).unwrap();
        assert_eq!(
            r.after.capture.origin,
            capture::EvidenceOrigin::ImportedSummary
        );
        assert_eq!(r.after.capture.task_count, 1);
        let mut other = summary("a", "x", "HIT");
        other["tasks"][0]["taskId"] = "api#test".into();
        let error = analyze(pair(summary("a", "x", "HIT"), other))
            .unwrap_err()
            .to_string();
        assert!(error.contains("share no tasks"), "{error}");
    }
    #[test]
    fn unrecognized_cache_status_is_unknown_not_a_miss() {
        let r = analyze(pair(summary("a", "x", "HIT"), summary("b", "y", "PARTIAL"))).unwrap();
        assert_eq!(r.tasks[0].after_status, CacheStatus::Unknown);
        assert_eq!(r.tasks[0].rule, Rule::Unknown);
    }
    #[test]
    fn unavailable_keys_never_establish_same_key_misses_or_changes() {
        for missing in [Value::Null, json!(""), json!(23)] {
            for side in ["before", "after", "both"] {
                let mut a = summary("a", "x", "HIT");
                let mut b = summary("a", "x", "MISS");
                if side != "after" {
                    a["tasks"][0]["hash"] = missing.clone();
                }
                if side != "before" {
                    b["tasks"][0]["hash"] = missing.clone();
                }
                let r = analyze(pair(a, b)).unwrap();
                assert_eq!(r.tasks[0].rule, Rule::MissingEvidence);
                assert_eq!(r.tasks[0].after_status, CacheStatus::Miss);
            }
        }
    }
    #[test]
    fn missing_upstream_hash_is_not_a_proven_changed_dependency() {
        let mut a = summary("old", "x", "MISS");
        let mut b = summary("new", "x", "MISS");
        let mut upstream_a = a["tasks"][0].clone();
        upstream_a["taskId"] = json!("lib#build");
        upstream_a.as_object_mut().unwrap().remove("hash");
        let mut upstream_b = upstream_a.clone();
        upstream_b["hash"] = json!("now-known");
        a["tasks"][0]["dependencies"] = json!(["lib#build"]);
        b["tasks"][0]["dependencies"] = json!(["lib#build"]);
        a["tasks"].as_array_mut().unwrap().push(upstream_a);
        b["tasks"].as_array_mut().unwrap().push(upstream_b);
        let r = analyze(pair(a, b)).unwrap();
        let task = r.tasks.iter().find(|t| t.id == "web#build").unwrap();
        assert!(task.changed_dependencies.is_empty());
        assert_eq!(task.rule, Rule::ChangedKey);
    }
    #[test]
    fn invalid_timestamp_spans_are_unavailable() {
        for (start, end) in [(20., 10.), (-1.7e308, 1.7e308)] {
            let mut a = summary("a", "x", "HIT");
            a["execution"] = json!({"startTime":start,"endTime":end});
            a["tasks"][0]["execution"] = json!({"startTime":start,"endTime":end,"exitCode":0});
            let r = analyze(pair(a.clone(), a)).unwrap();
            assert_eq!(r.before.duration_ms, None);
            assert_eq!(r.tasks[0].duration_ms, None);
        }
    }
    #[test]
    fn known_input_change_explains_a_miss_but_a_missing_hash_stays_visible() {
        let a = summary("a", "x", "MISS");
        let mut b = summary("b", "y", "MISS");
        b["tasks"][0].as_object_mut().unwrap().remove("hash");
        let r = analyze(pair(a, b)).unwrap();
        let task = &r.tasks[0];
        assert_eq!(task.rule, Rule::ChangedInput);
        assert_eq!(task.after_hash, None);
        assert!(task.changed_dependencies.is_empty());
        assert!(
            r.warnings
                .iter()
                .any(|w| w.contains("web#build: task hash unavailable"))
        );
        assert!(
            r.warnings
                .iter()
                .any(|w| w.starts_with("Second build: task hashes are"))
        );
    }
    #[test]
    fn missing_values_never_become_changed_values_or_keys() {
        for field in ["inputs", "hash"] {
            // Equal input maps isolate the gap; a known paired input change would still show.
            let a = summary("a", "x", "HIT");
            let mut b = summary("b", "x", "MISS");
            b["tasks"][0].as_object_mut().unwrap().remove(field);
            assert_eq!(
                analyze(pair(a, b)).unwrap().tasks[0].rule,
                Rule::MissingEvidence
            );
        }
        let mut a = summary("a", "x", "HIT");
        let mut b = summary("a", "x", "MISS");
        a["tasks"][0]["hashOfExternalDependencies"] = json!("dependency-fingerprint");
        a["tasks"][0]["resolvedTaskDefinition"] = json!({"cache":true});
        b["tasks"][0]["inputs"] = json!({"src/a.ts": null});
        let r = analyze(pair(a, b)).unwrap();
        assert_eq!(r.tasks[0].rule, Rule::MissingEvidence);
        assert!(r.tasks[0].changes.is_empty());
    }
    #[test]
    fn native_hit_wins_over_changed_metadata_and_surfaces_contradictions() {
        let a = summary("a", "x", "MISS");
        let mut b = summary("b", "y", "HIT");
        b["tasks"][0]["execution"]["exitCode"] = json!(7);
        let r = analyze(pair(a, b)).unwrap();
        assert_eq!(r.tasks[0].rule, Rule::Reused);
        assert_eq!(r.tasks[0].changes.len(), 1);
        assert!(r.warnings.iter().any(|w| w.contains("conflicts")));
    }
    #[test]
    fn incomplete_cancelled_execution_is_unknown_and_failed_execution_is_distinct() {
        let a = summary("a", "x", "MISS");
        let mut b = a.clone();
        b["tasks"][0]["execution"]
            .as_object_mut()
            .unwrap()
            .remove("exitCode");
        assert_eq!(
            analyze(pair(a.clone(), b.clone())).unwrap().tasks[0].rule,
            Rule::Unknown
        );
        b["tasks"][0]["execution"]["exitCode"] = json!(1);
        assert_eq!(analyze(pair(a, b)).unwrap().tasks[0].rule, Rule::Failed);
    }
    #[test]
    fn graph_links_require_two_known_hashes_and_a_persistent_nonself_edge() {
        for (prior_hash, persistent) in [(None, true), (Some("a"), false), (Some("a"), true)] {
            let mut a = summary("web-a", "x", "MISS");
            let mut b = summary("web-b", "x", "MISS");
            let mut upstream = a["tasks"][0].clone();
            upstream["taskId"] = json!("lib#build");
            upstream["hash"] = prior_hash.map_or(Value::Null, |s| json!(s));
            a["tasks"].as_array_mut().unwrap().push(upstream.clone());
            upstream["hash"] = json!("b");
            b["tasks"].as_array_mut().unwrap().push(upstream);
            // The self-edge is captured in both builds so it is not a topology change.
            if persistent {
                a["tasks"][0]["dependencies"] = json!(["lib#build", "web#build"]);
            }
            b["tasks"][0]["dependencies"] = json!(["lib#build", "web#build"]);
            let r = analyze(pair(a, b)).unwrap();
            let web = r.tasks.iter().find(|t| t.id == "web#build").unwrap();
            assert_eq!(
                web.rule,
                match (prior_hash, persistent) {
                    // A new edge is a visible topology difference, never an upstream link.
                    (_, false) => Rule::ChangedMetadata,
                    (Some(_), true) => Rule::UpstreamLink,
                    (None, true) => Rule::ChangedKey,
                }
            );
            assert!(!web.changed_dependencies.contains(&web.id));
        }
    }
    #[test]
    fn reordered_dependency_edges_are_not_a_topology_change() {
        let mut a = summary("a", "x", "MISS");
        let mut b = summary("a", "x", "MISS");
        a["tasks"][0]["dependencies"] = json!(["lib#build", "ui#build"]);
        b["tasks"][0]["dependencies"] = json!(["ui#build", "lib#build"]);
        let r = analyze(pair(a.clone(), b)).unwrap();
        assert!(!r.warnings.iter().any(|w| w.contains("topology differs")));
        let mut added = a.clone();
        added["tasks"][0]["dependencies"] = json!(["lib#build", "ui#build", "api#build"]);
        let r = analyze(pair(a, added)).unwrap();
        assert!(r.warnings.iter().any(|w| w.contains("topology differs")));
    }
    #[test]
    fn ordering_is_deterministic_for_reordered_input_tasks_and_cycles() {
        let mut a = summary("a", "x", "MISS");
        let mut t = a["tasks"][0].clone();
        t["taskId"] = json!("a#build");
        a["tasks"].as_array_mut().unwrap().push(t);
        a["tasks"][0]["dependencies"] = json!(["a#build"]);
        a["tasks"][1]["dependencies"] = json!(["web#build"]);
        let mut reversed = a.clone();
        reversed["tasks"].as_array_mut().unwrap().reverse();
        let r1 = analyze(pair(a.clone(), a)).unwrap();
        let r2 = analyze(pair(reversed.clone(), reversed)).unwrap();
        assert_eq!(
            serde_json::to_value(r1).unwrap(),
            serde_json::to_value(r2).unwrap()
        );
    }
    #[test]
    fn reversed_timestamps_are_unavailable_not_zero_cost() {
        let a = summary("a", "x", "MISS");
        let mut b = a.clone();
        b["execution"] = json!({"startTime":10,"endTime":1});
        b["tasks"][0]["execution"]["startTime"] = json!(10);
        b["tasks"][0]["execution"]["endTime"] = json!(1);
        let report = analyze(pair(a, b)).unwrap();
        assert_eq!(report.after.duration_ms, None);
        assert_eq!(report.tasks[0].duration_ms, None);
    }
    proptest::proptest! {
        #[test]
        fn missing_fingerprints_never_explain_a_miss(hash in "[a-z0-9]{1,32}", input in "[a-z0-9]{1,32}", remove_hash in proptest::bool::ANY) {
            let a = summary(&hash, &input, "HIT");
            let mut b = summary("new", &input, "MISS");
            b["tasks"][0].as_object_mut().unwrap().remove(if remove_hash { "hash" } else { "inputs" });
            proptest::prop_assert_eq!(analyze(pair(a, b)).unwrap().tasks[0].rule, Rule::MissingEvidence);
        }
        #[test]
        fn native_hits_survive_arbitrary_nonempty_metadata(hash in "[a-z0-9]{1,32}", input in "[a-z0-9]{1,32}") {
            let a = summary("old", "old", "MISS");
            let b = summary(&hash, &input, "HIT");
            proptest::prop_assert_eq!(analyze(pair(a, b)).unwrap().tasks[0].rule, Rule::Reused);
        }
        #[test]
        fn omitted_commands_environment_and_metadata_do_not_leak(secret in "secret-[A-Za-z0-9]{12,30}") {
            let a = summary("old", "old", "MISS"); let mut b = summary("new", "new", "MISS");
            b["tasks"][0]["environmentVariables"] = json!({"TOKEN": secret});
            b["tasks"][0]["command"] = json!(secret);
            b["tasks"][0]["resolvedTaskDefinition"] = json!({"secret": secret});
            proptest::prop_assert!(!serde_json::to_string(&analyze(pair(a, b)).unwrap()).unwrap().contains(&secret));
        }
    }
    #[test]
    fn report_round_trips_and_rejects_other_versions() {
        let value = serde_json::to_value(
            analyze(pair(summary("a", "x", "HIT"), summary("b", "y", "MISS"))).unwrap(),
        )
        .unwrap();
        assert_eq!(value["schemaVersion"], 1);
        assert_eq!(value["tasks"][0]["afterStatus"], "MISS");
        assert!(serde_json::from_value::<Report>(value.clone()).is_ok());
        let mut other = value.clone();
        other["schemaVersion"] = json!(2);
        let error = serde_json::from_value::<Report>(other).unwrap_err();
        assert!(
            error
                .to_string()
                .contains("unsupported report schema version 2")
        );
        let mut unknown = value;
        unknown["tasks"][0]["cacheKey"] = json!("x");
        assert!(serde_json::from_value::<Report>(unknown).is_err());
    }
    #[test]
    fn oversized_identifiers_are_rejected_not_shortened() {
        let mut a = summary("a", "x", "HIT");
        a["tasks"][0]["package"] = json!("p".repeat(ID_MAX + 1));
        let error = analyze(pair(a.clone(), a)).unwrap_err().to_string();
        assert!(
            error.contains("tasks[].package is longer than 1024"),
            "{error}"
        );
        let mut hash = summary("a", "x", "HIT");
        hash["tasks"][0]["hash"] = json!("h".repeat(SHORT_MAX + 1));
        assert!(analyze(pair(hash.clone(), hash)).is_err());
        let mut path = summary("a", "x", "HIT");
        let mut b = summary("b", "y", "MISS");
        b["tasks"][0]["inputs"] = json!({ "𝒳".repeat(FIELD_MAX / 2 + 1): "y" });
        path["tasks"][0]["inputs"] = json!({});
        assert!(
            analyze(pair(path, b)).is_err(),
            "UTF-16 length, not chars, is bounded"
        );
        let mut deps = summary("a", "x", "HIT");
        deps["tasks"][0]["dependencies"] = json!(vec!["d"; DEPENDENCIES_MAX + 1]);
        assert!(analyze(pair(deps.clone(), deps)).is_err());
    }
    #[test]
    fn overflowing_durations_are_unavailable() {
        let mut a = summary("a", "x", "HIT");
        a["tasks"][0]["execution"]["startTime"] = json!(-1.7e308);
        a["tasks"][0]["execution"]["endTime"] = json!(1.7e308);
        let r = analyze(pair(a.clone(), a)).unwrap();
        assert_eq!(r.tasks[0].duration_ms, None);
    }
    #[test]
    fn reversed_durations_are_unavailable() {
        let mut a = summary("a", "x", "HIT");
        a["execution"] = json!({"startTime": 20, "endTime": 10});
        a["tasks"][0]["execution"] = json!({"startTime": 20, "endTime": 10, "exitCode": 0});
        let r = analyze(pair(a.clone(), a)).unwrap();
        assert_eq!(r.before.duration_ms, None);
        assert_eq!(r.after.duration_ms, None);
        assert_eq!(r.tasks[0].duration_ms, None);
    }
    #[test]
    fn schema_uses_the_enforced_bounds() {
        let schema = serde_json::to_value(schemars::schema_for!(Report)).unwrap();
        let task = &schema["$defs"]["Task"]["properties"];
        assert_eq!(task["id"]["maxLength"], ID_MAX);
        assert_eq!(task["beforeHash"]["maxLength"], SHORT_MAX);
        assert_eq!(task["changes"]["maxItems"], CHANGES_MAX);
        assert_eq!(task["dependencies"]["maxItems"], DEPENDENCIES_MAX);
        let diff = &schema["$defs"]["Difference"]["properties"];
        assert_eq!(diff["field"]["maxLength"], FIELD_MAX);
    }
    fn leaf() -> impl proptest::strategy::Strategy<Value = Value> {
        use proptest::prelude::*;
        prop_oneof![
            Just(Value::Null),
            any::<bool>().prop_map(Value::from),
            any::<i64>().prop_map(Value::from),
            any::<f64>().prop_map(Value::from),
            ".{0,24}".prop_map(Value::from),
            proptest::collection::vec(".{0,8}".prop_map(Value::from), 0..4).prop_map(Value::Array),
            proptest::collection::btree_map(".{0,8}", ".{0,8}".prop_map(Value::from), 0..4)
                .prop_map(|m| Value::Object(m.into_iter().collect())),
        ]
    }
    proptest::proptest! {
        // Imported summaries are untrusted: any field mutation either fails with an error or
        // yields a report within the contract whose unknown evidence never becomes a HIT.
        #[test]
        fn mutated_summaries_never_panic_or_escape_bounds(
            side in proptest::sample::select(vec!["before", "after"]),
            field in proptest::sample::select(vec![
                "taskId", "task", "package", "hash", "inputs", "cache", "execution",
                "dependencies", "hashOfExternalDependencies", "resolvedTaskDefinition",
                "environmentVariables",
            ]),
            value in leaf(),
            top in proptest::sample::select(vec!["id", "turboVersion", "version", "tasks", "globalCacheInputs"]),
            top_value in leaf(),
            mutate_top in proptest::bool::ANY,
        ) {
            let mut input = pair(summary("a", "x", "HIT"), summary("b", "y", "MISS"));
            input[side]["tasks"][0][field] = value;
            if mutate_top {
                input[side][top] = top_value;
            }
            if let Ok(report) = analyze(input) {
                proptest::prop_assert!(check_bounds(&report).is_ok());
                for t in &report.tasks {
                    proptest::prop_assert!(t.duration_ms.is_none_or(|d| d.is_finite() && d >= 0.));
                    if t.rule == Rule::Reused {
                        proptest::prop_assert_eq!(t.after_status, CacheStatus::Hit);
                    }
                }
            }
        }
    }
}
