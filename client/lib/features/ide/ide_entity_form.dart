import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/ide_models.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 结构化实体表单视图：基于 `ideParseEntityForm` / `ideSerializeEntityForm` 与 YAML 源码无损双向同步。
class IdeEntityFormView extends StatefulWidget {
  const IdeEntityFormView({
    super.key,
    required this.formModel,
    required this.symbols,
    required this.onFormMutated,
    required this.onBackToYaml,
  });

  final IdeEntityFormModel formModel;
  final List<IdeSymbol> symbols;
  final ValueChanged<IdeEntityFormModel> onFormMutated;
  final VoidCallback onBackToYaml;

  @override
  State<IdeEntityFormView> createState() => _IdeEntityFormViewState();
}

class _IdeEntityFormViewState extends State<IdeEntityFormView> {
  final Map<String, TextEditingController> _textCtrls =
      <String, TextEditingController>{};
  final Map<String, TextEditingController> _listInputCtrls =
      <String, TextEditingController>{};

  @override
  void initState() {
    super.initState();
    _initControllers();
  }

  @override
  void didUpdateWidget(covariant IdeEntityFormView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.formModel.filePath != widget.formModel.filePath ||
        oldWidget.formModel.fields.length != widget.formModel.fields.length) {
      _disposeControllers();
      _initControllers();
    }
  }

  void _initControllers() {
    for (final f in widget.formModel.fields) {
      if (f.fieldType == 'yaml') {
        _textCtrls[f.key] = TextEditingController(text: f.yamlText ?? '');
      } else if (f.fieldType == 'text' ||
          f.fieldType == 'multiline' ||
          f.fieldType == 'number' ||
          f.fieldType == 'ref') {
        _textCtrls[f.key] = TextEditingController(
          text: f.value == null ? '' : f.value.toString(),
        );
      } else if (f.fieldType == 'stringList' || f.fieldType == 'refList') {
        _listInputCtrls[f.key] = TextEditingController();
      }
    }
  }

  void _disposeControllers() {
    for (final c in _textCtrls.values) {
      c.dispose();
    }
    for (final c in _listInputCtrls.values) {
      c.dispose();
    }
    _textCtrls.clear();
    _listInputCtrls.clear();
  }

  @override
  void dispose() {
    _disposeControllers();
    super.dispose();
  }

  List<IdeSymbol> _symbolsForRefType(String? refType) {
    return YggIdeSchema.filterSymbolsByRefType(widget.symbols, refType);
  }

  Future<String?> _pickSymbol(BuildContext context, String? refType) async {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final pool = _symbolsForRefType(refType);
    if (pool.isEmpty) return null;

    var query = '';
    return showDialog<String>(
      context: context,
      builder: (BuildContext ctx) {
        return StatefulBuilder(
          builder: (BuildContext ctx, StateSetter setLocal) {
            final filtered = pool.where((s) {
              if (query.trim().isEmpty) return true;
              final q = query.trim().toLowerCase();
              return s.shortId.toLowerCase().contains(q) ||
                  s.name.toLowerCase().contains(q);
            }).take(30).toList();

            return AlertDialog(
              title: Text(l10n.ideFormPickRef),
              content: SizedBox(
                width: 420,
                height: 340,
                child: Column(
                  children: <Widget>[
                    TextField(
                      autofocus: true,
                      onChanged: (v) => setLocal(() => query = v),
                      decoration: InputDecoration(
                        isDense: true,
                        prefixIcon: const Icon(YggIcons.search, size: 17),
                        hintText: l10n.ideExplorerFilterHint,
                        border: const OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Expanded(
                      child: ListView.builder(
                        itemCount: filtered.length,
                        itemBuilder: (BuildContext c, int i) {
                          final sym = filtered[i];
                          return ListTile(
                            dense: true,
                            title: Text(sym.name),
                            subtitle: Text(
                              '${sym.shortId} · ${sym.type}',
                              style: TextStyle(
                                fontSize: 11,
                                color: tokens.inkSecondary,
                              ),
                            ),
                            onTap: () => Navigator.of(ctx).pop(sym.shortId),
                          );
                        },
                      ),
                    ),
                  ],
                ),
              ),
              actions: <Widget>[
                TextButton(
                  onPressed: () => Navigator.of(ctx).pop(),
                  child: Text(l10n.commonCancel),
                ),
              ],
            );
          },
        );
      },
    );
  }

  void _emitUpdate() {
    widget.onFormMutated(widget.formModel);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final form = widget.formModel;

    if (!form.ok || !form.supported) {
      return Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 460),
          child: YggCard(
            key: const Key('ide-form-error-card'),
            backgroundColor: tokens.surfaceElevated,
            borderColor: tokens.semanticError.withValues(alpha: 0.35),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Icon(
                      YggIcons.warning,
                      color: tokens.semanticError,
                      size: 20,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        l10n.ideFormUnsupportedTitle,
                        style: Theme.of(context).textTheme.titleSmall,
                      ),
                    ),
                  ],
                ),
                if (form.error != null && form.error!.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 8),
                  Text(
                    form.error!,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.semanticError,
                    ),
                  ),
                ],
                const SizedBox(height: 14),
                FilledButton.icon(
                  key: const Key('ide-form-back-to-yaml'),
                  onPressed: widget.onBackToYaml,
                  icon: const Icon(YggIcons.fileCode, size: 16),
                  label: Text(l10n.ideFormBackToYaml),
                ),
              ],
            ),
          ),
        ),
      );
    }

    // 按 section 分组
    final sections = <String, List<IdeFormFieldModel>>{};
    for (final f in form.fields) {
      sections.putIfAbsent(f.section, () => <IdeFormFieldModel>[]).add(f);
    }

    return Container(
      key: const Key('ide-entity-form'),
      color: tokens.canvas,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 820),
          child: ListView(
            padding: const EdgeInsets.all(YggSpacing.lg),
            children: <Widget>[
              // 顶部类型摘要与未知扩展字段无损保留提示
              Row(
                children: <Widget>[
                  YggPill(
                    icon: YggIcons.layoutList,
                    label: form.kindLabel,
                    foreground: tokens.inkSecondary,
                    background: tokens.surfaceSubtle,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      form.filePath,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: yggMonoTextStyle(
                        base: Theme.of(context).textTheme.labelSmall,
                        platform: Theme.of(context).platform,
                        color: tokens.inkSecondary,
                      ),
                    ),
                  ),
                ],
              ),
              if (form.extraFields.isNotEmpty ||
                  form.headerComment.isNotEmpty) ...<Widget>[
                const SizedBox(height: YggSpacing.sm + 4),
                YggCard(
                  backgroundColor: tokens.semanticWarningSoft,
                  borderColor: tokens.semanticWarning.withValues(alpha: 0.35),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 9,
                  ),
                  child: Row(
                    children: <Widget>[
                      Icon(
                        YggIcons.faction,
                        size: 16,
                        color: tokens.semanticWarning,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          l10n.ideFormExtraFieldsNotice(
                            form.extraFields.length,
                          ),
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(color: tokens.inkPrimary),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: YggSpacing.md),
              for (final entry in sections.entries) ...<Widget>[
                Padding(
                  padding: const EdgeInsets.only(bottom: YggSpacing.md),
                  child: YggCard(
                    backgroundColor: tokens.surface,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Text(
                          entry.key,
                          style: Theme.of(context).textTheme.labelLarge
                              ?.copyWith(color: tokens.inkPrimary),
                        ),
                        const SizedBox(height: YggSpacing.md - 2),
                        for (final field in entry.value)
                          Padding(
                            padding: const EdgeInsets.only(
                              bottom: YggSpacing.md - 2,
                            ),
                            child: _buildFieldEditor(
                              context,
                              l10n,
                              tokens,
                              field,
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildFieldEditor(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    IdeFormFieldModel field,
  ) {
    final labelText = field.required ? '${field.label} *' : field.label;

    if (field.fieldType == 'bool') {
      return SwitchListTile.adaptive(
        key: Key('ide-form-field-${field.key}'),
        contentPadding: EdgeInsets.zero,
        title: Text(labelText, style: Theme.of(context).textTheme.bodyMedium),
        value: field.value == true,
        activeTrackColor: tokens.accentPrimary,
        onChanged: (bool next) {
          setState(() {
            field.value = next;
            field.present = true;
          });
          _emitUpdate();
        },
      );
    }

    if (field.fieldType == 'enum' &&
        field.options != null &&
        field.options!.isNotEmpty) {
      final current = field.value?.toString();
      final valid = field.options!.contains(current) ? current : null;
      return DropdownButtonFormField<String>(
        key: Key('ide-form-field-${field.key}'),
        initialValue: valid,
        decoration: InputDecoration(
          labelText: labelText,
          isDense: true,
          border: const OutlineInputBorder(),
        ),
        items: field.options!
            .map((opt) => DropdownMenuItem<String>(value: opt, child: Text(opt)))
            .toList(),
        onChanged: (String? next) {
          if (next == null) return;
          setState(() {
            field.value = next;
            field.present = true;
          });
          _emitUpdate();
        },
      );
    }

    if (field.fieldType == 'stringList' || field.fieldType == 'refList') {
      final list = (field.value is List)
          ? (field.value as List).map((e) => e.toString()).toList()
          : <String>[];
      final addCtrl = _listInputCtrls.putIfAbsent(
        field.key,
        () => TextEditingController(),
      );

      void addItem(String raw) {
        final v = raw.trim();
        if (v.isEmpty || list.contains(v)) return;
        setState(() {
          field.value = <String>[...list, v];
          field.present = true;
          addCtrl.clear();
        });
        _emitUpdate();
      }

      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            labelText,
            style: Theme.of(context).textTheme.labelMedium?.copyWith(
              color: tokens.inkSecondary,
            ),
          ),
          const SizedBox(height: 6),
          if (list.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Wrap(
                spacing: 6,
                runSpacing: 6,
                children: list
                    .map(
                      (item) => InputChip(
                        label: Text(item, style: const TextStyle(fontSize: 12)),
                        backgroundColor: tokens.surfaceSubtle,
                        side: BorderSide(color: tokens.borderSubtle),
                        onDeleted: () {
                          setState(() {
                            field.value = list
                                .where((x) => x != item)
                                .toList();
                            field.present = true;
                          });
                          _emitUpdate();
                        },
                      ),
                    )
                    .toList(),
              ),
            ),
          Row(
            children: <Widget>[
              Expanded(
                child: TextField(
                  key: Key('ide-form-list-input-${field.key}'),
                  controller: addCtrl,
                  onSubmitted: addItem,
                  decoration: InputDecoration(
                    isDense: true,
                    hintText: l10n.ideFormListItemHint,
                    border: const OutlineInputBorder(),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              OutlinedButton(
                onPressed: () => addItem(addCtrl.text),
                child: Text(l10n.ideFormAddItem),
              ),
              if (field.fieldType == 'refList') ...<Widget>[
                const SizedBox(width: 6),
                OutlinedButton.icon(
                  onPressed: () async {
                    final picked = await _pickSymbol(context, field.refType);
                    if (picked != null) addItem(picked);
                  },
                  icon: const Icon(YggIcons.search, size: 15),
                  label: Text(l10n.ideFormPickRef),
                ),
              ],
            ],
          ),
        ],
      );
    }

    if (field.fieldType == 'yaml') {
      final ctrl = _textCtrls.putIfAbsent(
        field.key,
        () => TextEditingController(text: field.yamlText ?? ''),
      );
      return TextField(
        key: Key('ide-form-field-${field.key}'),
        controller: ctrl,
        minLines: 3,
        maxLines: 10,
        style: yggMonoTextStyle(
          platform: Theme.of(context).platform,
          fontSize: 12.5,
          height: 1.5,
          color: tokens.inkPrimary,
        ),
        decoration: InputDecoration(
          labelText: labelText,
          helperText: l10n.ideFormYamlBlockHint,
          alignLabelWithHint: true,
          border: const OutlineInputBorder(),
        ),
        onChanged: (String next) {
          field.yamlText = next;
          field.present = next.trim().isNotEmpty;
          _emitUpdate();
        },
      );
    }

    final ctrl = _textCtrls.putIfAbsent(
      field.key,
      () => TextEditingController(
        text: field.value == null ? '' : field.value.toString(),
      ),
    );
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Expanded(
          child: TextField(
            key: Key('ide-form-field-${field.key}'),
            controller: ctrl,
            minLines: field.fieldType == 'multiline' ? 2 : 1,
            maxLines: field.fieldType == 'multiline' ? 5 : 1,
            decoration: InputDecoration(
              labelText: labelText,
              isDense: true,
              alignLabelWithHint: field.fieldType == 'multiline',
              border: const OutlineInputBorder(),
            ),
            onChanged: (String next) {
              field.value = next;
              field.present = next.trim().isNotEmpty;
              _emitUpdate();
            },
          ),
        ),
        if (field.fieldType == 'ref') ...<Widget>[
          const SizedBox(width: 6),
          OutlinedButton.icon(
            onPressed: () async {
              final picked = await _pickSymbol(context, field.refType);
              if (picked != null) {
                setState(() {
                  ctrl.text = picked;
                  field.value = picked;
                  field.present = true;
                });
                _emitUpdate();
              }
            },
            icon: const Icon(YggIcons.search, size: 15),
            label: Text(l10n.ideFormPickRef),
          ),
        ],
      ],
    );
  }
}
