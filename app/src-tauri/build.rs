use flate2::{Compression, GzBuilder};
use std::collections::{BTreeMap, BTreeSet};
use std::env;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tar::{Builder, Header};

fn emit_rerun(path: &Path) {
    println!("cargo:rerun-if-changed={}", path.display());
}

fn collect_tree(
    dir: &Path,
    archive_prefix: &str,
    out: &mut BTreeMap<String, PathBuf>,
) -> Result<(), Box<dyn std::error::Error>> {
    emit_rerun(dir);
    let mut entries: Vec<(String, PathBuf)> = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = match entry.file_name().into_string() {
            Ok(s) => s,
            Err(_) => continue,
        };
        if name == ".git" || name == "node_modules" || name.starts_with('.') {
            continue;
        }
        entries.push((name, entry.path()));
    }
    entries.sort_by(|a, b| a.0.cmp(&b.0));

    for (name, full) in entries {
        let meta = fs::symlink_metadata(&full)?;
        if meta.file_type().is_symlink() {
            continue;
        }
        let rel = if archive_prefix.is_empty() {
            name
        } else {
            format!("{archive_prefix}/{name}")
        };
        if meta.is_dir() {
            collect_tree(&full, &rel, out)?;
        } else if meta.is_file() {
            emit_rerun(&full);
            out.insert(rel, full);
        }
    }
    Ok(())
}

/// Howard Hinnant civil-from-days algorithm: UTC YYYY-MM-DD without extra build dependencies.
/// 忽略 Nix devShell 注入的占位 `SOURCE_DATE_EPOCH=315532800`（1980-01-01）。
fn utc_date_string() -> String {
    const MIN_REAL_EPOCH: u64 = 946_684_800; // 2000-01-01T00:00:00Z
    let secs = env::var("SOURCE_DATE_EPOCH")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .filter(|&v| v >= MIN_REAL_EPOCH)
        .unwrap_or_else(|| {
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0)
        });
    let z = (secs / 86_400) as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}-{m:02}-{d:02}")
}

fn build_bundled_author_kit() -> Result<(), Box<dyn std::error::Error>> {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR")?);
    let repo_root = manifest_dir.join("../..");
    let out_dir = PathBuf::from(env::var("OUT_DIR")?);

    let package_json_path = repo_root.join("package.json");
    let defaults_dir = repo_root.join("defaults/设定");
    let skills_dir = repo_root.join("skills");
    let docs_dir = repo_root.join("docs");

    emit_rerun(&package_json_path);
    if defaults_dir.is_dir() {
        let mut ignored = BTreeMap::new();
        collect_tree(&defaults_dir, "defaults", &mut ignored)?;
    }

    let pkg_raw = fs::read_to_string(&package_json_path)?;
    let pkg_json: serde_json::Value = serde_json::from_str(&pkg_raw)?;
    let version = pkg_json
        .get("version")
        .and_then(|v| v.as_str())
        .unwrap_or("0.0.0")
        .to_string();

    let mut files = BTreeMap::new();
    collect_tree(&skills_dir, "skills", &mut files)?;
    collect_tree(&docs_dir, "docs", &mut files)?;

    let mut skill_dirs = BTreeSet::new();
    let mut managed_skill_entries = BTreeSet::new();
    let mut skill_file_count = 0usize;
    let mut doc_count = 0usize;

    for rel in files.keys() {
        if let Some(sub) = rel.strip_prefix("skills/") {
            skill_file_count += 1;
            if let Some(top) = sub.split('/').next() {
                managed_skill_entries.insert(top.to_string());
                if top.starts_with("ygg-") && sub.contains('/') {
                    skill_dirs.insert(top.to_string());
                }
            }
        } else if rel.starts_with("docs/") {
            doc_count += 1;
        }
    }

    let tar_gz_path = out_dir.join("bundled-author-kit.tar.gz");
    let tar_gz_file = File::create(&tar_gz_path)?;
    let gz_encoder = GzBuilder::new()
        .mtime(0)
        .write(tar_gz_file, Compression::default());
    let mut tar_builder = Builder::new(gz_encoder);

    for (rel, abs_path) in &files {
        let data = fs::read(abs_path)?;
        let mut header = Header::new_gnu();
        header.set_size(data.len() as u64);
        header.set_mode(0o644);
        header.set_uid(0);
        header.set_gid(0);
        header.set_mtime(0);
        header.set_cksum();
        let entry_path = format!("yggdrasill-bundled/{rel}");
        tar_builder.append_data(&mut header, &entry_path, data.as_slice())?;
    }

    let gz_encoder = tar_builder.into_inner()?;
    gz_encoder.finish()?;

    let meta = serde_json::json!({
        "version": version,
        "builtDate": utc_date_string(),
        "skillCount": skill_dirs.len(),
        "skillFileCount": skill_file_count,
        "docCount": doc_count,
        "managedSkillEntries": managed_skill_entries.into_iter().collect::<Vec<_>>(),
    });
    fs::write(
        out_dir.join("bundled-author-kit-meta.json"),
        serde_json::to_string_pretty(&meta)?,
    )?;

    Ok(())
}

fn main() {
    if let Err(err) = build_bundled_author_kit() {
        panic!("构建内置作者 Skill 与指南快照失败：{err}");
    }
    tauri_build::build();
}
