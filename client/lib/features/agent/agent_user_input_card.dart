import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 提问卡片当前状态。
enum AgentUserInputStatus { pending, submitting, submitted, skipped, cancelled }

/// 一轮内联交互式提问与选项表单卡片状态。
class AgentUserInputItem {
  AgentUserInputItem({
    required this.requestId,
    required this.title,
    required this.fields,
    this.status = AgentUserInputStatus.pending,
    this.submittedAnswers = const <AgentUserInputAnswerModel>[],
  });

  final String requestId;
  final String title;
  final List<AgentUserInputFieldModel> fields;
  AgentUserInputStatus status;
  List<AgentUserInputAnswerModel> submittedAnswers;

  bool get isPending => status == AgentUserInputStatus.pending;
  bool get isSubmitting => status == AgentUserInputStatus.submitting;
  bool get isResolved =>
      status == AgentUserInputStatus.submitted ||
      status == AgentUserInputStatus.skipped ||
      status == AgentUserInputStatus.cancelled;
}

/// 右侧「AI 助手」对话流内的交互式提问与选项卡片。
class AgentUserInputCard extends StatefulWidget {
  const AgentUserInputCard({
    super.key,
    required this.item,
    required this.onSubmit,
    required this.onSkip,
  });

  final AgentUserInputItem item;
  final ValueChanged<List<AgentUserInputAnswerModel>> onSubmit;
  final VoidCallback onSkip;

  @override
  State<AgentUserInputCard> createState() => _AgentUserInputCardState();
}

class _AgentUserInputCardState extends State<AgentUserInputCard> {
  final Map<String, String?> _singleChoices = <String, String?>{};
  final Set<String> _otherSelected = <String>{};
  final Map<String, TextEditingController> _otherCtrls =
      <String, TextEditingController>{};
  final Map<String, Set<String>> _multiChoices = <String, Set<String>>{};
  final Map<String, bool?> _boolChoices = <String, bool?>{};
  final Map<String, TextEditingController> _textCtrls =
      <String, TextEditingController>{};
  final Map<String, bool> _revealedSecrets = <String, bool>{};
  final Set<String> _dirtyFields = <String>{};

  @override
  void initState() {
    super.initState();
    _initDrafts();
  }

  void _initDrafts() {
    for (final field in widget.item.fields) {
      switch (field.kind) {
        case AgentUserInputFieldKind.singleSelect:
          final def = field.defaultValues.isNotEmpty
              ? field.defaultValues.first
              : null;
          if (def != null) {
            final matchesOption = field.options.any((o) => o.value == def);
            if (matchesOption) {
              _singleChoices[field.id] = def;
            } else if (field.allowOther) {
              _otherSelected.add(field.id);
              _otherCtrls[field.id] = TextEditingController(text: def);
            }
          }
          if (field.allowOther) {
            _otherCtrls.putIfAbsent(field.id, TextEditingController.new);
          }
          break;
        case AgentUserInputFieldKind.multiSelect:
          final validValues = field.options.map((o) => o.value).toSet();
          _multiChoices[field.id] = field.defaultValues
              .where(validValues.contains)
              .toSet();
          break;
        case AgentUserInputFieldKind.boolean:
          _boolChoices[field.id] = field.defaultBool;
          break;
        case AgentUserInputFieldKind.text:
        case AgentUserInputFieldKind.integer:
        case AgentUserInputFieldKind.number:
          final initial = (!field.isSecret && field.defaultValues.isNotEmpty)
              ? field.defaultValues.first
              : '';
          _textCtrls[field.id] = TextEditingController(text: initial);
          _revealedSecrets[field.id] = false;
          break;
      }
    }
  }

  @override
  void dispose() {
    for (final ctrl in _otherCtrls.values) {
      ctrl.dispose();
    }
    for (final ctrl in _textCtrls.values) {
      ctrl.dispose();
    }
    super.dispose();
  }

  Map<String, AgentUserInputAnswerModel> _collectDraftAnswers() {
    final out = <String, AgentUserInputAnswerModel>{};
    for (final field in widget.item.fields) {
      switch (field.kind) {
        case AgentUserInputFieldKind.singleSelect:
          if (_otherSelected.contains(field.id)) {
            out[field.id] = AgentUserInputAnswerModel(
              fieldId: field.id,
              values: <String>[_otherCtrls[field.id]?.text ?? ''],
            );
          } else {
            final chosen = _singleChoices[field.id];
            if (chosen != null) {
              out[field.id] = AgentUserInputAnswerModel(
                fieldId: field.id,
                values: <String>[chosen],
              );
            }
          }
          break;
        case AgentUserInputFieldKind.multiSelect:
          final selected = _multiChoices[field.id] ?? const <String>{};
          final ordered = field.options
              .where((o) => selected.contains(o.value))
              .map((o) => o.value)
              .toList(growable: false);
          if (ordered.isNotEmpty ||
              field.required ||
              (field.minItems ?? 0) > 0) {
            out[field.id] = AgentUserInputAnswerModel(
              fieldId: field.id,
              values: ordered,
            );
          }
          break;
        case AgentUserInputFieldKind.boolean:
          final value = _boolChoices[field.id];
          if (value != null) {
            out[field.id] = AgentUserInputAnswerModel(
              fieldId: field.id,
              boolValue: value,
            );
          }
          break;
        case AgentUserInputFieldKind.text:
        case AgentUserInputFieldKind.integer:
        case AgentUserInputFieldKind.number:
          final text = _textCtrls[field.id]?.text ?? '';
          if (text.isNotEmpty) {
            out[field.id] = AgentUserInputAnswerModel(
              fieldId: field.id,
              values: <String>[text],
            );
          }
          break;
      }
    }
    return out;
  }

  String? _errorText(
    AppLocalizations l10n,
    AgentUserInputFieldModel field,
    AgentUserInputValidationError? err,
  ) {
    if (err == null) return null;
    return switch (err) {
      AgentUserInputValidationError.required => l10n.agentUserInputErrRequired,
      AgentUserInputValidationError.otherEmpty =>
        l10n.agentUserInputErrOtherEmpty,
      AgentUserInputValidationError.tooFew => l10n.agentUserInputErrTooFew(
        field.minItems ?? 1,
      ),
      AgentUserInputValidationError.tooMany => l10n.agentUserInputErrTooMany(
        field.maxItems ?? field.options.length,
      ),
      AgentUserInputValidationError.invalidInteger =>
        l10n.agentUserInputErrInvalidInt,
      AgentUserInputValidationError.invalidNumber =>
        l10n.agentUserInputErrInvalidNum,
      AgentUserInputValidationError.invalidOption =>
        l10n.agentUserInputErrInvalidOption,
    };
  }

  String? _multiRangeHint(
    AppLocalizations l10n,
    AgentUserInputFieldModel field,
  ) {
    if (field.kind != AgentUserInputFieldKind.multiSelect) return null;
    final min = field.minItems;
    final max = field.maxItems;
    if (min != null && max != null) {
      return l10n.agentUserInputRangeHint(min, max);
    }
    if (min != null && min > 0) {
      return l10n.agentUserInputMinHint(min);
    }
    if (max != null) {
      return l10n.agentUserInputMaxHint(max);
    }
    return null;
  }

  String _summarizeFieldAnswer(
    AppLocalizations l10n,
    AgentUserInputFieldModel field,
  ) {
    if (field.isSecret) {
      return '•••••• ${l10n.agentUserInputSecretMasked}';
    }
    final answer = widget.item.submittedAnswers
        .where((a) => a.fieldId == field.id)
        .firstOrNull;
    if (answer == null) return l10n.agentUserInputSkippedTag;
    if (field.kind == AgentUserInputFieldKind.boolean) {
      return answer.boolValue == true
          ? l10n.agentUserInputBooleanYes
          : l10n.agentUserInputBooleanNo;
    }
    final labels = answer.values
        .map((val) {
          final opt = field.options.where((o) => o.value == val).firstOrNull;
          return opt?.label ?? val;
        })
        .where((s) => s.isNotEmpty)
        .toList(growable: false);
    return labels.isEmpty ? l10n.agentUserInputSkippedTag : labels.join('、');
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final item = widget.item;
    final drafts = _collectDraftAnswers();
    final canSubmit = canSubmitUserInputForm(item.fields, drafts);
    final isActive = item.isPending || item.isSubmitting;

    return Container(
      key: Key('agent-user-input-card-${item.requestId}'),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: tokens.surface,
        borderRadius: BorderRadius.circular(tokens.radiusMd),
        border: Border.all(
          color: isActive ? tokens.borderStrong : tokens.borderSubtle,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(
                YggIcons.listChecks,
                size: 14.5,
                color: isActive ? tokens.inkPrimary : tokens.inkTertiary,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  item.title.trim().isNotEmpty
                      ? item.title.trim()
                      : l10n.agentUserInputTitle,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    fontSize: 12.5,
                    color: tokens.inkPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              if (item.status == AgentUserInputStatus.submitted)
                YggPill(
                  key: Key('agent-ui-submitted-${item.requestId}'),
                  label: l10n.agentUserInputSubmittedTag,
                  foreground: tokens.inkSecondary,
                  background: tokens.surfaceSubtle,
                  compact: true,
                )
              else if (item.status == AgentUserInputStatus.skipped)
                YggPill(
                  key: Key('agent-ui-skipped-${item.requestId}'),
                  label: l10n.agentUserInputSkippedTag,
                  foreground: tokens.inkTertiary,
                  background: tokens.surfaceSubtle,
                  compact: true,
                )
              else if (item.status == AgentUserInputStatus.cancelled)
                YggPill(
                  key: Key('agent-ui-cancelled-${item.requestId}'),
                  label: l10n.agentCancelledNotice,
                  foreground: tokens.inkTertiary,
                  background: tokens.surfaceSubtle,
                  compact: true,
                ),
            ],
          ),
          if (item.status == AgentUserInputStatus.submitted) ...<Widget>[
            const SizedBox(height: 8),
            for (final field in item.fields)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      '${(field.header?.trim().isNotEmpty ?? false) ? field.header!.trim() : field.label}：',
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkSecondary,
                      ),
                    ),
                    Expanded(
                      child: Text(
                        _summarizeFieldAnswer(l10n, field),
                        key: Key('agent-ui-summary-${item.requestId}-${field.id}'),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkPrimary,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
          ] else if (isActive) ...<Widget>[
            const SizedBox(height: 10),
            for (var i = 0; i < item.fields.length; i++) ...<Widget>[
              if (i > 0)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Divider(height: 1, color: tokens.borderSubtle),
                ),
              _buildFieldBlock(context, l10n, tokens, item.fields[i], drafts),
            ],
            const SizedBox(height: 12),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                OutlinedButton(
                  key: Key('agent-ui-skip-${item.requestId}'),
                  onPressed: item.isSubmitting ? null : widget.onSkip,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: tokens.inkSecondary,
                    side: BorderSide(color: tokens.borderSubtle),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 6,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  child: Text(
                    l10n.agentUserInputSkipBtn,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  key: Key('agent-ui-submit-${item.requestId}'),
                  onPressed: canSubmit && !item.isSubmitting
                      ? () {
                          final payload = buildUserInputAnswersPayload(
                            item.fields,
                            _collectDraftAnswers(),
                          );
                          widget.onSubmit(payload);
                        }
                      : null,
                  style: FilledButton.styleFrom(
                    backgroundColor: tokens.accentPrimary,
                    foregroundColor: Theme.of(context).colorScheme.onPrimary,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 6,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  child: Text(
                    l10n.agentUserInputSubmitBtn,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: canSubmit && !item.isSubmitting
                          ? Theme.of(context).colorScheme.onPrimary
                          : tokens.inkTertiary,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildFieldBlock(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    AgentUserInputFieldModel field,
    Map<String, AgentUserInputAnswerModel> drafts,
  ) {
    final rangeHint = _multiRangeHint(l10n, field);
    final err = _dirtyFields.contains(field.id)
        ? validateUserInputField(field, drafts[field.id])
        : null;
    final errorMsg = _errorText(l10n, field, err);
    final headerText = field.header?.trim() ?? '';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Wrap(
          spacing: 6,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            if (headerText.isNotEmpty)
              YggPill(
                label: headerText,
                foreground: tokens.inkSecondary,
                background: tokens.surfaceSubtle,
                compact: true,
              ),
            Text(
              field.label.trim().isNotEmpty
                  ? field.label.trim()
                  : l10n.agentUserInputTitle,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkPrimary,
                fontWeight: FontWeight.w600,
              ),
            ),
            if (!field.required)
              Text(
                l10n.agentUserInputOptionalTag,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10.5,
                  color: tokens.inkTertiary,
                ),
              ),
            if (rangeHint != null)
              Text(
                rangeHint,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10.5,
                  color: tokens.inkTertiary,
                ),
              ),
          ],
        ),
        if (field.description?.trim().isNotEmpty ?? false) ...<Widget>[
          const SizedBox(height: 3),
          Text(
            field.description!.trim(),
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: tokens.inkSecondary,
              height: 1.4,
            ),
          ),
        ],
        const SizedBox(height: 8),
        switch (field.kind) {
          AgentUserInputFieldKind.singleSelect => _buildSingleSelect(
            context,
            l10n,
            tokens,
            field,
          ),
          AgentUserInputFieldKind.multiSelect => _buildMultiSelect(
            context,
            tokens,
            field,
          ),
          AgentUserInputFieldKind.boolean => _buildBoolean(
            context,
            l10n,
            tokens,
            field,
          ),
          AgentUserInputFieldKind.text ||
          AgentUserInputFieldKind.integer ||
          AgentUserInputFieldKind.number => _buildTextInput(
            context,
            l10n,
            tokens,
            field,
          ),
        },
        if (errorMsg != null) ...<Widget>[
          const SizedBox(height: 4),
          Text(
            errorMsg,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              fontSize: 11,
              color: tokens.semanticError,
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildSingleSelect(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    AgentUserInputFieldModel field,
  ) {
    final disabled = widget.item.isSubmitting;
    final isOtherChosen = _otherSelected.contains(field.id);
    final selectedValue = isOtherChosen ? null : _singleChoices[field.id];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final opt in field.options) ...<Widget>[
          _OptionTile(
            tileKey: Key('agent-ui-opt-${widget.item.requestId}-${field.id}-${opt.value}'),
            label: opt.label,
            description: opt.description,
            selected: selectedValue == opt.value,
            multi: false,
            disabled: disabled,
            onTap: () {
              setState(() {
                _dirtyFields.add(field.id);
                _otherSelected.remove(field.id);
                _singleChoices[field.id] = opt.value;
              });
            },
          ),
          const SizedBox(height: 5),
        ],
        if (field.allowOther) ...<Widget>[
          _OptionTile(
            tileKey: Key('agent-ui-other-${widget.item.requestId}-${field.id}'),
            label: l10n.agentUserInputOtherOption,
            selected: isOtherChosen,
            multi: false,
            disabled: disabled,
            onTap: () {
              setState(() {
                _dirtyFields.add(field.id);
                _otherSelected.add(field.id);
                _singleChoices[field.id] = null;
              });
            },
          ),
          if (isOtherChosen) ...<Widget>[
            const SizedBox(height: 6),
            TextField(
              key: Key(
                'agent-ui-other-input-${widget.item.requestId}-${field.id}',
              ),
              controller: _otherCtrls[field.id],
              enabled: !disabled,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkPrimary,
              ),
              decoration: InputDecoration(
                hintText: l10n.agentUserInputOtherHint,
                isDense: true,
                filled: true,
                fillColor: tokens.surfaceSubtle,
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 8,
                ),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(tokens.radiusSm),
                  borderSide: BorderSide(color: tokens.borderSubtle),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(tokens.radiusSm),
                  borderSide: BorderSide(color: tokens.borderSubtle),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(tokens.radiusSm),
                  borderSide: BorderSide(color: tokens.accentPrimary),
                ),
              ),
              onChanged: (_) => setState(() => _dirtyFields.add(field.id)),
            ),
          ],
        ],
      ],
    );
  }

  Widget _buildMultiSelect(
    BuildContext context,
    YggThemeTokens tokens,
    AgentUserInputFieldModel field,
  ) {
    final disabled = widget.item.isSubmitting;
    final selected = _multiChoices.putIfAbsent(field.id, () => <String>{});
    final atMax =
        field.maxItems != null && selected.length >= field.maxItems!;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final opt in field.options) ...<Widget>[
          _OptionTile(
            tileKey: Key(
              'agent-ui-multi-${widget.item.requestId}-${field.id}-${opt.value}',
            ),
            label: opt.label,
            description: opt.description,
            selected: selected.contains(opt.value),
            multi: true,
            disabled: disabled || (atMax && !selected.contains(opt.value)),
            onTap: () {
              setState(() {
                _dirtyFields.add(field.id);
                if (selected.contains(opt.value)) {
                  selected.remove(opt.value);
                } else if (!atMax) {
                  selected.add(opt.value);
                }
              });
            },
          ),
          const SizedBox(height: 5),
        ],
      ],
    );
  }

  Widget _buildBoolean(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    AgentUserInputFieldModel field,
  ) {
    final disabled = widget.item.isSubmitting;
    final value = _boolChoices[field.id];
    final onPrimary = Theme.of(context).colorScheme.onPrimary;

    return Row(
      children: <Widget>[
        Expanded(
          child: OutlinedButton(
            key: Key('agent-ui-bool-yes-${widget.item.requestId}-${field.id}'),
            onPressed: disabled
                ? null
                : () => setState(() {
                    _dirtyFields.add(field.id);
                    _boolChoices[field.id] = true;
                  }),
            style: OutlinedButton.styleFrom(
              backgroundColor: value == true
                  ? tokens.accentPrimary
                  : tokens.surfaceSubtle,
              foregroundColor: value == true ? onPrimary : tokens.inkPrimary,
              side: BorderSide(
                color: value == true
                    ? tokens.accentPrimary
                    : tokens.borderSubtle,
              ),
              padding: const EdgeInsets.symmetric(vertical: 7),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
            child: Text(
              l10n.agentUserInputBooleanYes,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: value == true ? onPrimary : tokens.inkPrimary,
              ),
            ),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: OutlinedButton(
            key: Key('agent-ui-bool-no-${widget.item.requestId}-${field.id}'),
            onPressed: disabled
                ? null
                : () => setState(() {
                    _dirtyFields.add(field.id);
                    _boolChoices[field.id] = false;
                  }),
            style: OutlinedButton.styleFrom(
              backgroundColor: value == false
                  ? tokens.accentPrimary
                  : tokens.surfaceSubtle,
              foregroundColor: value == false ? onPrimary : tokens.inkPrimary,
              side: BorderSide(
                color: value == false
                    ? tokens.accentPrimary
                    : tokens.borderSubtle,
              ),
              padding: const EdgeInsets.symmetric(vertical: 7),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
            child: Text(
              l10n.agentUserInputBooleanNo,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: value == false ? onPrimary : tokens.inkPrimary,
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildTextInput(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    AgentUserInputFieldModel field,
  ) {
    final disabled = widget.item.isSubmitting;
    final ctrl = _textCtrls.putIfAbsent(field.id, TextEditingController.new);
    final revealed = _revealedSecrets[field.id] == true;
    final keyboardType = switch (field.kind) {
      AgentUserInputFieldKind.integer => const TextInputType.numberWithOptions(
        signed: true,
      ),
      AgentUserInputFieldKind.number => const TextInputType.numberWithOptions(
        signed: true,
        decimal: true,
      ),
      _ => TextInputType.text,
    };

    return TextField(
      key: Key('agent-ui-input-${widget.item.requestId}-${field.id}'),
      controller: ctrl,
      enabled: !disabled,
      keyboardType: keyboardType,
      obscureText: field.isSecret && !revealed,
      autocorrect: !field.isSecret,
      enableSuggestions: !field.isSecret,
      style: Theme.of(context).textTheme.bodySmall?.copyWith(
        color: tokens.inkPrimary,
      ),
      decoration: InputDecoration(
        hintText: l10n.agentUserInputInputHint,
        isDense: true,
        filled: true,
        fillColor: tokens.surfaceSubtle,
        contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        suffixIcon: field.isSecret
            ? IconButton(
                key: Key(
                  'agent-ui-secret-toggle-${widget.item.requestId}-${field.id}',
                ),
                tooltip: revealed
                    ? l10n.agentUserInputHideSecretTooltip
                    : l10n.agentUserInputShowSecretTooltip,
                icon: Icon(
                  revealed ? YggIcons.eyeOff : YggIcons.preview,
                  size: 15,
                  color: tokens.inkSecondary,
                ),
                onPressed: () => setState(
                  () => _revealedSecrets[field.id] = !revealed,
                ),
              )
            : null,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
          borderSide: BorderSide(color: tokens.borderSubtle),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
          borderSide: BorderSide(color: tokens.borderSubtle),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
          borderSide: BorderSide(color: tokens.accentPrimary),
        ),
      ),
      onChanged: (_) => setState(() => _dirtyFields.add(field.id)),
    );
  }
}

class _OptionTile extends StatelessWidget {
  const _OptionTile({
    required this.tileKey,
    required this.label,
    this.description,
    required this.selected,
    required this.multi,
    required this.disabled,
    required this.onTap,
  });

  final Key tileKey;
  final String label;
  final String? description;
  final bool selected;
  final bool multi;
  final bool disabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final fg = disabled
        ? tokens.inkTertiary
        : (selected ? tokens.inkPrimary : tokens.inkSecondary);

    return Material(
      color: selected ? tokens.accentPrimarySoft : tokens.surfaceSubtle,
      borderRadius: BorderRadius.circular(tokens.radiusSm),
      child: InkWell(
        key: tileKey,
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        onTap: disabled ? null : onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 7),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(tokens.radiusSm),
            border: Border.all(
              color: selected ? tokens.accentPrimary : tokens.borderSubtle,
            ),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.only(top: 1),
                child: Container(
                  width: 14,
                  height: 14,
                  decoration: BoxDecoration(
                    color: selected ? tokens.accentPrimary : Colors.transparent,
                    borderRadius: BorderRadius.circular(multi ? 3 : 999),
                    border: Border.all(
                      color: selected
                          ? tokens.accentPrimary
                          : (disabled
                                ? tokens.borderSubtle
                                : tokens.borderStrong),
                    ),
                  ),
                  child: selected
                      ? Icon(
                          YggIcons.check,
                          size: 10,
                          color: Theme.of(context).colorScheme.onPrimary,
                        )
                      : null,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      label,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: fg,
                        fontWeight: selected
                            ? FontWeight.w600
                            : FontWeight.w400,
                      ),
                    ),
                    if (description?.trim().isNotEmpty ?? false) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        description!.trim(),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          fontSize: 10.5,
                          color: disabled
                              ? tokens.inkTertiary
                              : tokens.inkSecondary,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
