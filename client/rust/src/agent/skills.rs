use std::collections::{BTreeMap, BTreeSet};
use std::io::Read;
use std::sync::OnceLock;

use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};

use crate::storage::validate_rel_path;
use crate::workspace::sha256_bytes_hex;

const BUNDLE: &[u8] = include_bytes!("../../assets/ygg_skills.generated.json.gz");
const LOCK: &str = include_str!("../../../skills-lock.json");
static ASSETS: OnceLock<Result<SkillAssets, String>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSkillCategory {
    pub id: String,
    pub display_name: String,
    pub description: String,
    pub optional: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSkillSummary {
    pub id: String,
    pub category: String,
    pub display_name: String,
    pub summary: String,
    pub optional: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSkillsCatalog {
    pub schema_version: u32,
    pub tag: String,
    pub commit: String,
    pub bundle_sha256: String,
    pub categories: Vec<AgentSkillCategory>,
    pub skills: Vec<AgentSkillSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSkillDoc {
    pub skill_id: String,
    pub reference_path: Option<String>,
    pub content: String,
    pub references: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Catalog {
    schema_version: u32,
    version: String,
    categories: Vec<CatalogCategory>,
    skills: Vec<CatalogSkill>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogCategory {
    id: String,
    display_name: String,
    description: String,
    optional: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogSkill {
    id: String,
    dir: String,
    entry_file: String,
    category: String,
    display_name: String,
    summary: String,
    optional: bool,
    has_references: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Lock {
    schema_version: u32,
    tag: String,
    commit: String,
    bundle_sha256: String,
    bundle_sha256_scope: String,
    skills_count: usize,
    file_count: usize,
    files: Vec<LockedFile>,
}

#[derive(Deserialize)]
struct LockedFile {
    path: String,
    sha256: String,
}

#[derive(Deserialize)]
struct Bundle {
    files: BTreeMap<String, String>,
}

struct SkillAssets {
    catalog: AgentSkillsCatalog,
    files: BTreeMap<String, String>,
    references: BTreeMap<String, Vec<String>>,
}

fn decode_assets() -> Result<SkillAssets, String> {
    let lock: Lock = serde_json::from_str(LOCK).map_err(|e| e.to_string())?;
    if lock.bundle_sha256_scope != "gzip" || lock.bundle_sha256 != sha256_bytes_hex(BUNDLE) {
        return Err("Skills 资产 gzip 校验失败".into());
    }
    let mut payload = Vec::new();
    GzDecoder::new(BUNDLE)
        .read_to_end(&mut payload)
        .map_err(|e| format!("无法解压 Skills 资产：{e}"))?;
    let Bundle { files } = serde_json::from_slice(&payload).map_err(|e| e.to_string())?;
    if files.len() != lock.file_count
        || lock.files.len() != files.len()
        || lock
            .files
            .iter()
            .map(|file| &file.path)
            .collect::<BTreeSet<_>>()
            .len()
            != files.len()
    {
        return Err("Skills 文件清单数量不符".into());
    }
    for file in &lock.files {
        if files
            .get(&file.path)
            .is_none_or(|text| sha256_bytes_hex(text.as_bytes()) != file.sha256)
        {
            return Err(format!("Skills 文件校验失败：{}", file.path));
        }
    }
    let source: Catalog =
        serde_json::from_str(files.get("catalog.json").ok_or("Skills 目录不存在")?)
            .map_err(|e| e.to_string())?;
    let categories: Vec<_> = source
        .categories
        .into_iter()
        .map(|category| AgentSkillCategory {
            id: category.id,
            display_name: category.display_name,
            description: category.description,
            optional: category.optional,
        })
        .collect();
    let category_ids: BTreeSet<_> = categories.iter().map(|category| &category.id).collect();
    if categories.len() != 4
        || category_ids.len() != 4
        || source.skills.len() != 15
        || source.skills.len() != lock.skills_count
        || source.schema_version != lock.schema_version
        || lock.tag != format!("v{}", source.version)
    {
        return Err("Skills 目录版本或板块索引无效".into());
    }
    let mut references = BTreeMap::new();
    let mut skills = Vec::new();
    for skill in source.skills {
        let dir = format!("skills/{}", skill.id);
        let entry = format!("{dir}/SKILL.md");
        if !skill.id.starts_with("ygg-")
            || !skill
                .id
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte == b'-')
            || !category_ids.contains(&skill.category)
            || skill.dir != dir
            || skill.entry_file != entry
            || !files.contains_key(&entry)
            || references.contains_key(&skill.id)
        {
            return Err("Skills 条目索引无效".into());
        }
        let prefix = format!("{dir}/");
        let paths: Vec<_> = files
            .keys()
            .filter_map(|path| path.strip_prefix(&prefix))
            .filter(|path| path.starts_with("references/"))
            .map(str::to_owned)
            .collect();
        if paths.is_empty() == skill.has_references {
            return Err("Skills 参考资料索引无效".into());
        }
        references.insert(skill.id.clone(), paths);
        skills.push(AgentSkillSummary {
            id: skill.id,
            category: skill.category,
            display_name: skill.display_name,
            summary: skill.summary,
            optional: skill.optional,
        });
    }
    if 1 + skills.len() + references.values().map(Vec::len).sum::<usize>() != files.len() {
        return Err("Skills 资产含未索引文件".into());
    }
    Ok(SkillAssets {
        catalog: AgentSkillsCatalog {
            schema_version: lock.schema_version,
            tag: lock.tag,
            commit: lock.commit,
            bundle_sha256: lock.bundle_sha256,
            categories,
            skills,
        },
        files,
        references,
    })
}

fn assets() -> Result<&'static SkillAssets, String> {
    ASSETS
        .get_or_init(decode_assets)
        .as_ref()
        .map_err(Clone::clone)
}

#[flutter_rust_bridge::frb(ignore)]
pub fn skills_catalog() -> Result<AgentSkillsCatalog, String> {
    Ok(assets()?.catalog.clone())
}

#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn builtin_catalog_ref() -> Result<&'static AgentSkillsCatalog, String> {
    Ok(&assets()?.catalog)
}

#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn is_builtin_skill_id(skill_id: &str) -> bool {
    assets()
        .map(|a| a.references.contains_key(skill_id))
        .unwrap_or(false)
}

#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn builtin_skill_references(skill_id: &str) -> Result<Vec<String>, String> {
    Ok(assets()?
        .references
        .get(skill_id)
        .ok_or("未知 Skill ID")?
        .clone())
}

#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn builtin_skill_file_content(skill_id: &str, rel_path: &str) -> Result<String, String> {
    let assets = assets()?;
    if !assets.references.contains_key(skill_id) {
        return Err("未知 Skill ID".into());
    }
    assets
        .files
        .get(&format!("skills/{skill_id}/{rel_path}"))
        .cloned()
        .ok_or_else(|| "Skill 文档缺失".into())
}

#[flutter_rust_bridge::frb(ignore)]
pub(crate) fn builtin_skill_file_sha256(skill_id: &str, rel_path: &str) -> Result<String, String> {
    let content = builtin_skill_file_content(skill_id, rel_path)?;
    Ok(sha256_bytes_hex(content.as_bytes()))
}

#[flutter_rust_bridge::frb(ignore)]
pub fn skills_catalog_json() -> Result<String, String> {
    serde_json::to_string(&assets()?.catalog).map_err(|e| e.to_string())
}

#[flutter_rust_bridge::frb(ignore)]
pub fn load_skill_doc(
    skill_id: &str,
    reference_path: Option<&str>,
) -> Result<AgentSkillDoc, String> {
    let assets = assets()?;
    let references = assets.references.get(skill_id).ok_or("未知 Skill ID")?;
    let reference_path = reference_path
        .map(|path| -> Result<String, String> {
            let mut normalized_input = path.trim().replace('\\', "/");
            while let Some(rest) = normalized_input.strip_prefix("./") {
                normalized_input = rest.to_string();
            }
            let norm = validate_rel_path(&normalized_input)?;
            let norm = if norm.starts_with("references/") {
                norm
            } else {
                format!("references/{norm}")
            };
            if !references.contains(&norm) {
                return Err("未知 Skill 参考资料".into());
            }
            Ok(norm)
        })
        .transpose()?;
    let path = reference_path.as_deref().unwrap_or("SKILL.md");
    Ok(AgentSkillDoc {
        skill_id: skill_id.into(),
        content: assets
            .files
            .get(&format!("skills/{skill_id}/{path}"))
            .ok_or("Skill 文档缺失")?
            .clone(),
        reference_path,
        references: references.clone(),
    })
}
