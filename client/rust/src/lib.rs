pub mod api;
pub mod cli_agent;
pub mod engine;
pub mod llm;
pub mod mcp;
pub mod norms;
pub mod novel;
pub mod package;
pub mod storage;
pub mod sync;
pub mod terminal;
pub mod workspace;

#[doc(hidden)]
pub use crate::api::agent::snapshot::{
    list_turn_snapshots, rollback_turn_snapshot, AgentFileChange, AgentFileChangeKind,
    AgentProjectTarget, AgentRollbackResult, AgentTurnChangeSummary, DirectoryTurnSnapshot,
    Project as SnapshotProject,
};

mod frb_generated;
