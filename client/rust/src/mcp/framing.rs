use std::io::{BufRead, Write};

use serde_json::Value;

pub const MAX_MCP_FRAME_BYTES: usize = 16 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum WireStyle {
    Newline,
    ContentLength,
}

#[derive(Debug)]
pub enum FrameError {
    Io(std::io::Error),
    Invalid(String),
}

impl FrameError {
    pub fn message(&self) -> String {
        match self {
            Self::Io(e) => format!("IO 错误：{e}"),
            Self::Invalid(msg) => msg.clone(),
        }
    }
}

/// 读取一条 JSON-RPC 2.0 帧，自动兼容逐行 JSON 与 `Content-Length:` 头帧。
pub fn read_frame(reader: &mut impl BufRead) -> Result<Option<(WireStyle, Value)>, FrameError> {
    let mut line = String::new();
    loop {
        line.clear();
        let n = reader.read_line(&mut line).map_err(FrameError::Io)?;
        if n == 0 {
            return Ok(None);
        }
        if line.len() > MAX_MCP_FRAME_BYTES {
            return Err(FrameError::Invalid("单帧体积超出上限".into()));
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some((key, value)) = trimmed.split_once(':') {
            if key.trim().eq_ignore_ascii_case("content-length") {
                let len = value
                    .trim()
                    .parse::<usize>()
                    .map_err(|_| FrameError::Invalid("Content-Length 头不是有效整数".into()))?;
                if len > MAX_MCP_FRAME_BYTES {
                    return Err(FrameError::Invalid("Content-Length 体积超出上限".into()));
                }
                // 跳过其余头直到空行
                loop {
                    line.clear();
                    let header_n = reader.read_line(&mut line).map_err(FrameError::Io)?;
                    if header_n == 0 {
                        return Err(FrameError::Invalid(
                            "Content-Length 帧头未完成即遇到 EOF".into(),
                        ));
                    }
                    if line.trim().is_empty() {
                        break;
                    }
                }
                let mut body = vec![0u8; len];
                reader.read_exact(&mut body).map_err(FrameError::Io)?;
                let parsed: Value = serde_json::from_slice(&body)
                    .map_err(|e| FrameError::Invalid(format!("JSON 解析失败：{e}")))?;
                return Ok(Some((WireStyle::ContentLength, parsed)));
            }
        }
        let parsed: Value = serde_json::from_str(trimmed)
            .map_err(|e| FrameError::Invalid(format!("JSON 解析失败：{e}")))?;
        return Ok(Some((WireStyle::Newline, parsed)));
    }
}

pub fn write_frame(writer: &mut impl Write, style: WireStyle, value: &Value) -> Result<(), String> {
    let bytes = serde_json::to_vec(value).map_err(|e| format!("JSON 序列化失败：{e}"))?;
    match style {
        WireStyle::Newline => {
            writer
                .write_all(&bytes)
                .map_err(|e| format!("写入 stdout 失败：{e}"))?;
            writer
                .write_all(b"\n")
                .map_err(|e| format!("写入换行符失败：{e}"))?;
        }
        WireStyle::ContentLength => {
            let header = format!("Content-Length: {}\r\n\r\n", bytes.len());
            writer
                .write_all(header.as_bytes())
                .map_err(|e| format!("写入 Content-Length 头失败：{e}"))?;
            writer
                .write_all(&bytes)
                .map_err(|e| format!("写入响应体失败：{e}"))?;
        }
    }
    writer.flush().map_err(|e| format!("刷新 stdout 失败：{e}"))
}
