//! Capture manifests: where build evidence came from, which tool and adapter produced it, and
//! how complete each kind of evidence is. Pure functions over an already-read Turbo summary;
//! reading and writing capture bundles lives in `bundle.rs`.
use anyhow::{Context, Result, bail, ensure};
use schemars::{JsonSchema, Schema, SchemaGenerator, json_schema};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;
use std::{borrow::Cow, collections::BTreeSet};

/// Capture manifest format version. Readers reject every other value.
pub const CAPTURE_SCHEMA_VERSION: u32 = 1;
/// The only Turbo run summary schema and major version this adapter interprets.
pub const ADAPTER: &str = "turbo-run-summary";
pub const ADAPTER_VERSION: u32 = 1;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CaptureVersion;
impl Serialize for CaptureVersion {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u32(CAPTURE_SCHEMA_VERSION)
    }
}
impl<'de> Deserialize<'de> for CaptureVersion {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match u32::deserialize(deserializer)? {
            CAPTURE_SCHEMA_VERSION => Ok(Self),
            other => Err(serde::de::Error::custom(format!(
                "unsupported capture schema version {other}; this build reads version {CAPTURE_SCHEMA_VERSION}"
            ))),
        }
    }
}
impl JsonSchema for CaptureVersion {
    fn inline_schema() -> bool {
        true
    }
    fn schema_name() -> Cow<'static, str> {
        "CaptureVersion".into()
    }
    fn json_schema(_: &mut SchemaGenerator) -> Schema {
        json_schema!({ "type": "integer", "const": CAPTURE_SCHEMA_VERSION })
    }
}

/// Where the evidence came from. An imported summary carries Turbo's own assertions about the
/// build; RebuildLens did not observe that build itself.
///
/// A recorded capture means RebuildLens ran the command and observed its exit status and
/// timing itself; the task data is still Turbo's own summary.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "kebab-case")]
pub enum EvidenceOrigin {
    ImportedSummary,
    Recorded,
}
/// How a recorded build ended. Only `completed` is a full, uninterrupted build.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "kebab-case")]
pub enum RecordingStatus {
    Completed,
    BuildFailed,
    Cancelled,
    TimedOut,
    /// The build could not be stopped within the bounded fallback.
    StopFailed,
}
impl RecordingStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Completed => "completed",
            Self::BuildFailed => "build failed",
            Self::Cancelled => "cancelled",
            Self::TimedOut => "timed out",
            Self::StopFailed => "could not be stopped",
        }
    }
}
/// What RebuildLens observed while running a build. Command text is not stored: the program
/// name, argument count and a fingerprint identify it without copying secrets in arguments.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Recording {
    #[schemars(length(max = 256))]
    pub program: String,
    #[schemars(range(max = 100_000))]
    pub argument_count: usize,
    /// FNV-1a 64-bit of the NUL-joined argv: equal for the same command, not a secret digest.
    #[schemars(length(max = 16))]
    pub command_fingerprint: String,
    #[schemars(length(max = 64))]
    pub revision: Option<String>,
    pub dirty: Option<bool>,
    pub started_at_ms: u64,
    pub ended_at_ms: u64,
    #[schemars(range(min = i32::MIN, max = i32::MAX))]
    pub exit_code: Option<i32>,
    #[schemars(range(min = 0, max = 255))]
    pub signal: Option<i32>,
    pub status: RecordingStatus,
    pub stdout_bytes: u64,
    pub stderr_bytes: u64,
    pub logs_truncated: bool,
}
impl Recording {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            !self.program.is_empty() && self.program.encode_utf16().count() <= 256,
            "Recording program exceeds256 characters or is empty"
        );
        ensure!(
            self.argument_count <= 100000,
            "Recording argument count exceeds100000"
        );
        ensure!(
            self.command_fingerprint.len() == 16
                && self
                    .command_fingerprint
                    .bytes()
                    .all(|b| b.is_ascii_hexdigit()),
            "Invalid recording command fingerprint"
        );
        ensure!(
            self.revision.as_ref().is_none_or(|r| !r.is_empty()
                && r.len() <= 64
                && r.bytes().all(|b| b.is_ascii_hexdigit())),
            "Invalid recording revision"
        );
        ensure!(
            self.ended_at_ms >= self.started_at_ms,
            "Recording ends before it starts"
        );
        ensure!(
            self.signal.is_none_or(|s| (1..=255).contains(&s)),
            "Invalid recording signal"
        );
        ensure!(
            self.exit_code.is_none_or(|c| (0..=255).contains(&c)),
            "Invalid recording exit code"
        );
        ensure!(
            self.signal.is_none() || self.exit_code.is_none(),
            "Recording has both signal and exit code"
        );
        match self.status {
            RecordingStatus::Completed => ensure!(
                self.exit_code == Some(0) && self.signal.is_none(),
                "Completed recording has no successful build exit"
            ),
            RecordingStatus::BuildFailed => ensure!(
                self.exit_code.is_some_and(|c| c != 0) || self.signal.is_some(),
                "Failed recording has no failed exit"
            ),
            _ => {}
        }
        Ok(())
    }
}
/// Stable identity for a command line without storing it.
pub fn fingerprint(argv: &[String]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for (i, arg) in argv.iter().enumerate() {
        if i > 0 {
            hash ^= 0;
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
        for byte in arg.as_bytes() {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
    }
    format!("{hash:016x}")
}
/// How much of one kind of evidence is present across the captured tasks.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Completeness {
    Complete,
    Partial,
    Missing,
}
impl Completeness {
    fn of(present: usize, total: usize) -> Self {
        if total > 0 && present == total {
            Self::Complete
        } else if present == 0 {
            Self::Missing
        } else {
            Self::Partial
        }
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Complete => "complete",
            Self::Partial => "partial",
            Self::Missing => "missing",
        }
    }
}
/// Per-capability completeness. Missing or partial evidence stays unknown; it is never read as
/// empty or unchanged.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Capabilities {
    pub execution: Completeness,
    pub cache_status: Completeness,
    pub task_hashes: Completeness,
    pub input_fingerprints: Completeness,
    pub dependency_fingerprints: Completeness,
    pub task_graph: Completeness,
    pub task_definitions: Completeness,
    pub global_inputs: Completeness,
}
impl Capabilities {
    /// Human names for the capabilities that are not complete.
    pub fn gaps(&self) -> Vec<(&'static str, Completeness)> {
        [
            ("execution", self.execution),
            ("cache status", self.cache_status),
            ("task hashes", self.task_hashes),
            ("file input fingerprints", self.input_fingerprints),
            (
                "external dependency fingerprints",
                self.dependency_fingerprints,
            ),
            ("task dependency graph", self.task_graph),
            ("task definitions", self.task_definitions),
            ("global cache inputs", self.global_inputs),
        ]
        .into_iter()
        .filter(|(_, c)| *c != Completeness::Complete)
        .collect()
    }
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Producer {
    #[schemars(length(max = 64))]
    pub name: String,
    #[schemars(length(max = 64))]
    pub version: String,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Adapter {
    #[schemars(length(max = 64))]
    pub id: String,
    pub version: u32,
}
/// What one capture contains. The same value is stored in a capture bundle and shown in every
/// report, whether the input was a bundle or a raw summary.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Capture {
    pub schema_version: CaptureVersion,
    pub producer: Producer,
    pub adapter: Adapter,
    #[schemars(length(max = 64))]
    pub tool: String,
    #[schemars(length(max = MAX_VERSION))]
    pub tool_version: String,
    pub origin: EvidenceOrigin,
    #[schemars(length(max = MAX_ID))]
    pub run_id: String,
    #[schemars(range(min = 1, max = MAX_TASKS))]
    pub task_count: usize,
    pub completeness: Capabilities,
}
impl Capture {
    /// Manifest metadata is untrusted even when the native summary is not read yet.
    pub fn validate(&self) -> Result<()> {
        for (field, value, max) in [
            ("producer.name", self.producer.name.as_str(), 64),
            ("producer.version", self.producer.version.as_str(), 64),
            ("adapter.id", self.adapter.id.as_str(), 64),
            ("tool", self.tool.as_str(), 64),
            ("toolVersion", self.tool_version.as_str(), MAX_VERSION),
            ("runId", self.run_id.as_str(), MAX_ID),
        ] {
            bounded(field, Some(value), max)?;
        }
        ensure!(
            (1..=MAX_TASKS).contains(&self.task_count),
            "Capture task count must be 1–{MAX_TASKS}"
        );
        ensure!(
            self.adapter.id == ADAPTER && self.adapter.version == ADAPTER_VERSION,
            "Unsupported capture adapter"
        );
        ensure!(
            self.tool == "turbo" && self.tool_version.starts_with("2."),
            "Unsupported capture tool version"
        );
        Ok(())
    }
}

/// Bounds from the report contract, enforced on every summary before analysis.
pub const MAX_TASKS: usize = 10_000;
pub const MAX_ID: usize = 1024;
pub const MAX_VERSION: usize = 256;
pub const MAX_HASH: usize = 256;
pub const MAX_PATH: usize = 4096;
pub const MAX_INPUTS: usize = 100_000;
pub const MAX_DEPENDENCIES: usize = 10_000;

fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}
fn bounded(field: &str, value: Option<&str>, max: usize) -> Result<()> {
    if let Some(value) = value {
        ensure!(
            utf16_len(value) <= max,
            "Turbo summary field {field} is longer than {max} characters"
        );
    }
    Ok(())
}

pub fn graph_present(value: &Value) -> bool {
    value
        .as_array()
        .is_some_and(|edges| edges.iter().all(fingerprint_present))
}
pub fn fingerprint_present(value: &Value) -> bool {
    value.as_str().is_some_and(|s| !s.is_empty())
}
pub fn inputs_present(value: &Value) -> bool {
    value.as_object().is_some_and(|inputs| {
        inputs
            .iter()
            .all(|(path, hash)| !path.is_empty() && fingerprint_present(hash))
    })
}
pub fn execution_present(value: &Value) -> bool {
    value["exitCode"]
        .as_i64()
        .is_some_and(|code| (0..=255).contains(&code))
        && value["startTime"]
            .as_f64()
            .zip(value["endTime"].as_f64())
            .is_some_and(|(start, end)| {
                start.is_finite() && end.is_finite() && end >= start && (end - start).is_finite()
            })
}

/// Validates a Turbo run summary and returns its task list. Unsupported formats, dry runs and
/// values the report contract cannot carry are rejected with the reason.
pub fn summary_tasks(v: &Value) -> Result<&Vec<Value>> {
    ensure!(
        v.is_object(),
        "Unsupported Turbo summary schema. Expected a run summary object from `turbo run --summarize`."
    );
    ensure!(
        v["version"].as_str() == Some("1"),
        "Unsupported Turbo summary schema. Expected version \"1\"."
    );
    let tool = v["turboVersion"].as_str().unwrap_or_default();
    ensure!(
        tool.starts_with("2."),
        "This adapter supports Turbo 2.x summaries only."
    );
    bounded("turboVersion", Some(tool), MAX_VERSION)?;
    bounded("id", v["id"].as_str(), MAX_ID)?;
    let tasks = v["tasks"]
        .as_array()
        .context("Missing tasks; provide actual Turbo run summaries")?;
    ensure!(
        !tasks.is_empty() && tasks.len() <= MAX_TASKS,
        "Expected 1–{MAX_TASKS} tasks"
    );
    // `turbo run --dry=json` predicts cache status without running anything and has no
    // top-level execution record.
    if !v["execution"].is_object() {
        bail!(
            "This looks like dry-run output: it has no execution record. A dry run predicts cache status without running tasks, so it is not evidence that a build ran."
        );
    }
    let mut identities = BTreeSet::new();
    for task in tasks {
        let id = task["taskId"].as_str().context("Task has no taskId")?;
        bounded("tasks[].taskId", Some(id), MAX_ID)?;
        ensure!(
            !id.is_empty() && identities.insert(id),
            "Duplicate or empty task identity: {id}"
        );
        ensure!(
            task["cache"]["status"].as_str().is_some() && task["execution"].is_object(),
            "Dry-run or incomplete evidence: task {id} needs cache status and actual execution metadata"
        );
        bounded("tasks[].package", task["package"].as_str(), MAX_ID)?;
        bounded("tasks[].task", task["task"].as_str(), MAX_ID)?;
        bounded("tasks[].hash", task["hash"].as_str(), MAX_HASH)?;
        bounded(
            "tasks[].hashOfExternalDependencies",
            task["hashOfExternalDependencies"].as_str(),
            MAX_HASH,
        )?;
        if let Some(inputs) = task["inputs"].as_object() {
            ensure!(
                inputs.len() <= MAX_INPUTS,
                "Task {id} has more than {MAX_INPUTS} inputs"
            );
            for (path, fingerprint) in inputs {
                bounded("tasks[].inputs path", Some(path), MAX_PATH)?;
                bounded("tasks[].inputs fingerprint", fingerprint.as_str(), MAX_PATH)?;
            }
        }
        if let Some(dependencies) = task["dependencies"].as_array() {
            ensure!(
                dependencies.len() <= MAX_DEPENDENCIES,
                "Task {id} has more than {MAX_DEPENDENCIES} dependencies"
            );
            for dependency in dependencies {
                bounded("tasks[].dependencies", dependency.as_str(), MAX_ID)?;
            }
        }
    }
    Ok(tasks)
}

/// Describes a validated summary. Counts only evidence that is present with the expected type.
pub fn describe(v: &Value) -> Result<Capture> {
    let tasks = summary_tasks(v)?;
    let total = tasks.len();
    let count = |present: fn(&Value) -> bool| tasks.iter().filter(|t| present(t)).count();
    let completeness = Capabilities {
        execution: Completeness::of(count(|t| execution_present(&t["execution"])), total),
        cache_status: Completeness::of(
            count(|t| matches!(t["cache"]["status"].as_str(), Some("HIT" | "MISS"))),
            total,
        ),
        task_hashes: Completeness::of(count(|t| fingerprint_present(&t["hash"])), total),
        input_fingerprints: Completeness::of(count(|t| inputs_present(&t["inputs"])), total),
        dependency_fingerprints: Completeness::of(
            count(|t| fingerprint_present(&t["hashOfExternalDependencies"])),
            total,
        ),
        task_graph: Completeness::of(count(|t| graph_present(&t["dependencies"])), total),
        task_definitions: Completeness::of(
            count(|t| t["resolvedTaskDefinition"].is_object()),
            total,
        ),
        global_inputs: if v["globalCacheInputs"].is_object() {
            Completeness::Complete
        } else {
            Completeness::Missing
        },
    };
    Ok(Capture {
        schema_version: CaptureVersion,
        producer: Producer {
            name: "rebuildlens".into(),
            version: env!("CARGO_PKG_VERSION").into(),
        },
        adapter: Adapter {
            id: ADAPTER.into(),
            version: ADAPTER_VERSION,
        },
        tool: "turbo".into(),
        tool_version: v["turboVersion"].as_str().unwrap_or_default().into(),
        origin: EvidenceOrigin::ImportedSummary,
        run_id: v["id"].as_str().unwrap_or("unnamed").into(),
        task_count: total,
        completeness,
    })
}

/// Checks that two captures can be compared and returns warnings for differences that keep
/// them comparable but limit what the comparison can say.
pub fn comparability(before: &Value, after: &Value) -> Result<Vec<String>> {
    ensure!(
        before["turboVersion"] == after["turboVersion"],
        "Tool versions differ; record comparable captures with the same Turbo version"
    );
    let ids = |v: &Value| -> BTreeSet<String> {
        v["tasks"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|t| t["taskId"].as_str().map(str::to_owned))
            .collect()
    };
    let (a, b) = (ids(before), ids(after));
    // Task identity is package#task, so a project moved to another directory still matches.
    ensure!(
        a.intersection(&b).next().is_some(),
        "These builds share no tasks, so they are not comparable. Capture the same tasks in both builds."
    );
    let mut warnings = Vec::new();
    let (only_before, only_after) = (a.difference(&b).count(), b.difference(&a).count());
    if only_before + only_after > 0 {
        warnings.push(format!(
            "The task graph changed: {only_before} task(s) appear only in the first build and {only_after} only in the second. Unmatched tasks are not paired or renamed."
        ));
    }
    let command = |v: &Value| v["execution"]["command"].as_str().map(str::to_owned);
    if let (Some(x), Some(y)) = (command(before), command(after))
        && x != y
    {
        warnings.push(
            "The builds ran different Turbo commands (text omitted). Selection or configuration differences can explain unmatched or changed tasks.".into(),
        );
    }
    let repo = |v: &Value| v["execution"]["repoPath"].as_str().map(str::to_owned);
    if let (Some(x), Some(y)) = (repo(before), repo(after))
        && x != y
    {
        warnings.push(
            "The builds ran from different repository subdirectories. Task identities still match by package and task name.".into(),
        );
    }
    Ok(warnings)
}

/// Turbo versions whose real summaries were validated end to end by `pnpm compat:matrix`
/// (docs/COMPATIBILITY.md). Other 2.x versions are parsed but named as unverified.
pub const VERIFIED_TURBO: &[&str] = &["2.9.18", "2.10.13", "2.11.10", "2.11.17"];
pub fn unverified_turbo(version: &str) -> Option<String> {
    (!VERIFIED_TURBO.contains(&version)).then(|| {
        format!(
            "Turbo {} is not in the verified set ({}). The 2.x summary schema was parsed, but explanations were validated only on those versions; see docs/COMPATIBILITY.md.",
            crate::safe(version),
            VERIFIED_TURBO.join(", ")
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn summary() -> Value {
        json!({"version":"1","turboVersion":"2.10.13","id":"run","execution":{"startTime":1,"endTime":2,"command":"turbo run build","repoPath":"."},"globalCacheInputs":{},
            "tasks":[{"taskId":"web#build","task":"build","package":"web","hash":"a","inputs":{"src/a.ts":"x"},"hashOfExternalDependencies":"d","resolvedTaskDefinition":{},"cache":{"status":"HIT"},"execution":{"startTime":1,"endTime":2,"exitCode":0},"dependencies":[]}]})
    }
    #[test]
    fn command_fingerprints_separate_arguments_and_are_stable() {
        let argv = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(
            fingerprint(&argv(&["turbo", "run", "build"])),
            fingerprint(&argv(&["turbo", "run", "build"]))
        );
        assert_ne!(
            fingerprint(&argv(&["turbo", "run", "build"])),
            fingerprint(&argv(&["turbo", "runbuild"]))
        );
        assert_eq!(fingerprint(&argv(&[""])), "cbf29ce484222325");
        assert_eq!(fingerprint(&argv(&["a"])).len(), 16);
    }
    #[test]
    fn invalid_values_are_missing_and_duplicate_identities_are_refused() {
        let mut v = summary();
        v["tasks"][0]["hash"] = json!("");
        v["tasks"][0]["inputs"] = json!({"redacted":null});
        v["tasks"][0]["execution"] = json!({});
        let c = describe(&v).unwrap().completeness;
        assert_eq!(c.task_hashes, Completeness::Missing);
        assert_eq!(c.input_fingerprints, Completeness::Missing);
        assert_eq!(c.execution, Completeness::Missing);
        let duplicate = v["tasks"][0].clone();
        v["tasks"].as_array_mut().unwrap().push(duplicate);
        assert!(describe(&v).unwrap_err().to_string().contains("identity"));
    }
    #[test]
    fn complete_summary_is_described_as_imported_evidence() {
        let capture = describe(&summary()).unwrap();
        assert_eq!(capture.origin, EvidenceOrigin::ImportedSummary);
        assert_eq!(capture.tool_version, "2.10.13");
        assert_eq!(capture.task_count, 1);
        assert!(capture.completeness.gaps().is_empty());
        let round = serde_json::to_value(&capture).unwrap();
        assert_eq!(round["schemaVersion"], 1);
        assert_eq!(serde_json::from_value::<Capture>(round).unwrap(), capture);
    }
    #[test]
    fn partial_and_missing_capabilities_are_reported_per_capability() {
        let mut v = summary();
        let second = {
            let mut t = v["tasks"][0].clone();
            t["taskId"] = "api#build".into();
            t.as_object_mut().unwrap().remove("inputs");
            t
        };
        v["tasks"].as_array_mut().unwrap().push(second);
        v.as_object_mut().unwrap().remove("globalCacheInputs");
        let c = describe(&v).unwrap().completeness;
        assert_eq!(c.input_fingerprints, Completeness::Partial);
        assert_eq!(c.global_inputs, Completeness::Missing);
        assert_eq!(c.task_hashes, Completeness::Complete);
        let gaps: Vec<_> = c.gaps().into_iter().map(|(n, _)| n).collect();
        assert_eq!(gaps, ["file input fingerprints", "global cache inputs"]);
    }
    #[test]
    fn dry_runs_and_unsupported_formats_fail_honestly() {
        let mut dry = summary();
        dry.as_object_mut().unwrap().remove("execution");
        let error = describe(&dry).unwrap_err().to_string();
        assert!(error.contains("dry-run output"), "{error}");
        let mut v1 = summary();
        v1["turboVersion"] = "1.13.0".into();
        assert!(describe(&v1).is_err());
        let mut schema = summary();
        schema["version"] = "2".into();
        assert!(describe(&schema).is_err());
        assert!(describe(&json!([])).is_err());
    }
    #[test]
    fn values_beyond_the_report_contract_are_rejected() {
        let mut path = summary();
        path["tasks"][0]["inputs"] = json!({ "x".repeat(MAX_PATH + 1): "f" });
        let error = describe(&path).unwrap_err().to_string();
        assert!(error.contains("inputs path is longer than 4096"), "{error}");
        let mut hash = summary();
        hash["tasks"][0]["hash"] = "h".repeat(MAX_HASH + 1).into();
        assert!(describe(&hash).is_err());
        let mut deps = summary();
        deps["tasks"][0]["dependencies"] = json!(vec!["a"; MAX_DEPENDENCIES + 1]);
        assert!(describe(&deps).is_err());
    }
    #[test]
    fn comparability_tolerates_relocation_and_explains_graph_changes() {
        let before = summary();
        let mut moved = summary();
        moved["execution"]["repoPath"] = "apps".into();
        moved["id"] = "elsewhere".into();
        let warnings = comparability(&before, &moved).unwrap();
        assert!(
            warnings
                .iter()
                .any(|w| w.contains("different repository subdirectories"))
        );
        let mut graph = summary();
        graph["tasks"][0]["taskId"] = "api#build".into();
        let mut both = graph.clone();
        both["tasks"]
            .as_array_mut()
            .unwrap()
            .push(before["tasks"][0].clone());
        let warnings = comparability(&before, &both).unwrap();
        assert!(warnings.iter().any(|w| {
            w.contains("0 task(s) appear only in the first build and 1 only in the second")
        }));
        let error = comparability(&before, &graph).unwrap_err().to_string();
        assert!(error.contains("share no tasks"), "{error}");
        let mut command = summary();
        command["execution"]["command"] = "turbo run test --token=secret".into();
        let warnings = comparability(&before, &command).unwrap();
        assert!(
            warnings
                .iter()
                .any(|w| w.contains("different Turbo commands"))
        );
        assert!(!warnings.concat().contains("secret"));
    }
}
