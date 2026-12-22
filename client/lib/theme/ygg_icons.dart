import 'package:flutter/widgets.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Yggdrasill 统一线性语义图标表（基于纯 Dart 零原生依赖的 `lucide_icons_flutter`）。
///
/// 全应用严格遵循「1 图标 = 1 语义」映射原则，所有导航、作品、窗格标签、工具动作与诊断图标
/// 一律从本类引用，杜绝跨语义撞车或散落混用 Material 图标：
/// - 作品（所有本地/应用内/内置作品卡片与顶栏切换器）：[work] (`bookOpen`)
/// - 写作：[novel] (`bookOpenText`)
/// - 扮演 / 从本章扮演：[play] (`compass`)
/// - 世界：[world] (`trees`)
/// - 文件：[files] (`folderTree`) / [folder] (`folder`)
/// - AI 生成（写作续写 + 防吃书 AI 深度校对）：[sparkles] (`sparkles`)
/// - 设定同步 / 设定变更（写作「同步设定」+ 扮演「设定变更」）：[syncSettings] (`bookCheck`)
/// - 内置技能列表（AI 助手技能按钮、弹窗与活动行）：[skills] (`blocks`)
/// - 世界参考（写作工具栏与参考弹窗）：[worldRef] (`bookMarked`)
/// - 引擎自检运行动作：[playAction] (`play`)
abstract final class YggIcons {
  // 主导航轨（56px）五大唯一入口
  static const IconData novel = LucideIcons.bookOpenText;
  static const IconData play = LucideIcons.compass;
  static const IconData world = LucideIcons.trees;
  static const IconData files = LucideIcons.folderTree;
  static const IconData tools = LucideIcons.wrench;

  // 统一核心语义图标（1 图标 = 1 语义，零撞车）
  static const IconData work = LucideIcons.bookOpen;
  static const IconData cloudSync = LucideIcons.cloud;
  static const IconData cloudBackup = LucideIcons.cloudUpload;
  static const IconData cloudRestore = LucideIcons.cloudDownload;
  static const IconData syncSettings = LucideIcons.bookCheck;
  static const IconData skills = LucideIcons.blocks;
  static const IconData worldRef = LucideIcons.bookMarked;
  static const IconData autocomplete = LucideIcons.codeXml;

  // 六大世界观可视化视图
  static const IconData worldTree = LucideIcons.gitFork;
  static const IconData relationGraph = LucideIcons.network;
  static const IconData characterProfiles = LucideIcons.contactRound;
  static const IconData whatIf = LucideIcons.gitBranch;
  static const IconData contextPreview = LucideIcons.scanSearch;
  static const IconData worldMap = LucideIcons.map;

  // 地图测距、底图管理、空间编辑与联动动作
  static const IconData basemap = LucideIcons.images;
  static const IconData calibrateAnchor = LucideIcons.crosshair;
  static const IconData ruler = LucideIcons.ruler;
  static const IconData movePosition = LucideIcons.move;
  static const IconData elevation = LucideIcons.building2;
  static const IconData spacePartition = LucideIcons.globe;
  static const IconData routePath = LucideIcons.route;
  static const IconData travelTo = LucideIcons.navigation;
  static const IconData pinLocation = LucideIcons.locateFixed;

  // 顶栏与布局开关
  static const IconData sidebarLeft = LucideIcons.panelLeft;
  static const IconData panelBottom = LucideIcons.panelBottom;
  static const IconData panelRight = LucideIcons.panelRight;
  static const IconData sun = LucideIcons.sun;
  static const IconData moon = LucideIcons.moon;
  static const IconData settings = LucideIcons.settings2;
  static const IconData search = LucideIcons.search;
  static const IconData home = LucideIcons.house;

  // 多窗格拆分与标签
  static const IconData splitRight = LucideIcons.columns2;
  static const IconData splitDown = LucideIcons.rows2;
  static const IconData close = LucideIcons.x;
  static const IconData more = LucideIcons.ellipsis;

  // 诊断、终端与工具动作
  static const IconData terminal = LucideIcons.terminal;
  static const IconData diagnostics = LucideIcons.circleAlert;
  static const IconData error = LucideIcons.circleAlert;
  static const IconData warning = LucideIcons.triangleAlert;
  static const IconData info = LucideIcons.info;
  static const IconData success = LucideIcons.circleCheck;
  static const IconData check = LucideIcons.check;

  // 文件树与编辑器
  static const IconData folder = LucideIcons.folder;
  static const IconData folderOpen = LucideIcons.folderOpen;
  static const IconData fileCode = LucideIcons.fileCode;
  static const IconData fileText = LucideIcons.fileText;
  static const IconData plus = LucideIcons.plus;
  static const IconData refresh = LucideIcons.refreshCw;
  static const IconData save = LucideIcons.save;
  static const IconData format = LucideIcons.wandSparkles;
  static const IconData migrate = LucideIcons.layers;
  static const IconData diff = LucideIcons.gitCompareArrows;
  static const IconData wrapText = LucideIcons.wrapText;
  static const IconData gotoDef = LucideIcons.cornerDownRight;
  static const IconData sparkles = LucideIcons.sparkles;
  static const IconData edit = LucideIcons.penLine;
  static const IconData preview = LucideIcons.eye;
  static const IconData eyeOff = LucideIcons.eyeOff;
  static const IconData layoutList = LucideIcons.layoutList;
  static const IconData listChecks = LucideIcons.listChecks;
  static const IconData trash = LucideIcons.trash2;
  static const IconData rename = LucideIcons.pencil;
  static const IconData copy = LucideIcons.copy;

  // 导入导出
  static const IconData importFile = LucideIcons.upload;
  static const IconData exportFile = LucideIcons.download;
  static const IconData exportPng = LucideIcons.image;
  static const IconData exportZip = LucideIcons.archive;

  // 画布缩放与筛选
  static const IconData zoomIn = LucideIcons.zoomIn;
  static const IconData zoomOut = LucideIcons.zoomOut;
  static const IconData fitAll = LucideIcons.maximize2;
  static const IconData filter = LucideIcons.filter;
  static const IconData sliders = LucideIcons.slidersHorizontal;

  // 实体符号与导航箭头
  static const IconData event = LucideIcons.zap;
  static const IconData faction = LucideIcons.shield;
  static const IconData location = LucideIcons.mapPin;
  static const IconData character = LucideIcons.user;
  static const IconData characters = LucideIcons.users;
  static const IconData flag = LucideIcons.flag;
  static const IconData bookmark = LucideIcons.bookmark;
  static const IconData clock = LucideIcons.clock;
  static const IconData bookOpen = LucideIcons.bookOpen;
  static const IconData playAction = LucideIcons.play;
  static const IconData stop = LucideIcons.square;

  static const IconData chevronDown = LucideIcons.chevronDown;
  static const IconData chevronRight = LucideIcons.chevronRight;
  static const IconData chevronLeft = LucideIcons.chevronLeft;
  static const IconData chevronsUpDown = LucideIcons.chevronsUpDown;
  static const IconData arrowRight = LucideIcons.arrowRight;
  static const IconData arrowUp = LucideIcons.arrowUp;
  static const IconData undo = LucideIcons.undo2;
  static const IconData openExternal = LucideIcons.arrowUpRight;

  // 内置 AI 助手与章末记账
  static const IconData bot = LucideIcons.bot;
  static const IconData history = LucideIcons.history;
  static const IconData bookCheck = LucideIcons.bookCheck;
  static const IconData filePlus = LucideIcons.filePlus;
  static const IconData filePen = LucideIcons.filePen;
  static const IconData fileMinus = LucideIcons.fileMinus;
  static const IconData instructions = LucideIcons.scrollText;
  static const IconData resetDefault = LucideIcons.rotateCcw;

  // 创作规范与扮演偏好（1 图标 = 1 语义，不与状态抽屉 sliders 撞车）
  static const IconData playPrefs = LucideIcons.fileSliders;
  static const IconData norms = LucideIcons.bookType;
  static const IconData stylePreset = LucideIcons.feather;
}
