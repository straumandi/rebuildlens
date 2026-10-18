use anyhow::{Context, Result, ensure};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    pub id: String,
    pub tool: String,
    pub version: String,
    pub duration_ms: Option<f64>,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Difference {
    pub field: String,
    pub before: Option<String>,
    pub after: Option<String>,
    pub kind: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub package: String,
    pub name: String,
    pub before_status: String,
    pub after_status: String,
    pub before_hash: Option<String>,
    pub after_hash: Option<String>,
    pub duration_ms: Option<f64>,
    pub changes: Vec<Difference>,
    pub dependencies: Vec<String>,
    pub changed_dependencies: Vec<String>,
    pub rule: String,
    pub title: String,
    pub explanation: String,
    pub next_step: String,
    pub evidence: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub schema_version: u32,
    pub product: String,
    pub source: String,
    pub before: Run,
    pub after: Run,
    pub tasks: Vec<Task>,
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
fn status(v: Option<&Value>) -> String {
    v.and_then(|v| {
        if v["execution"]["exitCode"].as_i64().is_some_and(|x| x != 0) {
            Some("FAILED")
        } else {
            v["cache"]["status"].as_str()
        }
    })
    .unwrap_or("UNAVAILABLE")
    .into()
}
fn changed_map(a: &Value, b: &Value, key: &str, kind: &str, out: &mut Vec<Difference>) {
    if let (Some(a), Some(b)) = (a[key].as_object(), b[key].as_object()) {
        let keys: BTreeSet<_> = a.keys().chain(b.keys()).collect();
        for k in keys {
            if a.get(k) != b.get(k) {
                out.push(Difference {
                    field: k.clone(),
                    before: a.get(k).and_then(Value::as_str).map(str::to_owned),
                    after: b.get(k).and_then(Value::as_str).map(str::to_owned),
                    kind: kind.into(),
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
            .map(|(e, s)| (e - s).max(0.)),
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
    let global_changed = a["globalCacheInputs"] != b["globalCacheInputs"];
    if global_changed {
        warnings.push("Global cache metadata differs. Environment values and command text are deliberately omitted from this report; inspect original summaries locally.".into());
    }
    let ids: BTreeSet<_> = am.keys().chain(bm.keys()).cloned().collect();
    let changed_ids: BTreeSet<_> = bm
        .iter()
        .filter(|(id, t)| am.get(*id).is_some_and(|p| p["hash"] != t["hash"]))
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
        changed_map(a, b, "inputs", "file", &mut changes);
        if a["hashOfExternalDependencies"] != b["hashOfExternalDependencies"]
            && av.is_some()
            && bv.is_some()
        {
            changes.push(Difference {
                field: "External dependency fingerprint".into(),
                before: text(a, "hashOfExternalDependencies"),
                after: text(b, "hashOfExternalDependencies"),
                kind: "dependencies".into(),
            });
        }
        if a["resolvedTaskDefinition"] != b["resolvedTaskDefinition"]
            && av.is_some()
            && bv.is_some()
        {
            changes.push(Difference {
                field: "Task definition".into(),
                before: Some("Previous definition (values omitted)".into()),
                after: Some("Changed definition (values omitted)".into()),
                kind: "configuration".into(),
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
            .filter(|id| changed_ids.contains(*id))
            .cloned()
            .collect();
        let before_status = status(av);
        let after_status = status(bv);
        let key_changed = a["hash"] != b["hash"];
        let files = changes.iter().filter(|c| c.kind == "file").count();
        let (rule, title, explanation, next_step) = if av.is_none() || bv.is_none() {
            (
                "unmatched",
                "This task exists in only one build.",
                "No paired observation is available. A rename is not assumed.",
                "Check package/task selection and topology in both builds.",
            )
        } else if after_status == "HIT" {
            (
                "reused",
                "This task reused its cached result.",
                "Turbo reported a task cache HIT. Changed evidence is still shown if present.",
                "No cache miss to investigate in the second build.",
            )
        } else if after_status == "FAILED" {
            (
                "failed",
                "The task failed during this build.",
                "Execution failure is separate from cache reuse. The tool-provided exit status is nonzero.",
                "Inspect the original build output before investigating cache behavior.",
            )
        } else if !["MISS", "HIT"].contains(&after_status.as_str()) {
            (
                "unknown",
                "The cache outcome is unavailable.",
                "This adapter does not interpret the supplied status as an execution or cache hit.",
                "Inspect native evidence and adapter compatibility.",
            )
        } else if files > 0 {
            (
                "changed-input",
                "Declared file inputs changed.",
                "Turbo recorded different input fingerprints. These changes are evidence relevant to its task hash; no file content or precise exclusive cause is inferred.",
                "Review the changed paths. Keep correctness-critical inputs declared.",
            )
        } else if !changes.is_empty() {
            (
                "changed-metadata",
                "Task or dependency metadata changed.",
                "Captured task configuration or external dependency fingerprints differ.",
                "Inspect the metadata changes alongside the native summary.",
            )
        } else if !changed_dependencies.is_empty() && key_changed {
            (
                "upstream-link",
                "An upstream task hash changed.",
                "A recorded dependency edge connects this task to a changed upstream hash. Propagation is an investigation path, not proof of changed output bytes.",
                "Open the linked task and inspect its input changes.",
            )
        } else if key_changed {
            (
                "changed-key",
                "The task key changed; the full cause is unknown.",
                "The summaries have different hashes without a supported finer-grained explanation. Global inputs and unexposed tool evidence may be relevant.",
                "Inspect native global cache metadata and tool diagnostics.",
            )
        } else {
            (
                "same-key-miss",
                "Same task key. No cache reuse.",
                "Turbo reported MISS for the same key. These summaries cannot establish eviction, cache availability, permissions, or an absent remote entry.",
                "Check cache configuration and storage diagnostics. Do not delete correctness inputs.",
            )
        };
        if av.is_some() && bv.is_some() && (!a["inputs"].is_object() || !b["inputs"].is_object()) {
            warnings.push(format!(
                "{id}: file fingerprints unavailable in one or both summaries."
            ));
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
                .map(|(e, s)| (e - s).max(0.)),
            changes,
            dependencies,
            changed_dependencies,
            rule: rule.into(),
            title: title.into(),
            explanation: explanation.into(),
            next_step: next_step.into(),
            evidence:
                "Turbo run summary schema 1 · tasks[].inputs/hash/cache/execution/dependencies"
                    .into(),
        });
    }
    tasks.sort_by_key(|t| (t.rule == "reused", t.changes.is_empty(), t.id.clone()));
    Ok(Report {
        schema_version: 1,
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
        assert_eq!(r.tasks[0].rule, "changed-input");
        assert_eq!(r.tasks[0].changes[0].field, "src/a.ts");
    }
    #[test]
    fn same_key_miss_does_not_invent_eviction() {
        let r = analyze(pair(summary("a", "x", "HIT"), summary("a", "x", "MISS"))).unwrap();
        assert_eq!(r.tasks[0].rule, "same-key-miss");
    }
    #[test]
    fn hit_is_not_wasted_work() {
        let r = analyze(pair(summary("a", "x", "MISS"), summary("a", "x", "HIT"))).unwrap();
        assert_eq!(r.tasks[0].rule, "reused");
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
}
