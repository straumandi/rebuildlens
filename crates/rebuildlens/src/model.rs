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
}

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Run {
    #[schemars(length(max = 1024))]
    pub id: String,
    #[schemars(length(max = 256))]
    pub tool: String,
    #[schemars(length(max = 256))]
    pub version: String,
    #[schemars(range(min = 0))]
    pub duration_ms: Option<f64>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Difference {
    #[schemars(length(max = 4096))]
    pub field: String,
    #[schemars(length(max = 4096))]
    pub before: Option<String>,
    #[schemars(length(max = 4096))]
    pub after: Option<String>,
    pub kind: DifferenceKind,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Task {
    #[schemars(length(max = 1024))]
    pub id: String,
    #[schemars(length(max = 1024))]
    pub package: String,
    #[schemars(length(max = 1024))]
    pub name: String,
    pub before_status: CacheStatus,
    pub after_status: CacheStatus,
    #[schemars(length(max = 256))]
    pub before_hash: Option<String>,
    #[schemars(length(max = 256))]
    pub after_hash: Option<String>,
    #[schemars(range(min = 0))]
    pub duration_ms: Option<f64>,
    #[schemars(length(max = 100000))]
    pub changes: Vec<Difference>,
    #[schemars(length(max = 10000))]
    pub dependencies: Vec<String>,
    #[schemars(length(max = 10000))]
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
fn text(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::to_owned)
}
fn task_map(v: &Value) -> Result<BTreeMap<String, &Value>> {
    ensure!(
        v["version"].as_str() == Some("1"),
        "Unsupported Turbo summary schema. Expected version \"1\"."
    );
    ensure!(
        v["turboVersion"]
            .as_str()
            .is_some_and(|s| s.starts_with("2.")),
        "This adapter supports Turbo 2.x summaries only."
    );
    let tasks = v["tasks"]
        .as_array()
        .context("Missing tasks; provide actual Turbo run summaries")?;
    ensure!(
        !tasks.is_empty() && tasks.len() <= 10_000,
        "Expected 1–10000 tasks"
    );
    let mut map = BTreeMap::new();
    for task in tasks {
        let id = task["taskId"].as_str().context("Task has no taskId")?;
        ensure!(id.len() <= 1024, "Task ID too long");
        ensure!(
            map.insert(id.to_owned(), task).is_none(),
            "Duplicate task identity: {id}"
        );
        ensure!(
            task["cache"]["status"].as_str().is_some() && task["execution"].is_object(),
            "Dry-run or incomplete evidence: task {id} needs cache status and actual execution metadata"
        );
    }
    Ok(map)
}
fn status(v: Option<&Value>) -> CacheStatus {
    let Some(v) = v else {
        return CacheStatus::Unavailable;
    };
    if v["cache"]["status"].as_str() == Some("HIT") {
        return CacheStatus::Hit;
    }
    let Some(exit_code) = v["execution"]["exitCode"].as_i64() else {
        return CacheStatus::Unknown;
    };
    if exit_code != 0 {
        return CacheStatus::Failed;
    }
    match v["cache"]["status"].as_str() {
        Some("HIT") => CacheStatus::Hit,
        Some("MISS") => CacheStatus::Miss,
        _ => CacheStatus::Unknown,
    }
}
fn fingerprint<'a>(v: &'a Value, field: &str) -> Option<&'a str> {
    v[field].as_str().filter(|s| !s.is_empty())
}
fn inputs_available(v: &Value) -> bool {
    v["inputs"].as_object().is_some_and(|map| {
        map.values()
            .all(|value| value.as_str().is_some_and(|s| !s.is_empty()))
    })
}
fn changed_map(a: &Value, b: &Value, key: &str, kind: DifferenceKind, out: &mut Vec<Difference>) {
    if let (Some(a), Some(b)) = (a[key].as_object(), b[key].as_object()) {
        if !a
            .values()
            .chain(b.values())
            .all(|v| v.as_str().is_some_and(|s| !s.is_empty()))
        {
            return;
        }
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
fn run(v: &Value) -> Run {
    Run {
        id: text(v, "id").unwrap_or("unnamed".into()),
        tool: "Turborepo task cache".into(),
        version: text(v, "turboVersion").unwrap_or_default(),
        duration_ms: v["execution"]["endTime"]
            .as_f64()
            .zip(v["execution"]["startTime"].as_f64())
            .filter(|(e, s)| e.is_finite() && s.is_finite() && e >= s)
            .map(|(e, s)| e - s),
    }
}
pub fn analyze(value: Value) -> Result<Report> {
    let a = &value["before"];
    let b = &value["after"];
    let am = task_map(a)?;
    let bm = task_map(b)?;
    ensure!(
        a["turboVersion"] == b["turboVersion"],
        "Tool versions differ; record comparable captures with the same Turbo version"
    );
    let mut warnings=vec!["Task cache evidence only. Inner Next.js compiler/runtime caches were not observed. Input fingerprints do not reveal file text or prove an input is unnecessary.".into()];
    let global_changed = a["globalCacheInputs"].is_object()
        && b["globalCacheInputs"].is_object()
        && a["globalCacheInputs"] != b["globalCacheInputs"];
    if global_changed {
        warnings.push("Global cache metadata differs. Environment values and command text are deliberately omitted from this report; inspect original summaries locally.".into());
    }
    let ids: BTreeSet<_> = am.keys().chain(bm.keys()).cloned().collect();
    let changed_ids: BTreeSet<_> = bm
        .iter()
        .filter(|(id, t)| {
            am.get(*id).is_some_and(|p| {
                fingerprint(p, "hash")
                    .zip(fingerprint(t, "hash"))
                    .is_some_and(|(a, b)| a != b)
            })
        })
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
        if fingerprint(a, "hashOfExternalDependencies")
            .zip(fingerprint(b, "hashOfExternalDependencies"))
            .is_some_and(|(a, b)| a != b)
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
        let paired_hashes = fingerprint(a, "hash").zip(fingerprint(b, "hash"));
        let key_changed = paired_hashes.is_some_and(|(a, b)| a != b);
        let fingerprints_available = inputs_available(a) && inputs_available(b);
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
        } else if paired_hashes.is_none() || !fingerprints_available {
            (
                Rule::Unknown,
                "The captured fingerprints are incomplete.",
                "A missing or invalid fingerprint is unavailable evidence, not a changed or unchanged input. Native cache outcome and any independent differences remain visible.",
                "Capture complete task hashes and input maps before explaining a miss.",
            )
        } else if files > 0 {
            (
                Rule::ChangedInput,
                "Declared file inputs changed.",
                "Turbo recorded different input fingerprints. These changes are evidence relevant to its task hash; no file content or precise exclusive cause is inferred.",
                "Review the changed paths. Keep correctness-critical inputs declared.",
            )
        } else if !changes.is_empty() {
            (
                Rule::ChangedMetadata,
                "Task or dependency metadata changed.",
                "Captured task configuration or external dependency fingerprints differ.",
                "Inspect the metadata changes alongside the native summary.",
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
        if av.is_some() && bv.is_some() && !fingerprints_available {
            task_warnings.push(format!(
                "{id}: file fingerprints unavailable in one or both summaries."
            ));
        }
        if after_status == CacheStatus::Hit
            && b["execution"]["exitCode"]
                .as_i64()
                .is_some_and(|code| code != 0)
        {
            task_warnings.push(format!("{id}: native HIT conflicts with nonzero execution metadata; inspect the original summary."));
        }
        if av.is_some() && bv.is_some() && a["dependencies"] != b["dependencies"] {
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
            before_hash: text(a, "hash"),
            after_hash: text(b, "hash"),
            duration_ms: b["execution"]["endTime"]
                .as_f64()
                .zip(b["execution"]["startTime"].as_f64())
                .filter(|(e, s)| e.is_finite() && s.is_finite() && e >= s)
                .map(|(e, s)| e - s),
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
    Ok(Report {
        schema_version: ReportVersion,
        product: "RebuildLens".into(),
        source: "imported Turbo summaries".into(),
        before: run(&value["before"]),
        after: run(&value["after"]),
        tasks,
        warnings,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn summary(hash: &str, input: &str, status: &str) -> Value {
        json!({"version":"1","turboVersion":"2.10.13","id":"run","tasks":[{"taskId":"web#build","task":"build","package":"web","hash":hash,"inputs":{"src/a.ts":input},"cache":{"status":status},"execution":{"startTime":1,"endTime":10,"exitCode":0},"dependencies":[]}]})
    }
    fn pair(a: Value, b: Value) -> Value {
        json!({"before":a,"after":b})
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
    fn unrecognized_cache_status_is_unknown_not_a_miss() {
        let r = analyze(pair(summary("a", "x", "HIT"), summary("b", "y", "PARTIAL"))).unwrap();
        assert_eq!(r.tasks[0].after_status, CacheStatus::Unknown);
        assert_eq!(r.tasks[0].rule, Rule::Unknown);
    }
    #[test]
    fn missing_values_never_become_changed_values_or_keys() {
        for field in ["inputs", "hash"] {
            let a = summary("a", "x", "HIT");
            let mut b = summary("b", "y", "MISS");
            b["tasks"][0].as_object_mut().unwrap().remove(field);
            assert_eq!(analyze(pair(a, b)).unwrap().tasks[0].rule, Rule::Unknown);
        }
        let mut a = summary("a", "x", "HIT");
        let mut b = summary("a", "x", "MISS");
        a["tasks"][0]["hashOfExternalDependencies"] = json!("dependency-fingerprint");
        a["tasks"][0]["resolvedTaskDefinition"] = json!({"cache":true});
        b["tasks"][0]["inputs"] = json!({"src/a.ts": null});
        let r = analyze(pair(a, b)).unwrap();
        assert_eq!(r.tasks[0].rule, Rule::Unknown);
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
            if persistent {
                a["tasks"][0]["dependencies"] = json!(["lib#build"]);
            }
            b["tasks"][0]["dependencies"] = json!(["lib#build", "web#build"]);
            let r = analyze(pair(a, b)).unwrap();
            let web = r.tasks.iter().find(|t| t.id == "web#build").unwrap();
            assert_eq!(
                web.rule,
                if prior_hash.is_some() && persistent {
                    Rule::UpstreamLink
                } else {
                    Rule::ChangedKey
                }
            );
            assert!(!web.changed_dependencies.contains(&web.id));
        }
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
            let mut b = summary("new", "new", "MISS");
            b["tasks"][0].as_object_mut().unwrap().remove(if remove_hash { "hash" } else { "inputs" });
            proptest::prop_assert_eq!(analyze(pair(a, b)).unwrap().tasks[0].rule, Rule::Unknown);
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
}
