import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/features/ide/ide_explorer.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/models/norms_models.dart';
import 'package:yggdrasill_client/models/novel_models.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';

IdeInspectionResult _emptyInspection() => const IdeInspectionResult(
  diagnostics: <IdeDiagnostic>[],
  symbols: <IdeSymbol>[],
  references: <IdeReference>[],
  fileCount: 0,
  errorCount: 0,
  warningCount: 0,
  hintCount: 0,
  worldbookHash: '',
);

IdeFileNode _node(String path, {String section = ''}) => IdeFileNode(
  path: path,
  name: path.split('/').last,
  section: section,
  isDir: false,
  size: 16,
  fingerprint: 'fp:$path',
);

Widget _wrapExplorer(List<IdeFileNode> nodes, {Locale locale = const Locale('en')}) {
  return MaterialApp(
    locale: locale,
    supportedLocales: AppLocalizations.supportedLocales,
    localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
      AppLocalizations.delegate,
      GlobalMaterialLocalizations.delegate,
      GlobalWidgetsLocalizations.delegate,
      GlobalCupertinoLocalizations.delegate,
    ],
    theme: YggTheme.light(platform: TargetPlatform.linux),
    home: Scaffold(
      body: SizedBox(
        width: 300,
        height: 1200,
        child: IdeExplorer(
          nodes: nodes,
          activeFilePath: null,
          dirtyPaths: const <String>{},
          inspection: _emptyInspection(),
          onOpenFile: (_) {},
          onCreateEntity: () {},
          onRenameFile: (_) {},
          onDeleteFile: (_) {},
          onOpenDiff: (_) {},
          onRefresh: () {},
          onCollapse: () {},
        ),
      ),
    ),
  );
}

void main() {
  group('YggIdeSchema bilingual helpers', () {
    test('recognizes canonical English and legacy Chinese paths', () {
      expect(YggIdeSchema.isWorldbookPath('worldbook/settings/calendar.yaml'), isTrue);
      expect(YggIdeSchema.isWorldbookPath('世界书/设定/纪年.yaml'), isTrue);
      expect(YggIdeSchema.isNovelPath('novel/chapters/001.md'), isTrue);
      expect(YggIdeSchema.isNovelPath('小说/正文/001.md'), isTrue);
      expect(YggIdeSchema.isGuidelinesPath('guidelines/config.yaml'), isTrue);
      expect(YggIdeSchema.isGuidelinesPath('规范/配置.yaml'), isTrue);
      expect(YggIdeSchema.isMapDirPath('maps/camelot.svg'), isTrue);
      expect(YggIdeSchema.isMapDirPath('地图/中原.svg'), isTrue);
      expect(YggIdeSchema.isAppearancePath('appearance/cover.png'), isTrue);
      expect(YggIdeSchema.isAppearancePath('外观/封面.png'), isTrue);
      expect(YggIdeSchema.isAuthorNotePath('author/notes.md'), isTrue);
      expect(YggIdeSchema.isAuthorNotePath('作者资料/笔记.md'), isTrue);
      expect(YggIdeSchema.isSourceMaterialPath('reference/source.txt'), isTrue);
      expect(YggIdeSchema.isSourceMaterialPath('来源资料/原文.txt'), isTrue);
      expect(YggIdeSchema.isTopConfigFile('card.yaml'), isTrue);
      expect(YggIdeSchema.isTopConfigFile('卡面.yaml'), isTrue);
      expect(YggIdeSchema.isEventFilePath('worldbook/history/events/e1/event.txt'), isTrue);
      expect(YggIdeSchema.isEventFilePath('世界书/历史/事件/e1/事件.txt'), isTrue);
    });

    test('resolves active write directories without bilingual mixing', () {
      final enPaths = <String>['worldbook/settings/calendar.yaml', 'card.yaml'];
      expect(YggIdeSchema.activeMapsDirForWrite(enPaths), 'maps');
      expect(YggIdeSchema.activeSourceMaterialsDirForWrite(enPaths), 'reference');

      final zhPaths = <String>['世界书/设定/纪年.yaml', '卡面.yaml'];
      expect(YggIdeSchema.activeMapsDirForWrite(zhPaths), '地图');
      expect(YggIdeSchema.activeSourceMaterialsDirForWrite(zhPaths), '来源资料');

      expect(YggIdeSchema.mapRelToProjectPath('kingdom.svg', mapsDir: 'maps'), 'maps/kingdom.svg');
      expect(YggIdeSchema.mapRelToProjectPath('kingdom.svg', mapsDir: '地图'), '地图/kingdom.svg');
      expect(YggIdeSchema.projectPathToMapRel('maps/kingdom.svg'), 'kingdom.svg');
      expect(YggIdeSchema.projectPathToMapRel('地图/中原.svg'), '中原.svg');

      expect(
        YggIdeSchema.activeSpatialDeclPath(<String, String>{
          'worldbook/settings/space.yaml': '',
        }),
        'worldbook/settings/space.yaml',
      );
      expect(
        YggIdeSchema.activeSpatialDeclPath(<String, String>{
          '世界书/设定/空间.yaml': '',
        }),
        '世界书/设定/空间.yaml',
      );
      expect(
        YggIdeSchema.activeLibrariesDeclPath(<String, String>{
          'worldbook/settings/libraries.yaml': '',
        }),
        'worldbook/settings/libraries.yaml',
      );
      expect(
        YggIdeSchema.activeLibrariesDeclPath(<String, String>{
          '世界书/设定/条目库.yaml': '',
        }),
        '世界书/设定/条目库.yaml',
      );
    });

    test('infers symbol completion preference for English and Chinese keys', () {
      expect(YggIdeSchema.inferCompletionPreference('character_group_id').type, YggIdeSchema.typeGroup);
      expect(YggIdeSchema.inferCompletionPreference('location').type, YggIdeSchema.typeEntry);
      expect(YggIdeSchema.inferCompletionPreference('arc_id').type, YggIdeSchema.typeChain);
      expect(YggIdeSchema.inferCompletionPreference('event_id').type, YggIdeSchema.typeEvent);
      expect(YggIdeSchema.inferCompletionPreference('worldline').type, YggIdeSchema.typeWorldline);
      expect(YggIdeSchema.inferCompletionPreference('profile_id').type, YggIdeSchema.typeProfile);
      expect(YggIdeSchema.inferCompletionPreference('equipment').type, YggIdeSchema.typeEntry);
      expect(YggIdeSchema.inferCompletionPreference('核心参与者').type, YggIdeSchema.typeGroup);
      expect(YggIdeSchema.inferCompletionPreference('所在').type, YggIdeSchema.typeEntry);
    });

    test('parses English and Chinese norms config and novel fallback path', () {
      final enCfg = NormsProjectConfigModel.fromJson(<String, dynamic>{
        'writing_rules': 'builtin',
        'style': 'crisp',
      });
      expect(enCfg.textNorms, 'builtin');
      expect(enCfg.stylePreset, 'crisp');

      final zhCfg = NormsProjectConfigModel.fromJson(<String, dynamic>{
        '文本规范': '内置默认',
        '文风': '古风古典',
      });
      expect(zhCfg.textNorms, '内置默认');
      expect(zhCfg.stylePreset, '古风古典');

      final ch = NovelChapterMetaModel.fromJson(<String, dynamic>{
        'id': 'chapters/001-dawn.md',
        'title': 'Dawn',
      });
      expect(ch.filePath, 'novel/chapters/001-dawn.md');
    });
  });

  group('IdeExplorer bilingual rendering and reference protection', () {
    testWidgets('renders pure English project sections and hides mutating menu on reference/', (tester) async {
      tester.view.physicalSize = const Size(800, 1200);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final nodes = <IdeFileNode>[
        _node('worldbook/settings/calendar.yaml', section: 'worldbook'),
        _node('worldbook/characters/arthur/group.yaml', section: 'worldbook'),
        _node('card.yaml', section: 'card.yaml'),
        _node('appearance/cover.png', section: 'appearance'),
        _node('maps/camelot.svg', section: 'maps'),
        _node('guidelines/config.yaml', section: 'guidelines'),
        _node('novel/chapters/001-sword.md', section: 'novel'),
        _node('author/notes.md', section: 'author'),
        _node('reference/chronicle.txt', section: 'reference'),
      ];

      await tester.pumpWidget(_wrapExplorer(nodes, locale: const Locale('en')));
      await tester.pumpAndSettle();

      expect(find.text('Worldbook'), findsOneWidget);
      expect(find.text('Card Manifest'), findsOneWidget);
      expect(find.text('Appearance'), findsOneWidget);
      expect(find.text('Maps'), findsOneWidget);
      expect(find.text('Rules'), findsOneWidget);
      expect(find.text('Manuscripts'), findsOneWidget);
      expect(find.text('Author Notes'), findsOneWidget);
      expect(find.text('Source Materials'), findsOneWidget);

      expect(find.text('calendar.yaml'), findsOneWidget);
      expect(find.text('card.yaml'), findsOneWidget);
      expect(find.text('camelot.svg'), findsOneWidget);
      expect(find.text('config.yaml'), findsOneWidget);
      await tester.tap(find.text('chapters'));
      await tester.pumpAndSettle();
      expect(find.text('001-sword.md'), findsOneWidget);
      expect(find.text('chronicle.txt'), findsOneWidget);

      // Right-click read-only reference/ file: mutating menu items must be hidden.
      await tester.tap(find.text('chronicle.txt'), buttons: kSecondaryMouseButton);
      await tester.pumpAndSettle();
      expect(find.text('Rename'), findsNothing);
      expect(find.text('New Entity Here'), findsNothing);
      expect(find.text('View Diff'), findsNothing);
    });

    testWidgets('renders legacy Chinese project sections transparently', (tester) async {
      final nodes = <IdeFileNode>[
        _node('世界书/设定/纪年.yaml', section: 'worldbook'),
        _node('卡面.yaml', section: 'card.yaml'),
        _node('地图/中原.svg', section: 'maps'),
        _node('规范/配置.yaml', section: 'guidelines'),
        _node('小说/正文/001-桃园.md', section: 'novel'),
        _node('来源资料/原文.txt', section: 'reference'),
      ];

      await tester.pumpWidget(_wrapExplorer(nodes, locale: const Locale('zh')));
      await tester.pumpAndSettle();

      expect(find.text('世界书'), findsOneWidget);
      expect(find.text('卡面设置'), findsOneWidget);
      expect(find.text('地图'), findsOneWidget);
      expect(find.text('规范'), findsOneWidget);
      expect(find.text('写作稿件'), findsOneWidget);
      expect(find.text('来源资料'), findsOneWidget);
      expect(find.text('纪年.yaml'), findsOneWidget);
      expect(find.text('中原.svg'), findsOneWidget);
      expect(find.text('原文.txt'), findsOneWidget);
    });
  });
}
