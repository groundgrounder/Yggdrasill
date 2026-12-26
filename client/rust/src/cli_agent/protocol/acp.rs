use super::*;

pub(super) fn capabilities(result: &Value) -> RuntimeResult<Capabilities> {
    if result["protocolVersion"].as_u64() != Some(1) {
        return Err(RuntimeError::new(
            ErrorCode::UnsupportedCapability,
            "acp_version",
        ));
    }
    let agent = &result["agentCapabilities"];
    let session = &agent["sessionCapabilities"];
    let mcp = &agent["mcpCapabilities"];
    let supported = |value: &Value| value.is_object() || value.as_bool() == Some(true);
    Ok(Capabilities {
        load_session: supported(&agent["loadSession"]),
        resume_session: supported(&session["resume"]),
        close_session: supported(&session["close"]),
        mcp_stdio: true,
        mcp_http: supported(&mcp["http"]),
        mcp_sse: supported(&mcp["sse"]),
        interactive_approval: true,
        read_only: false,
    })
}

pub(super) fn open(
    protocol: &Protocol,
    resume: Option<&EngineSessionId>,
    caps: &Capabilities,
) -> RuntimeResult<(&'static str, Value)> {
    let mcp: Vec<_> = protocol
        .mcp
        .iter()
        .map(|server| {
            json!({
                "name":server.name,"command":server.command,"args":server.args,
                "env":server.env.iter().map(|(name,value)| json!({"name":name,"value":value})).collect::<Vec<_>>()
            })
        })
        .collect();
    let mut params = json!({"cwd":protocol.cwd,"mcpServers":mcp});
    let method = match resume {
        None => "session/new",
        Some(id) => {
            params["sessionId"] = json!(id.0);
            if caps.load_session {
                "session/load"
            } else if caps.resume_session {
                "session/resume"
            } else {
                return Err(RuntimeError::new(
                    ErrorCode::ResumeUnavailable,
                    "acp_resume",
                ));
            }
        }
    };
    Ok((method, params))
}

pub(super) fn updates(params: &Value) -> Vec<Update> {
    let update = &params["update"];
    match update["sessionUpdate"].as_str() {
        Some(kind @ ("agent_message_chunk" | "agent_thought_chunk")) => {
            let thought = kind == "agent_thought_chunk";
            let item = string(&update["itemId"]).unwrap_or_else(|| kind.into());
            text_chunks(&update["content"])
                .map(|text| Update::Text {
                    item: item.clone(),
                    text: text.to_owned(),
                    thought,
                })
                .collect()
        }
        Some("tool_call" | "tool_call_update") => string(&update["toolCallId"])
            .map(|item| {
                let raw = &update["rawOutput"];
                let mut structured = Vec::new();
                capture(raw, &mut structured);
                capture(&raw["details"], &mut structured);
                if let Some(commands) = raw["details"]["toolCommands"].as_array() {
                    for command in commands {
                        capture(command, &mut structured);
                        capture(&command["inner"], &mut structured);
                    }
                }
                Update::Tool {
                    item,
                    tool: ToolFields {
                        kind: string(&update["kind"]),
                        title: string(&update["title"]),
                        status: string(&update["status"]),
                        structured,
                        content: tool_content(&update["content"]),
                    },
                }
            })
            .into_iter()
            .collect(),
        Some("usage_update") => {
            let scope = usage_scope(&update["scope"], UsageScope::Unspecified);
            usage(update, scope)
                .map(Update::Usage)
                .into_iter()
                .collect()
        }
        _ => vec![],
    }
}

pub(crate) fn tool_content(content: &Value) -> Vec<String> {
    const MAX_BLOCKS: usize = 256;
    const MAX_BYTES: usize = 1024 * 1024;
    const DIFF_FIELD_BYTES: usize = 16 * 1024;
    let mut bytes_left = MAX_BYTES;
    let mut output = Vec::new();
    for block in blocks(content) {
        let mut diff = String::new();
        let text = match block["type"].as_str() {
            Some("diff") => {
                for (prefix, key) in [("", "path"), ("\n- ", "oldText"), ("\n+ ", "newText")] {
                    if let Some(text) = block[key].as_str() {
                        diff.push_str(prefix);
                        diff.push_str(
                            &text[..text.floor_char_boundary(text.len().min(DIFF_FIELD_BYTES))],
                        );
                    }
                }
                Some(diff.as_str())
            }
            _ => {
                let nested = &block["content"];
                match block["type"].as_str() {
                    Some("terminal") => block["text"].as_str().or_else(|| nested["text"].as_str()),
                    Some("content") | None => text_block(nested),
                    _ => text_block(block),
                }
            }
        };
        let Some(text) = text.filter(|text| !text.is_empty()) else {
            continue;
        };
        let end = text.floor_char_boundary(text.len().min(bytes_left));
        if end == 0 {
            break;
        }
        bytes_left -= end;
        output.push(text[..end].to_owned());
        if bytes_left == 0 || output.len() == MAX_BLOCKS {
            break;
        }
    }
    output
}

pub(crate) fn text_chunks(value: &Value) -> impl Iterator<Item = &str> {
    blocks(value).iter().filter_map(text_block)
}

fn blocks(value: &Value) -> &[Value] {
    value
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_else(|| std::slice::from_ref(value))
}

fn text_block(value: &Value) -> Option<&str> {
    if value.get("type").is_none() || value["type"] == "text" {
        value["text"].as_str()
    } else {
        None
    }
}

fn capture(value: &Value, out: &mut Vec<StructuredContent>) {
    if let Some(content) = value
        .get("structuredContent")
        .filter(|content| !content.is_null())
    {
        out.push(StructuredContent(content.to_string()));
    }
}

fn usage(value: &Value, scope: UsageScope) -> Option<TurnUsage> {
    let fields = value.get("usage").unwrap_or(value);
    let reported_cost = cost(value.get("cost").unwrap_or(&fields["cost"]), scope);
    let usage = TurnUsage {
        input: fields["inputTokens"].as_u64(),
        output: fields["outputTokens"].as_u64(),
        cache_read: fields["cachedReadTokens"].as_u64(),
        cache_write: fields["cachedWriteTokens"].as_u64(),
        reasoning: fields["thoughtTokens"].as_u64(),
        total: fields["totalTokens"].as_u64(),
        cost: reported_cost,
        scope,
    };
    (!usage.is_empty()).then_some(usage)
}

pub(super) fn finished(result: &Value) -> RuntimeResult<Finish> {
    let status = match result["stopReason"].as_str() {
        Some("end_turn" | "max_tokens" | "max_turn_requests" | "refusal") => TurnStatus::Completed,
        Some("cancelled") => TurnStatus::Cancelled,
        _ => return Err(error("acp_stop_reason")),
    };
    Ok(Finish {
        status,
        usage: usage(
            &result["usage"],
            usage_scope(&result["usage"]["scope"], UsageScope::Turn),
        ),
        model: model_id(&result["modelId"]).or_else(|| model_id(&result["model"])),
    })
}

fn is_permission_choice(params: &Value) -> bool {
    let has_questions = params["toolCall"]["rawInput"]["questions"]
        .as_array()
        .is_some_and(|questions| !questions.is_empty());
    if has_questions {
        return true;
    }
    let allow_once_count = params["options"]
        .as_array()
        .map(|options| {
            options
                .iter()
                .filter(|option| option["kind"].as_str() == Some("allow_once"))
                .count()
        })
        .unwrap_or(0);
    allow_once_count >= 2
}

pub(super) fn approval(method: &str, params: &Value) -> Option<Approval> {
    if method != "session/request_permission" || is_permission_choice(params) {
        return None;
    }
    let tool = &params["toolCall"];
    let choices = params["options"]
        .as_array()?
        .iter()
        .filter_map(|option| {
            let id = option["optionId"].as_str()?;
            let kind = match option["kind"].as_str()? {
                "allow_once" => ApprovalOptionKind::AllowOnce,
                "allow_always" => ApprovalOptionKind::AllowAlways,
                "reject_once" => ApprovalOptionKind::RejectOnce,
                "reject_always" => ApprovalOptionKind::RejectAlways,
                _ => return None,
            };
            Some(Choice::new(id, option["name"].as_str().unwrap_or(id), kind))
        })
        .collect();
    Some(Approval {
        route: ApprovalRoute::AcpPermission,
        title: string(&tool["title"]),
        item: string(&tool["toolCallId"]),
        choices,
    })
}

pub(super) fn user_input(
    method: &str,
    params: &Value,
) -> Option<(UserInputRoute, user_input::InputForm)> {
    match method {
        "elicitation/create" => {
            if params
                .get("mode")
                .is_some_and(|mode| !mode.is_null() && mode != "form")
            {
                return None;
            }
            user_input::form(params).map(|form| (UserInputRoute::Form, form))
        }
        "session/request_permission" if is_permission_choice(params) => permission_choice(params),
        _ => None,
    }
}

fn permission_choice(params: &Value) -> Option<(UserInputRoute, user_input::InputForm)> {
    use std::collections::BTreeSet;
    use user_input::{text, InputForm, MAX_OPTIONS};

    let options_arr = params["options"].as_array()?;
    let mut reject_once_id: Option<String> = None;
    let mut reject_always_id: Option<String> = None;
    let mut choices = Vec::new();
    let mut seen_ids = BTreeSet::new();

    for option in options_arr {
        let Some(id) = text(&option["optionId"]).filter(|id| !id.is_empty()) else {
            continue;
        };
        match option["kind"].as_str() {
            Some("reject_once") => {
                if reject_once_id.is_none() {
                    reject_once_id = Some(id);
                }
            }
            Some("reject_always") => {
                if reject_always_id.is_none() {
                    reject_always_id = Some(id);
                }
            }
            _ => {
                if choices.len() >= MAX_OPTIONS || !seen_ids.insert(id.clone()) {
                    continue;
                }
                let label = text(&option["name"])
                    .filter(|name| !name.is_empty())
                    .unwrap_or_else(|| id.clone());
                choices.push(UserInputOption {
                    value: id,
                    label,
                    description: text(&option["description"]),
                });
            }
        }
    }

    if choices.is_empty() {
        return None;
    }

    let tool = &params["toolCall"];
    let first_question = tool["rawInput"]["questions"]
        .as_array()
        .and_then(|arr| arr.first());
    let title = text(&tool["title"]).filter(|t| !t.trim().is_empty());
    let field_header = first_question
        .and_then(|q| text(&q["header"]))
        .filter(|h| !h.trim().is_empty());
    let field_label = first_question
        .and_then(|q| text(&q["question"]))
        .filter(|l| !l.trim().is_empty())
        .or_else(|| title.clone())
        .unwrap_or_default();
    let field_id = first_question
        .and_then(|q| text(&q["id"]))
        .filter(|id| !id.trim().is_empty())
        .unwrap_or_else(|| "choice".into());

    let field = UserInputField {
        id: field_id,
        header: field_header,
        label: field_label,
        description: None,
        kind: UserInputFieldKind::SingleSelect,
        required: true,
        allow_other: false,
        is_secret: false,
        options: choices,
        default_values: Vec::new(),
        default_bool: None,
        min_items: None,
        max_items: None,
    };

    Some((
        UserInputRoute::AcpPermissionChoice {
            reject_option_id: reject_once_id.or(reject_always_id),
        },
        InputForm {
            title,
            item: string(&tool["toolCallId"]),
            fields: vec![field],
        },
    ))
}
