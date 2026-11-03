//! Payloads that cross the local HTTP API. `rebuildlens schema --contract api` emits their
//! JSON Schema, the source for the browser types and runtime validators in packages/contracts.
use crate::{
    catalog::{CaptureList, CompareCaptures},
    model::Report,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ApiError {
    #[schemars(length(max = 4096))]
    pub error: String,
}
/// Schema root that names every API payload so generators emit each one. Imported Turbo
/// summaries are Turbo's format; the engine validates them in `model::analyze`.
#[allow(dead_code)]
#[derive(JsonSchema)]
pub struct ApiContract {
    pub report: Report,
    pub error: ApiError,
    pub capture_list: CaptureList,
    pub compare_captures: CompareCaptures,
}
