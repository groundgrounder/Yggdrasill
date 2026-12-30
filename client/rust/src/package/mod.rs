use std::collections::BTreeMap;
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::Path;

use base64::engine::general_purpose::{STANDARD as B64_STD, URL_SAFE as B64_URL};
use base64::Engine;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::engine;
use crate::storage::{
    self, build_initial_save_from_files, engine_files_subset, now_iso_utc, read_save_data,
    read_world_files_dir, read_world_meta, sync_engine_files_to_disk, update_meta_from_save,
    validate_rel_path, world_dir, write_all_files_to_disk, write_save_data, write_world_meta,
    SaveData, WorldMeta,
};

const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
const MAX_ZIP_ENTRIES: usize = 10_000;
const MAX_ZIP_SINGLE_FILE_BYTES: u64 = 32 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES: u64 = 128 * 1024 * 1024;
pub const MAX_PNG_TEXT_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportPackageResult {
    pub output_path: String,
    pub bytes: u64,
    pub worldbook_hash: Option<String>,
    pub program_fingerprint: Option<String>,
    pub source_kind: String,
}

/// 严格校验 ZIP 条目路径，阻断 zip-slip（`..`、绝对路径、盘符、反斜杠、空字节、符号链接）。
pub fn validate_zip_entry_name(raw_name: &str, unix_mode: Option<u32>) -> Result<String, String> {
    if let Some(mode) = unix_mode {
        // S_IFMT = 0o170000, S_IFLNK = 0o120000
        if (mode & 0o170000) == 0o120000 {
            return Err(format!("ZIP 安全拦截：禁止符号链接条目 {raw_name}"));
        }
    }
    if raw_name.contains('\0') {
        return Err("ZIP 安全拦截：条目路径包含空字节".to_string());
    }
    if raw_name.starts_with('/') || raw_name.starts_with('\\') {
        return Err(format!("ZIP 安全拦截：禁止绝对路径 {raw_name}"));
    }
    if raw_name.contains('\\') {
        return Err(format!("ZIP 安全拦截：禁止反斜杠路径 {raw_name}"));
    }
    let trimmed = raw_name.trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        return Err(format!("ZIP 安全拦截：禁止盘符路径 {raw_name}"));
    }
    for part in trimmed.split('/') {
        if part.is_empty() || part == "." || part == ".." {
            return Err(format!("ZIP 安全拦截：路径包含非法段 {raw_name}"));
        }
    }
    Ok(trimmed.to_string())
}

pub(crate) fn read_all_files_raw(root: &Path) -> Result<BTreeMap<String, Vec<u8>>, String> {
    fn walk(
        base: &Path,
        current: &Path,
        out: &mut BTreeMap<String, Vec<u8>>,
    ) -> Result<(), String> {
        if !current.exists() {
            return Ok(());
        }
        let mut entries: Vec<_> = fs::read_dir(current)
            .map_err(|e| format!("读取目录失败：{e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("遍历目录项失败：{e}"))?;
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if name_str.starts_with('.') {
                continue;
            }
            let path = entry.path();
            let meta = fs::symlink_metadata(&path).map_err(|e| format!("读取元数据失败：{e}"))?;
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                walk(base, &path, out)?;
            } else if meta.is_file() {
                let rel = path
                    .strip_prefix(base)
                    .map_err(|e| format!("计算相对路径失败：{e}"))?
                    .to_string_lossy()
                    .replace('\\', "/");
                let bytes = fs::read(&path).map_err(|e| format!("读取文件失败 {rel}：{e}"))?;
                out.insert(rel, bytes);
            }
        }
        Ok(())
    }

    let mut map = BTreeMap::new();
    walk(root, root, &mut map)?;
    Ok(map)
}

/// 导出完整 `.zip` 世界包：完整保留 `世界书/`、`卡面.yaml`、`外观/`、`小说/`、`saves/`、`meta.json`、`origin_card.json` 与 `cover.png`。
pub fn export_world_zip(
    app_data_dir: &str,
    world_id: &str,
    output_path: &str,
) -> Result<ExportPackageResult, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let _meta = read_world_meta(&wdir)?;
    let out_file = Path::new(output_path);
    if let Some(parent) = out_file.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
        }
    }

    let entries = world_zip_entries(&wdir)?;
    let file = fs::File::create(out_file).map_err(|e| format!("创建 ZIP 文件失败：{e}"))?;
    write_zip(file, entries)?;
    let size = fs::metadata(out_file).map(|m| m.len()).unwrap_or_default();
    Ok(ExportPackageResult {
        output_path: output_path.to_string(),
        bytes: size,
        worldbook_hash: None,
        program_fingerprint: None,
        source_kind: "zip".to_string(),
    })
}
pub(crate) fn world_zip_entries(wdir: &Path) -> Result<BTreeMap<String, Vec<u8>>, String> {
    let mut entries: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    // 1. 世界文件（世界书/、卡面.yaml、外观/、yggdrasill.yaml、小说/ 完整透传）
    for (rel, bytes) in read_all_files_raw(&wdir.join("files"))? {
        entries.insert(rel, bytes);
    }
    // 2. 存档目录（saves/*.json, saves/*.chat.jsonl）
    for (rel, bytes) in read_all_files_raw(&wdir.join("saves"))? {
        entries.insert(format!("saves/{rel}"), bytes);
    }
    // 3. 元数据、原卡与封面
    for extra in ["meta.json", "origin_card.json", "cover.png"] {
        let path = wdir.join(extra);
        if path.is_file() {
            let bytes = fs::read(&path).map_err(|e| format!("读取 {extra} 失败：{e}"))?;
            entries.insert(extra.to_string(), bytes);
        }
    }

    Ok(entries)
}

pub(crate) fn snapshot_zip(entries: BTreeMap<String, Vec<u8>>) -> Result<Vec<u8>, String> {
    let total: u64 = entries.values().map(|bytes| bytes.len() as u64).sum();
    if entries.len() > MAX_ZIP_ENTRIES
        || total > MAX_ZIP_TOTAL_BYTES
        || entries
            .values()
            .any(|bytes| bytes.len() as u64 > MAX_ZIP_SINGLE_FILE_BYTES)
        || !entries.keys().any(|path| path.starts_with("世界书/"))
    {
        return Err("sync_backup_invalid".into());
    }
    for path in entries.keys() {
        validate_zip_entry_name(path, None)?;
    }
    write_zip(Cursor::new(Vec::new()), entries).map(Cursor::into_inner)
}

fn write_zip<W: Write + std::io::Seek>(
    file: W,
    entries: BTreeMap<String, Vec<u8>>,
) -> Result<W, String> {
    let mut writer = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    for (name, data) in entries {
        writer
            .start_file(&name, options)
            .map_err(|e| format!("写入 ZIP 条目 {name} 失败：{e}"))?;
        writer
            .write_all(&data)
            .map_err(|e| format!("写入 ZIP 数据 {name} 失败：{e}"))?;
    }
    writer
        .finish()
        .map_err(|e| format!("完成 ZIP 归档失败：{e}"))
}

fn parse_face_title_and_desc(files: &BTreeMap<String, String>) -> (Option<String>, Option<String>) {
    let Some(face_raw) = files.get("卡面.yaml") else {
        return (None, None);
    };
    let mut title = None;
    let mut desc = None;
    for line in face_raw.lines() {
        let trimmed = line.trim();
        if title.is_none() {
            if let Some(rest) = trimmed.strip_prefix("名称:") {
                let v = rest.trim().trim_matches('"').trim_matches('\'').to_string();
                if !v.is_empty() {
                    title = Some(v);
                }
            }
        }
        if desc.is_none() {
            if let Some(rest) = trimmed.strip_prefix("描述:") {
                let v = rest.trim().trim_matches('"').trim_matches('\'').to_string();
                if !v.is_empty() && v != "|-" && v != "|" && v != ">" {
                    desc = Some(v);
                }
            }
        }
    }
    (title, desc)
}

pub fn import_world_zip_file(app_data_dir: &str, zip_path: &str) -> Result<WorldMeta, String> {
    let bytes = fs::read(zip_path).map_err(|e| format!("读取 ZIP 文件失败：{e}"))?;
    import_world_zip_bytes(app_data_dir, &bytes, None, None)
}

pub fn import_world_zip_bytes(
    app_data_dir: &str,
    zip_bytes: &[u8],
    source_type_override: Option<&str>,
    fixed_world_id: Option<&str>,
) -> Result<WorldMeta, String> {
    let reader = Cursor::new(zip_bytes);
    let mut archive = ZipArchive::new(reader).map_err(|e| format!("无效的 ZIP 归档文件：{e}"))?;
    if archive.len() > MAX_ZIP_ENTRIES {
        return Err(format!(
            "ZIP 安全拦截：文件数量超过上限（{} > {MAX_ZIP_ENTRIES}）",
            archive.len()
        ));
    }

    let mut raw_entries: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut total_bytes: u64 = 0;

    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|e| format!("读取 ZIP 条目 #{i} 失败：{e}"))?;
        let raw_name = entry.name().to_string();
        if entry.is_symlink() {
            return Err(format!("ZIP 安全拦截：禁止符号链接条目 {raw_name}"));
        }
        let unix_mode = entry.unix_mode();
        let clean_name = validate_zip_entry_name(&raw_name, unix_mode)?;
        if entry.is_dir() || clean_name.is_empty() {
            continue;
        }
        // 忽略 macOS 打包附加元数据
        if clean_name.starts_with("__MACOSX/")
            || clean_name
                .rsplit('/')
                .next()
                .is_some_and(|n| n.starts_with("._") || n == ".DS_Store")
        {
            continue;
        }
        if entry.size() > MAX_ZIP_SINGLE_FILE_BYTES {
            return Err(format!("ZIP 安全拦截：单文件过大（{clean_name}）"));
        }
        let remaining = MAX_ZIP_TOTAL_BYTES.saturating_sub(total_bytes);
        let max_read = remaining.min(MAX_ZIP_SINGLE_FILE_BYTES);
        let mut buf = Vec::new();
        entry
            .take(max_read + 1)
            .read_to_end(&mut buf)
            .map_err(|e| format!("解压 ZIP 条目 {clean_name} 失败：{e}"))?;
        if (buf.len() as u64) > MAX_ZIP_SINGLE_FILE_BYTES {
            return Err(format!("ZIP 安全拦截：解压后单文件超限（{clean_name}）"));
        }
        total_bytes = total_bytes.saturating_add(buf.len() as u64);
        if total_bytes > MAX_ZIP_TOTAL_BYTES {
            return Err("ZIP 安全拦截：解压总体积超过安全上限".to_string());
        }
        raw_entries.insert(clean_name, buf);
    }

    if raw_entries.is_empty() {
        return Err("ZIP 文件为空".to_string());
    }

    // 若所有文件位于单一顶层包裹目录下（如 `三国演义/世界书/...`），自动剥离该顶层目录
    let has_root_wb = raw_entries.keys().any(|k| k.starts_with("世界书/"));
    let normalized_entries: BTreeMap<String, Vec<u8>> = if !has_root_wb {
        let first_segments: std::collections::HashSet<&str> = raw_entries
            .keys()
            .filter_map(|k| k.split('/').next())
            .collect();
        if first_segments.len() == 1 {
            let prefix = format!("{}/", first_segments.into_iter().next().unwrap());
            let mut stripped = BTreeMap::new();
            for (k, v) in raw_entries {
                if let Some(rest) = k.strip_prefix(&prefix) {
                    if !rest.is_empty() {
                        stripped.insert(validate_rel_path(rest)?, v);
                    }
                }
            }
            stripped
        } else {
            raw_entries
        }
    } else {
        raw_entries
    };

    if !normalized_entries.keys().any(|k| k.starts_with("世界书/")) {
        return Err("ZIP 包中未找到 `世界书/` 目录，不是有效的 Yggdrasill 世界包".to_string());
    }

    // 大小写不敏感文件名碰撞预检（防止 Windows / macOS APFS 大小写不敏感卷上静默覆盖）
    let mut seen_folded: BTreeMap<String, String> = BTreeMap::new();
    for path in normalized_entries.keys() {
        let folded = path.to_lowercase();
        if let Some(prev) = seen_folded.insert(folded, path.clone()) {
            return Err(format!(
                "ZIP 安全拦截：存在仅大小写不同的重名条目，跨平台导入会发生静默覆盖（{prev} 与 {path}）"
            ));
        }
    }

    let mut project_files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut text_files: BTreeMap<String, String> = BTreeMap::new();
    let mut save_files: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let mut imported_meta: Option<WorldMeta> = None;
    let mut origin_card: Option<Vec<u8>> = None;
    let mut cover_png: Option<Vec<u8>> = None;

    for (rel, bytes) in normalized_entries {
        if rel == "meta.json" {
            if let Ok(text) = String::from_utf8(bytes) {
                imported_meta = serde_json::from_str(&text).ok();
            }
        } else if rel == "origin_card.json" {
            origin_card = Some(bytes);
        } else if rel == "cover.png" {
            cover_png = Some(bytes);
        } else if let Some(save_rel) = rel.strip_prefix("saves/") {
            save_files.insert(validate_rel_path(save_rel)?, bytes);
        } else if rel.starts_with("世界书/")
            || rel.starts_with("外观/")
            || rel.starts_with("小说/")
            || rel.starts_with("地图/")
            || rel.starts_with("规范/")
            || rel.starts_with("来源资料/")
            || rel.starts_with("作者资料/")
            || rel == "卡面.yaml"
            || rel == "yggdrasill.yaml"
            || rel == "AGENTS.md"
        {
            if let Ok(text) = String::from_utf8(bytes.clone()) {
                text_files.insert(rel.clone(), text);
            }
            project_files.insert(rel, bytes);
        }
    }

    let world_id = match fixed_world_id {
        Some(id) => {
            storage::validate_safe_id(id)?;
            id.to_string()
        }
        None => storage::generate_world_id()?,
    };
    let dest_dir = world_dir(app_data_dir, &world_id)?;
    let worlds_parent = dest_dir
        .parent()
        .ok_or_else(|| "无法定位作品存储根目录".to_string())?;
    fs::create_dir_all(worlds_parent).map_err(|e| format!("创建作品存储根目录失败：{e}"))?;
    let staged_dir =
        worlds_parent.join(format!(".{world_id}.{}", storage::generate_id("zip-stage")));
    fs::create_dir_all(staged_dir.join("files"))
        .map_err(|e| format!("创建暂存世界目录失败：{e}"))?;

    let staged_result: Result<WorldMeta, String> = (|| {
        write_all_files_to_disk(&staged_dir.join("files"), &project_files)?;

        let has_origin_card = if let Some(card_bytes) = origin_card {
            fs::write(staged_dir.join("origin_card.json"), card_bytes)
                .map_err(|e| format!("写入原卡数据失败：{e}"))?;
            true
        } else {
            false
        };

        let cover_path = if let Some(png) = cover_png {
            fs::write(staged_dir.join("cover.png"), png)
                .map_err(|e| format!("写入封面失败：{e}"))?;
            Some("cover.png".to_string())
        } else {
            None
        };

        let (face_title, face_desc) = parse_face_title_and_desc(&text_files);
        let title = imported_meta
            .as_ref()
            .map(|m| m.title.clone())
            .filter(|s| !s.trim().is_empty())
            .or(face_title)
            .unwrap_or_else(|| "导入世界".to_string());
        let subtitle = imported_meta
            .as_ref()
            .map(|m| m.subtitle.clone())
            .filter(|s| !s.trim().is_empty())
            .or(face_desc)
            .unwrap_or_else(|| "Yggdrasill 完整世界包".to_string());

        let mut active_save: Option<SaveData> = None;
        if !save_files.is_empty() {
            write_all_files_to_disk(&staged_dir.join("saves"), &save_files)?;
            if let Some(ref im) = imported_meta {
                if let Ok(s) = read_save_data(&staged_dir, &im.active_save_id) {
                    active_save = Some(s);
                }
            }
            if active_save.is_none() {
                for rel in save_files.keys() {
                    if let Some(stem) = rel.strip_suffix(".json") {
                        if let Ok(s) = read_save_data(&staged_dir, stem) {
                            active_save = Some(s);
                            break;
                        }
                    }
                }
            }
        }

        let save = match active_save {
            Some(s) => s,
            None => {
                let created =
                    build_initial_save_from_files(&text_files, &title, "main", "默认存档", true)?;
                write_save_data(&staged_dir, &created)?;
                created
            }
        };

        let now = now_iso_utc();
        let source_type = source_type_override
            .map(ToString::to_string)
            .unwrap_or_else(|| "imported_zip".to_string());

        let mut meta = WorldMeta {
            id: world_id.clone(),
            title,
            subtitle: subtitle.chars().take(72).collect(),
            source_type,
            cover_path,
            created_at: now.clone(),
            updated_at: now,
            active_save_id: save.save_id.clone(),
            current_floor: 0,
            current_time: String::new(),
            current_location: String::new(),
            worldline: None,
            pending_growth_count: 0,
            has_origin_card,
            novel_chapter_count: storage::count_novel_chapters(&staged_dir),
        };
        update_meta_from_save(&mut meta, &save);
        write_world_meta(&staged_dir, &meta)?;

        if source_type_override == Some(storage::BUNDLED_SOURCE_TYPE)
            && fixed_world_id == Some(storage::BUNDLED_WORLD_ID)
        {
            let manifest = storage::BundledManifest {
                zip_sha256: crate::workspace::sha256_bytes_hex(zip_bytes),
                files: storage::collect_file_sha256_map(&staged_dir.join("files"))?,
            };
            storage::write_bundled_manifest(&staged_dir, &manifest)?;
        }

        if dest_dir.exists() {
            return Err(format!("目标作品目录已存在：{world_id}"));
        }
        fs::rename(&staged_dir, &dest_dir).map_err(|e| format!("提交导入世界目录失败：{e}"))?;
        let _ = crate::sync::config::clear_deleted_work(app_data_dir, &meta.id);
        Ok(meta)
    })();

    if staged_result.is_err() {
        let _ = fs::remove_dir_all(&staged_dir);
    }
    staged_result
}

fn decode_base64_utf8(raw: &str, label: &str) -> Result<String, String> {
    let cleaned: String = raw.chars().filter(|c| !c.is_ascii_whitespace()).collect();
    if cleaned.is_empty() {
        return Err(format!("PNG 区块 {label} 内容为空"));
    }
    let decoded = B64_STD
        .decode(&cleaned)
        .or_else(|_| B64_URL.decode(&cleaned))
        .map_err(|e| format!("PNG 区块 {label} Base64 解码失败：{e}"))?;
    String::from_utf8(decoded).map_err(|e| format!("PNG 区块 {label} 不是合法 UTF-8：{e}"))
}

fn inflate_png_text_limited(
    payload: &[u8],
    max_bytes: u64,
    label: &str,
) -> Result<Vec<u8>, String> {
    let decoder = ZlibDecoder::new(payload);
    let mut inflated = Vec::new();
    decoder
        .take(max_bytes.saturating_add(1))
        .read_to_end(&mut inflated)
        .map_err(|e| format!("{label}解压失败：{e}"))?;
    if (inflated.len() as u64) > max_bytes {
        return Err(format!(
            "PNG 安全拦截：{label}解压体积超过安全上限（>{max_bytes} 字节）"
        ));
    }
    Ok(inflated)
}

fn parse_png_text_chunk(chunk_type: &str, data: &[u8]) -> Result<(String, String), String> {
    parse_png_text_chunk_with_limit(chunk_type, data, MAX_PNG_TEXT_BYTES)
}

fn parse_png_text_chunk_with_limit(
    chunk_type: &str,
    data: &[u8],
    max_text_bytes: u64,
) -> Result<(String, String), String> {
    let null_pos = data
        .iter()
        .position(|&b| b == 0)
        .ok_or_else(|| format!("PNG {chunk_type} 区块缺少关键字分隔符"))?;
    let keyword = data[..null_pos]
        .iter()
        .map(|&b| b as char)
        .collect::<String>();

    match chunk_type {
        "tEXt" => {
            if (data.len().saturating_sub(null_pos + 1) as u64) > max_text_bytes {
                return Err(format!(
                    "PNG 安全拦截：tEXt（{keyword}）体积超过安全上限（>{max_text_bytes} 字节）"
                ));
            }
            let text = data[null_pos + 1..]
                .iter()
                .map(|&b| b as char)
                .collect::<String>();
            Ok((keyword, text))
        }
        "zTXt" => {
            if null_pos + 2 > data.len() {
                return Err(format!("PNG zTXt（{keyword}）缺少压缩方法字节"));
            }
            if data[null_pos + 1] != 0 {
                return Err(format!(
                    "PNG zTXt（{keyword}）不支持的压缩方法：{}",
                    data[null_pos + 1]
                ));
            }
            let inflated = inflate_png_text_limited(
                &data[null_pos + 2..],
                max_text_bytes,
                &format!("PNG zTXt（{keyword}）"),
            )?;
            let text = inflated.iter().map(|&b| b as char).collect::<String>();
            Ok((keyword, text))
        }
        "iTXt" => {
            if null_pos + 3 > data.len() {
                return Err(format!("PNG iTXt（{keyword}）头部截断"));
            }
            let comp_flag = data[null_pos + 1];
            let comp_method = data[null_pos + 2];
            let rest = &data[null_pos + 3..];
            let lang_end = rest
                .iter()
                .position(|&b| b == 0)
                .ok_or_else(|| format!("PNG iTXt（{keyword}）缺少语言标签分隔符"))?;
            let after_lang = &rest[lang_end + 1..];
            let trans_end = after_lang
                .iter()
                .position(|&b| b == 0)
                .ok_or_else(|| format!("PNG iTXt（{keyword}）缺少译名关键字分隔符"))?;
            let payload = &after_lang[trans_end + 1..];
            if comp_flag == 1 {
                if comp_method != 0 {
                    return Err(format!(
                        "PNG iTXt（{keyword}）不支持的压缩方法：{comp_method}"
                    ));
                }
                let inflated = inflate_png_text_limited(
                    payload,
                    max_text_bytes,
                    &format!("PNG iTXt（{keyword}）"),
                )?;
                let text = String::from_utf8(inflated)
                    .map_err(|e| format!("PNG iTXt（{keyword}）UTF-8 解码失败：{e}"))?;
                Ok((keyword, text))
            } else if comp_flag == 0 {
                if (payload.len() as u64) > max_text_bytes {
                    return Err(format!(
                        "PNG 安全拦截：iTXt（{keyword}）体积超过安全上限（>{max_text_bytes} 字节）"
                    ));
                }
                let text = String::from_utf8(payload.to_vec())
                    .map_err(|e| format!("PNG iTXt（{keyword}）UTF-8 解码失败：{e}"))?;
                Ok((keyword, text))
            } else {
                Err(format!("PNG iTXt（{keyword}）非法压缩标志：{comp_flag}"))
            }
        }
        _ => Err(format!("不支持的文本区块类型：{chunk_type}")),
    }
}

/// 纯 Rust 解析 PNG `tEXt` / `zTXt` / `iTXt` 角色卡区块（优先 `ccv3`，回退 `chara`）。
pub fn extract_png_card_json(png_bytes: &[u8]) -> Result<String, String> {
    if png_bytes.len() < 8 || &png_bytes[..8] != PNG_MAGIC {
        return Err("文件头不是合法 PNG 魔数".to_string());
    }

    let mut ccv3: Option<String> = None;
    let mut chara: Option<String> = None;
    let mut offset = 8usize;

    while offset < png_bytes.len() {
        if offset + 12 > png_bytes.len() {
            return Err("PNG 区块头截断".to_string());
        }
        let length = u32::from_be_bytes([
            png_bytes[offset],
            png_bytes[offset + 1],
            png_bytes[offset + 2],
            png_bytes[offset + 3],
        ]) as usize;
        let chunk_type = std::str::from_utf8(&png_bytes[offset + 4..offset + 8])
            .map_err(|_| "PNG 区块类型非 ASCII".to_string())?;
        let data_start = offset + 8;
        let data_end = data_start
            .checked_add(length)
            .ok_or_else(|| "PNG 区块长度溢出".to_string())?;
        let next_offset = data_end
            .checked_add(4)
            .ok_or_else(|| "PNG 区块偏移溢出".to_string())?;
        if next_offset > png_bytes.len() {
            return Err(format!("PNG {chunk_type} 区块数据越界"));
        }

        if matches!(chunk_type, "tEXt" | "zTXt" | "iTXt") {
            let (keyword, text) =
                parse_png_text_chunk(chunk_type, &png_bytes[data_start..data_end])?;
            match keyword.to_ascii_lowercase().as_str() {
                "ccv3" => ccv3 = Some(text),
                "chara" => chara = Some(text),
                _ => {}
            }
        }

        offset = next_offset;
        if chunk_type == "IEND" {
            break;
        }
    }

    if let Some(raw) = ccv3 {
        decode_base64_utf8(&raw, "ccv3")
    } else if let Some(raw) = chara {
        decode_base64_utf8(&raw, "chara")
    } else {
        Err("PNG 文件不含 ccv3 或 chara 角色卡数据区块".to_string())
    }
}

fn write_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    let mut crc_input = Vec::with_capacity(4 + data.len());
    crc_input.extend_from_slice(chunk_type);
    crc_input.extend_from_slice(data);
    let crc = crc32fast::hash(&crc_input);
    out.extend_from_slice(&crc.to_be_bytes());
}

/// 纯 Rust 生成干净的「温润编辑部」风格默认书脊封面 PNG（暖米纸底 + 深林绿书脊 + 暖琥珀金细线）。
pub fn generate_default_cover_png(width: u32, height: u32) -> Vec<u8> {
    let w = width.clamp(64, 512);
    let h = height.clamp(64, 768);
    let spine_w = (w / 7).max(16);
    let border = 6u32;

    let mut raw_scanlines = Vec::with_capacity(((w * 3 + 1) * h) as usize);
    for y in 0..h {
        raw_scanlines.push(0u8); // PNG filter type 0 (None)
        for x in 0..w {
            let (r, g, b) = if x < spine_w {
                // 深林绿书脊 (#2F5D4B)
                (0x2F, 0x5D, 0x4B)
            } else if x >= spine_w && x < spine_w + 3 {
                // 暖琥珀金书脊压线 (#B07B32)
                (0xB0, 0x7B, 0x32)
            } else if y == border
                || y + border == h
                || x + border == w
                || (y >= h / 3 && y < h / 3 + 2 && x > spine_w + 24 && x + 24 < w)
                || (y >= h * 2 / 3 && y < h * 2 / 3 + 2 && x > spine_w + 24 && x + 24 < w)
            {
                // 克制细线装饰 (#D8D0C2)
                (0xD8, 0xD0, 0xC2)
            } else {
                // 暖米纸底色 (#F7F4EE)
                (0xF7, 0xF4, 0xEE)
            };
            raw_scanlines.push(r);
            raw_scanlines.push(g);
            raw_scanlines.push(b);
        }
    }

    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::best());
    let _ = encoder.write_all(&raw_scanlines);
    let compressed = encoder.finish().unwrap_or_default();

    let mut png = Vec::with_capacity(compressed.len() + 128);
    png.extend_from_slice(PNG_MAGIC);

    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.push(8); // bit depth
    ihdr.push(2); // color type: Truecolor RGB
    ihdr.push(0); // compression
    ihdr.push(0); // filter
    ihdr.push(0); // interlace
    write_png_chunk(&mut png, b"IHDR", &ihdr);
    write_png_chunk(&mut png, b"IDAT", &compressed);
    write_png_chunk(&mut png, b"IEND", &[]);
    png
}

fn clean_card_subtitle(raw: &str) -> String {
    let mut stripped = String::with_capacity(raw.len());
    let mut chars = raw.chars().peekable();
    while let Some(ch) = chars.next() {
        if ch == '<' {
            let mut lookahead = chars.clone();
            let mut found_close = false;
            let mut consumed = 0usize;
            for next_ch in &mut lookahead {
                consumed += 1;
                if next_ch == '\n' || next_ch == '\r' || next_ch == '<' {
                    break;
                }
                if next_ch == '>' {
                    found_close = true;
                    break;
                }
            }
            if found_close {
                for _ in 0..consumed {
                    chars.next();
                }
                stripped.push(' ');
                continue;
            }
        }
        stripped.push(ch);
    }
    let collapsed: String = stripped.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim();
    if trimmed.is_empty() {
        "导入角色卡世界".to_string()
    } else {
        trimmed.chars().take(72).collect()
    }
}

pub fn import_card_file(app_data_dir: &str, file_path: &str) -> Result<WorldMeta, String> {
    let bytes = fs::read(file_path).map_err(|e| format!("读取角色卡文件失败：{e}"))?;
    let name = Path::new(file_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("card.png");
    import_card_bytes(app_data_dir, name, &bytes)
}

pub fn import_card_bytes(
    app_data_dir: &str,
    file_name: &str,
    bytes: &[u8],
) -> Result<WorldMeta, String> {
    let is_png = (bytes.len() >= 8 && &bytes[..8] == PNG_MAGIC)
        || file_name.to_ascii_lowercase().ends_with(".png");

    let (card_json_text, cover_bytes) = if is_png {
        let json_text = extract_png_card_json(bytes)?;
        (json_text, Some(bytes.to_vec()))
    } else {
        let text = String::from_utf8(bytes.to_vec())
            .map_err(|e| format!("角色卡 JSON 不是合法 UTF-8：{e}"))?;
        (text, None)
    };

    let unpacked_raw = engine::unpack_card_json(card_json_text)?;
    let unpacked: Value = serde_json::from_str(&unpacked_raw)
        .map_err(|e| format!("解析 unpackCardJson 结果失败：{e}"))?;
    if unpacked.get("ok").and_then(Value::as_bool) != Some(true) {
        return Err(format!("角色卡解包失败：{unpacked_raw}"));
    }

    let files_map: BTreeMap<String, String> = unpacked["files"]
        .as_object()
        .ok_or_else(|| "解包结果缺少 files".to_string())?
        .iter()
        .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
        .collect();

    let title = unpacked
        .get("title")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("导入角色卡")
        .to_string();
    let description = unpacked
        .get("description")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let world_id = storage::generate_world_id()?;
    let wdir = world_dir(app_data_dir, &world_id)?;
    fs::create_dir_all(wdir.join("files")).map_err(|e| format!("创建世界目录失败：{e}"))?;
    sync_engine_files_to_disk(&wdir.join("files"), &files_map)?;

    let has_origin_card = if let Some(origin) = unpacked.get("originCard").filter(|v| v.is_object())
    {
        let origin_text =
            serde_json::to_string_pretty(origin).map_err(|e| format!("序列化原卡失败：{e}"))?;
        fs::write(wdir.join("origin_card.json"), format!("{origin_text}\n"))
            .map_err(|e| format!("保存原卡失败：{e}"))?;
        true
    } else {
        false
    };

    let cover_path = if let Some(png) = cover_bytes {
        fs::write(wdir.join("cover.png"), png).map_err(|e| format!("保存封面失败：{e}"))?;
        Some("cover.png".to_string())
    } else {
        None
    };

    let now = now_iso_utc();
    let save = if let Some(sb) = unpacked.get("sandboxInit").filter(|v| v.is_object()) {
        SaveData {
            save_id: "main".to_string(),
            name: "默认存档".to_string(),
            session: sb["session"].clone(),
            state: sb["state"].clone(),
            floors: vec![sb["floorRecord"].clone()],
            chat_lines: sb["chatLines"].as_array().cloned().unwrap_or_default(),
            growth_inbox: Vec::new(),
            updated_at: now.clone(),
        }
    } else {
        build_initial_save_from_files(&files_map, &title, "main", "默认存档", true)?
    };
    write_save_data(&wdir, &save)?;

    let mut meta = WorldMeta {
        id: world_id,
        title,
        subtitle: clean_card_subtitle(&description),
        source_type: "imported_card".to_string(),
        cover_path,
        created_at: now.clone(),
        updated_at: now,
        active_save_id: save.save_id.clone(),
        current_floor: 0,
        current_time: String::new(),
        current_location: String::new(),
        worldline: None,
        pending_growth_count: 0,
        has_origin_card,
        novel_chapter_count: storage::count_novel_chapters(&wdir),
    };
    update_meta_from_save(&mut meta, &save);
    write_world_meta(&wdir, &meta)?;
    let _ = crate::sync::config::clear_deleted_work(app_data_dir, &meta.id);
    Ok(meta)
}

/// 零 WASM 复用 `adapter/repack.mjs::repackCardInMemory + core/sha256.mjs::embedCardInPng` 导出标准 `.png` 成品卡。
pub fn export_world_card_png(
    app_data_dir: &str,
    world_id: &str,
    output_path: &str,
) -> Result<ExportPackageResult, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let meta = read_world_meta(&wdir)?;
    let save = read_save_data(&wdir, &meta.active_save_id)?;
    let files = engine_files_subset(&read_world_files_dir(&wdir.join("files"))?);

    let origin_card_path = wdir.join("origin_card.json");
    let (base_card_val, is_template_shell, source_kind) = if origin_card_path.is_file() {
        let raw =
            fs::read_to_string(&origin_card_path).map_err(|e| format!("读取原卡模板失败：{e}"))?;
        let val: Value =
            serde_json::from_str(&raw).map_err(|e| format!("解析原卡 JSON 失败：{e}"))?;
        (val, false, "origin_card".to_string())
    } else {
        let shell_raw = engine::blank_card_shell_json()?;
        let val: Value =
            serde_json::from_str(shell_raw).map_err(|e| format!("解析内置卡壳失败：{e}"))?;
        (val, true, "template_shell".to_string())
    };

    let cover_bytes = match storage::resolve_safe_cover_path(&wdir, meta.cover_path.as_deref()) {
        Some(path) => fs::read(path).map_err(|e| format!("读取封面 PNG 失败：{e}"))?,
        None => generate_default_cover_png(240, 320),
    };
    let cover_b64 = B64_STD.encode(&cover_bytes);

    let opening_greeting = save
        .floors
        .first()
        .and_then(|f| f.get("narration"))
        .and_then(Value::as_str)
        .unwrap_or("故事从这里开始。");

    let payload = json!({
        "baseCard": base_card_val,
        "files": files,
        "avatarPngBase64": cover_b64,
        "isTemplateShell": is_template_shell,
        "state": save.state,
        "title": meta.title,
        "description": meta.subtitle,
        "openingGreeting": opening_greeting,
        "skipSampling": true,
    });

    let raw = engine::repack_card_png(payload.to_string())?;
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析 repackCardPng 返回失败：{e}"))?;
    if parsed.get("ok").and_then(Value::as_bool) != Some(true) {
        let msg = parsed
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("成品卡打包失败");
        let errs = parsed
            .get("errors")
            .map(Value::to_string)
            .unwrap_or_default();
        return Err(format!("{msg} {errs}").trim().to_string());
    }

    let png_b64 = parsed
        .get("pngBase64")
        .and_then(Value::as_str)
        .ok_or_else(|| "repackCardPng 未返回 pngBase64".to_string())?;
    let png_bytes = B64_STD
        .decode(png_b64)
        .map_err(|e| format!("解码成品卡 PNG Base64 失败：{e}"))?;

    let out_file = Path::new(output_path);
    if let Some(parent) = out_file.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
        }
    }
    fs::write(out_file, &png_bytes).map_err(|e| format!("写入成品卡 PNG 失败：{e}"))?;

    Ok(ExportPackageResult {
        output_path: output_path.to_string(),
        bytes: png_bytes.len() as u64,
        worldbook_hash: parsed
            .pointer("/manifest/世界书哈希")
            .and_then(Value::as_str)
            .map(ToString::to_string),
        program_fingerprint: parsed
            .pointer("/manifest/程序指纹")
            .and_then(Value::as_str)
            .map(ToString::to_string),
        source_kind,
    })
}

/// 预览或应用外部 `.jsonl` 对话合流。
pub fn canonize_chat_jsonl(
    app_data_dir: &str,
    world_id: &str,
    chat_jsonl_text: String,
    apply: bool,
    plan_id: Option<String>,
) -> Result<String, String> {
    let wdir = world_dir(app_data_dir, world_id)?;
    let mut meta = read_world_meta(&wdir)?;
    let save = read_save_data(&wdir, &meta.active_save_id)?;
    let wb_root = crate::storage::novel_worldbook_root(&wdir);
    let files = engine_files_subset(&read_world_files_dir(&wb_root)?);
    let files_json = serde_json::to_string(&files).map_err(|e| format!("序列化文件失败：{e}"))?;

    let options = json!({
        "apply": apply,
        "state": save.state,
        "worldId": meta.id,
        "title": meta.title,
        "planID": plan_id,
        "promoteDynamicEvents": true,
        "adoptCustomPlayer": false,
    });

    let raw = engine::extract_and_canonize_chat(files_json, chat_jsonl_text, options.to_string())?;
    let mut parsed: Value =
        serde_json::from_str(&raw).map_err(|e| format!("解析合流结果失败：{e}"))?;

    if apply && parsed.get("ok").and_then(Value::as_bool) == Some(true) {
        if let Some(files_obj) = parsed.get("files").and_then(Value::as_object) {
            let next_files: BTreeMap<String, String> = files_obj
                .iter()
                .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
                .collect();
            sync_engine_files_to_disk(&wb_root, &next_files)?;
            if crate::storage::local_binding_root(&wdir).is_some() {
                sync_engine_files_to_disk(&wdir.join("files"), &next_files)?;
            }
            meta.updated_at = now_iso_utc();
            write_world_meta(&wdir, &meta)?;
        }
        // 不必把完整大文件表重复传回 Flutter UI
        if let Some(obj) = parsed.as_object_mut() {
            obj.remove("files");
        }
    }

    serde_json::to_string(&parsed).map_err(|e| format!("序列化合流响应失败：{e}"))
}

#[cfg(test)]
mod unit_tests {
    use super::*;

    fn compress_bytes(raw: &[u8]) -> Vec<u8> {
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::best());
        encoder.write_all(raw).unwrap();
        encoder.finish().unwrap()
    }

    #[test]
    fn test_png_ztxt_and_itxt_decompression_bomb_rejected() {
        // 构造解压后超过 MAX_PNG_TEXT_BYTES 的全零负载（高压缩比，耗时极低）
        let huge = vec![b'A'; (MAX_PNG_TEXT_BYTES as usize) + 1024];
        let compressed = compress_bytes(&huge);
        assert!(compressed.len() < 128 * 1024);

        // 1. zTXt 超限拦截（通过 extract_png_card_json 走真实 MAX_PNG_TEXT_BYTES 上限）
        let mut ztxt_data = b"chara\0\0".to_vec();
        ztxt_data.extend_from_slice(&compressed);
        let mut png = Vec::new();
        png.extend_from_slice(PNG_MAGIC);
        write_png_chunk(&mut png, b"zTXt", &ztxt_data);
        write_png_chunk(&mut png, b"IEND", &[]);

        let err = extract_png_card_json(&png).expect_err("zTXt 解压超限应被安全拦截");
        assert!(err.contains("超过安全上限"), "实际错误：{err}");

        // 2. 压缩 iTXt 超限拦截
        let mut itxt_data = b"ccv3\0\x01\x00\0\0".to_vec();
        itxt_data.extend_from_slice(&compressed);
        let err_itxt =
            parse_png_text_chunk("iTXt", &itxt_data).expect_err("压缩 iTXt 解压超限应被安全拦截");
        assert!(err_itxt.contains("超过安全上限"), "实际错误：{err_itxt}");

        // 3. 合法小体积 zTXt 仍正常解压
        let small = compress_bytes(b"hello-world");
        let mut ok_ztxt = b"chara\0\0".to_vec();
        ok_ztxt.extend_from_slice(&small);
        let (kw, text) = parse_png_text_chunk("zTXt", &ok_ztxt).unwrap();
        assert_eq!(kw, "chara");
        assert_eq!(text, "hello-world");
    }

    #[test]
    fn test_canonize_chat_local_binding_writes_disk_and_mirror() {
        let base = std::env::temp_dir().join(format!(
            "ygg-canonize-local-{}-{}",
            std::process::id(),
            storage::generate_id("t")
        ));
        let _ = fs::remove_dir_all(&base);
        let app_dir = base.join("app_data");
        let local_root = base.join("local_project");
        fs::create_dir_all(&app_dir).unwrap();
        fs::create_dir_all(&local_root).unwrap();

        let app_str = app_dir.to_str().unwrap();
        let local_str = local_root.to_str().unwrap();

        crate::workspace::workspace_init_local_project(app_str, local_str, "本地绑定测试").unwrap();
        let prepared: Value = serde_json::from_str(
            &crate::workspace::workspace_prepare_local_play_session(app_str, local_str, false)
                .unwrap(),
        )
        .unwrap();
        let world_id = prepared["worldId"].as_str().unwrap().to_string();
        let wdir = world_dir(app_str, &world_id).unwrap();
        assert!(storage::local_binding_root(&wdir).is_some());

        // 在本地绑定目录新增一份外部编辑的地点文件，验证合流从实时本地目录读取而非旧缓存
        let loc_dir = local_root.join("世界书/地点");
        fs::create_dir_all(&loc_dir).unwrap();
        let loc_rel = "世界书/地点/雨夜茶馆.txt";
        fs::write(
            local_root.join(loc_rel),
            "地点ID: 雨夜茶馆\n类型: 区域\n概况: 城南街角灯影摇曳的老茶馆。\n",
        )
        .unwrap();

        let chat_jsonl = [
            json!({"user_name": "玩家", "character_name": "本地绑定测试"}).to_string(),
            json!({"is_user": false, "name": "本地绑定测试", "mes": "雨夜入城，灯影摇曳。"})
                .to_string(),
        ]
        .join("\n");

        let res: Value = serde_json::from_str(
            &canonize_chat_jsonl(
                app_str,
                &world_id,
                chat_jsonl,
                true,
                Some("合流测试".to_string()),
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(res["ok"], true, "合流应成功，实际响应：{res}");
        assert_eq!(res["planID"], "合流测试");

        let plan_rel = "世界书/历史/开局方案/合流测试.yaml";
        let local_plan = local_root.join(plan_rel);
        let mirror_plan = wdir.join("files").join(plan_rel);
        assert!(
            local_plan.is_file(),
            "本地绑定目录应直写开局方案：{local_plan:?}"
        );
        assert!(
            mirror_plan.is_file(),
            "会话镜像目录应同步写入开局方案：{mirror_plan:?}"
        );
        assert_eq!(
            fs::read_to_string(&local_plan).unwrap(),
            fs::read_to_string(&mirror_plan).unwrap()
        );
        // 来自本地目录的实时改动应同步保留
        assert!(wdir.join("files").join(loc_rel).is_file());

        let _ = fs::remove_dir_all(&base);
    }
}
