//! Which tasks keep running again, over many recorded builds. The CLI (`history`) and the MCP
//! server print exactly these types. Only builds of the same task names and Turbo version are
//! counted together, and a missing key is never taken for the same key.
use crate::{
    brief::{self, NAMES_MAX, Scan, Skipped, TASKS_MAX, clip, is_zero, standard_formats},
    capture,
    model::{self, CacheStatus},
};
use anyhow::{Context, Result};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    cmp::Reverse,
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

const SAME_KEY: &str = "A task ran again although its key was the same as in the build before (sameKey). These summaries do not show why: it does not prove that a cache entry was deleted or that a remote cache was unavailable.";
const TASK_TIME: &str = "Tasks can run at the same time, so the times of several tasks do not add up to the duration of a build.";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct BuildRef {
    pub path: String,
    /// Milliseconds since the Unix epoch.
    pub started_at_ms: f64,
}
/// The counted builds: same task names, same Turbo version.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct Series {
    pub task_names: Vec<String>,
    pub turbo_version: String,
    pub builds: usize,
    pub oldest: BuildRef,
    pub newest: BuildRef,
}
/// Executions of a task that an earlier build of the series already had.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct RanAgain {
    /// Time of these executions together.
    pub ms: f64,
    /// The key was the same as the last time.
    pub same_key: usize,
    /// Something that Turbo hashes had changed.
    pub changed_key: usize,
    /// A key is missing. Unknown is not "unchanged".
    #[serde(default, skip_serializing_if = "is_zero")]
    pub unknown_key: usize,
}
impl RanAgain {
    fn count(&self) -> usize {
        self.same_key + self.changed_key + self.unknown_key
    }
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct TaskHistory {
    pub id: String,
    /// Number of builds, as for the next three.
    pub reused: usize,
    pub executed: usize,
    /// Turbo does not cache a failed task.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub failed: usize,
    /// The build does not say what happened.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub unknown: usize,
    pub ran_again: RanAgain,
    /// Its newest build sets `cache: false`, so it always runs.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub cache_disabled: bool,
    /// Missing if no build of the series reused it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "BuildRef")]
    pub last_reused: Option<BuildRef>,
}
/// Builds with other task names or another Turbo version. They are not counted.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct OtherSeries {
    pub task_names: Vec<String>,
    pub turbo_version: String,
    pub builds: usize,
    /// Pass it as `like` to count these builds.
    pub newest: String,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[schemars(transform = standard_formats)]
pub struct History {
    /// Missing if there is no usable build.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[schemars(with = "Series")]
    pub series: Option<Series>,
    /// Most time spent on running again first.
    pub tasks: Vec<TaskHistory>,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub tasks_omitted: usize,
    /// Tasks that were always reused, except when first seen.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub other_tasks: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub other_series: Vec<OtherSeries>,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub other_series_omitted: usize,
    /// Files that are not a usable summary.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub skipped: Vec<Skipped>,
    /// Older summaries that exist but were not read.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub not_read: usize,
    /// Limits of this evidence.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub notes: Vec<String>,
}

/// Task names and Turbo version. Builds that differ here are never counted together.
type Kind = (BTreeSet<String>, String);
fn kind(summary: &Value) -> Result<Kind> {
    let names = capture::summary_tasks(summary)?
        .iter()
        .filter_map(|t| t["task"].as_str())
        .map(str::to_owned)
        .collect();
    let version = summary["turboVersion"].as_str().unwrap_or_default();
    Ok((names, version.to_owned()))
}
struct Seen {
    status: CacheStatus,
    key: Option<String>,
    ms: f64,
    cache_disabled: bool,
}
struct Recorded {
    at: BuildRef,
    kind: Kind,
    tasks: BTreeMap<String, Seen>,
}
fn record(path: String, summary: &Value) -> Result<Recorded> {
    let tasks = capture::summary_tasks(summary)?
        .iter()
        .filter_map(|t| {
            let seen = Seen {
                status: model::status(Some(t)),
                key: t["hash"]
                    .as_str()
                    .filter(|h| !h.is_empty())
                    .map(str::to_owned),
                ms: model::elapsed(t).unwrap_or(0.),
                cache_disabled: t["resolvedTaskDefinition"]["cache"].as_bool() == Some(false),
            };
            Some((t["taskId"].as_str()?.to_owned(), seen))
        })
        .collect();
    let started_at_ms = summary["execution"]["startTime"]
        .as_f64()
        .context("The start time of the build is missing, so it has no place in the order")?;
    Ok(Recorded {
        at: BuildRef {
            path,
            started_at_ms,
        },
        kind: kind(summary)?,
        tasks,
    })
}
fn names(kind: &Kind) -> Vec<String> {
    kind.0.iter().take(NAMES_MAX).map(|n| clip(n)).collect()
}

/// Counts every task over the builds of one series, oldest first. Also says whether a task that
/// Turbo was allowed to cache ran again with the same key.
fn count(series: &[&Recorded]) -> (Vec<TaskHistory>, bool) {
    let mut same_key = false;
    let mut tasks: BTreeMap<&str, (TaskHistory, &Seen)> = BTreeMap::new();
    for build in series {
        for (id, seen) in &build.tasks {
            let previous = tasks.get(id.as_str()).map(|(_, last)| *last);
            let (task, last) = tasks.entry(id).or_insert_with(|| {
                let task = TaskHistory {
                    id: clip(id),
                    ..Default::default()
                };
                (task, seen)
            });
            *last = seen;
            task.cache_disabled = seen.cache_disabled;
            match seen.status {
                CacheStatus::Hit => {
                    task.reused += 1;
                    task.last_reused = Some(build.at.clone());
                }
                CacheStatus::Miss => {
                    task.executed += 1;
                    if let Some(previous) = previous {
                        *match (&previous.key, &seen.key) {
                            (Some(a), Some(b)) if a == b => {
                                same_key |= !seen.cache_disabled;
                                &mut task.ran_again.same_key
                            }
                            (Some(_), Some(_)) => &mut task.ran_again.changed_key,
                            _ => &mut task.ran_again.unknown_key,
                        } += 1;
                        task.ran_again.ms += seen.ms;
                    }
                }
                CacheStatus::Failed => task.failed += 1,
                CacheStatus::Unavailable | CacheStatus::Unknown => task.unknown += 1,
            }
        }
    }
    let tasks = tasks.into_values().map(|(task, _)| task).collect();
    (tasks, same_key)
}

/// Reads the newest `limit` summaries of a project and reports the series of `like`, or of the
/// newest build.
pub fn history(project: &Path, limit: usize, like: Option<&Path>) -> Result<History> {
    // Before the folder is read, so that a wrong path fails at once.
    let like = like
        .map(|path| {
            let shown = clip(&brief::shown(path, project));
            kind(&brief::evidence(path)?.summary).with_context(|| format!("{shown} is not usable"))
        })
        .transpose()?;
    let Scan {
        found: mut builds,
        skipped,
        omitted: not_read,
    } = brief::scan(project, limit, record)?;
    // The copy or checkout time of a file can differ from the time of the build.
    builds.sort_by(|a, b| a.at.started_at_ms.total_cmp(&b.at.started_at_ms));
    let mut history = History {
        skipped,
        not_read,
        ..Default::default()
    };
    let wanted = like.or_else(|| builds.last().map(|b| b.kind.clone()));
    let (series, others): (Vec<_>, Vec<_>) = builds
        .iter()
        .partition(|b| Some(&b.kind) == wanted.as_ref());

    let (mut tasks, same_key) = count(&series);
    let counted = tasks.len();
    tasks.retain(|t| t.ran_again.count() + t.failed + t.unknown > 0);
    history.other_tasks = counted - tasks.len();
    // Ids are in order already, and the sort is stable.
    tasks.sort_by(|a, b| b.ran_again.ms.total_cmp(&a.ran_again.ms));
    history.tasks_omitted = tasks.len().saturating_sub(TASKS_MAX);
    let again = tasks.iter().any(|t| t.ran_again.count() > 0);
    tasks.truncate(TASKS_MAX);
    history.tasks = tasks;

    let mut kinds: BTreeMap<&Kind, OtherSeries> = BTreeMap::new();
    for build in &others {
        let other = kinds.entry(&build.kind).or_insert_with(|| OtherSeries {
            task_names: names(&build.kind),
            turbo_version: clip(&build.kind.1),
            builds: 0,
            newest: String::new(),
        });
        other.builds += 1;
        other.newest.clone_from(&build.at.path);
    }
    history.other_series = kinds.into_values().collect();
    history.other_series.sort_by_key(|s| Reverse(s.builds));
    history.other_series_omitted = history.other_series.len().saturating_sub(NAMES_MAX);
    history.other_series.truncate(NAMES_MAX);

    if let [oldest, .., newest] | [oldest @ newest] = series.as_slice() {
        history.series = Some(Series {
            task_names: names(&newest.kind),
            turbo_version: clip(&newest.kind.1),
            builds: series.len(),
            oldest: oldest.at.clone(),
            newest: newest.at.clone(),
        });
    }
    if series.len() < 2 {
        history.notes.push(format!(
            "A history needs at least two builds of the same tasks and Turbo version in {}. Turbo writes a summary there for each `turbo run <task> --summarize`.",
            brief::RUNS
        ));
    }
    if same_key {
        history.notes.push(SAME_KEY.into());
    }
    if again {
        history.notes.push(TASK_TIME.into());
    }
    Ok(history)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{fs, path::PathBuf};

    /// `id key status milliseconds`; the key `-` is a summary without a hash.
    fn build(start: u64, version: &str, tasks: &[(&str, &str, &str, u64)]) -> Value {
        let tasks: Vec<Value> = tasks
            .iter()
            .map(|(id, key, status, ms)| {
                let mut t = json!({
                    "taskId": id, "task": id.split_once('#').unwrap().1, "hash": key,
                    "cache": {"status": if *status == "FAILED" { "MISS" } else { status }},
                    "execution": {
                        "startTime": start, "endTime": start + ms,
                        "exitCode": i32::from(*status == "FAILED"),
                    },
                });
                if *key == "-" {
                    t.as_object_mut().unwrap().remove("hash");
                }
                t
            })
            .collect();
        json!({
            "id": format!("run-{start}"), "version": "1", "turboVersion": version,
            "tasks": tasks, "execution": {"startTime": start, "endTime": start + 5},
        })
    }
    struct Project(PathBuf);
    impl Project {
        fn new(builds: &[Value]) -> Self {
            let dir =
                std::env::temp_dir().join(format!("rebuildlens-history-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(dir.join(brief::RUNS)).unwrap();
            let project = Self(dir);
            for (i, b) in builds.iter().enumerate() {
                project.save(&format!("{i}.json"), b);
            }
            project
        }
        fn save(&self, name: &str, v: &Value) {
            fs::write(self.0.join(brief::RUNS).join(name), v.to_string()).unwrap();
        }
        fn read(&self) -> History {
            history(&self.0, brief::BUILDS_MAX, None).unwrap()
        }
    }
    impl Drop for Project {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    const V: &str = "2.11.17";

    #[test]
    fn counts_what_ran_again_and_puts_the_most_expensive_first() {
        // Written in another order than they were built: only the recorded start counts.
        let p = Project::new(&[
            build(
                400,
                V,
                &[("a#build", "2", "MISS", 10), ("b#build", "9", "MISS", 70)],
            ),
            build(
                100,
                V,
                &[("a#build", "1", "MISS", 500), ("b#build", "8", "HIT", 0)],
            ),
            build(
                200,
                V,
                &[("a#build", "1", "HIT", 0), ("c#build", "5", "MISS", 900)],
            ),
            build(
                300,
                V,
                &[("a#build", "1", "MISS", 20), ("b#build", "8", "FAILED", 30)],
            ),
        ]);
        let h = p.read();
        let series = h.series.as_ref().unwrap();
        assert_eq!(
            (series.builds, &*series.oldest.path),
            (4, ".turbo/runs/1.json")
        );
        assert_eq!(series.newest.path, ".turbo/runs/0.json");
        let ids: Vec<_> = h.tasks.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(
            ids,
            ["b#build", "a#build"],
            "the first run of a task is no repetition"
        );
        let (b, a) = (&h.tasks[0], &h.tasks[1]);
        assert_eq!((a.reused, a.executed, a.failed), (1, 3, 0));
        assert_eq!((a.ran_again.same_key, a.ran_again.changed_key), (1, 1));
        assert_eq!(a.ran_again.ms, 30.);
        assert_eq!(a.last_reused.as_ref().unwrap().started_at_ms, 200.);
        assert_eq!((b.reused, b.executed, b.failed), (1, 1, 1));
        // Compared with the last build that had the task, also when that one failed.
        assert_eq!((b.ran_again.same_key, b.ran_again.changed_key), (0, 1));
        assert_eq!(h.other_tasks, 1);
        assert_eq!(h.notes, [SAME_KEY, TASK_TIME]);
    }

    #[test]
    fn a_missing_key_is_unknown_and_never_the_same() {
        let p = Project::new(&[
            build(1, V, &[("a#build", "-", "MISS", 1)]),
            build(2, V, &[("a#build", "-", "MISS", 1)]),
            build(3, V, &[("a#build", "1", "MISS", 1)]),
        ]);
        let h = p.read();
        let again = h.tasks[0].ran_again;
        assert_eq!(
            (again.same_key, again.changed_key, again.unknown_key),
            (0, 0, 2)
        );
        assert_eq!(h.notes, [TASK_TIME], "nothing is said about same keys");
    }

    #[test]
    fn other_versions_and_task_names_are_listed_and_not_counted() {
        let p = Project::new(&[
            build(1, "2.10.13", &[("a#build", "1", "MISS", 1)]),
            build(2, V, &[("a#build", "1", "MISS", 1)]),
            build(3, V, &[("a#lint", "1", "MISS", 1)]),
            build(4, V, &[("a#lint", "1", "MISS", 1)]),
            build(5, V, &[("a#build", "1", "MISS", 1)]),
        ]);
        let h = p.read();
        assert_eq!(h.series.unwrap().builds, 2);
        assert_eq!(h.tasks[0].ran_again.same_key, 1);
        let others: Vec<_> = h
            .other_series
            .iter()
            .map(|s| (&*s.task_names[0], &*s.turbo_version, s.builds, &*s.newest))
            .collect();
        assert_eq!(
            others,
            [
                ("lint", V, 2, ".turbo/runs/3.json"),
                ("build", "2.10.13", 1, ".turbo/runs/0.json")
            ]
        );
        let lint = history(&p.0, 50, Some(&p.0.join(&h.other_series[0].newest))).unwrap();
        assert_eq!(lint.series.unwrap().task_names, ["lint"]);
        assert_eq!(lint.tasks[0].id, "a#lint");
    }

    #[test]
    fn unusable_files_are_named_and_an_empty_folder_gets_a_next_step() {
        let mut dry = build(3, V, &[("a#build", "1", "MISS", 1)]);
        dry.as_object_mut().unwrap().remove("execution");
        let mut undated = build(4, V, &[("a#build", "1", "MISS", 1)]);
        undated["execution"]
            .as_object_mut()
            .unwrap()
            .remove("startTime");
        let p = Project::new(&[build(1, V, &[("a#build", "1", "MISS", 1)]), dry, undated]);
        let h = p.read();
        assert_eq!((h.skipped.len(), h.other_tasks, h.tasks.len()), (2, 1, 0));
        let reasons: String = h.skipped.iter().map(|s| s.reason.as_str()).collect();
        assert!(
            reasons.contains("dry-run") && reasons.contains("start time"),
            "{reasons}"
        );
        assert!(h.notes[0].contains("at least two builds"));
        assert_eq!(history(&p.0, 1, None).unwrap().not_read, 2);

        let empty = history(Path::new("/nonexistent-rebuildlens"), 50, None).unwrap();
        assert!(empty.series.is_none() && empty.tasks.is_empty());
        assert!(empty.notes[0].contains("--summarize"));
    }

    #[test]
    fn disabled_caching_is_named_and_long_lists_say_what_is_missing() {
        let ids: Vec<String> = (0..TASKS_MAX + 3)
            .map(|i| format!("p{i:02}#build"))
            .collect();
        let tasks: Vec<_> = ids.iter().map(|id| (id.as_str(), "1", "MISS", 1)).collect();
        let mut builds = [build(1, V, &tasks), build(2, V, &tasks)];
        for b in &mut builds {
            for t in b["tasks"].as_array_mut().unwrap() {
                t["resolvedTaskDefinition"] = json!({"cache": false});
            }
        }
        let h = Project::new(&builds).read();
        assert_eq!((h.tasks.len(), h.tasks_omitted), (TASKS_MAX, 3));
        assert!(
            h.tasks
                .iter()
                .all(|t| t.cache_disabled && t.last_reused.is_none())
        );
        assert_eq!(h.notes, [TASK_TIME], "cache: false explains the same key");
    }
}
