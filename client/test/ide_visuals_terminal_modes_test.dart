import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/ide/ide_shell_page.dart';
import 'package:yggdrasill_client/features/ide/ide_terminal_dock.dart';
import 'package:yggdrasill_client/features/ide/ide_yaml_editor.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_context_preview.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_relation_graph.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_what_if_panel.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_world_tree_canvas.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/models/ide_visual_models.dart';
import 'package:yggdrasill_client/models/norms_models.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';

import 'ide_gateway_stub_mixin.dart';

class _Wave4BTestGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _Wave4BTestGateway({this.largeContextFixture = false}) {
    files['世界书/历史/事件/桃园结义/事件.txt'] = '''事件ID: 桃园结义
事件标题: 桃园三结义
事件概要: 刘备、关羽、张飞在涿县桃园焚香结拜。
主类型: 关系
核心参与者:
  - 刘备
  - 关羽
默认分支: 结义
''';
    files['世界书/角色/刘备/角色组.yaml'] = '''显示名: 刘备
角色包: 蜀汉
分类: 主角
默认启用: true
初始所在: 涿县
档案:
  - 档案ID: 刘备·初起
    默认: true
  - 档案ID: 刘备·征讨
    前置档案: 刘备·初起
''';
    files['卡面.yaml'] = '''卡ID: yggdrasill.sanguo.test
卡版本: 1.0.0
名称: 三国演义
描述: 东汉末年群雄并起。
''';
  }

  final Map<String, String> files = <String, String>{};
  final List<String> spawnedSessionIds = <String>[];
  final List<(String, String)> writtenTerminalData = <(String, String)>[];
  final List<String> killedSessionIds = <String>[];
  final Map<String, StreamController<TerminalOutputEvent>> terminalStreams =
      <String, StreamController<TerminalOutputEvent>>{};
  final List<bool> prepareLocalReloadFlags = <bool>[];
  int whatIfCallCount = 0;
  int contextPreviewCallCount = 0;
  bool lastContextBookkeeping = false;
  final bool largeContextFixture;
  Map<String, dynamic>? lastContextOptions;

  void disposeStreams() {
    for (final c in terminalStreams.values) {
      c.close();
    }
    terminalStreams.clear();
  }

  IdeWorkspaceSnapshot buildSnapshot() {
    final nodes = files.keys
        .map(
          (p) => IdeFileNode(
            path: p,
            name: p.split('/').last,
            section: p.startsWith('世界书/') ? '世界书' : p,
            isDir: false,
            size: files[p]!.length,
            fingerprint: 'fp:${files[p]!.length}',
          ),
        )
        .toList();
    return IdeWorkspaceSnapshot(
      rootPath: '/virtual/sanguo',
      title: '三国演义',
      fileCount: files.length,
      nodes: nodes,
      files: Map<String, String>.from(files),
      fingerprints: <String, String>{
        for (final e in files.entries) e.key: 'fp:${e.value.length}',
      },
      recentProjects: const <RecentLocalProject>[],
    );
  }

  @override
  Future<String> normsParseStPreset({
    String? sourcePath,
    String? fileName,
    Uint8List? rawBytes,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'enabledEntries': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': 'wb-entry-1',
        'name': '工作台直导条目',
        'role': 'system',
        'enabled': true,
        'orderIndex': 0,
        'cleanedContent': '不用破折号。',
        'charCount': 6,
        'preview': '不用破折号。',
        'categoryHint': '文本规范',
        'defaultSelected': true,
        'flags': <String, bool>{},
      },
    ],
    'disabledEntries': const <dynamic>[],
    'filteredEntries': const <dynamic>[],
    'filteredBreakdown': const <String, int>{},
    'sampling': const <String, dynamic>{},
    'summary': <String, dynamic>{
      'sourceName': 'wb-preset',
      'totalPrompts': 1,
      'enabledCount': 1,
      'disabledCount': 0,
      'filteredCount': 0,
      'enabledTotalChars': 6,
      'unwrappedVarCount': 0,
      'hasExtensions': false,
      'regexScriptCount': 0,
      'strippedExtensionsBytes': 0,
      'warnings': const <String>[],
    },
  });

  @override
  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'diagnostics': <Map<String, Object?>>[
        <String, Object?>{
          'id': 'diag-1',
          'severity': 'hint',
          'levelLabel': '提示',
          'file': '世界书/历史/事件/桃园结义/事件.txt',
          'line': 3,
          'rule': '事件.概要建议',
          'message': '可补充更多桃园环境细节',
          'snippet': '事件概要: 刘备、关羽、张飞在涿县桃园焚香结拜。',
        },
      ],
      'symbols': const <Object>[],
      'references': const <Object>[],
      'summary': <String, Object?>{
        'fileCount': files.length,
        'errorCount': 0,
        'warningCount': 0,
        'hintCount': 1,
        'worldbookHash': 'hash-4b',
      },
    });
  }

  @override
  Future<String> ideBuildWorldVisuals({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'meta': <String, Object?>{
        'defaultWorldlineId': '正史线',
        'worldlines': <Map<String, Object?>>[
          <String, Object?>{
            'id': '正史线',
            'name': '正史线',
            'isDefault': true,
            'summary': '汉末正史主线',
            'file': '世界书/历史/世界线/正史线.yaml',
          },
        ],
        'openingPlans': <Map<String, Object?>>[
          <String, Object?>{
            'id': largeContextFixture ? '榜前长叹' : '涿县起兵',
            'worldline': '正史线',
            'startTime': '汉末0184年02月01日',
            'summary': '自涿县桃园启程',
            'file': '世界书/历史/开局方案/涿县起兵.yaml',
          },
        ],
        'locations': <Map<String, Object?>>[
          if (largeContextFixture)
            for (var i = 0; i < 44; i++) {'id': 'loc-$i', 'name': '地点 $i'},
          <String, Object?>{'id': '涿县', 'name': '涿县'},
          if (largeContextFixture)
            for (var i = 44; i < 54; i++) {'id': 'loc-$i', 'name': '地点 $i'},
        ],
      },
      'worldTree': <String, Object?>{
        'worldlines': <Map<String, Object?>>[
          <String, Object?>{
            'id': '正史线',
            'name': '正史线',
            'isDefault': true,
            'summary': '汉末正史主线',
            'file': '世界书/历史/世界线/正史线.yaml',
          },
        ],
        'chains': const <Object>[],
        'nodes': <Map<String, Object?>>[
          <String, Object?>{
            'id': '桃园结义',
            'title': '桃园三结义',
            'summary': '刘备、关羽、张飞在涿县桃园焚香结拜。',
            'chainId': '起兵线',
            'worldlines': <String>['正史线'],
            'earliest': '汉末0184年02月01日',
            'latest': '汉末0184年02月15日',
            'mainType': '关系',
            'confirmationPolicy': '条件确认',
            'isDynamic': false,
            'reachable': true,
            'defaultBranch': '结义',
            'branches': <Map<String, Object?>>[
              <String, Object?>{
                'id': '结义',
                'result': '三人结为异姓兄弟',
                'condition': '',
              },
              <String, Object?>{
                'id': '各奔前程',
                'result': '未能同行起兵',
                'condition': '',
              },
            ],
            'participants': <String>['刘备', '关羽'],
            'locations': <String>['涿县'],
            'tags': <String>['结义'],
            'file': '世界书/历史/事件/桃园结义/事件.txt',
            'line': 2,
            'column': 0,
            'row': 0,
          },
          <String, Object?>{
            'id': '大兴山首战',
            'title': '大兴山破贼',
            'summary': '义军初战大破程远志部。',
            'chainId': '起兵线',
            'worldlines': <String>['正史线'],
            'earliest': '汉末0184年03月01日',
            'latest': '汉末0184年03月10日',
            'mainType': '世界',
            'confirmationPolicy': '自动确认',
            'isDynamic': false,
            'reachable': true,
            'defaultBranch': '大胜',
            'branches': <Map<String, Object?>>[
              <String, Object?>{'id': '大胜', 'result': '斩将夺旗', 'condition': ''},
            ],
            'participants': <String>['刘备'],
            'locations': <String>['涿县'],
            'tags': <String>['战斗'],
            'file': '世界书/历史/事件/桃园结义/事件.txt',
            'line': 1,
            'column': 1,
            'row': 0,
          },
        ],
        'edges': <Map<String, Object?>>[
          <String, Object?>{
            'from': '桃园结义',
            'to': '大兴山首战',
            'kind': 'prereq',
            'label': '前置',
            'negative': false,
          },
        ],
        'maxColumn': 1,
        'maxRow': 0,
      },
      'relationGraph': <String, Object?>{
        'nodes': <Map<String, Object?>>[
          <String, Object?>{
            'id': 'group:刘备',
            'entityId': '刘备',
            'type': 'group',
            'label': '刘备',
            'subtitle': '蜀汉 · 主角',
            'category': '主角',
            'pack': '蜀汉',
            'file': '世界书/角色/刘备/角色组.yaml',
            'line': 1,
            'degree': 2,
            'x': 520,
            'y': 420,
          },
          <String, Object?>{
            'id': 'group:关羽',
            'entityId': '关羽',
            'type': 'group',
            'label': '关羽',
            'subtitle': '蜀汉 · 主角',
            'category': '主角',
            'pack': '蜀汉',
            'file': '世界书/角色/刘备/角色组.yaml',
            'line': 1,
            'degree': 1,
            'x': 760,
            'y': 420,
          },
          <String, Object?>{
            'id': 'location:涿县',
            'entityId': '涿县',
            'type': 'location',
            'label': '涿县',
            'subtitle': '幽州重镇',
            'category': '城镇',
            'pack': '',
            'file': '卡面.yaml',
            'line': 1,
            'degree': 1,
            'x': 640,
            'y': 620,
          },
        ],
        'edges': <Map<String, Object?>>[
          <String, Object?>{
            'id': 're-1',
            'from': 'group:刘备',
            'to': 'group:关羽',
            'relationType': 'character_relation',
            'label': '结义兄弟',
            'directed': true,
            'file': '世界书/角色/刘备/角色组.yaml',
            'line': 1,
          },
          <String, Object?>{
            'id': 're-2',
            'from': 'group:刘备',
            'to': 'location:涿县',
            'relationType': 'affiliation',
            'label': '初始所在',
            'directed': true,
            'file': '世界书/角色/刘备/角色组.yaml',
            'line': 1,
          },
        ],
      },
      'characterProfiles': <Map<String, Object?>>[
        if (largeContextFixture) ...[
          for (var i = 0; i < 24; i++)
            {'groupId': 'role-$i', 'displayName': '角色 $i'},
          {
            'groupId': '张飞',
            'displayName': '张飞',
            'aliases': ['张益德', 'Yide'],
          },
          for (var i = 24; i < 32; i++)
            {'groupId': 'role-$i', 'displayName': '角色 $i'},
        ],
        <String, Object?>{
          'groupId': '刘备',
          'displayName': '刘备',
          'aliases': <String>['刘玄德'],
          'pack': '蜀汉',
          'category': '主角',
          'defaultEnabled': true,
          'initialLocation': '涿县',
          'hasGroupBasicInfo': true,
          'groupBasicInfoFile': '世界书/角色/刘备/角色组.yaml',
          'groupBasicSummary': <Map<String, Object?>>[
            <String, Object?>{'key': '姓名', 'value': '刘备'},
            <String, Object?>{'key': '出身', 'value': '中山靖王之后'},
          ],
          'versions': <Map<String, Object?>>[
            <String, Object?>{
              'id': '正史',
              'displayName': '正史版',
              'description': '演义主线版本',
              'defaultProfile': '刘备·初起',
            },
          ],
          'profiles': <Map<String, Object?>>[
            <String, Object?>{
              'profileId': '刘备·初起',
              'isDefault': true,
              'versionId': '正史',
              'applicableCondition': '',
              'predecessorId': '',
              'isOverride': false,
              'file': '世界书/角色/刘备/角色组.yaml',
              'line': 6,
              'effectiveBasicSummary': <Map<String, Object?>>[
                <String, Object?>{'key': '姓名', 'value': '刘备'},
              ],
              'impression': <String, Object?>{
                'coreIdentity': <String>['仁厚弘毅的义军首领'],
                'principles': const <String>[],
                'values': const <String>[],
                'forbidden': const <String>[],
              },
              'inheritedAbilities': <Map<String, Object?>>[
                <String, Object?>{
                  'dimension': '统率',
                  'summary': '聚众募兵',
                  'inheritedFrom': '刘备·初起',
                },
              ],
              'deltaFromPrevious': const <Object>[],
            },
            <String, Object?>{
              'profileId': '刘备·征讨',
              'isDefault': false,
              'versionId': '正史',
              'applicableCondition': '事件确认: 桃园结义',
              'predecessorId': '刘备·初起',
              'isOverride': true,
              'file': '世界书/角色/刘备/角色组.yaml',
              'line': 8,
              'effectiveBasicSummary': <Map<String, Object?>>[
                <String, Object?>{'key': '姓名', 'value': '刘备'},
                <String, Object?>{'key': '职位', 'value': '义军都尉'},
              ],
              'impression': <String, Object?>{
                'coreIdentity': <String>['率部平黄巾的仁义之师主帅'],
                'principles': const <String>[],
                'values': const <String>[],
                'forbidden': const <String>[],
              },
              'inheritedAbilities': <Map<String, Object?>>[
                <String, Object?>{
                  'dimension': '统率',
                  'summary': '聚众募兵 · 临阵鼓舞',
                  'inheritedFrom': '刘备·初起',
                },
              ],
              'deltaFromPrevious': <Map<String, Object?>>[
                <String, Object?>{
                  'field': '职位',
                  'kind': 'added',
                  'before': '',
                  'after': '义军都尉',
                },
              ],
            },
          ],
          'file': '世界书/角色/刘备/角色组.yaml',
          'line': 1,
        },
      ],
    });
  }

  @override
  Future<String> ideRunWhatIf({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    whatIfCallCount++;
    final opts = jsonDecode(optionsJson) as Map<String, dynamic>;
    final excluded = (opts['excludedEvents'] as List<dynamic>? ?? const <dynamic>[])
        .map((e) => e.toString())
        .toList();
    return jsonEncode(<String, Object?>{
      'ok': true,
      'input': <String, Object?>{
        'worldline': '正史线',
        'plan': '',
        'axisEnd': '汉末0185年',
        'excludedEvents': excluded,
        'branches': const <Object>[],
        'disabledGroups': const <Object>[],
      },
      'summary': <String, Object?>{
        'removedCount': excluded.isEmpty ? 0 : 2,
        'addedCount': 0,
        'branchChangedCount': 0,
        'stoppedChainCount': 0,
        'affectedCharacterCount': excluded.isEmpty ? 0 : 1,
        'anomalyCount': 0,
      },
      'removed': excluded.isEmpty
          ? const <Object>[]
          : <Map<String, Object?>>[
              <String, Object?>{
                'id': '桃园结义',
                'title': '桃园三结义',
                'summary': '被手动排除',
                'earliest': '汉末0184年02月01日',
                'mainType': '关系',
                'chainId': '起兵线',
                'reason': '手动排除',
                'file': '世界书/历史/事件/桃园结义/事件.txt',
                'line': 2,
              },
              <String, Object?>{
                'id': '大兴山首战',
                'title': '大兴山破贼',
                'summary': '因前置未发生而级联阻断',
                'earliest': '汉末0184年03月01日',
                'mainType': '世界',
                'chainId': '起兵线',
                'reason': '前置因果级联阻断',
                'file': '世界书/历史/事件/桃园结义/事件.txt',
                'line': 1,
              },
            ],
      'added': const <Object>[],
      'branchChanged': const <Object>[],
      'statusChanged': const <Object>[],
      'affectedCharacters': excluded.isEmpty
          ? const <Object>[]
          : <Map<String, Object?>>[
              <String, Object?>{
                'groupId': '刘备',
                'displayName': '刘备',
                'reasons': <String>['参与事件未发生'],
                'events': <String>['桃园结义'],
                'file': '世界书/角色/刘备/角色组.yaml',
                'line': 1,
              },
            ],
      'anomalies': const <Object>[],
    });
  }

  @override
  Future<String> idePreviewContext({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    contextPreviewCallCount++;
    final opts = jsonDecode(optionsJson) as Map<String, dynamic>;
    lastContextOptions = opts;
    lastContextBookkeeping = opts['bookkeeping'] == true;
    return jsonEncode(<String, Object?>{
      'ok': true,
      'input': <String, Object?>{
        'worldline': '正史线',
        'plan': '',
        'time': '汉末0184年02月01日',
        'location': '涿县',
        'scene': '涿县',
        'presentGroups': const <String>['刘备'],
        'bookkeeping': lastContextBookkeeping,
        'messages': <String>[(opts['inputText'] ?? '').toString()],
      },
      'totalChars': lastContextBookkeeping ? 4280 : 3120,
      'sections': <Map<String, Object?>>[
        <String, Object?>{'tag': '协议', 'chars': 1620, 'ratio': 0.5192},
        <String, Object?>{'tag': '世界状态', 'chars': 860, 'ratio': 0.2756},
        <String, Object?>{'tag': '在场角色', 'chars': 640, 'ratio': 0.2051},
      ],
      'budget': const <String, Object?>{},
      'hitEvents': <String, Object?>{
        'experienced': <Map<String, Object?>>[
          <String, Object?>{
            'id': '桃园结义',
            'title': '桃园三结义',
            'reason': '已确认事件',
            'chars': 210,
            'file': '世界书/历史/事件/桃园结义/事件.txt',
            'line': 2,
          },
        ],
        'candidates': const <Object>[],
      },
      'hitCharacters': <Map<String, Object?>>[
        <String, Object?>{
          'groupId': '刘备',
          'displayName': '刘备',
          'form': '完整',
          'chars': 640,
          'file': '世界书/角色/刘备/角色组.yaml',
          'line': 1,
        },
      ],
      'hitEntries': <Object>[
        if (largeContextFixture)
          for (var i = 1; i <= 27; i++)
            {
              'id': '命中条目 $i',
              'library': '地点',
              'chars': 0,
              'file': '世界书/地点/条目$i.txt',
              'line': i,
            },
      ],
      'mentions': const <Object>[],
      'anomalies': const <Object>[],
      'rendered':
          '<协议>规则正文</协议>\n<世界状态>当前时间：汉末0184年02月01日</世界状态>',
    });
  }

  @override
  Stream<TerminalOutputEvent> terminalSpawn({
    required String sessionId,
    required String cwd,
    required int cols,
    required int rows,
    String? shellOverride,
  }) {
    spawnedSessionIds.add(sessionId);
    final ctrl = StreamController<TerminalOutputEvent>.broadcast();
    terminalStreams[sessionId] = ctrl;
    Future<void>.microtask(() {
      if (!ctrl.isClosed) {
        ctrl.add(
          TerminalOutputEvent(
            sessionId: sessionId,
            kind: TerminalOutputEventKind.output,
            data: 'ygg-shell($sessionId)> ready\r\n',
          ),
        );
      }
    });
    return ctrl.stream;
  }

  @override
  Future<void> terminalWrite({
    required String sessionId,
    required String data,
  }) async {
    writtenTerminalData.add((sessionId, data));
    final ctrl = terminalStreams[sessionId];
    if (ctrl != null && !ctrl.isClosed) {
      ctrl.add(
        TerminalOutputEvent(
          sessionId: sessionId,
          kind: TerminalOutputEventKind.output,
          data: data,
        ),
      );
    }
  }

  @override
  Future<bool> terminalKill({required String sessionId}) async {
    killedSessionIds.add(sessionId);
    await terminalStreams.remove(sessionId)?.close();
    return true;
  }

  @override
  Future<String> workspacePrepareLocalPlaySession({
    required String appDataDir,
    required String rootPath,
    bool reloadWorldbook = false,
  }) async {
    prepareLocalReloadFlags.add(reloadWorldbook);
    return jsonEncode(<String, Object?>{
      'ok': true,
      'worldId': 'local-deadbeef01234567',
      'rootPath': rootPath,
      'reloaded': reloadWorldbook,
      'fileCount': files.length,
      'title': '三国演义',
      'session': const <String, Object?>{},
    });
  }

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async {
    return jsonEncode(<String, Object?>{
      'meta': <String, Object?>{
        'id': worldId,
        'title': '三国演义',
        'subtitle': '本地项目试玩',
        'source_type': 'local_ide',
        'created_at': '2026-12-07T00:00:00Z',
        'updated_at': '2026-12-07T00:00:00Z',
        'active_save_id': 'save-1',
        'current_floor': 0,
        'current_time': '汉末0184年02月01日',
        'current_location': '涿县',
        'worldline': '正史线',
        'pending_growth_count': 0,
        'has_origin_card': false,
        'novel_chapter_count': 1,
      },
      'save': <String, Object?>{
        'save_id': 'save-1',
        'name': '本地试玩存档',
        'session': <String, Object?>{'currentFloor': 0},
        'state': <String, Object?>{
          '世界': <String, Object?>{
            '当前时间': '汉末0184年02月01日',
            '当前地点': <String, Object?>{'地标': '涿县', '场景': '桃园'},
          },
          '开局': <String, Object?>{'世界线': '正史线'},
          '角色': const <String, Object?>{},
        },
        'floors': <Map<String, Object?>>[
          <String, Object?>{
            'floor': 0,
            'input': '',
            'narration': '春风拂过涿县桃园，海棠初绽。',
            'time': '汉末0184年02月01日',
            'location': '涿县 · 桃园',
          },
        ],
        'chat_lines': const <Object>[],
        'growth_inbox': const <Object>[],
        'updated_at': '2026-12-07T00:00:00Z',
      },
      'saves': const <Object>[],
    });
  }

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) async {
    return jsonEncode(<String, Object?>{
      'world_id': worldId,
      'world_title': '三国演义',
      'manifest': <String, Object?>{
        'book_title': '三国演义·本地手稿',
        'author_note': '',
        'default_style': '温润白描',
        'updated_at': '2026-12-07T00:00:00Z',
        'chapters': <Map<String, Object?>>[
          <String, Object?>{
            'id': 'ch-1',
            'title': '第一回 · 宴桃园豪杰三结义',
            'branch_id': 'main',
            'order': 0,
            'status': 'draft',
            'anchor': <String, Object?>{
              'worldline_id': '正史线',
              'anchor_time': '汉末0184年02月01日',
              'scene_outline': '桃园焚香立誓',
            },
            'word_count': 24,
            'updated_at': '2026-12-07T00:00:00Z',
          },
        ],
      },
      'branches': const <Object>[],
      'active_chapter_id': 'ch-1',
      'active_content': '话说天下大势，分久必合，合久必分。',
    });
  }

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'worldlines': const <Object>[],
      'events': const <Object>[],
      'characters': const <Object>[],
      'locations': const <Object>[],
      'settings': const <Object>[],
    });
  }

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async =>
      const <WorldMeta>[];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _wrapTestApp(Widget child) {
  return MaterialApp(
    theme: YggTheme.light(),
    locale: const Locale('zh'),
    localizationsDelegates: AppLocalizations.localizationsDelegates,
    supportedLocales: AppLocalizations.supportedLocales,
    home: child,
  );
}

void main() {
  for (final size in [
    const Size(1100, 800),
    const Size(480, 720),
    const Size(300, 720),
  ]) {
    testWidgets(
      'Context preview filters the full catalog and opens all hits at $size',
      (tester) async {
        await tester.binding.setSurfaceSize(size);
        addTearDown(() => tester.binding.setSurfaceSize(null));
        final gateway = _Wave4BTestGateway(largeContextFixture: true);
        final visuals = IdeWorldVisualsModel.parse(
          await gateway.ideBuildWorldVisuals(
            filesJson: jsonEncode(gateway.files),
          ),
        );
        final opened = <(String, int)>[];
        await tester.pumpWidget(
          _wrapTestApp(
            Scaffold(
              body: IdeContextPreviewPanel(
                gateway: gateway,
                visuals: visuals,
                filesProvider: () => gateway.files,
                onOpenSource: (file, line) => opened.add((file, line)),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(visuals.locations.length, greaterThan(50));
        expect(visuals.characterProfiles.length, greaterThan(30));

        await tester.tap(find.text('默认（不指定方案）'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('榜前长叹').last);
        await tester.pumpAndSettle();

        final locationFilter = find.byKey(
          const Key('ide-ctx-location-filter-input'),
        );
        await tester.ensureVisible(locationFilter);
        await tester.enterText(locationFilter, '涿县');
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('ide-ctx-location-menu')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('ide-ctx-location-涿县')));
        await tester.pumpAndSettle();

        final roleFilter = find.byKey(const Key('ide-ctx-char-filter-input'));
        await tester.ensureVisible(roleFilter);
        await tester.enterText(roleFilter, 'YIDE');
        await tester.pumpAndSettle();
        final zhang = find.byKey(const Key('ide-ctx-char-chip-张飞'));
        await tester.ensureVisible(zhang);
        await tester.tap(zhang);
        await tester.pumpAndSettle();
        await tester.enterText(roleFilter, '刘玄德');
        await tester.pumpAndSettle();
        expect(tester.widget<FilterChip>(zhang).selected, isTrue);
        final liu = find.byKey(const Key('ide-ctx-char-chip-刘备'));
        await tester.ensureVisible(liu);
        await tester.tap(liu);
        await tester.pumpAndSettle();
        await tester.enterText(roleFilter, '无匹配角色');
        await tester.pumpAndSettle();
        expect(find.text('没有匹配项'), findsOneWidget);
        expect(tester.widget<FilterChip>(liu).selected, isTrue);
        await tester.tap(find.byKey(const Key('ide-ctx-run-btn')));
        await tester.pumpAndSettle();
        expect(gateway.lastContextOptions?['plan'], '榜前长叹');
        expect(gateway.lastContextOptions?['location'], '涿县');
        expect(
          gateway.lastContextOptions?['presentGroups'],
          unorderedEquals(['刘备', '张飞']),
        );

        final toggle = find.byKey(const Key('ide-ctx-hit-toggle-命中条目'));
        final laterHit = find.text('命中条目 27');
        expect(laterHit, findsNothing);
        final results = find.descendant(
          of: find.byKey(const Key('ide-ctx-results-list')),
          matching: find.byType(Scrollable),
        ).first;
        await tester.scrollUntilVisible(toggle.hitTestable(), 150, scrollable: results);
        await tester.pumpAndSettle();
        await tester.tap(toggle);
        await tester.pumpAndSettle();
        expect(laterHit, findsOneWidget);
        await tester.scrollUntilVisible(laterHit.hitTestable(), 90, scrollable: results);
        await tester.pumpAndSettle();
        await tester.tap(laterHit);
        expect(opened, [('世界书/地点/条目27.txt', 27)]);
        await tester.scrollUntilVisible(toggle.hitTestable(), 90, scrollable: results);
        await tester.pumpAndSettle();
        await tester.tap(toggle);
        await tester.pumpAndSettle();
        expect(laterHit, findsNothing);
        expect(tester.takeException(), isNull);
      },
    );
  }

  test('第 4A 波打磨 #2 单测：computeVisibleYamlLineNumbers 折叠后严格跳过内部行号', () {
    const yaml = '''事件ID: 桃园结义
核心参与者:
  - 刘备
  - 关羽
分支:
  - 分支ID: 结义
    分支结果: 结为异姓兄弟
尾行: 完''';
    final lines = yaml.split('\n');
    final ranges = computeYamlFoldRanges(yaml);
    expect(ranges[2], 4);
    expect(ranges[5], 7);

    // 仅折叠第 2..4 行：隐藏第 3、4 行
    expect(
      computeVisibleYamlLineNumbers(lines.length, ranges, <int>{2}),
      <int>[1, 2, 5, 6, 7, 8],
    );

    // 同时折叠第 2..4 与 5..7 行
    expect(
      computeVisibleYamlLineNumbers(lines.length, ranges, <int>{2, 5}),
      <int>[1, 2, 5, 8],
    );
  });

  testWidgets('第 4A 波打磨 #1 与 #2 Widget 实证：macOS ⌘P 自适应与 YAML 折叠行号槽逐行对齐', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1440, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final gw = _Wave4BTestGateway();
    addTearDown(gw.disposeStreams);

    // 1. macOS 平台显示 ⌘P
    await tester.pumpWidget(
      _wrapTestApp(
        IdeShellPage(
          gateway: gw,
          appDataDir: '/tmp/ygg-4b-test',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          initialSnapshot: gw.buildSnapshot(),
          initialOpenFile: '世界书/历史/事件/桃园结义/事件.txt',
          enableExternalPolling: false,
          isMacOsOverride: true,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(
      find.descendant(
        of: find.byKey(const Key('ide-search-shortcut-badge')),
        matching: find.text('⌘P'),
      ),
      findsOneWidget,
    );

    // 2. 折叠第 5 行（核心参与者：5..7 行）-> 左侧行号槽隐藏第 6、7 行，保留第 5 与第 8 行
    expect(find.byKey(const Key('ide-gutter-line-6')), findsOneWidget);
    expect(find.byKey(const Key('ide-gutter-line-7')), findsOneWidget);
    await tester.tap(find.byKey(const Key('ide-fold-toggle-5')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-gutter-line-5')), findsOneWidget);
    expect(find.byKey(const Key('ide-gutter-line-6')), findsNothing);
    expect(find.byKey(const Key('ide-gutter-line-7')), findsNothing);
    expect(find.byKey(const Key('ide-gutter-line-8')), findsOneWidget);

    // 3. 非 macOS 平台显示 Ctrl+P
    await tester.pumpWidget(
      _wrapTestApp(
        IdeShellPage(
          gateway: gw,
          appDataDir: '/tmp/ygg-4b-test',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          initialSnapshot: gw.buildSnapshot(),
          initialOpenFile: '世界书/历史/事件/桃园结义/事件.txt',
          enableExternalPolling: false,
          isMacOsOverride: false,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(
      find.descendant(
        of: find.byKey(const Key('ide-search-shortcut-badge')),
        matching: find.text('Ctrl+P'),
      ),
      findsOneWidget,
    );
  });

  testWidgets(
    '左侧「世界」抽屉打开 5 大可视化标签、世界主树单一下拉密度菜单与自由右侧分屏「打开源码」实证',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(1440, 900);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _Wave4BTestGateway();
      addTearDown(gw.disposeStreams);

      await tester.pumpWidget(
        _wrapTestApp(
          IdeShellPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-4b-vis',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialSnapshot: gw.buildSnapshot(),
            initialOpenFile: '世界书/历史/事件/桃园结义/事件.txt',
            initialBottomExpanded: false,
            enableExternalPolling: false,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 确认已彻底废除旧三态模式硬切按钮与旧写死右分屏按钮
      expect(find.byKey(const Key('ide-mode-author-btn')), findsNothing);
      expect(find.byKey(const Key('ide-mode-play-btn')), findsNothing);
      expect(find.byKey(const Key('ide-mode-novel-btn')), findsNothing);
      expect(find.byKey(const Key('wb-nav-rail')), findsOneWidget);

      // 展开「世界」抽屉
      await tester.tap(find.byKey(const Key('wb-rail-world')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wb-drawer-world')), findsOneWidget);

      // 1. 打开「世界主树」标签，验证密度选项收拢为单一下拉控件（无 5 枚平铺 _DensityChip）
      await tester.tap(find.byKey(const Key('wb-world-item-worldTree')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-vis-world-tree')), findsOneWidget);
      expect(find.byKey(const Key('ide-tree-node-桃园结义')), findsOneWidget);
      expect(find.byKey(const Key('ide-tree-density-dropdown')), findsOneWidget);
      expect(find.byKey(const Key('ide-tree-density-auto')), findsNothing);
      expect(find.byKey(const Key('ide-tree-density-micro')), findsNothing);

      // 通过单一下拉校验「显示：自动 / 极简 / 紧凑 / 标准 / 详细」并切换显示模式
      expect(
        find.descendant(
          of: find.byKey(const Key('ide-tree-density-dropdown')),
          matching: find.text('显示：自动'),
        ),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('ide-tree-density-dropdown')));
      await tester.pumpAndSettle();
      expect(find.text('自动'), findsOneWidget);
      expect(find.text('极简'), findsOneWidget);
      expect(find.text('紧凑'), findsOneWidget);
      expect(find.text('标准'), findsOneWidget);
      expect(find.text('详细'), findsOneWidget);
      expect(find.text('微缩点'), findsNothing);
      expect(find.text('紧凑块'), findsNothing);
      expect(find.text('标准节点'), findsNothing);
      expect(find.text('详情卡'), findsNothing);
      await tester.tap(find.byKey(const Key('ide-tree-density-opt-micro')));
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byKey(const Key('ide-tree-density-dropdown')),
          matching: find.text('显示：极简'),
        ),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('ide-tree-density-dropdown')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-tree-density-opt-detail')));
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byKey(const Key('ide-tree-density-dropdown')),
          matching: find.text('显示：详细'),
        ),
        findsOneWidget,
      );
      expect(find.byKey(const Key('ide-tree-open-source-btn')), findsOneWidget);

      // 2. 打开「关系图」并聚焦一跳邻接
      await tester.tap(find.byKey(const Key('wb-world-item-relationGraph')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-vis-relation-graph')), findsOneWidget);
      expect(find.byKey(const Key('ide-rel-filter-dropdown')), findsOneWidget);
      await tester.tap(find.byKey(const Key('ide-rel-node-group:刘备')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-rel-clear-focus-btn')), findsOneWidget);
      expect(find.byKey(const Key('ide-rel-open-source-btn')), findsOneWidget);

      // 3. 角色分期档案
      await tester.tap(
        find.byKey(const Key('wb-world-item-characterProfiles')),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('ide-vis-character-profiles')),
        findsOneWidget,
      );
      expect(find.byKey(const Key('ide-char-period-刘备·征讨')), findsOneWidget);

      // 4. 分支推演：打开后不自动触发推演，手动点击运行按钮后再调用 gateway 并渲染结果
      await tester.tap(find.byKey(const Key('wb-world-item-whatIf')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-vis-what-if')), findsOneWidget);
      expect(gw.whatIfCallCount, 0);
      expect(find.byKey(const Key('ide-whatif-idle-empty')), findsOneWidget);
      expect(find.byKey(const Key('ide-whatif-diff-card-桃园结义')), findsNothing);
      await tester.tap(find.byKey(const Key('ide-whatif-exclude-桃园结义')));
      await tester.pumpAndSettle();
      expect(gw.whatIfCallCount, 0);
      await tester.tap(find.byKey(const Key('ide-whatif-run-btn')));
      await tester.pumpAndSettle();
      expect(gw.whatIfCallCount, 1);
      expect(find.byKey(const Key('ide-whatif-diff-card-桃园结义')), findsOneWidget);
      expect(
        find.byKey(const Key('ide-whatif-diff-card-大兴山首战')),
        findsOneWidget,
      );

      // 5. 上下文预览：打开后不自动触发预览，手动点击运行按钮后再调用 gateway 并展示总字符数
      await tester.tap(find.byKey(const Key('wb-world-item-contextPreview')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-vis-context-preview')), findsOneWidget);
      expect(gw.contextPreviewCallCount, 0);
      expect(find.byKey(const Key('ide-ctx-idle-empty')), findsOneWidget);
      expect(find.byKey(const Key('ide-ctx-total-chars')), findsNothing);
      await tester.tap(find.byKey(const Key('ide-ctx-bookkeeping-switch')));
      await tester.pumpAndSettle();
      expect(gw.contextPreviewCallCount, 0);
      await tester.tap(find.byKey(const Key('ide-ctx-run-btn')));
      await tester.pumpAndSettle();
      expect(gw.contextPreviewCallCount, 1);
      expect(find.byKey(const Key('ide-ctx-total-chars')), findsOneWidget);
      expect(gw.lastContextBookkeeping, isTrue);

      // 6. 点击「世界主树」右侧分屏图标：自由拆出右侧新窗格，同时保留左侧 YAML 编辑器
      await tester.tap(
        find.byKey(const Key('ide-tab-世界书/历史/事件/桃园结义/事件.txt')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('wb-world-split-worldTree')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-yaml-editor')), findsOneWidget);
      expect(find.byKey(const Key('ide-vis-world-tree')), findsOneWidget);
      await tester.tap(find.byKey(const Key('ide-tree-open-source-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-yaml-editor')), findsOneWidget);
      expect(find.byKey(const Key('ide-vis-world-tree')), findsOneWidget);
    },
  );

  testWidgets('多终端会话、底部状态栏快捷切换与诊断「发往终端」实证', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1440, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final gw = _Wave4BTestGateway();
    addTearDown(gw.disposeStreams);
    final sentDiags = <IdeDiagnostic>[];

    await tester.pumpWidget(
      _wrapTestApp(
        IdeShellPage(
          gateway: gw,
          appDataDir: '/tmp/ygg-4b-term',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.dark,
          onToggleTheme: () {},
          initialSnapshot: gw.buildSnapshot(),
          initialOpenFile: '世界书/历史/事件/桃园结义/事件.txt',
          initialBottomExpanded: true,
          enableExternalPolling: false,
          onSendDiagnosticToTerminal: sentDiags.add,
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1. 诊断面板点击「发往终端」-> 自动拉起终端并向 PTY 写入格式化诊断
    await tester.tap(find.byKey(const Key('ide-diag-send-term-diag-1')));
    await tester.pumpAndSettle();
    expect(sentDiags.length, 1);
    expect(gw.spawnedSessionIds, <String>['ide-term-1']);
    expect(gw.writtenTerminalData.length, 1);
    expect(gw.writtenTerminalData.first.$1, 'ide-term-1');
    expect(gw.writtenTerminalData.first.$2, contains('事件.概要建议'));
    expect(find.byKey(const Key('ide-terminal-dock-bottom')), findsOneWidget);

    // 2. 新建第二个终端标签
    await tester.tap(find.byKey(const Key('ide-terminal-new-btn')));
    await tester.pumpAndSettle();
    expect(gw.spawnedSessionIds, <String>['ide-term-1', 'ide-term-2']);

    // 3. 通过状态栏终端按钮收起再展开：无损保留在途 PTY 会话
    await tester.tap(find.byKey(const Key('wb-status-terminal')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-terminal-dock-bottom')), findsNothing);
    await tester.tap(find.byKey(const Key('wb-status-terminal')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-terminal-dock-bottom')), findsOneWidget);
    expect(gw.killedSessionIds, isEmpty);
    expect(gw.spawnedSessionIds.length, 2);
  });

  testWidgets('全平权标签页：同屏左写作 + 右游玩零嵌套 AppBar，统一纯图标顶栏与平铺侧栏', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1440, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final gw = _Wave4BTestGateway();
    addTearDown(gw.disposeStreams);

    await tester.pumpWidget(
      _wrapTestApp(
        IdeShellPage(
          gateway: gw,
          appDataDir: '/tmp/ygg-4b-modes',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          initialSnapshot: gw.buildSnapshot(),
          initialOpenFile: '世界书/历史/事件/桃园结义/事件.txt',
          initialBottomExpanded: false,
          enableExternalPolling: false,
          onPickStPresetOverride: () async => StPresetPickedFile(
            name: 'wb-preset.json',
            bytes: Uint8List.fromList(utf8.encode('{}')),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1. 左侧主导航点击「写作」展开左侧「写作目录」常驻面板并打开写作窗格（6 枚纯图标动作全部直达）
    await tester.tap(find.byKey(const Key('wb-rail-novel')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('wb-drawer-novel')), findsOneWidget);
    expect(find.text('写作目录'), findsOneWidget);
    expect(find.byKey(const Key('novel-chapter-drawer')), findsOneWidget);
    expect(find.byKey(const Key('ide-embedded-write-stage')), findsOneWidget);
    expect(find.byType(AppBar), findsNothing);
    expect(find.byKey(const Key('novel-open-drawer-button')), findsNothing);
    expect(find.byKey(const Key('novel-tool-pov-continue')), findsOneWidget);
    expect(find.byKey(const Key('novel-tool-consistency')), findsOneWidget);
    expect(find.byKey(const Key('novel-tool-sync')), findsOneWidget);
    expect(
      find.byKey(const Key('novel-tool-play-from-chapter')),
      findsOneWidget,
    );
    expect(find.byKey(const Key('novel-tool-world-ref')), findsOneWidget);
    expect(find.byKey(const Key('novel-tool-export')), findsOneWidget);
    expect(find.byKey(const Key('novel-desktop-more-menu')), findsNothing);
    expect(find.text('第一回 · 宴桃园豪杰三结义'), findsWidgets);

    // 桌面写作章节设定弹层采用居中 Dialog（非手机 BottomSheet）
    await tester.tap(find.byKey(const Key('novel-anchor-pills-trigger')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('novel-anchor-dialog')), findsOneWidget);
    expect(find.byType(Dialog), findsOneWidget);
    Navigator.of(tester.element(find.byKey(const Key('novel-anchor-dialog')))).pop();
    await tester.pumpAndSettle();

    // 2. 点击「游玩」切换左侧「游玩」平铺侧栏并向右拆分窗格：同屏左写作 + 右游玩（统一 36px 纯图标顶栏）
    await tester.tap(find.byKey(const Key('wb-rail-play')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('wb-drawer-play')), findsOneWidget);
    // 游玩侧栏取消「当前状态」总标题、取消状态详情弹窗钮、取消底部操作组
    expect(
      find.descendant(
        of: find.byKey(const Key('wb-drawer-play')),
        matching: find.text('当前状态'),
      ),
      findsNothing,
    );
    expect(find.byKey(const Key('wb-play-state-detail-btn')), findsNothing);
    expect(find.byKey(const Key('wb-play-open-world-tree-btn')), findsNothing);
    expect(find.byKey(const Key('wb-play-section-anchor')), findsOneWidget);
    expect(find.byKey(const Key('wb-play-section-cast')), findsOneWidget);
    expect(find.text('当前时空'), findsOneWidget);
    expect(find.text('出场角色'), findsOneWidget);
    expect(find.text('存档'), findsOneWidget);
    // 存档分组必须置顶于「当前身份」上方
    expect(
      tester.getTopLeft(
        find.descendant(
          of: find.byKey(const Key('wb-drawer-play')),
          matching: find.text('存档'),
        ),
      ).dy,
      lessThan(
        tester.getTopLeft(
          find.descendant(
            of: find.byKey(const Key('wb-drawer-play')),
            matching: find.text('当前身份'),
          ),
        ).dy,
      ),
    );

    await tester.tap(find.byKey(const Key('wb-pane-split-menu-pane-1')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('wb-pane-split-right-pane-1')));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('ide-embedded-write-stage')), findsOneWidget);
    expect(find.byKey(const Key('ide-embedded-play-stage')), findsOneWidget);
    expect(find.byKey(const Key('play-unified-composer')), findsOneWidget);
    expect(find.byType(AppBar), findsNothing);
    expect(find.byKey(const Key('wb-play-hot-reload-btn')), findsOneWidget);
    expect(find.byKey(const Key('wb-play-growth-inbox-btn')), findsNothing);
    expect(find.byKey(const Key('play-header-save-trigger')), findsOneWidget);
    expect(find.byKey(const Key('play-header-new-save-btn')), findsOneWidget);
    expect(find.byKey(const Key('play-tool-growth-inbox')), findsOneWidget);
    expect(find.byKey(const Key('play-tool-prefs')), findsOneWidget);
    expect(find.byKey(const Key('play-tool-opening')), findsNothing);
    expect(find.byKey(const Key('ide-novel-toggle-preview-btn')), findsOneWidget);
    expect(find.byKey(const Key('novel-tool-export')), findsOneWidget);
    expect(find.byKey(const Key('play-tool-world-tree')), findsNothing);
    expect(find.byKey(const Key('play-tool-canonize')), findsNothing);
    expect(find.byKey(const Key('play-tool-export')), findsNothing);
    expect(gw.prepareLocalReloadFlags, <bool>[false]);

    // 左侧扮演面板顶部「重新加载世界书」与扮演窗格 36px 顶栏「设定变更」图标钮打开居中 Dialog
    await tester.tap(find.byKey(const Key('wb-play-hot-reload-btn')));
    await tester.pumpAndSettle();
    expect(gw.prepareLocalReloadFlags, <bool>[false, true]);

    await tester.tap(find.byKey(const Key('play-tool-growth-inbox')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('growth-inbox-dialog')), findsOneWidget);
    Navigator.of(tester.element(find.byKey(const Key('growth-inbox-dialog')))).pop();
    await tester.pumpAndSettle();

    // 左侧「工具」面板收拢「导入聊天记录」与预设直达入口
    await tester.tap(find.byKey(const Key('wb-rail-tools')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('wb-tool-canonize')), findsOneWidget);
    expect(find.byKey(const Key('wb-tool-import-st-preset')), findsOneWidget);
    expect(find.byKey(const Key('wb-tool-manage-presets')), findsOneWidget);

    await tester.tap(find.byKey(const Key('wb-tool-import-st-preset')));
    await tester.pumpAndSettle();
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('st-preset-import-dialog')), findsOneWidget);
    expect(find.byKey(const Key('st-entry-card-wb-entry-1')), findsOneWidget);
    await tester.tap(find.byKey(const Key('st-import-close-btn')));
    await tester.pumpAndSettle();
    expect(find.byType(Dialog), findsNothing);

    // 左侧「世界」面板打开事件树标签页
    await tester.tap(find.byKey(const Key('wb-rail-world')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('wb-world-item-worldTree')));
    await tester.pumpAndSettle();
    expect(find.text('事件树'), findsWidgets);

    // 切换至「扮演」并重复点击折叠左栏，与其他 4 项行为一致
    await tester.tap(find.byKey(const Key('wb-rail-play')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('wb-drawer-play')), findsOneWidget);
    await tester.tap(find.byKey(const Key('wb-rail-play')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('wb-drawer-play')), findsNothing);
    await tester.tap(find.byKey(const Key('wb-rail-play')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('wb-drawer-play')), findsOneWidget);
  });

  test('定制编辑部终端色板、暗色 SnackBar 主题与高中心度关系图边标签防重叠策略单测', () {
    final light = yggEditorialTerminalTheme(Brightness.light);
    final dark = yggEditorialTerminalTheme(Brightness.dark);
    expect(light.background, const Color(0xFFFAF7F0));
    expect(dark.background, const Color(0xFF171614));
    final galleryLightTerm = yggEditorialTerminalTheme(
      Brightness.light,
      preset: YggThemePreset.gallery,
    );
    final galleryDarkTerm = yggEditorialTerminalTheme(
      Brightness.dark,
      preset: YggThemePreset.gallery,
    );
    expect(
      galleryLightTerm.background,
      YggThemeTokens.galleryLight.terminalBackground,
    );
    expect(
      galleryDarkTerm.background,
      YggThemeTokens.galleryDark.terminalBackground,
    );
    expect(resolveAutoWorldTreeDensity(0.18), WorldTreeDensity.microDot);
    expect(resolveAutoWorldTreeDensity(0.40), WorldTreeDensity.compactBlock);
    expect(resolveAutoWorldTreeDensity(0.70), WorldTreeDensity.standardNode);
    expect(resolveAutoWorldTreeDensity(1.10), WorldTreeDensity.detailCard);

    // 4B 打磨 #1：深炭暗色 SnackBar 主题配色与细描边
    final darkTheme = YggTheme.dark(preset: YggThemePreset.paper);
    expect(darkTheme.snackBarTheme.backgroundColor, const Color(0xFF2A2824));
    expect(
      darkTheme.snackBarTheme.contentTextStyle?.color,
      const Color(0xFFEDEAE2),
    );
    expect(darkTheme.snackBarTheme.shape, isA<RoundedRectangleBorder>());

    // 4B 打磨 #2：高中心度关系图（>10 条邻接边）缩放 <1.15 时默认隐藏中点标签，高亮或放大 ≥1.15 时显示
    expect(
      shouldPaintRelationEdgeLabel(
        adjacentEdgeCount: 35,
        scale: 0.80,
        isEdgeHighlighted: false,
      ),
      isFalse,
    );
    expect(
      shouldPaintRelationEdgeLabel(
        adjacentEdgeCount: 35,
        scale: 0.80,
        isEdgeHighlighted: true,
      ),
      isTrue,
    );
    expect(
      shouldPaintRelationEdgeLabel(
        adjacentEdgeCount: 35,
        scale: 1.20,
        isEdgeHighlighted: false,
      ),
      isTrue,
    );
    expect(
      shouldPaintRelationEdgeLabel(
        adjacentEdgeCount: 6,
        scale: 0.70,
        isEdgeHighlighted: false,
      ),
      isTrue,
    );
  });

  testWidgets('高中心度关系图聚焦（>10 条邻接边）展示密集标签隐藏提示并支持清单选中高亮', (
    WidgetTester tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final nodes = <IdeRelationNode>[
      const IdeRelationNode(
        id: 'group:hub',
        entityId: '刘备',
        type: 'group',
        label: '刘备',
        subtitle: '核心枢纽',
        category: '主角',
        pack: '蜀汉',
        file: '世界书/角色/刘备/角色组.yaml',
        line: 1,
        degree: 12,
        x: 600,
        y: 500,
      ),
      for (var i = 0; i < 12; i++)
        IdeRelationNode(
          id: 'group:n$i',
          entityId: '人物$i',
          type: 'group',
          label: '人物$i',
          subtitle: '',
          category: '配角',
          pack: '',
          file: '',
          line: 1,
          degree: 1,
          x: 200 + (i % 6) * 180.0,
          y: i < 6 ? 200.0 : 800.0,
        ),
    ];
    final edges = <IdeRelationEdge>[
      for (var i = 0; i < 12; i++)
        IdeRelationEdge(
          id: 'e-$i',
          from: 'group:hub',
          to: 'group:n$i',
          relationType: 'character_relation',
          label: '关联关系$i',
          directed: true,
          file: '',
          line: 1,
        ),
    ];

    await tester.pumpWidget(
      _wrapTestApp(
        Scaffold(
          body: IdeRelationGraphView(
            graph: IdeRelationGraphModel(nodes: nodes, edges: edges),
            initialFocusedNodeId: 'group:hub',
            onOpenSource: (_, _) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('ide-rel-dense-labels-hint')), findsOneWidget);
    await tester.tap(find.byKey(const Key('ide-rel-edge-row-e-0')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-rel-edge-row-e-0')), findsOneWidget);
  });

  testWidgets(
    '分支推演与上下文预览显式传入 initialResult / initialPreview 时直接展示且不自动请求 gateway',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _Wave4BTestGateway();
      addTearDown(gw.disposeStreams);
      final visuals = IdeWorldVisualsModel.parse(
        await gw.ideBuildWorldVisuals(filesJson: jsonEncode(gw.files)),
      );
      final precomputedWhatIf = IdeWhatIfResultModel.parse(
        await gw.ideRunWhatIf(
          filesJson: jsonEncode(gw.files),
          optionsJson: jsonEncode(<String, Object?>{
            'excludedEvents': <String>['桃园结义'],
          }),
        ),
      );
      final precomputedCtx = IdeContextPreviewModel.parse(
        await gw.idePreviewContext(filesJson: jsonEncode(gw.files)),
      );
      gw.whatIfCallCount = 0;
      gw.contextPreviewCallCount = 0;

      await tester.pumpWidget(
        _wrapTestApp(
          Scaffold(
            body: IdeWhatIfPanel(
              gateway: gw,
              filesProvider: () => gw.files,
              visuals: visuals,
              onOpenSource: (_, _) {},
              initialResult: precomputedWhatIf,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(gw.whatIfCallCount, 0);
      expect(find.byKey(const Key('ide-whatif-diff-card-桃园结义')), findsOneWidget);

      await tester.pumpWidget(
        _wrapTestApp(
          Scaffold(
            body: IdeContextPreviewPanel(
              gateway: gw,
              filesProvider: () => gw.files,
              visuals: visuals,
              onOpenSource: (_, _) {},
              initialPreview: precomputedCtx,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(gw.contextPreviewCallCount, 0);
      expect(find.byKey(const Key('ide-ctx-total-chars')), findsOneWidget);
    },
  );
}
