use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppError {
    pub message: String,
    pub status: u16,
    pub code: String,
}

impl AppError {
    pub fn new(message: impl Into<String>, status: u16, code: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            status,
            code: code.into(),
        }
    }

    pub fn bad_request(message: impl Into<String>, code: impl Into<String>) -> Self {
        Self::new(message, 400, code)
    }

    pub fn forbidden(message: impl Into<String>, code: impl Into<String>) -> Self {
        Self::new(message, 403, code)
    }

    pub fn not_found(message: impl Into<String>, code: impl Into<String>) -> Self {
        Self::new(message, 404, code)
    }

    pub fn conflict(message: impl Into<String>, code: impl Into<String>) -> Self {
        Self::new(message, 409, code)
    }

    pub fn too_large(message: impl Into<String>, code: impl Into<String>) -> Self {
        Self::new(message, 413, code)
    }

    pub fn internal(message: impl Into<String>, code: impl Into<String>) -> Self {
        Self::new(message, 500, code)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{} {}] {}", self.status, self.code, self.message)
    }
}

impl std::error::Error for AppError {}
