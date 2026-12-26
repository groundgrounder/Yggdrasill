use super::*;

pub(super) fn open(protocol: &Protocol, resume: Option<&EngineSessionId>) -> (&'static str, Value) {
    let mcp: Map<_, _> = protocol
        .mcp
        .iter()
        .map(|server| {
            (
                server.name.clone(),
                json!({
                    "command":server.command,"args":server.args,"env":server.env,
                }),
            )
        })
        .collect();
    let (sandbox, approval) = match protocol.mode {
        PermissionMode::ReadOnly => ("read-only", "never"),
        PermissionMode::Interactive | PermissionMode::AutoApprove => {
            ("workspace-write", "on-request")
        }
    };
    let mut params = json!({
        "cwd":protocol.cwd,"sandbox":sandbox,"approvalPolicy":approval,
        "config":{"mcp_servers":mcp},
    });
    match resume {
        Some(id) => {
            params["threadId"] = json!(id.0);
            ("thread/resume", params)
        }
        None => ("thread/start", params),
    }
}

pub(super) fn updates(method: &str, params: &Value) -> RuntimeResult<Vec<Update>> {
    let updates = match method {
        "item/agentMessage/delta"
        | "item/reasoning/textDelta"
        | "item/reasoning/summaryTextDelta" => {
            let thought = method != "item/agentMessage/delta";
            let (Some(item), Some(text)) = (string(&params["itemId"]), params["delta"].as_str())
            else {
                return Err(error("codex_delta"));
            };
            vec![Update::Text {
                item,
                text: text.into(),
                thought,
            }]
        }
        "item/started" | "item/completed" => tool(&params["item"]).into_iter().collect(),
        "thread/tokenUsage/updated" => {
            let usage_update = &params["tokenUsage"];
            [("last", UsageScope::Turn), ("total", UsageScope::Session)]
                .into_iter()
                .filter_map(|(key, scope)| usage(&usage_update[key], scope).map(Update::Usage))
                .collect()
        }
        "turn/completed" => {
            let turn = &params["turn"];
            let status = match turn["status"].as_str() {
                Some("completed") => TurnStatus::Completed,
                Some("interrupted") => TurnStatus::Cancelled,
                Some("failed") => TurnStatus::Failed,
                _ => return Err(error("codex_turn_status")),
            };
            vec![Update::Finished(Finish {
                status,
                usage: None,
                model: model_id(&turn["model"]),
            })]
        }
        _ => vec![],
    };
    Ok(updates)
}

fn usage(value: &Value, scope: UsageScope) -> Option<TurnUsage> {
    let usage = TurnUsage {
        input: value["inputTokens"].as_u64(),
        output: value["outputTokens"].as_u64(),
        cache_read: value["cachedInputTokens"].as_u64(),
        cache_write: value["cacheWriteInputTokens"].as_u64(),
        reasoning: value["reasoningOutputTokens"].as_u64(),
        total: value["totalTokens"].as_u64(),
        cost: cost(&value["cost"], scope),
        scope,
    };
    (!usage.is_empty()).then_some(usage)
}

fn tool(value: &Value) -> Option<Update> {
    let kind = value["type"].as_str()?;
    let title = match kind {
        "commandExecution" => string(&value["command"]),
        "fileChange" => None,
        "mcpToolCall" => string(&value["tool"]),
        _ => return None,
    };
    Some(Update::Tool {
        item: string(&value["id"])?,
        tool: ToolFields {
            kind: Some(kind.into()),
            title,
            status: string(&value["status"]),
            content: vec![],
            structured: value["result"]
                .get("structuredContent")
                .filter(|value| !value.is_null())
                .map(|value| StructuredContent(value.to_string()))
                .into_iter()
                .collect(),
        },
    })
}

pub(super) fn user_input(
    method: &str,
    params: &Value,
) -> Option<(UserInputRoute, user_input::InputForm)> {
    use user_input::{text, InputForm, MAX_FIELDS, MAX_OPTIONS};

    match method {
        "mcpServer/elicitation/request" => {
            if params
                .get("mode")
                .is_some_and(|mode| !mode.is_null() && mode != "form")
            {
                return None;
            }
            user_input::form(params).map(|form| (UserInputRoute::Form, form))
        }
        "item/tool/requestUserInput" => {
            let questions = params["questions"].as_array()?;
            if questions.is_empty() || questions.len() > MAX_FIELDS {
                return None;
            }
            let mut ids = std::collections::BTreeSet::new();
            let fields = questions
                .iter()
                .map(|question| {
                    let id = text(&question["id"]).filter(|id| !id.is_empty())?;
                    if !ids.insert(id.clone()) {
                        return None;
                    }
                    let options = match question.get("options") {
                        None | Some(Value::Null) => Vec::new(),
                        Some(options) => {
                            let options = options.as_array()?;
                            if options.len() > MAX_OPTIONS {
                                return None;
                            }
                            options
                                .iter()
                                .map(|option| {
                                    let label = text(&option["label"])?;
                                    Some(UserInputOption {
                                        value: label.clone(),
                                        label,
                                        description: text(&option["description"]),
                                    })
                                })
                                .collect::<Option<_>>()?
                        }
                    };
                    Some(UserInputField {
                        id,
                        header: text(&question["header"]),
                        label: text(&question["question"])?,
                        description: None,
                        kind: if options.is_empty() {
                            UserInputFieldKind::Text
                        } else {
                            UserInputFieldKind::SingleSelect
                        },
                        required: true,
                        allow_other: question["isOther"] == true,
                        is_secret: question["isSecret"] == true,
                        options,
                        default_values: Vec::new(),
                        default_bool: None,
                        min_items: None,
                        max_items: None,
                    })
                })
                .collect::<Option<_>>()?;
            Some((
                UserInputRoute::CodexTool,
                InputForm {
                    title: None,
                    item: Some(text(&params["itemId"]).filter(|id| !id.is_empty())?),
                    fields,
                },
            ))
        }
        _ => None,
    }
}

pub(super) fn approval(method: &str, params: &Value) -> Option<Approval> {
    if !matches!(
        method,
        "item/commandExecution/requestApproval" | "item/fileChange/requestApproval"
    ) {
        return None;
    }
    let mut choices = Vec::new();
    for (id, label, kind) in [
        ("accept", "Allow once", ApprovalOptionKind::AllowOnce),
        (
            "acceptForSession",
            "Allow for this session",
            ApprovalOptionKind::AllowAlways,
        ),
        ("decline", "Deny", ApprovalOptionKind::RejectOnce),
        ("cancel", "Cancel", ApprovalOptionKind::RejectOnce),
    ] {
        if params["availableDecisions"]
            .as_array()
            .is_none_or(|values| values.iter().any(|value| value == id))
        {
            choices.push(Choice::new(id, label, kind));
        }
    }
    Some(Approval {
        route: ApprovalRoute::Codex,
        title: string(&params["reason"]).or_else(|| string(&params["command"])),
        item: string(&params["itemId"]),
        choices,
    })
}
