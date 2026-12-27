import 'dart:convert';

import '../bridge/ygg_bridge.dart';

class AgentExtensionSkillItem {
  const AgentExtensionSkillItem({
    required this.id,
    required this.category,
    required this.displayName,
    required this.summary,
    required this.optional,
    required this.source,
    required this.overridden,
    required this.overrideActive,
    required this.officialUpdated,
    required this.references,
    this.baseTag,
  });

  factory AgentExtensionSkillItem.fromJson(Map<String, dynamic> map) {
    return AgentExtensionSkillItem(
      id: (map['id'] ?? '').toString(),
      category: (map['category'] ?? '').toString(),
      displayName: (map['display_name'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      optional: map['optional'] == true,
      source: (map['source'] ?? 'builtin').toString(),
      overridden: map['overridden'] == true,
      overrideActive: map['override_active'] == true,
      officialUpdated: map['official_updated'] == true,
      references: (map['references'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(growable: false),
      baseTag: map['base_tag']?.toString(),
    );
  }

  final String id;
  final String category;
  final String displayName;
  final String summary;
  final bool optional;
  final String source; // 'builtin' | 'custom'
  final bool overridden;
  final bool overrideActive;
  final bool officialUpdated;
  final List<String> references;
  final String? baseTag;

  bool get isBuiltin => source == 'builtin';
  bool get isCustom => source == 'custom';

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'category': category,
    'display_name': displayName,
    'summary': summary,
    'optional': optional,
    'source': source,
    'overridden': overridden,
    'override_active': overrideActive,
    'official_updated': officialUpdated,
    'references': references,
    'base_tag': baseTag,
  };
}

class AgentExtensionsOverview {
  const AgentExtensionsOverview({
    required this.allowEditBuiltinSkills,
    required this.tag,
    required this.commit,
    required this.bundleSha256,
    required this.categories,
    required this.skills,
  });

  factory AgentExtensionsOverview.fromJson(String raw) {
    final map = jsonDecode(raw) as Map<String, dynamic>;
    final categories =
        (map['categories'] as List<dynamic>? ?? const <dynamic>[])
            .whereType<Map<dynamic, dynamic>>()
            .map((rawCat) {
              final c = Map<String, dynamic>.from(rawCat);
              return AgentSkillCategory(
                id: (c['id'] ?? '').toString(),
                displayName: (c['display_name'] ?? '').toString(),
                description: (c['description'] ?? '').toString(),
                optional: c['optional'] == true,
              );
            })
            .toList(growable: false);
    final skills = (map['skills'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (rawSkill) => AgentExtensionSkillItem.fromJson(
            Map<String, dynamic>.from(rawSkill),
          ),
        )
        .toList(growable: false);
    return AgentExtensionsOverview(
      allowEditBuiltinSkills: map['allow_edit_builtin_skills'] == true,
      tag: (map['tag'] ?? '').toString(),
      commit: (map['commit'] ?? '').toString(),
      bundleSha256: (map['bundle_sha256'] ?? '').toString(),
      categories: categories,
      skills: skills,
    );
  }

  factory AgentExtensionsOverview.fromBuiltinCatalog(
    AgentSkillsCatalog catalog, {
    bool allowEditBuiltinSkills = false,
  }) {
    final visibleCategories = catalog.categories
        .where((c) => c.id != 'play')
        .toList(growable: false);
    final visibleSkills = catalog.skills
        .where((s) => s.id != 'ygg-play')
        .map(
          (s) => AgentExtensionSkillItem(
            id: s.id,
            category: s.category,
            displayName: s.displayName,
            summary: s.summary,
            optional: s.optional,
            source: 'builtin',
            overridden: false,
            overrideActive: false,
            officialUpdated: false,
            references: const <String>[],
          ),
        )
        .toList(growable: false);
    return AgentExtensionsOverview(
      allowEditBuiltinSkills: allowEditBuiltinSkills,
      tag: catalog.tag,
      commit: catalog.commit,
      bundleSha256: catalog.bundleSha256,
      categories: <AgentSkillCategory>[
        const AgentSkillCategory(
          id: 'custom',
          displayName: '',
          description: '',
          optional: false,
        ),
        ...visibleCategories,
      ],
      skills: visibleSkills,
    );
  }

  final bool allowEditBuiltinSkills;
  final String tag;
  final String commit;
  final String bundleSha256;
  final List<AgentSkillCategory> categories;
  final List<AgentExtensionSkillItem> skills;

  String toJson() => jsonEncode(<String, dynamic>{
    'allow_edit_builtin_skills': allowEditBuiltinSkills,
    'tag': tag,
    'commit': commit,
    'bundle_sha256': bundleSha256,
    'categories': categories
        .map(
          (c) => <String, dynamic>{
            'id': c.id,
            'display_name': c.displayName,
            'description': c.description,
            'optional': c.optional,
          },
        )
        .toList(growable: false),
    'skills': skills.map((s) => s.toJson()).toList(growable: false),
  });
}

class AgentSkillFileView {
  const AgentSkillFileView({
    required this.skillId,
    required this.source,
    required this.path,
    required this.referencePath,
    required this.content,
    required this.references,
    required this.overridden,
    required this.overrideActive,
    required this.officialUpdated,
    required this.allowEditBuiltinSkills,
    required this.isOfficialView,
    this.baseTag,
  });

  factory AgentSkillFileView.fromJson(String raw) {
    final map = jsonDecode(raw) as Map<String, dynamic>;
    return AgentSkillFileView(
      skillId: (map['skill_id'] ?? '').toString(),
      source: (map['source'] ?? 'builtin').toString(),
      path: (map['path'] ?? 'SKILL.md').toString(),
      referencePath: map['reference_path']?.toString(),
      content: (map['content'] ?? '').toString(),
      references: (map['references'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(growable: false),
      overridden: map['overridden'] == true,
      overrideActive: map['override_active'] == true,
      officialUpdated: map['official_updated'] == true,
      allowEditBuiltinSkills: map['allow_edit_builtin_skills'] == true,
      isOfficialView: map['is_official_view'] == true,
      baseTag: map['base_tag']?.toString(),
    );
  }

  final String skillId;
  final String source;
  final String path;
  final String? referencePath;
  final String content;
  final List<String> references;
  final bool overridden;
  final bool overrideActive;
  final bool officialUpdated;
  final bool allowEditBuiltinSkills;
  final bool isOfficialView;
  final String? baseTag;

  bool get isBuiltin => source == 'builtin';
  bool get isCustom => source == 'custom';
}

class AgentSkillImportResult {
  const AgentSkillImportResult({
    required this.skillId,
    required this.displayName,
    required this.summary,
    required this.fileCount,
    required this.referencesCount,
    required this.skippedCount,
    required this.skippedFiles,
    required this.overwritten,
  });

  factory AgentSkillImportResult.fromJson(String raw) {
    final map = jsonDecode(raw) as Map<String, dynamic>;
    return AgentSkillImportResult(
      skillId: (map['skill_id'] ?? '').toString(),
      displayName: (map['display_name'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      fileCount: (map['file_count'] as num?)?.toInt() ?? 0,
      referencesCount: (map['references_count'] as num?)?.toInt() ?? 0,
      skippedCount: (map['skipped_count'] as num?)?.toInt() ?? 0,
      skippedFiles: (map['skipped_files'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(growable: false),
      overwritten: map['overwritten'] == true,
    );
  }

  final String skillId;
  final String displayName;
  final String summary;
  final int fileCount;
  final int referencesCount;
  final int skippedCount;
  final List<String> skippedFiles;
  final bool overwritten;
}

class AgentInstructionsSnapshot {
  const AgentInstructionsSnapshot({
    required this.globalContent,
    required this.globalBytes,
    required this.projectContent,
    required this.projectBytes,
    required this.maxPromptBytes,
  });

  factory AgentInstructionsSnapshot.fromJson(String raw) {
    final map = jsonDecode(raw) as Map<String, dynamic>;
    return AgentInstructionsSnapshot(
      globalContent: (map['global_content'] ?? '').toString(),
      globalBytes: (map['global_bytes'] as num?)?.toInt() ?? 0,
      projectContent: map['project_content']?.toString(),
      projectBytes: (map['project_bytes'] as num?)?.toInt() ?? 0,
      maxPromptBytes: (map['max_prompt_bytes'] as num?)?.toInt() ?? 16384,
    );
  }

  final String globalContent;
  final int globalBytes;
  final String? projectContent;
  final int projectBytes;
  final int maxPromptBytes;
}
