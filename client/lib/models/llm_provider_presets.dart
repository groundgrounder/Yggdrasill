import 'package:flutter/foundation.dart';

import '../l10n/app_localizations.dart';

/// 常见 OpenAI 兼容模型服务商预设项。
@immutable
class LlmProviderPreset {
  const LlmProviderPreset({required this.id, required this.baseUrl});

  final String id;
  final String baseUrl;

  /// 简洁展示服务商主机域名（如 `api.deepseek.com`），供下拉菜单副文案展示。
  String get hostDisplay => Uri.tryParse(baseUrl)?.host ?? baseUrl;

  String localizedLabel(AppLocalizations l10n) {
    switch (id) {
      case LlmProviderPresets.idDeepSeek:
        return l10n.providerPresetDeepSeek;
      case LlmProviderPresets.idMiniMax:
        return l10n.providerPresetMiniMax;
      case LlmProviderPresets.idGoogle:
        return l10n.providerPresetGoogleAiStudio;
      case LlmProviderPresets.idOpenAi:
        return l10n.providerPresetOpenAi;
      case LlmProviderPresets.idOpenRouter:
        return l10n.providerPresetOpenRouter;
      case LlmProviderPresets.idSiliconFlow:
        return l10n.providerPresetSiliconFlow;
      default:
        return id;
    }
  }
}

/// 内置常见模型服务商预设表（纯 Dart 配置，复用 OpenAI 兼容 `/chat/completions` 与 `/models`）。
abstract final class LlmProviderPresets {
  static const String idDeepSeek = 'deepseek';
  static const String idMiniMax = 'minimax';
  static const String idGoogle = 'google';
  static const String idOpenAi = 'openai';
  static const String idOpenRouter = 'openrouter';
  static const String idSiliconFlow = 'siliconflow';

  static const LlmProviderPreset deepSeek = LlmProviderPreset(
    id: idDeepSeek,
    baseUrl: 'https://api.deepseek.com/v1',
  );

  static const LlmProviderPreset miniMax = LlmProviderPreset(
    id: idMiniMax,
    baseUrl: 'https://api.minimaxi.com/v1',
  );

  static const LlmProviderPreset googleAiStudio = LlmProviderPreset(
    id: idGoogle,
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  );

  static const LlmProviderPreset openAi = LlmProviderPreset(
    id: idOpenAi,
    baseUrl: 'https://api.openai.com/v1',
  );

  static const LlmProviderPreset openRouter = LlmProviderPreset(
    id: idOpenRouter,
    baseUrl: 'https://openrouter.ai/api/v1',
  );

  static const LlmProviderPreset siliconFlow = LlmProviderPreset(
    id: idSiliconFlow,
    baseUrl: 'https://api.siliconflow.cn/v1',
  );

  /// 6 家内置预设服务商。
  static const List<LlmProviderPreset> builtIn = <LlmProviderPreset>[
    deepSeek,
    miniMax,
    googleAiStudio,
    openAi,
    openRouter,
    siliconFlow,
  ];

  /// 规范化端点地址用于预设匹配（去除首尾空白与末尾斜杠，并转小写）。
  static String normalizeBaseUrl(String raw) {
    var s = raw.trim();
    while (s.endsWith('/')) {
      s = s.substring(0, s.length - 1);
    }
    return s.toLowerCase();
  }

  /// 根据当前 `Base URL` 反显对应内置服务商；未命中时返回 `null`（自定义地址）。
  static LlmProviderPreset? matchByBaseUrl(String baseUrl) {
    final normalized = normalizeBaseUrl(baseUrl);
    if (normalized.isEmpty) return null;
    for (final preset in builtIn) {
      if (normalizeBaseUrl(preset.baseUrl) == normalized) {
        return preset;
      }
    }
    return null;
  }
}
