pub mod framing;
pub mod server;
pub mod tools;

use std::path::{Path, PathBuf};

use serde_json::{json, Value};

pub const MCP_BINARY_NAME: &str = if cfg!(windows) {
    "yggdrasill-mcp.exe"
} else {
    "yggdrasill-mcp"
};

#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct McpServerOptions {
    pub project_dir: Option<PathBuf>,
    pub app_data_dir: Option<PathBuf>,
    pub read_only: bool,
    pub client_assistant: bool,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum CliAction {
    Run(McpServerOptions),
    Help,
    Version,
}

pub fn help_text() -> &'static str {
    "用法：yggdrasill-mcp [选项]\n\n\
     选项：\n\
       --project <目录>        默认绑定的作品根目录（省略时按工具参数或当前目录延迟绑定）\n\
       --app-data-dir <目录>   应用数据目录（用于读取全局创作指令、自定义技能与全局预设）\n\
       --read-only             只读模式（从 tools/list 隐藏并拒绝所有写入工具调用）\n\
       --client-assistant      客户端 AI 助手模式（隐藏并拦截 ygg-play 与扮演回合工具）\n\
       -h, --help              显示此帮助信息\n\
       -v, --version           显示版本号\n"
}

pub fn parse_cli_args(args: &[String]) -> Result<CliAction, String> {
    let mut opts = McpServerOptions::default();
    let mut iter = args.iter();
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "-h" | "--help" => return Ok(CliAction::Help),
            "-v" | "--version" => return Ok(CliAction::Version),
            "--read-only" => opts.read_only = true,
            "--client-assistant" => opts.client_assistant = true,
            "--project" => {
                let value = iter
                    .next()
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| "参数 --project 缺少目录值".to_string())?;
                opts.project_dir = Some(PathBuf::from(value));
            }
            "--app-data-dir" => {
                let value = iter
                    .next()
                    .filter(|s| !s.trim().is_empty())
                    .ok_or_else(|| "参数 --app-data-dir 缺少目录值".to_string())?;
                opts.app_data_dir = Some(PathBuf::from(value));
            }
            other if other.starts_with("--project=") => {
                let value = other.trim_start_matches("--project=").trim();
                if value.is_empty() {
                    return Err("参数 --project= 缺少目录值".into());
                }
                opts.project_dir = Some(PathBuf::from(value));
            }
            other if other.starts_with("--app-data-dir=") => {
                let value = other.trim_start_matches("--app-data-dir=").trim();
                if value.is_empty() {
                    return Err("参数 --app-data-dir= 缺少目录值".into());
                }
                opts.app_data_dir = Some(PathBuf::from(value));
            }
            other => {
                return Err(format!("未知参数：{other}（使用 --help 查看用法）"));
            }
        }
    }
    Ok(CliAction::Run(opts))
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub fn run_cli_from_env() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match parse_cli_args(&args)? {
        CliAction::Help => {
            print!("{}", help_text());
            Ok(())
        }
        CliAction::Version => {
            println!("yggdrasill-mcp {}", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        CliAction::Run(opts) => run_stdio_server(opts),
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
pub fn run_cli_from_env() -> Result<(), String> {
    Err("当前平台（移动端）不支持 stdio MCP 服务".into())
}

pub fn run_stdio_server(options: McpServerOptions) -> Result<(), String> {
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    let mut reader = std::io::BufReader::new(stdin.lock());
    let mut writer = std::io::BufWriter::new(stdout.lock());
    let mut state = server::McpServerState::new(options);
    state.serve(&mut reader, &mut writer)
}

/// 按环境变量 `YGG_MCP_BIN`、当前可执行文件同级目录、macOS `../Helpers/` 顺序解析随包 `yggdrasill-mcp` 路径。
pub fn resolve_bundled_mcp_binary() -> Option<PathBuf> {
    let override_bin = std::env::var_os("YGG_MCP_BIN")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from);
    let current_exe = std::env::current_exe().ok();
    resolve_bundled_mcp_binary_from(override_bin.as_deref(), current_exe.as_deref())
}

pub fn resolve_bundled_mcp_binary_from(
    env_override: Option<&Path>,
    current_exe: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(candidate) = env_override {
        if is_usable_binary(candidate) {
            return Some(candidate.to_path_buf());
        }
    }
    let exe_dir = current_exe.and_then(Path::parent)?;
    let sibling = exe_dir.join(MCP_BINARY_NAME);
    if is_usable_binary(&sibling) {
        return Some(sibling);
    }
    #[cfg(target_os = "macos")]
    {
        let helper = exe_dir.join("..").join("Helpers").join(MCP_BINARY_NAME);
        if is_usable_binary(&helper) {
            if let Ok(canonical) = std::fs::canonicalize(&helper) {
                return Some(canonical);
            }
            return Some(helper);
        }
    }
    None
}

fn is_usable_binary(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    #[cfg(unix)]
    {
        if !meta.is_file() {
            return false;
        }
        use std::ffi::CString;
        use std::os::unix::ffi::OsStrExt;
        let Ok(c_path) = CString::new(path.as_os_str().as_bytes()) else {
            return false;
        };
        // SAFETY: `c_path` 是以 NUL 结尾的有效路径指针。
        unsafe { libc::access(c_path.as_ptr(), libc::X_OK) == 0 }
    }
    #[cfg(not(unix))]
    {
        meta.is_file()
    }
}

/// 生成供外部 MCP 客户端直接粘贴使用的标准 `mcpServers` JSON 配置文本。
pub fn format_mcp_client_config_json(
    binary_path: &Path,
    project_dir: Option<&Path>,
    app_data_dir: Option<&Path>,
    read_only: bool,
) -> String {
    let mut args: Vec<String> = Vec::new();
    if let Some(project) = project_dir {
        args.push("--project".into());
        args.push(project.to_string_lossy().into_owned());
    }
    if let Some(app_data) = app_data_dir {
        args.push("--app-data-dir".into());
        args.push(app_data.to_string_lossy().into_owned());
    }
    if read_only {
        args.push("--read-only".into());
    }
    let payload: Value = json!({
        "mcpServers": {
            "yggdrasill": {
                "command": binary_path.to_string_lossy().into_owned(),
                "args": args,
            }
        }
    });
    serde_json::to_string_pretty(&payload).unwrap_or_else(|_| "{}".into())
}
