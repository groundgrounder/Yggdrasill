<p align="right"><sub><b>English</b> · <a href="README.zh-CN.md">简体中文</a></sub></p>

# Yggdrasill Optional SillyTavern Preset

[`yggdrasill.json`](yggdrasill.json) is an **optional Chat Completion preset** for SillyTavern. It is designed for players who want ready-to-import prose-only output and stability across long sessions. It bundles no regexes, contains no empty placeholder entries, writes no third-party extension fields, and does not replace card scripts or the Yggdrasill runtime protocol.

Players who already use a favorite SillyTavern preset can keep it and skip this file. The adapter performs read-only in-memory sanitization on prose by default for compatibility with community presets; see [SillyTavern Adapter: Optional Preset](../docs/en/06-sillytavern-adapter.md#optional-preset).

## Import Steps

1. Open SillyTavern's **Chat Completion preset** panel, click **Import**, and select [`yggdrasill.json`](yggdrasill.json) from this directory.
2. Keep the top `说明（保持关闭）` note entry and every `── … ──` separator disabled (disabled entries occupy zero context).
3. The default 7 core prompts are already enabled so you can start roleplaying right away; toggle optional modules from the quick-reference table below to adjust plot pacing, perspective, or prose style.
4. To add custom rules, create or edit entries directly inside SillyTavern's preset list; this preset includes no empty placeholders.

## Core Module Layout

The preset uses a two-stage layout: **cacheable static prefix → 8 standard markers → tail recency anchors**. All disabled items and visual group separators stay out of context at zero token cost. By default only **7 core prompts** are enabled (around 500 Chinese characters total), balancing KV cache hits with consistency over 30+ message turns.

For compatibility with Gemini, Claude, and strict OpenAI-compatible proxies, the preset clears the default English new-chat header (`new_chat_prompt: ""`), merges adjacent system messages (`squash_system_messages: true`), and sets the 5 tail recency content entries after `chatHistory` to the `user` role so the message queue never ends on a bare `system` message. Static prefix entries and separators before `chatHistory` remain `system`.

| Zone | Entry Name | Responsibility |
|---|---|---|
| Static prefix (before `worldInfoBefore`) | `主提示：叙述者` | Anchors the Simplified Chinese pure-prose boundary: output story content only, with no choices, headings, or extra notes |
| Static prefix (before `worldInfoBefore`) | `事实防剧透` | Treats `<世界状态>`, `<在场角色>`, and `<事件>` as authoritative scene facts and only confirmed experiences as established history, preventing spoilers and off-scene character intrusions |
| Static prefix (before `worldInfoBefore`) | `玩家主权` | Keeps intent, speech, inner thoughts, and decisions under player control; resolves action outcomes, reactions, and costs objectively via world and character logic, leaving space for the player's next move |
| Static prefix (before `worldInfoBefore`) | `角色自主` | Has characters act independently based on personality, stakes, situation, and knowledge scope, responding according to real relationships instead of unmotivated compliance |
| Static prefix (before `worldInfoBefore`) | `自然白描` | Conveys emotion through concrete action, expression, objects, and setting details, varying sentence length with restrained closure |
| Tail recency (after `chatHistory`) | `尾部稳态锚点` | Sits right below the latest player input to briefly re-anchor `<世界状态>`, present characters, and player sovereignty against mid-context drift |
| Tail recency (after `chatHistory`) | `字数：自适应` | Scales response length naturally with scene density, typically around 800–1500 Chinese characters |

## Optional Modules Quick Reference

All optional modules default to off. **Mutual exclusion**: disable `玩家主权` when enabling `顺接玩家动作` to avoid conflicting instructions. All **8 single-select groups** (plot guidance, pacing, dialogue, person/POV, prose style, content tone, language, and length) allow at most one active entry per group.

| Group | Mode | Optional Entries & Effects |
|---|---|---|
| **Plot Guidance** (default: balanced) | Single-select | `剧情导向：紧跟剧情` (weaves hooks and choices from `<事件>` candidates, active arcs, and open foreshadowing to advance the core plot without choosing branches for the player); `剧情导向：自由探索` (focuses on the player's current intent and daily interactions, treating `<事件>` cues as distant background rather than forcing plot beats) |
| **Interaction Tuning** | Multi-select | `顺接玩家动作` (replaces `玩家主权`), `免复述输入` (avoids echoing player input), `避开重复描写` (reduces repeated descriptions), `情感克制` (keeps emotional beats restrained), `多人场面调度` (maintains presence for non-focal characters in group scenes without mechanical roll calls) |
| **Anti-Cliché** | Multi-select | `去翻案句式` (reduces reversal phrasing), `去套路反应` (avoids stock physical reactions), `去修饰堆砌` (trims stacked modifiers), `去总结升华` (stops on concrete action, expression, scenery, or an open remark instead of moralizing endings) |
| **Pacing** | Single-select | `节奏：慢推细写` (slow, detailed beats), `节奏：快推事件` (brisk event progression) |
| **Dialogue** | Single-select | `对白：偏多` (dialogue-heavy), `对白：偏少` (dialogue-light) |
| **Perspective** | Single-select | `人称：第三人称`, `人称：第二人称`, `人称：第一人称` (all anchor to `玩家角色` in `<世界状态>` and `玩家扮演: true` in `<在场角色>`, with fallback to `角色组ID: 玩家` for legacy cards and to the user persona when no Yggdrasill tags are present, preventing confusion with the source-work protagonist) |
| **Prose Style** (default: card) | Single-select | `文风：写实` (realist), `文风：轻小说` (light novel), `文风：古风白话` (classical vernacular), `文风：电影镜头` (cinematic framing) |
| **Content Tone** | Single-select | `尺度：纯剧情` (story-only), `尺度：写实残酷` (gritty realism) |
| **Language** (default: Simplified Chinese) | Single-select | `语言：繁體中文` (Traditional Chinese) |
| **Length** (default: adaptive) | Single-select | `字数：自适应` (enabled by default), `字数：精短` (400–800 chars), `字数：详写` (1800–3000 chars) |
| **Extra** | On demand | `原生思考核对` (models with a native reasoning channel briefly verify time, location, cast, player sovereignty, knowledge limits, and scene landing in thinking while keeping visible output pure story) |

> The note entry `说明（保持关闭）` is solely for quick reference inside SillyTavern after importing; always keep it disabled.

## Proxy Compatibility & Troubleshooting

- **Proxy refusals or dropped instructions**: When using Gemini, Claude, or custom OpenAI-compatible proxies, set SillyTavern's **API Connections → Prompt Post-Processing** to **Semi-strict (no tools)** or **Merge consecutive roles** to reduce the risk of scattered `system` messages being dropped or reordered.
- **Seal before chatting**: In a new chat, click **Start Session** in the opening panel to seal the timeline before sending your first message. Yggdrasill intentionally pauses context injection until sealing completes; check **Current Turn Context** to inspect injected content.
- **Using a third-party community preset**: If refusals or ignored instructions persist, disable anti-filter, jailbreak obfuscation, or heavy request-rewriting modules in that preset so they do not conflict with Yggdrasill state tracking and pure-prose output.

## Recommended Combinations

Keeping the default 7 core prompts enabled, you can layer one of these 3 common combinations:

1. **Core Plot**: Enable `剧情导向：紧跟剧情` + `节奏：快推事件` + `免复述输入` + `去总结升华` (optionally add `原生思考核对` on reasoning models). Suited for first runs through multi-branch event trees.
2. **Free Sandbox**: Enable `剧情导向：自由探索` + `避开重复描写` + `情感克制` + any single perspective entry (such as `人称：第二人称`). Suited for daily interactions, custom sidelines, and open-ended divergence from the source work.
3. **Ensemble Detail**: Enable `多人场面调度` + `节奏：慢推细写` + `去翻案句式` + `去套路反应` + `去修饰堆砌` + `去总结升华` (optionally switch `字数：自适应` to `字数：详写`). Suited for multi-character scenes and detailed long-form prose.

## Pairing with Background State Updates

- This preset guides the Narrative Model to **output pure story prose only**, with no action choices, metadata, or state blocks—matching Yggdrasill's default **Background State Update** mode (`后台独立记账` in the SillyTavern adapter; see [SillyTavern Adapter: Background State Update Modes](../docs/en/06-sillytavern-adapter.md#background-state-update-modes)).
- The preset defines no background extraction prompt, touches no Worldbook files, and binds no local regexes. Players can toggle entries in SillyTavern at any time without affecting protocol validation, floor records, or save compatibility. For an overview of the repository, see the [project homepage](../README.md).
