import 'package:flutter/widgets.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Yggdrasill 统一线性语义图标表（基于纯 Dart 零原生依赖的 `lucide_icons_flutter`）。
///
/// 全应用所有工作台导航、窗格标签、工具动作、诊断与子视图图标一律从本类引用，
/// 杜绝散落混用风格不一的默认 Material 实心/粗线图标。
abstract final class YggIcons {
  // 主导航轨（56px）五大唯一入口
  static const IconData novel = LucideIcons.bookOpenText;
  static const IconData play = LucideIcons.compass;
  static const IconData world = LucideIcons.trees;
  static const IconData files = LucideIcons.folderTree;
  static const IconData tools = LucideIcons.wrench;

  // 五大世界观可视化视图
  static const IconData worldTree = LucideIcons.gitFork;
  static const IconData relationGraph = LucideIcons.network;
  static const IconData characterProfiles = LucideIcons.contactRound;
  static const IconData whatIf = LucideIcons.gitBranch;
  static const IconData contextPreview = LucideIcons.scanSearch;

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
}
