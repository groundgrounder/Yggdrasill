use crate::error::AppError;
use crate::workspace::{
    atomic_write_bytes, display_clean_path, is_inside_path, is_link, is_portable_path_component,
    optional_metadata, retry_windows_sharing,
};
use chrono::Utc;
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tar::Archive;
use uuid::Uuid;

/// 官方只读归档地址（仅在用户显式点击同步时发起单次 HTTPS GET，零静默后台联网）。
pub const OFFICIAL_KIT_TARBALL_URL: &str =
    "https://codeload.github.com/groundgrounder/Yggdrasill/tar.gz/refs/heads/main";

const BUNDLED_KIT_TAR_GZ: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/bundled-author-kit.tar.gz"));
const BUNDLED_KIT_META_JSON: &str =
    include_str!(concat!(env!("OUT_DIR"), "/bundled-author-kit-meta.json"));

const MAX_DOWNLOAD_BYTES: u64 = 32 * 1024 * 1024;
const MAX_SINGLE_FILE_BYTES: u64 = 10 * 1024 * 1024;
const MAX_TOTAL_EXTRACTED_BYTES: u64 = 64 * 1024 * 1024;
const MAX_DECOMPRESSED_ARCHIVE_BYTES: u64 = 96 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_SECS: u64 = 25;
const MANIFEST_REL_PATH: &str = ".agents/.yggdrasill-kit-manifest.json";
const DANGEROUS_SEGMENTS: [&str; 3] = ["__proto__", "constructor", "prototype"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BundledKitMeta {
    pub version: String,
    pub built_date: String,
    pub skill_count: usize,
    pub skill_file_count: usize,
    pub doc_count: usize,
    pub managed_skill_entries: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AuthorKitManifest {
    pub source: String,
    pub version: String,
    pub synced_at: String,
    pub skill_count: usize,
    pub skill_file_count: usize,
    pub doc_count: usize,
    pub sync_claude_skills: bool,
    pub managed_skill_entries: Vec<String>,
    pub managed_doc_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AuthorKitStatus {
    pub has_workspace: bool,
    pub project_root: Option<String>,
    pub bundled_version: String,
    pub bundled_built_date: String,
    pub bundled_skill_count: usize,
    pub bundled_skill_file_count: usize,
    pub bundled_doc_count: usize,
    pub installed: Option<AuthorKitManifest>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncAuthorKitRequest {
    pub mode: String,
    #[serde(default)]
    pub sync_claude_skills: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncAuthorKitResult {
    pub ok: bool,
    pub source: String,
    pub version: String,
    pub synced_at: String,
    pub skill_count: usize,
    pub skill_file_count: usize,
    pub doc_count: usize,
    pub sync_claude_skills: bool,
    pub target_paths: Vec<String>,
    pub fallback_used: bool,
    pub online_error: Option<String>,
    pub manifest: AuthorKitManifest,
}

#[derive(Debug, Clone)]
pub struct ExtractedAuthorKit {
    pub skills_files: BTreeMap<String, Vec<u8>>,
    pub docs_files: BTreeMap<String, Vec<u8>>,
    pub managed_skill_entries: Vec<String>,
    pub skill_count: usize,
}

pub fn bundled_kit_meta() -> BundledKitMeta {
    serde_json::from_str(BUNDLED_KIT_META_JSON).unwrap_or_else(|_| BundledKitMeta {
        version: "0.0.0".to_string(),
        built_date: "unknown".to_string(),
        skill_count: 0,
        skill_file_count: 0,
        doc_count: 0,
        managed_skill_entries: Vec::new(),
    })
}

pub fn bundled_kit_tar_gz_bytes() -> &'static [u8] {
    BUNDLED_KIT_TAR_GZ
}

pub fn load_installed_manifest(project_root: &Path) -> Option<AuthorKitManifest> {
    let agents = optional_metadata(&project_root.join(".agents")).ok()??;
    if is_link(&agents) || !agents.is_dir() {
        return None;
    }
    let path = project_root.join(MANIFEST_REL_PATH);
    let meta = fs::symlink_metadata(&path).ok()?;
    if is_link(&meta) || !meta.is_file() {
        return None;
    }
    let raw = fs::read_to_string(&path).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn get_author_kit_status(project_root: Option<&Path>) -> AuthorKitStatus {
    let meta = bundled_kit_meta();
    let (has_workspace, root_str, installed) = match project_root {
        Some(root) => (
            true,
            Some(display_clean_path(root)),
            load_installed_manifest(root),
        ),
        None => (false, None, None),
    };
    AuthorKitStatus {
        has_workspace,
        project_root: root_str,
        bundled_version: meta.version,
        bundled_built_date: meta.built_date,
        bundled_skill_count: meta.skill_count,
        bundled_skill_file_count: meta.skill_file_count,
        bundled_doc_count: meta.doc_count,
        installed,
    }
}

fn is_safe_managed_skill_entry(name: &str) -> bool {
    if !is_portable_path_component(name)
        || name.starts_with('.')
        || DANGEROUS_SEGMENTS.contains(&name)
    {
        return false;
    }
    name == "README.md" || name == "shared" || name.starts_with("ygg-")
}

/// 严格校验 tar 条目路径（防 Tar Slip / Path Traversal / Windows 盘符 / 空字节），
/// 剥离顶层目录前缀后仅保留 `skills/**` 与 `docs/**` 普通文件相对路径。
fn validate_and_classify_tar_path(
    raw_path: &str,
) -> Result<Option<(&'static str, String)>, AppError> {
    if raw_path.is_empty() || raw_path.contains('\0') || raw_path.contains('\\') {
        return Err(AppError::bad_request(
            format!("归档包含非法路径：{raw_path}"),
            "author_kit.unsafe_path",
        ));
    }
    if raw_path.starts_with('/') {
        return Err(AppError::bad_request(
            format!("归档包含绝对路径，已拦截：{raw_path}"),
            "author_kit.unsafe_path",
        ));
    }
    let bytes = raw_path.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(AppError::bad_request(
            format!("归档包含驱动器前缀路径，已拦截：{raw_path}"),
            "author_kit.unsafe_path",
        ));
    }

    let trimmed = raw_path.trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(None);
    }

    let parts: Vec<&str> = trimmed.split('/').collect();
    for seg in &parts {
        if *seg == ".." {
            return Err(AppError::bad_request(
                format!("归档包含路径穿越段（..），已拦截：{raw_path}"),
                "author_kit.path_traversal",
            ));
        }
        if seg.is_empty() || *seg == "." {
            return Err(AppError::bad_request(
                format!("归档包含非法空/点路径段，已拦截：{raw_path}"),
                "author_kit.unsafe_path",
            ));
        }
    }

    // 剥离仓库顶层目录前缀（如 `Yggdrasill-main/` 或 `yggdrasill-bundled/`）
    if parts.len() < 3 {
        return Ok(None);
    }
    let bucket = match parts[1] {
        "skills" => "skills",
        "docs" => "docs",
        _ => return Ok(None),
    };

    let sub_parts = &parts[2..];
    for seg in sub_parts {
        if seg.starts_with('.') || DANGEROUS_SEGMENTS.contains(seg) {
            return Ok(None);
        }
        if !is_portable_path_component(seg) {
            return Err(AppError::bad_request(
                "归档包含非法目标文件名",
                "author_kit.unsafe_path",
            ));
        }
    }

    Ok(Some((bucket, sub_parts.join("/"))))
}

/// 统一安全解压与白名单提取器（在线 tarball 与构建期内置离线 tarball 共用）。
pub fn extract_author_kit_from_tar_gz(tar_gz_bytes: &[u8]) -> Result<ExtractedAuthorKit, AppError> {
    extract_with_archive_budget(tar_gz_bytes, MAX_DECOMPRESSED_ARCHIVE_BYTES)
}

fn extract_with_archive_budget(
    tar_gz_bytes: &[u8],
    limit: u64,
) -> Result<ExtractedAuthorKit, AppError> {
    let mut archive = Archive::new(GzDecoder::new(tar_gz_bytes).take(limit + 1));
    let extracted = extract_archive_entries(&mut archive);
    let mut bounded = archive.into_inner();
    // Count the end marker, padding, skipped members and any trailing decompressed bytes.
    let trailing = extracted
        .as_ref()
        .ok()
        .map(|_| io::copy(&mut bounded, &mut io::sink()));
    if bounded.limit() == 0 {
        return Err(AppError::bad_request(
            "归档解压流超过总预算",
            "author_kit.archive_too_large",
        ));
    }
    let kit = extracted?;
    trailing.transpose().map_err(|err| {
        AppError::bad_request(format!("归档解压失败：{err}"), "author_kit.invalid_archive")
    })?;
    Ok(kit)
}

fn extract_archive_entries(
    archive: &mut Archive<impl Read>,
) -> Result<ExtractedAuthorKit, AppError> {
    let entries = archive.entries().map_err(|e| {
        AppError::bad_request(
            format!("归档格式无效，无法解析 tar.gz：{e}"),
            "author_kit.invalid_archive",
        )
    })?;

    let mut skills_files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut docs_files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut total_bytes: u64 = 0;

    for entry_res in entries {
        let mut entry = entry_res.map_err(|e| {
            AppError::bad_request(
                format!("读取归档条目失败：{e}"),
                "author_kit.invalid_archive",
            )
        })?;

        let raw_bytes = entry.path_bytes();
        let raw_path = std::str::from_utf8(raw_bytes.as_ref()).map_err(|_| {
            AppError::bad_request("归档包含非 UTF-8 路径，已拦截", "author_kit.unsafe_path")
        })?;

        // 即使是非普通文件也先做路径穿越校验，确保恶意 tar 立即被拦截
        let classified = validate_and_classify_tar_path(raw_path)?;

        // 严格忽略非普通文件（目录、符号链接、硬链接、设备文件等），绝不落地符号链接
        if !entry.header().entry_type().is_file() {
            continue;
        }

        let Some((bucket, rel_path)) = classified else {
            continue;
        };

        let declared_size = entry.header().size().unwrap_or(0);
        if declared_size > MAX_SINGLE_FILE_BYTES {
            return Err(AppError::bad_request(
                format!("归档内单文件过大，已拒绝：{rel_path}"),
                "author_kit.file_too_large",
            ));
        }

        let mut content = Vec::with_capacity(declared_size.min(64 * 1024) as usize);
        entry
            .by_ref()
            .take(MAX_SINGLE_FILE_BYTES + 1)
            .read_to_end(&mut content)
            .map_err(|e| {
                AppError::bad_request(
                    format!("解压文件失败（{rel_path}）：{e}"),
                    "author_kit.extract_failed",
                )
            })?;
        if (content.len() as u64) > MAX_SINGLE_FILE_BYTES {
            return Err(AppError::bad_request(
                format!("归档内单文件解压超限，已拒绝：{rel_path}"),
                "author_kit.file_too_large",
            ));
        }

        total_bytes = total_bytes.saturating_add(content.len() as u64);
        if total_bytes > MAX_TOTAL_EXTRACTED_BYTES {
            return Err(AppError::bad_request(
                "归档总解压体积超过 64 MiB 安全上限",
                "author_kit.archive_too_large",
            ));
        }

        if bucket == "skills" {
            skills_files.insert(rel_path, content);
        } else {
            docs_files.insert(rel_path, content);
        }
    }

    if skills_files.is_empty() || docs_files.is_empty() {
        return Err(AppError::bad_request(
            "归档缺少有效的 skills/ 或 docs/ 内容",
            "author_kit.incomplete_archive",
        ));
    }

    let mut managed_entries = BTreeSet::new();
    let mut ygg_skill_dirs = BTreeSet::new();
    for rel in skills_files.keys() {
        if let Some(top) = rel.split('/').next() {
            if is_safe_managed_skill_entry(top) {
                managed_entries.insert(top.to_string());
                if top.starts_with("ygg-") && rel.contains('/') {
                    ygg_skill_dirs.insert(top.to_string());
                }
            }
        }
    }

    Ok(ExtractedAuthorKit {
        skills_files,
        docs_files,
        managed_skill_entries: managed_entries.into_iter().collect(),
        skill_count: ygg_skill_dirs.len(),
    })
}

/// 使用纯 Rust TLS（`ureq` + `rustls` + `webpki-roots`，零 OpenSSL / 零 native-tls）单次拉取官方主干 tarball。
pub fn fetch_online_tarball(url: &str) -> Result<Vec<u8>, AppError> {
    let meta = bundled_kit_meta();
    let ua = format!("Yggdrasill-Studio/{}", meta.version);
    let config = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(DOWNLOAD_TIMEOUT_SECS)))
        .build();
    let agent: ureq::Agent = config.into();

    let response = agent
        .get(url)
        .header("User-Agent", &ua)
        .call()
        .map_err(|e| {
            AppError::new(
                format!("无法从 GitHub 拉取最新版本（网络不可达、超时或被拦截）：{e}"),
                502,
                "author_kit.network_error",
            )
        })?;

    let mut bytes = Vec::new();
    response
        .into_body()
        .into_reader()
        .take(MAX_DOWNLOAD_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| {
            AppError::new(
                format!("读取 GitHub 归档响应流失败：{e}"),
                502,
                "author_kit.download_failed",
            )
        })?;

    if (bytes.len() as u64) > MAX_DOWNLOAD_BYTES {
        return Err(AppError::new(
            "远程归档体积超过 32 MiB 安全上限",
            502,
            "author_kit.download_too_large",
        ));
    }
    if bytes.is_empty() {
        return Err(AppError::new(
            "远程归档响应为空",
            502,
            "author_kit.empty_download",
        ));
    }
    Ok(bytes)
}

fn ensure_safe_subdir(root: &Path, rel: &str) -> Result<PathBuf, AppError> {
    let mut cursor = root.to_path_buf();
    for seg in rel.split('/') {
        cursor.push(seg);
        match fs::symlink_metadata(&cursor) {
            Ok(meta) => {
                if is_link(&meta) {
                    return Err(AppError::bad_request(
                        format!("目标目录包含符号链接，拒绝写入：{rel}"),
                        "path.symlink",
                    ));
                }
                if !meta.is_dir() {
                    return Err(AppError::bad_request(
                        format!("目标路径已存在且不是目录：{rel}"),
                        "author_kit.not_dir",
                    ));
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                fs::create_dir(&cursor).map_err(|err| {
                    AppError::internal(format!("创建目录失败（{rel}）：{err}"), "author_kit.mkdir")
                })?;
            }
            Err(e) => {
                return Err(AppError::internal(
                    format!("检查目录失败（{rel}）：{e}"),
                    "author_kit.stat",
                ));
            }
        }
    }
    let real = fs::canonicalize(&cursor).map_err(|e| {
        AppError::internal(format!("解析目录失败（{rel}）：{e}"), "author_kit.stat")
    })?;
    if !is_inside_path(root, &real) {
        return Err(AppError::bad_request(
            format!("目录越界，拒绝写入：{rel}"),
            "path.escape",
        ));
    }
    Ok(real)
}

fn safe_remove_entry(parent_real: &Path, entry_name: &str) -> Result<(), AppError> {
    let target = parent_real.join(entry_name);
    let meta = match fs::symlink_metadata(&target) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => {
            return Err(AppError::internal(
                format!("检查旧托管条目失败（{entry_name}）：{e}"),
                "author_kit.clean_failed",
            ));
        }
    };
    if is_link(&meta) {
        return Err(AppError::bad_request(
            format!("托管目标为符号链接，拒绝删除：{entry_name}"),
            "path.symlink",
        ));
    }
    let real_target = fs::canonicalize(&target).map_err(|e| {
        AppError::internal(
            format!("解析旧托管条目失败（{entry_name}）：{e}"),
            "author_kit.clean_failed",
        )
    })?;
    if !is_inside_path(parent_real, &real_target) || real_target == parent_real {
        return Err(AppError::bad_request(
            format!("旧托管条目越界，拒绝删除：{entry_name}"),
            "path.escape",
        ));
    }
    if meta.is_dir() {
        fs::remove_dir_all(&real_target).map_err(|e| {
            AppError::internal(
                format!("清理旧托管目录失败（{entry_name}）：{e}"),
                "author_kit.clean_failed",
            )
        })?;
    } else {
        fs::remove_file(&real_target).map_err(|e| {
            AppError::internal(
                format!("清理旧托管文件失败（{entry_name}）：{e}"),
                "author_kit.clean_failed",
            )
        })?;
    }
    Ok(())
}

fn safe_write_rel_file(root_real: &Path, rel: &str, data: &[u8]) -> Result<(), AppError> {
    let mut cursor = root_real.to_path_buf();
    for seg in rel.split('/') {
        cursor.push(seg);
        if let Ok(meta) = fs::symlink_metadata(&cursor) {
            if is_link(&meta) {
                return Err(AppError::bad_request(
                    format!("目标路径含符号链接，拒绝写入：{rel}"),
                    "path.symlink",
                ));
            }
        }
    }
    if !is_inside_path(root_real, &cursor) || cursor == root_real {
        return Err(AppError::bad_request(
            format!("目标路径越界：{rel}"),
            "path.escape",
        ));
    }
    atomic_write_bytes(&cursor, data)
}

fn kit_path_error(err: io::Error) -> AppError {
    AppError::internal(
        format!("检查或备份套件路径失败：{err}"),
        "author_kit.backup_failed",
    )
}

fn kit_entry_metadata(path: &Path) -> Result<Option<fs::Metadata>, AppError> {
    let meta = optional_metadata(path).map_err(kit_path_error)?;
    if meta.as_ref().is_some_and(is_link) {
        return Err(AppError::bad_request("套件目标含符号链接", "path.symlink"));
    }
    Ok(meta)
}

fn backup_unmanaged_entry(
    project_root: &Path,
    backup_dir: &str,
    rel_dir: &str,
    rel: &str,
    target: &Path,
) -> Result<(), AppError> {
    let dest_rel = format!("{backup_dir}/{rel_dir}/{rel}");
    let (parent, name) = dest_rel.rsplit_once('/').expect("backup parent");
    let dest = ensure_safe_subdir(project_root, parent)?.join(name);
    retry_windows_sharing(|| fs::rename(target, &dest)).map_err(kit_path_error)
}

fn sync_managed_skills_dir(
    project_root_real: &Path,
    rel_dir: &str,
    kit: &ExtractedAuthorKit,
    previous_managed: &[String],
    backup_dir: &str,
) -> Result<(), AppError> {
    let skills_root_real = ensure_safe_subdir(project_root_real, rel_dir)?;

    for entry in previous_managed
        .iter()
        .filter(|name| is_safe_managed_skill_entry(name))
    {
        safe_remove_entry(&skills_root_real, entry)?;
    }
    for entry in kit
        .managed_skill_entries
        .iter()
        .filter(|name| is_safe_managed_skill_entry(name))
    {
        let target = skills_root_real.join(entry);
        if kit_entry_metadata(&target)?.is_some() {
            backup_unmanaged_entry(project_root_real, backup_dir, rel_dir, entry, &target)?;
        }
    }

    for (rel, content) in &kit.skills_files {
        let Some(top) = rel.split('/').next() else {
            continue;
        };
        if !is_safe_managed_skill_entry(top) {
            continue;
        }
        safe_write_rel_file(&skills_root_real, rel, content)?;
    }

    Ok(())
}

fn mirror_docs_dir(
    project_root_real: &Path,
    kit: &ExtractedAuthorKit,
    previous_managed: &[String],
    backup_dir: &str,
) -> Result<(), AppError> {
    let docs_root = ensure_safe_subdir(project_root_real, "世界树文档")?;
    for rel in previous_managed {
        let classified = validate_and_classify_tar_path(&format!("kit/docs/{rel}"));
        if !matches!(classified, Ok(Some((_, ref path))) if path == rel)
            || kit.docs_files.contains_key(rel)
        {
            continue;
        }
        let mut cursor = docs_root.clone();
        let mut parts = rel.split('/').peekable();
        while let Some(part) = parts.next() {
            cursor.push(part);
            let Some(meta) = kit_entry_metadata(&cursor)? else {
                break;
            };
            if parts.peek().is_none() {
                if meta.is_file() {
                    retry_windows_sharing(|| fs::remove_file(&cursor)).map_err(kit_path_error)?;
                }
            } else if !meta.is_dir() {
                break;
            }
        }
    }
    for (rel, content) in &kit.docs_files {
        let target = if let Some((parent, name)) = rel.rsplit_once('/') {
            ensure_safe_subdir(&docs_root, parent)?.join(name)
        } else {
            docs_root.join(rel)
        };
        if let Some(meta) = kit_entry_metadata(&target)? {
            if !meta.is_file() || !previous_managed.contains(rel) {
                backup_unmanaged_entry(project_root_real, backup_dir, "世界树文档", rel, &target)?;
            }
        }
        safe_write_rel_file(&docs_root, rel, content)?;
    }
    Ok(())
}

/// 将已提取的官方 Skill 与文档安全写入指定项目目录，严格保护非托管用户文件与世界书目录。
pub fn apply_author_kit_to_project(
    project_root: &Path,
    kit: &ExtractedAuthorKit,
    source: &str,
    version: &str,
    sync_claude_skills: bool,
    fallback_used: bool,
    online_error: Option<String>,
) -> Result<SyncAuthorKitResult, AppError> {
    let real_project = fs::canonicalize(project_root)
        .map_err(|e| AppError::bad_request(format!("无效项目目录：{e}"), "workspace.invalid"))?;
    if !real_project.is_dir() {
        return Err(AppError::bad_request(
            "项目路径不是目录",
            "workspace.not_dir",
        ));
    }

    let previous = load_installed_manifest(&real_project);
    let prev_managed = previous
        .as_ref()
        .map(|m| m.managed_skill_entries.as_slice())
        .unwrap_or(&[]);

    let backup_dir = format!(
        ".agents/.ygg-backup-{}-{}",
        Utc::now().format("%Y%m%dT%H%M%SZ"),
        Uuid::new_v4().simple()
    );
    sync_managed_skills_dir(
        &real_project,
        ".agents/skills",
        kit,
        prev_managed,
        &backup_dir,
    )?;

    let mut target_paths = vec![".agents/skills/".to_string(), "世界树文档/".to_string()];
    if sync_claude_skills {
        let prev_claude = previous
            .as_ref()
            .filter(|m| m.sync_claude_skills)
            .map_or(&[][..], |m| m.managed_skill_entries.as_slice());
        sync_managed_skills_dir(
            &real_project,
            ".claude/skills",
            kit,
            prev_claude,
            &backup_dir,
        )?;
        target_paths.insert(1, ".claude/skills/".to_string());
    }

    let previous_docs = previous
        .as_ref()
        .map_or(&[][..], |m| m.managed_doc_files.as_slice());
    mirror_docs_dir(&real_project, kit, previous_docs, &backup_dir)?;

    let synced_at = Utc::now().to_rfc3339();
    let manifest = AuthorKitManifest {
        source: source.to_string(),
        version: version.to_string(),
        synced_at: synced_at.clone(),
        skill_count: kit.skill_count,
        skill_file_count: kit.skills_files.len(),
        doc_count: kit.docs_files.len(),
        sync_claude_skills,
        managed_skill_entries: kit.managed_skill_entries.clone(),
        managed_doc_files: kit.docs_files.keys().cloned().collect(),
    };

    let manifest_bytes = serde_json::to_string_pretty(&manifest).map_err(|e| {
        AppError::internal(format!("序列化托管清单失败：{e}"), "author_kit.manifest")
    })?;
    let agents_real = ensure_safe_subdir(&real_project, ".agents")?;
    safe_write_rel_file(
        &agents_real,
        ".yggdrasill-kit-manifest.json",
        format!("{manifest_bytes}\n").as_bytes(),
    )?;

    Ok(SyncAuthorKitResult {
        ok: true,
        source: source.to_string(),
        version: version.to_string(),
        synced_at,
        skill_count: kit.skill_count,
        skill_file_count: kit.skills_files.len(),
        doc_count: kit.docs_files.len(),
        sync_claude_skills,
        target_paths,
        fallback_used,
        online_error,
        manifest,
    })
}

/// 顶层同步入口：支持 `online`、`bundled` 与 `online_with_fallback` 三种模式。
pub fn sync_author_kit(
    project_root: &Path,
    req: &SyncAuthorKitRequest,
) -> Result<SyncAuthorKitResult, AppError> {
    let sync_claude = req.sync_claude_skills.unwrap_or(false);
    let meta = bundled_kit_meta();

    match req.mode.as_str() {
        "bundled" => {
            let kit = extract_author_kit_from_tar_gz(bundled_kit_tar_gz_bytes())?;
            apply_author_kit_to_project(
                project_root,
                &kit,
                "bundled",
                &meta.version,
                sync_claude,
                false,
                None,
            )
        }
        "online" => {
            let bytes = fetch_online_tarball(OFFICIAL_KIT_TARBALL_URL)?;
            let kit = extract_author_kit_from_tar_gz(&bytes)?;
            apply_author_kit_to_project(
                project_root,
                &kit,
                "online",
                "main",
                sync_claude,
                false,
                None,
            )
        }
        "online_with_fallback" => match fetch_online_tarball(OFFICIAL_KIT_TARBALL_URL)
            .and_then(|bytes| extract_author_kit_from_tar_gz(&bytes))
        {
            Ok(kit) => apply_author_kit_to_project(
                project_root,
                &kit,
                "online",
                "main",
                sync_claude,
                false,
                None,
            ),
            Err(online_err) => {
                let kit = extract_author_kit_from_tar_gz(bundled_kit_tar_gz_bytes())?;
                apply_author_kit_to_project(
                    project_root,
                    &kit,
                    "bundled",
                    &meta.version,
                    sync_claude,
                    true,
                    Some(online_err.message),
                )
            }
        },
        other => Err(AppError::bad_request(
            format!("未知的同步模式：{other}"),
            "author_kit.invalid_mode",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::{collect_project_user_files, read_workspace_bundle};
    use flate2::{write::GzEncoder, Compression};
    use tar::{Builder, EntryType, Header};
    use tempfile::TempDir;

    fn build_test_tar_gz(entries: &[(&str, EntryType, &[u8], Option<&str>)]) -> Vec<u8> {
        let mut gz = GzEncoder::new(Vec::new(), Compression::default());
        {
            let mut tar = Builder::new(&mut gz);
            for (path, etype, data, link_target) in entries {
                let mut header = Header::new_gnu();
                header.set_entry_type(*etype);
                header.set_mode(0o644);
                header.set_mtime(0);
                if let Some(target) = link_target {
                    header.set_size(0);
                    tar.append_link(&mut header, *path, *target)
                        .expect("append link");
                } else {
                    header.set_size(data.len() as u64);
                    // 直接写入原始路径字节（测试恶意 `..` 与绝对路径拦截）
                    let raw = path.as_bytes();
                    let name_slot = &mut header.as_gnu_mut().unwrap().name;
                    let copy_len = raw.len().min(name_slot.len());
                    name_slot[..copy_len].copy_from_slice(&raw[..copy_len]);
                    header.set_cksum();
                    tar.append(&header, *data).expect("append raw");
                }
            }
            tar.finish().expect("finish tar");
        }
        gz.finish().expect("finish gz")
    }

    #[test]
    fn first_sync_backs_up_skill_collisions_and_repeated_sync_keeps_user_notes() {
        let tmp = TempDir::new().unwrap();
        let project = tmp.path();
        fs::create_dir_all(project.join(".agents/skills/shared")).unwrap();
        fs::create_dir_all(project.join(".claude/skills")).unwrap();
        fs::create_dir_all(project.join("世界树文档/参考")).unwrap();
        fs::write(project.join(".agents/skills/README.md"), "user readme").unwrap();
        fs::write(
            project.join(".agents/skills/shared/notes.md"),
            "user shared",
        )
        .unwrap();
        fs::write(project.join(".claude/skills/README.md"), "claude readme").unwrap();
        fs::write(project.join("世界树文档/参考/私记.md"), "user doc").unwrap();
        fs::write(project.join("世界树文档/作者指南.md"), "user guide").unwrap();

        let mut kit = extract_author_kit_from_tar_gz(bundled_kit_tar_gz_bytes()).unwrap();
        kit.docs_files
            .insert("参考/即将下架.md".into(), b"obsolete".to_vec());
        apply_author_kit_to_project(project, &kit, "bundled", "1", true, false, None).unwrap();
        let backup = fs::read_dir(project.join(".agents"))
            .unwrap()
            .map(Result::unwrap)
            .find(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with(".ygg-backup-")
            })
            .unwrap()
            .path();
        for (path, expected) in [
            (".agents/skills/README.md", "user readme"),
            (".agents/skills/shared/notes.md", "user shared"),
            (".claude/skills/README.md", "claude readme"),
            ("世界树文档/作者指南.md", "user guide"),
        ] {
            assert_eq!(fs::read_to_string(backup.join(path)).unwrap(), expected);
        }

        kit.docs_files.remove("参考/即将下架.md");
        apply_author_kit_to_project(project, &kit, "bundled", "2", true, false, None).unwrap();
        assert_eq!(
            fs::read_to_string(project.join("世界树文档/参考/私记.md")).unwrap(),
            "user doc"
        );
        assert!(!project.join("世界树文档/参考/即将下架.md").exists());
        assert!(project.join("世界树文档/作者指南.md").is_file());
        assert_eq!(
            fs::read_to_string(backup.join(".agents/skills/README.md")).unwrap(),
            "user readme"
        );
    }

    #[test]
    fn decompression_budget_counts_skipped_tar_payload_and_trailing_bytes() {
        let bytes = vec![b'x'; 16 * 1024];
        let tar = build_test_tar_gz(&[
            (
                "repo/examples/synthetic.txt",
                tar::EntryType::Regular,
                &bytes,
                None,
            ),
            (
                "repo/skills/README.md",
                tar::EntryType::Regular,
                b"skill",
                None,
            ),
            (
                "repo/docs/guide.md",
                tar::EntryType::Regular,
                b"guide",
                None,
            ),
        ]);
        assert_eq!(
            extract_with_archive_budget(&tar, 8 * 1024)
                .unwrap_err()
                .code,
            "author_kit.archive_too_large"
        );
        assert!(extract_with_archive_budget(&tar, 32 * 1024).is_ok());

        let mut writer = GzEncoder::new(Vec::new(), Compression::default());
        io::copy(&mut GzDecoder::new(tar.as_slice()), &mut writer).unwrap();
        std::io::Write::write_all(&mut writer, &[0; 32 * 1024]).unwrap();
        let trailing = writer.finish().unwrap();
        assert_eq!(
            extract_with_archive_budget(&trailing, 32 * 1024)
                .unwrap_err()
                .code,
            "author_kit.archive_too_large"
        );
    }

    #[test]
    fn bundled_offline_snapshot_contains_all_14_skills_shared_readme_and_docs() {
        let meta = bundled_kit_meta();
        assert_eq!(meta.skill_count, 14, "内置快照应包含 14 个官方 ygg-* skill");
        assert!(meta.doc_count >= 12, "内置快照应包含整套 docs/");
        assert!(!meta.version.is_empty() && meta.version != "0.0.0");

        let kit = extract_author_kit_from_tar_gz(bundled_kit_tar_gz_bytes())
            .expect("extract bundled kit");
        assert_eq!(kit.skill_count, 14);
        assert!(kit.skills_files.contains_key("README.md"));
        assert!(
            kit.skills_files.keys().any(|k| k.starts_with("shared/")),
            "应包含 shared/"
        );

        let expected_skills = [
            "ygg-canonize",
            "ygg-edit",
            "ygg-entries",
            "ygg-foundation",
            "ygg-guide",
            "ygg-migrate",
            "ygg-pack",
            "ygg-play",
            "ygg-playtest",
            "ygg-profile",
            "ygg-read",
            "ygg-scenes",
            "ygg-skeleton",
            "ygg-theme",
        ];
        for skill in expected_skills {
            assert!(
                kit.skills_files.contains_key(&format!("{skill}/SKILL.md")),
                "内置快照缺少 {skill}/SKILL.md"
            );
        }

        assert!(kit.docs_files.contains_key("作者指南.md"));
        assert!(kit.docs_files.contains_key("写作规范.md"));
        assert!(kit.docs_files.contains_key("00-概述.md"));
        assert!(
            kit.docs_files.keys().any(|k| k.starts_with("参考/")),
            "内置快照应包含 docs/参考/"
        );
    }

    #[test]
    fn tar_extractor_blocks_traversal_absolute_drive_and_ignores_symlinks() {
        // 1. 拦截 `..` 路径穿越
        let traversal_tar = build_test_tar_gz(&[(
            "Yggdrasill-main/skills/../../evil.txt",
            EntryType::Regular,
            b"pwn",
            None,
        )]);
        let err = extract_author_kit_from_tar_gz(&traversal_tar).unwrap_err();
        assert_eq!(err.code, "author_kit.path_traversal");

        // 2. 拦截绝对路径
        let abs_tar = build_test_tar_gz(&[("/etc/passwd", EntryType::Regular, b"root", None)]);
        let abs_err = extract_author_kit_from_tar_gz(&abs_tar).unwrap_err();
        assert_eq!(abs_err.code, "author_kit.unsafe_path");

        // 3. 拦截 Windows 驱动器前缀
        let win_tar =
            build_test_tar_gz(&[("C:/Windows/win.ini", EntryType::Regular, b"bad", None)]);
        let win_err = extract_author_kit_from_tar_gz(&win_tar).unwrap_err();
        assert_eq!(win_err.code, "author_kit.unsafe_path");

        // 4. 忽略符号链接条目，绝不落地到目标目录
        let symlink_tar = build_test_tar_gz(&[
            (
                "Yggdrasill-main/skills/ygg-guide/SKILL.md",
                EntryType::Regular,
                b"# ok\n",
                None,
            ),
            (
                "Yggdrasill-main/skills/ygg-guide/evil-link",
                EntryType::Symlink,
                b"",
                Some("/etc/passwd"),
            ),
            (
                "Yggdrasill-main/docs/作者指南.md",
                EntryType::Regular,
                b"# guide\n",
                None,
            ),
            (
                "Yggdrasill-main/docs/link-escape.md",
                EntryType::Symlink,
                b"",
                Some("../../outside.txt"),
            ),
        ]);
        let kit = extract_author_kit_from_tar_gz(&symlink_tar).expect("extract ignoring symlinks");
        assert!(kit.skills_files.contains_key("ygg-guide/SKILL.md"));
        assert!(!kit.skills_files.contains_key("ygg-guide/evil-link"));
        assert!(kit.docs_files.contains_key("作者指南.md"));
        assert!(!kit.docs_files.contains_key("link-escape.md"));
    }

    #[test]
    fn sync_preserves_custom_skills_and_worldbook_files_with_zero_hash_pollution() {
        let tmp = TempDir::new().expect("temp dir");
        let project = tmp.path().join("demo");
        let wb = project.join("世界书");
        fs::create_dir_all(wb.join("设定")).expect("mkdir wb");
        fs::write(
            wb.join("设定/纪年.yaml"),
            "前缀: 纪元\n年位数: 4\n月数: 12\n每月天数: 30\n",
        )
        .expect("seed wb");
        fs::write(project.join("卡面.yaml"), "名称: 测试卡\n").expect("seed face");

        // 预置用户自定义 skill（位于 .agents/skills 与 .claude/skills）
        let custom_agent_skill = project.join(".agents/skills/my-custom-skill/SKILL.md");
        fs::create_dir_all(custom_agent_skill.parent().unwrap()).expect("mkdir custom agent");
        fs::write(&custom_agent_skill, "# 我的自定义 Agent Skill\n").expect("write custom agent");

        let custom_claude_skill = project.join(".claude/skills/my-claude-skill/SKILL.md");
        fs::create_dir_all(custom_claude_skill.parent().unwrap()).expect("mkdir custom claude");
        fs::write(&custom_claude_skill, "# 我的自定义 Claude Skill\n")
            .expect("write custom claude");

        // 预置旧版官方 skill 中的残留文件，验证更新会被干净替换
        let stale_official = project.join(".agents/skills/ygg-guide/stale.txt");
        fs::create_dir_all(stale_official.parent().unwrap()).expect("mkdir stale");
        fs::write(&stale_official, "old").expect("write stale");

        // 记录同步前世界书用户文件快照
        let before_user_files = collect_project_user_files(&project, &wb).expect("before files");

        let result = sync_author_kit(
            &project,
            &SyncAuthorKitRequest {
                mode: "bundled".to_string(),
                sync_claude_skills: Some(true),
            },
        )
        .expect("sync bundled");

        assert!(result.ok);
        assert_eq!(result.source, "bundled");
        assert_eq!(result.skill_count, 14);
        assert!(result.sync_claude_skills);
        assert!(project.join(".agents/skills/ygg-guide/SKILL.md").is_file());
        assert!(project.join(".agents/skills/shared").is_dir());
        assert!(project.join(".agents/skills/README.md").is_file());
        assert!(project.join(".claude/skills/ygg-guide/SKILL.md").is_file());
        assert!(project.join("世界树文档/作者指南.md").is_file());
        assert!(!stale_official.exists(), "旧官方 skill 残留文件应被清理");

        // 自定义 skill 与世界书文件必须毫发无损
        assert_eq!(
            fs::read_to_string(&custom_agent_skill).unwrap(),
            "# 我的自定义 Agent Skill\n"
        );
        assert_eq!(
            fs::read_to_string(&custom_claude_skill).unwrap(),
            "# 我的自定义 Claude Skill\n"
        );
        assert_eq!(
            fs::read_to_string(project.join("卡面.yaml")).unwrap(),
            "名称: 测试卡\n"
        );

        // 同步后 collect_project_user_files（世界书/外观/卡面）与同步前 100% 相同
        let after_user_files = collect_project_user_files(&project, &wb).expect("after files");
        assert_eq!(before_user_files, after_user_files);

        // 工作区 bundle 中可编辑 files 零污染，同时 reference_docs 列出只读 世界树文档/*.md
        let bundle =
            read_workspace_bundle(&project, &wb, "demo", false, None).expect("read bundle");
        assert!(
            bundle
                .files
                .iter()
                .all(|f| !f.path.starts_with("世界树文档/") && !f.path.starts_with('.')),
            "可编辑世界书文件列表严禁混入 世界树文档/ 或 .agents/"
        );
        assert!(
            bundle
                .reference_docs
                .iter()
                .any(|f| f.path == "世界树文档/作者指南.md"),
            "reference_docs 应列出只读 世界树文档/作者指南.md"
        );

        // 状态查询应返回已安装清单
        let status = get_author_kit_status(Some(&project));
        assert!(status.has_workspace);
        assert_eq!(status.installed.as_ref().unwrap().skill_count, 14);
    }
}
