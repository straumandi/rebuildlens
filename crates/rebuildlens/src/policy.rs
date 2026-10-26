//! CI exit policy for `compare`. A cache miss is a normal build outcome, so the default policy
//! never fails on one; stricter policies are explicit flags.
use crate::model::{CacheStatus, Report, Rule, Task};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, clap::ValueEnum)]
pub enum FailOn {
    /// Exit 0 whenever both builds are comparable.
    #[default]
    None,
    /// Exit 1 when a task reused in the first build executed in the second.
    Regression,
    /// Exit 1 when a matched task with a known successful before outcome is a cache MISS.
    Miss,
}
/// Tasks that match the policy. Unmatched, failed and unknown statuses never match: the
/// policy judges observed cache outcomes, not missing evidence.
pub fn violations(report: &Report, policy: FailOn) -> Vec<&Task> {
    report
        .tasks
        .iter()
        .filter(|t| t.rule != Rule::Unmatched)
        .filter(|t| match policy {
            FailOn::None => false,
            FailOn::Regression => {
                t.before_status == CacheStatus::Hit && t.after_status == CacheStatus::Miss
            }
            FailOn::Miss => {
                matches!(t.before_status, CacheStatus::Hit | CacheStatus::Miss)
                    && t.after_status == CacheStatus::Miss
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Evidence, analyze_evidence};
    fn report() -> Report {
        let read = |name: &str| {
            serde_json::from_str(
                &std::fs::read_to_string(format!(
                    "{}/../../fixtures/turbo/{name}.json",
                    env!("CARGO_MANIFEST_DIR")
                ))
                .unwrap(),
            )
            .unwrap()
        };
        analyze_evidence(
            Evidence {
                summary: read("before"),
                recording: None,
            },
            Evidence {
                summary: read("after"),
                recording: None,
            },
        )
        .unwrap()
    }
    fn with(statuses: &[(CacheStatus, CacheStatus)]) -> Report {
        let mut r = report();
        let template = r.tasks[0].clone();
        r.tasks = statuses
            .iter()
            .enumerate()
            .map(|(i, (before, after))| Task {
                id: format!("p#t{i}"),
                before_status: *before,
                after_status: *after,
                ..template.clone()
            })
            .collect();
        r
    }
    #[test]
    fn default_policy_never_fails_on_misses() {
        use CacheStatus::*;
        let r = with(&[(Hit, Miss), (Miss, Miss), (Unavailable, Miss)]);
        assert!(violations(&r, FailOn::None).is_empty());
        assert!(violations(&report(), FailOn::None).is_empty());
    }
    #[test]
    fn regression_counts_only_reuse_that_became_execution() {
        use CacheStatus::*;
        let r = with(&[
            (Hit, Miss),
            (Miss, Miss),
            (Unavailable, Miss),
            (Hit, Unavailable),
            (Hit, Failed),
            (Unknown, Miss),
            (Hit, Hit),
        ]);
        let ids: Vec<_> = violations(&r, FailOn::Regression)
            .iter()
            .map(|t| t.id.as_str())
            .collect();
        assert_eq!(ids, ["p#t0"]);
    }
    #[test]
    fn miss_counts_only_matched_tasks_with_known_successful_outcomes() {
        use CacheStatus::*;
        let r = with(&[
            (Hit, Miss),
            (Miss, Miss),
            (Unavailable, Miss),
            (Hit, Hit),
            (Miss, Failed),
            (Failed, Miss),
            (Unknown, Miss),
        ]);
        let ids: Vec<_> = violations(&r, FailOn::Miss)
            .iter()
            .map(|t| t.id.as_str())
            .collect();
        assert_eq!(ids, ["p#t0", "p#t1"]);
    }
}
