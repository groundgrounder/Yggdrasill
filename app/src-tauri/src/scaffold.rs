use crate::error::AppError;
use crate::workspace::{absolute_write_target, atomic_write_bytes, display_clean_path, is_link};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

/// 与 `cli/init.mjs` 完全一致的 16 个项目目录。
pub const PROJECT_DIRECTORIES: [&str; 16] = [
    "世界书/设定",
    "世界书/角色",
    "世界书/历史/事件",
    "世界书/历史/事件串",
    "世界书/历史/开局方案",
    "世界书/世界概况",
    "世界书/扮演准则",
    "世界书/地点",
    "世界书/势力",
    "作者资料/通读/分卷",
    "作者资料/出处",
    "作者资料/暂存",
    "作者资料/候选",
    "作者资料/生成",
    "作者资料/归档",
    "来源资料",
];

/// 编译期直接从仓库 `defaults/设定/` 内嵌，与 `cli/init.mjs` 零漂移。
pub const DEFAULT_EVENT_CATEGORIES_YAML: &str =
    include_str!("../../../defaults/设定/事件分类.yaml");
pub const DEFAULT_VARIABLES_YAML: &str = include_str!("../../../defaults/设定/本局变量.yaml");

/// 与 `cli/init.mjs` 中 `MINIMAL_LIBRARIES` 逐字节一致。
pub const MINIMAL_LIBRARIES_YAML: &str = "地点:\n  分法: 按上下级\n  字段:\n    类型: {必填: true, 取值: [区域]}\n    概况: {必填: true, 形态: 文本}\n势力:\n  分法: 按种类\n  分级: [类型]\n  字段:\n    类型: {必填: true, 取值: [组织]}\n    概况: {必填: true, 形态: 文本}\n";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CalendarConfig {
    pub prefix: String,
    pub year_digits: u32,
    pub months: u32,
    pub days_per_month: u32,
}

impl Default for CalendarConfig {
    fn default() -> Self {
        Self {
            prefix: "纪元".to_string(),
            year_digits: 4,
            months: 12,
            days_per_month: 30,
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarConfigInput {
    pub prefix: Option<String>,
    pub year_digits: Option<u32>,
    pub months: Option<u32>,
    pub days_per_month: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectRequest {
    pub project_dir: String,
    #[serde(default)]
    pub calendar: Option<CalendarConfigInput>,
    #[serde(default)]
    pub force: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectResult {
    pub project_dir: String,
    pub worldbook_dir: String,
    pub calendar: CalendarConfig,
    pub created_dirs: Vec<String>,
    pub written_files: Vec<String>,
    pub summary: String,
}

pub fn validate_calendar(input: Option<&CalendarConfigInput>) -> Result<CalendarConfig, AppError> {
    let default = CalendarConfig::default();
    let cal = CalendarConfig {
        prefix: input
            .and_then(|c| c.prefix.clone())
            .unwrap_or(default.prefix),
        year_digits: input
            .and_then(|c| c.year_digits)
            .unwrap_or(default.year_digits),
        months: input.and_then(|c| c.months).unwrap_or(default.months),
        days_per_month: input
            .and_then(|c| c.days_per_month)
            .unwrap_or(default.days_per_month),
    };

    if cal.prefix.is_empty()
        || cal.prefix.trim() != cal.prefix
        || cal.prefix.contains('\n')
        || cal.prefix.contains('\r')
        || cal.prefix.contains('\0')
    {
        return Err(AppError::bad_request(
            "纪年前缀须为无首尾空白且不含换行的非空文本",
            "初始化.参数",
        ));
    }
    if !(1..=11).contains(&cal.year_digits) {
        return Err(AppError::bad_request(
            "年位数须为 1 至 11 之间的整数",
            "初始化.参数",
        ));
    }
    if !(1..=99).contains(&cal.months) {
        return Err(AppError::bad_request(
            "月数须为 1 至 99 之间的整数",
            "初始化.参数",
        ));
    }
    if !(1..=99).contains(&cal.days_per_month) {
        return Err(AppError::bad_request(
            "每月天数须为 1 至 99 之间的整数",
            "初始化.参数",
        ));
    }

    Ok(cal)
}

pub fn render_calendar_yaml(cal: &CalendarConfig) -> String {
    format!(
        "前缀: {}\n年位数: {}\n月数: {}\n每月天数: {}\n",
        cal.prefix, cal.year_digits, cal.months, cal.days_per_month
    )
}

fn check_no_symlink_in_chain(base: &Path, rel: &str) -> Result<PathBuf, AppError> {
    let mut cursor = base.to_path_buf();
    for seg in rel.split('/') {
        cursor.push(seg);
        if let Ok(meta) = fs::symlink_metadata(&cursor) {
            if is_link(&meta) {
                return Err(AppError::bad_request(
                    format!("目标路径包含符号链接，拒绝写入：{rel}"),
                    "path.symlink",
                ));
            }
        }
    }
    Ok(cursor)
}

/// 原生创建 Yggdrasill 世界书项目脚手架，与 `cli/init.mjs` 100% 逐字节等价。
pub fn create_project(req: &CreateProjectRequest) -> Result<CreateProjectResult, AppError> {
    let calendar = validate_calendar(req.calendar.as_ref())?;
    let force = req.force.unwrap_or(false);

    let resolved_target = absolute_write_target(req.project_dir.trim(), "初始化.路径")?;
    if resolved_target.parent().is_none() {
        return Err(AppError::bad_request(
            "项目目录不能是文件系统根目录",
            "初始化.路径",
        ));
    }

    // 校验目标路径若已存在必须是普通目录（拒绝普通文件与符号链接）
    match fs::symlink_metadata(&resolved_target) {
        Ok(meta) => {
            if is_link(&meta) || !meta.is_dir() {
                return Err(AppError::bad_request(
                    format!(
                        "目标已存在且不是目录：{}",
                        display_clean_path(&resolved_target)
                    ),
                    "初始化.路径",
                ));
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => {
            return Err(AppError::bad_request(
                format!("无法访问目标目录：{e}"),
                "初始化.路径",
            ));
        }
    }

    let calendar_yaml = render_calendar_yaml(&calendar);
    let scaffold_files: [(&str, &str); 4] = [
        ("世界书/设定/纪年.yaml", &calendar_yaml),
        ("世界书/设定/事件分类.yaml", DEFAULT_EVENT_CATEGORIES_YAML),
        ("世界书/设定/本局变量.yaml", DEFAULT_VARIABLES_YAML),
        ("世界书/设定/条目库.yaml", MINIMAL_LIBRARIES_YAML),
    ];

    // 未传 force 时预检全部 4 份脚手架文件：任一已存在即零写入拒绝
    let mut preexisting: Vec<&str> = Vec::new();
    for (rel, _) in &scaffold_files {
        let abs = check_no_symlink_in_chain(&resolved_target, rel)?;
        match fs::symlink_metadata(&abs) {
            Ok(_) => preexisting.push(*rel),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                return Err(AppError::bad_request(
                    format!("无法预检文件 {rel}：{e}"),
                    "初始化.路径",
                ));
            }
        }
    }

    if !preexisting.is_empty() && !force {
        return Err(AppError::bad_request(
            format!(
                "目标已有脚手架文件，未写入任何内容：{}",
                preexisting.join("、")
            ),
            "初始化.已存在",
        ));
    }

    // 先检查 16 个目录链无符号链接，再批量创建
    let mut created_dirs: Vec<String> = Vec::new();
    for dir_rel in PROJECT_DIRECTORIES {
        let abs = check_no_symlink_in_chain(&resolved_target, dir_rel)?;
        if fs::symlink_metadata(&abs).is_err() {
            created_dirs.push(dir_rel.to_string());
        }
        fs::create_dir_all(&abs).map_err(|e| {
            AppError::internal(format!("无法创建目录 {dir_rel}：{e}"), "初始化.路径")
        })?;
    }

    let real_target = fs::canonicalize(&resolved_target).unwrap_or(resolved_target);
    let mut written_files: Vec<String> = Vec::new();
    for (rel, content) in &scaffold_files {
        let abs = check_no_symlink_in_chain(&real_target, rel)?;
        atomic_write_bytes(&abs, content.as_bytes())?;
        written_files.push((*rel).to_string());
    }

    let summary = if preexisting.is_empty() {
        "全新创建；未跳过或覆盖任何已有文件".to_string()
    } else {
        format!(
            "--force 覆盖已存在的脚手架文件：{}；其他已有文件与目录保持原状",
            preexisting.join("、")
        )
    };

    Ok(CreateProjectResult {
        project_dir: display_clean_path(&real_target),
        worldbook_dir: display_clean_path(&real_target.join("世界书")),
        calendar,
        created_dirs,
        written_files,
        summary,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn rejects_relative_project_path() {
        let request = CreateProjectRequest {
            project_dir: "relative-project".into(),
            calendar: None,
            force: Some(true),
        };
        assert_eq!(create_project(&request).unwrap_err().code, "初始化.路径");
    }

    #[cfg(unix)]
    #[test]
    fn rejects_project_symlink_before_resolving_it() {
        use std::os::unix::fs::symlink;

        let tmp = TempDir::new().unwrap();
        let base = fs::canonicalize(tmp.path()).unwrap();
        let target = base.join("actual");
        let link = base.join("alias");
        fs::create_dir(&target).unwrap();
        symlink(&target, &link).unwrap();
        for raw in [link.clone(), link.join("child")] {
            let request = CreateProjectRequest {
                project_dir: raw.to_string_lossy().into_owned(),
                calendar: None,
                force: Some(true),
            };
            assert_eq!(create_project(&request).unwrap_err().code, "path.symlink");
        }
        assert_eq!(fs::read_dir(target).unwrap().count(), 0);
    }

    #[test]
    fn creates_exact_16_dirs_and_4_byte_identical_files() {
        let tmp = TempDir::new().expect("temp dir");
        let tmp_root = fs::canonicalize(tmp.path()).unwrap();
        let project = tmp_root.join("新世界书项目");

        let res = create_project(&CreateProjectRequest {
            project_dir: project.to_string_lossy().into_owned(),
            calendar: None,
            force: Some(false),
        })
        .expect("create project");

        assert_eq!(res.created_dirs.len(), 16);
        assert_eq!(res.written_files.len(), 4);
        assert_eq!(res.calendar, CalendarConfig::default());

        for dir_rel in PROJECT_DIRECTORIES {
            assert!(
                project.join(dir_rel).is_dir(),
                "缺少预期脚手架目录：{dir_rel}"
            );
        }

        // 与仓库根目录 defaults/设定/*.yaml 及 cli/init.mjs 逐字节比对
        let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
        let expected_event_cats = fs::read_to_string(repo_root.join("defaults/设定/事件分类.yaml"))
            .expect("read default");
        let expected_vars = fs::read_to_string(repo_root.join("defaults/设定/本局变量.yaml"))
            .expect("read default");
        let expected_calendar = "前缀: 纪元\n年位数: 4\n月数: 12\n每月天数: 30\n";

        assert_eq!(
            fs::read_to_string(project.join("世界书/设定/纪年.yaml")).unwrap(),
            expected_calendar
        );
        assert_eq!(
            fs::read_to_string(project.join("世界书/设定/事件分类.yaml")).unwrap(),
            expected_event_cats
        );
        assert_eq!(
            fs::read_to_string(project.join("世界书/设定/本局变量.yaml")).unwrap(),
            expected_vars
        );
        assert_eq!(
            fs::read_to_string(project.join("世界书/设定/条目库.yaml")).unwrap(),
            MINIMAL_LIBRARIES_YAML
        );
    }

    #[test]
    fn custom_calendar_and_invalid_calendar_rejected_with_zero_writes() {
        let tmp = TempDir::new().expect("temp dir");
        let tmp_root = fs::canonicalize(tmp.path()).unwrap();

        // 非法纪年参数一律零写入拒绝
        let bad_cases = [
            CalendarConfigInput {
                prefix: Some("".to_string()),
                ..Default::default()
            },
            CalendarConfigInput {
                prefix: Some(" 纪元".to_string()),
                ..Default::default()
            },
            CalendarConfigInput {
                year_digits: Some(0),
                ..Default::default()
            },
            CalendarConfigInput {
                year_digits: Some(12),
                ..Default::default()
            },
            CalendarConfigInput {
                months: Some(0),
                ..Default::default()
            },
            CalendarConfigInput {
                months: Some(100),
                ..Default::default()
            },
            CalendarConfigInput {
                days_per_month: Some(0),
                ..Default::default()
            },
            CalendarConfigInput {
                days_per_month: Some(100),
                ..Default::default()
            },
        ];

        for (idx, bad) in bad_cases.into_iter().enumerate() {
            let target = tmp_root.join(format!("bad-{idx}"));
            let err = create_project(&CreateProjectRequest {
                project_dir: target.to_string_lossy().into_owned(),
                calendar: Some(bad),
                force: Some(false),
            })
            .unwrap_err();
            assert_eq!(err.code, "初始化.参数");
            assert!(!target.exists(), "非法参数不应创建任何目录：{idx}");
        }

        // 合法自定义纪年
        let custom_dir = tmp_root.join("星历项目");
        let res = create_project(&CreateProjectRequest {
            project_dir: custom_dir.to_string_lossy().into_owned(),
            calendar: Some(CalendarConfigInput {
                prefix: Some("星历".to_string()),
                year_digits: Some(3),
                months: Some(10),
                days_per_month: Some(28),
            }),
            force: Some(false),
        })
        .expect("custom calendar");
        assert_eq!(res.calendar.prefix, "星历");
        assert_eq!(
            fs::read_to_string(custom_dir.join("世界书/设定/纪年.yaml")).unwrap(),
            "前缀: 星历\n年位数: 3\n月数: 10\n每月天数: 28\n"
        );
    }

    #[test]
    fn rejects_non_dir_target_and_preexisting_scaffold_without_force() {
        let tmp = TempDir::new().expect("temp dir");
        let tmp_root = fs::canonicalize(tmp.path()).unwrap();

        // 目标为普通文件时拒绝
        let regular_file = tmp_root.join("plain.txt");
        fs::write(&regular_file, "hello").expect("write file");
        let file_err = create_project(&CreateProjectRequest {
            project_dir: regular_file.to_string_lossy().into_owned(),
            calendar: None,
            force: Some(false),
        })
        .unwrap_err();
        assert_eq!(file_err.code, "初始化.路径");
        assert_eq!(fs::read_to_string(&regular_file).unwrap(), "hello");

        // 已有任一脚手架文件且未传 force 时零写入拒绝
        let existing_dir = tmp_root.join("已有项目");
        fs::create_dir_all(existing_dir.join("世界书/设定")).expect("mkdir");
        let cal_path = existing_dir.join("世界书/设定/纪年.yaml");
        fs::write(
            &cal_path,
            "前缀: 自定义旧版\n年位数: 4\n月数: 12\n每月天数: 30\n",
        )
        .expect("seed existing");

        let exists_err = create_project(&CreateProjectRequest {
            project_dir: existing_dir.to_string_lossy().into_owned(),
            calendar: None,
            force: Some(false),
        })
        .unwrap_err();
        assert_eq!(exists_err.code, "初始化.已存在");
        assert!(
            !existing_dir.join("世界书/设定/条目库.yaml").exists(),
            "预检拒绝后不得写入半套文件"
        );
        assert!(
            !existing_dir.join("来源资料").exists(),
            "预检拒绝后不得新建其他目录"
        );
        assert!(
            fs::read_to_string(&cal_path)
                .unwrap()
                .contains("自定义旧版"),
            "原有文件必须保持原状"
        );

        // force = true 允许覆盖 4 份脚手架文件并保留用户已有文件
        let user_note = existing_dir.join("我的笔记.txt");
        fs::write(&user_note, "keep me").expect("write user note");
        let forced = create_project(&CreateProjectRequest {
            project_dir: existing_dir.to_string_lossy().into_owned(),
            calendar: None,
            force: Some(true),
        })
        .expect("force create");
        assert_eq!(forced.written_files.len(), 4);
        assert_eq!(fs::read_to_string(&user_note).unwrap(), "keep me");
        assert!(fs::read_to_string(&cal_path)
            .unwrap()
            .contains("前缀: 纪元"));
    }
}
