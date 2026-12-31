use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const OPEN: &str = "<ygg_tool_call>";
const CLOSE: &str = "</ygg_tool_call>";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AgentToolProtocol {
    Auto,
    Native,
    PromptFallback,
}

#[derive(Deserialize)]
pub(super) struct PromptCall {
    pub(super) name: String,
    pub(super) arguments: Value,
}

pub(super) struct PromptStream {
    pending: String,
    inside_call: bool,
    pub(super) calls: Vec<Result<PromptCall, String>>,
}

impl PromptStream {
    pub(super) fn new() -> Self {
        Self {
            pending: String::new(),
            inside_call: false,
            calls: Vec::new(),
        }
    }

    pub(super) fn push(&mut self, text: &str, mut on_text: impl FnMut(&str)) {
        self.pending.push_str(text);
        loop {
            if self.inside_call {
                let mut values = serde_json::Deserializer::from_str(self.pending.trim_start())
                    .into_iter::<PromptCall>();
                let parsed = values.next();
                let leading = self.pending.len() - self.pending.trim_start().len();
                let consumed = leading + values.byte_offset();
                if let Some(Ok(call)) = parsed {
                    let tail = self.pending[consumed..].trim_start();
                    if CLOSE.starts_with(tail) && tail != CLOSE {
                        return;
                    }
                    if let Some(rest) = tail.strip_prefix(CLOSE) {
                        self.calls.push(Ok(call));
                        self.pending = rest.to_owned();
                        self.inside_call = false;
                        continue;
                    }
                } else if parsed
                    .as_ref()
                    .is_none_or(|res| res.as_ref().is_err_and(|e| e.is_eof()))
                {
                    return;
                }
                let Some(end) = self.pending.find(CLOSE) else {
                    return;
                };
                self.calls
                    .push(Err("工具调用必须包含合法的 name 与 arguments JSON".into()));
                self.pending.drain(..end + CLOSE.len());
                self.inside_call = false;
            } else if let Some(start) = self.pending.find(OPEN) {
                on_text(&self.pending[..start]);
                self.pending.drain(..start + OPEN.len());
                self.inside_call = true;
            } else {
                let keep = (1..OPEN.len())
                    .rev()
                    .find(|&n| self.pending.ends_with(&OPEN[..n]))
                    .unwrap_or(0);
                let emit = self.pending.len() - keep;
                on_text(&self.pending[..emit]);
                self.pending.drain(..emit);
                return;
            }
        }
    }

    pub(super) fn finish(&mut self, mut on_text: impl FnMut(&str)) {
        if self.inside_call {
            self.calls.push(Err("工具调用块未完整结束".into()));
        } else {
            on_text(&self.pending);
        }
        self.pending.clear();
    }
}

pub(super) fn prompt_instructions(tools: &str) -> String {
    format!(
        r#"可用工具（参数为 JSON 对象）：
{tools}
调用格式：<ygg_tool_call>{{"name":"read_file","arguments":{{"path":"novel/chapters/001.md"}}}}</ygg_tool_call>
可以连续输出多个完整的调用块。工具结果将作为 <ygg_tool_result> 内的 JSON 返回。完成时用普通文字回复。"#
    )
}

pub(super) fn prompt_result(id: &str, name: &str, output: &Value) -> Value {
    let json = json!({"id": id, "name": name, "result": output})
        .to_string()
        .replace('<', "\\u003c");
    json!({"role": "user", "content": format!("<ygg_tool_result>{json}</ygg_tool_result>")})
}
