//! The capture folder a local session was opened with: which bundles it contains and what
//! each one can be used for. Listing reads only manifests; `compare` re-verifies the chosen
//! bundles in full with `bundle::open`. Nothing in a bundle is executed.
use crate::{
    bundle::{self, Manifest},
    capture::{Capture, Recording},
};
use anyhow::{Context, Result, ensure};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Listed entries per folder; a larger folder is shown partially and says so.
pub const ENTRIES_MAX: usize = 200;
const NAME_MAX: usize = 256;

/// What one directory in the capture folder can be used for. Every state the browser branches
/// on is a distinct variant; a capture is never shown as comparable without a summary.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(tag = "state", rename_all = "lowercase", deny_unknown_fields)]
pub enum CaptureState {
    /// A manifest with a Turbo summary. It may still be partial: see its completeness and
    /// recording status.
    Ready {
        capture: Box<Capture>,
        recording: Option<Recording>,
    },
    /// A recorded run that produced no comparable summary (for example a cancelled build).
    Empty {
        recording: Option<Recording>,
        #[schemars(length(max = 1024))]
        reason: String,
    },
    /// No manifest, an unsupported manifest version, or a manifest that does not validate.
    Invalid {
        #[schemars(length(max = 1024))]
        error: String,
    },
}
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CaptureEntry {
    /// Directory name inside the capture folder; the only identifier the API accepts.
    #[schemars(length(max = NAME_MAX))]
    pub id: String,
    pub state: CaptureState,
}
/// Bundles in the session's capture folder. `folder` is its final path component only.
#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CaptureList {
    #[schemars(length(max = NAME_MAX))]
    pub folder: Option<String>,
    #[schemars(length(max = ENTRIES_MAX))]
    pub entries: Vec<CaptureEntry>,
    pub limited: bool,
}
impl CaptureList {
    pub fn none() -> Self {
        Self {
            folder: None,
            entries: Vec::new(),
            limited: false,
        }
    }
}
#[derive(Clone, Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct CompareCaptures {
    #[schemars(length(max = NAME_MAX))]
    pub before: String,
    #[schemars(length(max = NAME_MAX))]
    pub after: String,
}

fn clipped(mut text: String) -> String {
    if text.encode_utf16().count() > 1024 {
        let mut used = 0;
        text = text
            .chars()
            .take_while(|c| {
                used += c.len_utf16();
                used <= 1023
            })
            .collect::<String>()
            + "…";
    }
    crate::safe(&text)
}
/// Filesystem causes remain useful without exposing the session's absolute folder.
pub fn display_error(error: &anyhow::Error, folder: &Path) -> String {
    clipped(format!("{error:#}").replace(folder.to_string_lossy().as_ref(), "<capture folder>"))
}
fn describe(dir: &Path) -> CaptureState {
    let manifest = dir.join(bundle::MANIFEST);
    if !manifest.is_file() {
        return CaptureState::Invalid {
            error: "No manifest.json: the capture was interrupted or is not a RebuildLens capture. Record it again.".into(),
        };
    }
    let parsed = bundle::read_manifest(&manifest);
    match parsed {
        Ok(Manifest {
            capture: Some(capture),
            recording,
            ..
        }) => CaptureState::Ready {
            capture: Box::new(capture),
            recording,
        },
        Ok(Manifest {
            capture: None,
            recording,
            missing_reason,
            ..
        }) => CaptureState::Empty {
            recording,
            reason: clipped(missing_reason.unwrap_or_else(|| "No reason was recorded.".into())),
        },
        Err(error) => CaptureState::Invalid {
            error: display_error(&error, dir),
        },
    }
}

/// Lists the folder's immediate subdirectories in name order. Symlinks are not followed, so
/// a listed capture always lives inside the folder.
pub fn list(folder: &Path) -> Result<CaptureList> {
    let mut names = Vec::new();
    let mut limited = false;
    for entry in std::fs::read_dir(folder)
        .with_context(|| format!("Capture folder {} could not be read", folder.display()))?
    {
        let entry = entry?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') || name.encode_utf16().count() > NAME_MAX {
            continue;
        }
        if !entry.file_type()?.is_dir() {
            continue;
        }
        if names.len() >= ENTRIES_MAX * 4 {
            limited = true;
            break;
        }
        names.push(name);
    }
    names.sort();
    limited |= names.len() > ENTRIES_MAX;
    names.truncate(ENTRIES_MAX);
    Ok(CaptureList {
        folder: folder
            .file_name()
            .map(|n| crate::safe(&n.to_string_lossy())),
        entries: names
            .into_iter()
            .map(|id| CaptureEntry {
                state: describe(&folder.join(&id)),
                id,
            })
            .collect(),
        limited,
    })
}

/// Resolves an API-supplied capture ID to a bundle directory directly inside `folder`.
pub fn resolve(folder: &Path, id: &str) -> Result<PathBuf> {
    ensure!(
        !id.is_empty()
            && !id.starts_with('.')
            && !id.contains(['/', '\\', '\0'])
            && id.encode_utf16().count() <= NAME_MAX,
        "Choose a capture from the list."
    );
    let path = folder.join(id);
    let meta = std::fs::symlink_metadata(&path)
        .with_context(|| format!("Capture {id} is no longer in the folder. Refresh the list."))?;
    ensure!(
        meta.is_dir(),
        "Capture {id} is not a capture directory inside the folder."
    );
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    fn folder() -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("rebuildlens-catalog-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        dir
    }
    const BEFORE: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../fixtures/turbo/before.json"
    );

    #[test]
    fn lists_ready_empty_and_invalid_captures_in_name_order() {
        let dir = folder();
        bundle::create(Path::new(BEFORE), &dir.join("b-ready")).unwrap();
        fs::create_dir(dir.join("a-interrupted")).unwrap();
        fs::create_dir(dir.join("c-empty")).unwrap();
        fs::write(
            dir.join("c-empty/manifest.json"),
            r#"{"capture":null,"nativeFile":null,"nativeBytes":null,"recording":null,"missingReason":"Build cancelled before Turbo wrote a summary."}"#,
        )
        .unwrap();
        fs::create_dir(dir.join("d-future")).unwrap();
        let mut future: serde_json::Value =
            serde_json::from_slice(&fs::read(dir.join("b-ready/manifest.json")).unwrap()).unwrap();
        future["capture"]["schemaVersion"] = 2.into();
        fs::write(dir.join("d-future/manifest.json"), future.to_string()).unwrap();
        fs::write(dir.join("loose.json"), "{}").unwrap();
        fs::create_dir(dir.join(".hidden")).unwrap();
        let list = list(&dir).unwrap();
        let states: Vec<_> = list
            .entries
            .iter()
            .map(|e| {
                (
                    e.id.as_str(),
                    match &e.state {
                        CaptureState::Ready { .. } => "ready",
                        CaptureState::Empty { .. } => "empty",
                        CaptureState::Invalid { .. } => "invalid",
                    },
                )
            })
            .collect();
        assert_eq!(
            states,
            [
                ("a-interrupted", "invalid"),
                ("b-ready", "ready"),
                ("c-empty", "empty"),
                ("d-future", "invalid")
            ]
        );
        let CaptureState::Invalid { error } = &list.entries[3].state else {
            unreachable!()
        };
        assert!(
            error.contains("unsupported capture schema version 2"),
            "{error}"
        );
        assert!(
            !serde_json::to_string(&list)
                .unwrap()
                .contains(&*dir.to_string_lossy())
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn ids_cannot_leave_the_folder() {
        let dir = folder();
        bundle::create(Path::new(BEFORE), &dir.join("ok")).unwrap();
        assert!(resolve(&dir, "ok").is_ok());
        for id in ["", "..", "../ok", "ok/../ok", ".hidden", "a\\b", "missing"] {
            assert!(resolve(&dir, id).is_err(), "{id}");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("ok"), dir.join("link")).unwrap();
            assert!(resolve(&dir, "link").is_err());
            assert!(list(&dir).unwrap().entries.iter().all(|e| e.id != "link"));
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn large_folders_are_listed_partially() {
        let dir = folder();
        for i in 0..ENTRIES_MAX + 3 {
            fs::create_dir(dir.join(format!("c{i:04}"))).unwrap();
        }
        let list = list(&dir).unwrap();
        assert_eq!(list.entries.len(), ENTRIES_MAX);
        assert!(list.limited);
        fs::remove_dir_all(dir).unwrap();
    }
}
