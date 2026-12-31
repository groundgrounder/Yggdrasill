// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appTitle => 'Yggdrasill';

  @override
  String get bootstrapSubtitle => 'v1.4.0 Engine Diagnostics';

  @override
  String get bootstrapEditionBadge => 'Local Engine';

  @override
  String get themeSwitchToDark => 'Switch to Dark';

  @override
  String get themeSwitchToLight => 'Switch to Light';

  @override
  String get themeLabelLight => 'Light';

  @override
  String get themeLabelDark => 'Dark';

  @override
  String get themeLabelSystem => 'System';

  @override
  String get themePresetGallery => 'Gallery White';

  @override
  String get themePresetPaper => 'Warm Paper';

  @override
  String get engineCardTitle => 'Engine Status';

  @override
  String get engineCardSubtitle => 'Core engine loaded by Rust QuickJS';

  @override
  String get engineStatusReady => 'QuickJS Ready';

  @override
  String get engineStatusLoading => 'Loading Rust core…';

  @override
  String get engineStatusError => 'Engine load failed';

  @override
  String get engineMetricVersion => 'Version';

  @override
  String get engineMetricRuntime => 'Stack';

  @override
  String get engineMetricRuntimeValue => 'Rust, rquickjs, rustls';

  @override
  String get engineMetricBundleSize => 'Bundle Size';

  @override
  String get engineMetricFingerprint => 'SHA-256 Checksum';

  @override
  String get engineRetryAction => 'Reload Status';

  @override
  String get selfCheckSectionTitle => 'Engine Self-Check';

  @override
  String get selfCheckSectionLead =>
      'Runs world initialization, context building, and rule checking through Rust and QuickJS.';

  @override
  String get selfCheckRunAction => 'Run Self-Check';

  @override
  String get selfCheckRunningAction => 'Running…';

  @override
  String get selfCheckEmptyTitle => 'No self-check run yet';

  @override
  String get selfCheckEmptyBody =>
      'Run the check to inspect stage timings, counts, and a context preview.';

  @override
  String get selfCheckErrorTitle => 'Self-check failed';

  @override
  String get selfCheckSummaryPassed => 'All self-checks passed';

  @override
  String selfCheckDurationMs(int ms) {
    return '$ms ms';
  }

  @override
  String get selfCheckStepSandbox => '1. World initialization';

  @override
  String get selfCheckStepContext => '2. Context assembly';

  @override
  String get selfCheckStepCheck => '3. Worldbook rule check';

  @override
  String selfCheckSandboxDetail(int floor, int fileCount, String currentTime) {
    return 'Turn $floor · $fileCount files · Time $currentTime';
  }

  @override
  String selfCheckContextDetail(int charCount) {
    return '$charCount chars · Protocol and world state tags present';
  }

  @override
  String selfCheckCheckDetail(int errorCount, int hintCount, int fileCount) {
    return '$errorCount errors · $hintCount hints · $fileCount files checked';
  }

  @override
  String get selfCheckPreviewTitle => 'Context Excerpt';

  @override
  String get readingSampleTitle => 'Typography Preview';

  @override
  String get readingSampleBody =>
      'Autumn rain fell across the flagstone lane as lantern light swayed beneath wet eaves. Distant watch drums marked the deepening night.';

  @override
  String get readingSampleMeta => 'Line height 1.75, font size 16 pt';

  @override
  String bundleBytesFormat(String kb) {
    return '$kb KB';
  }

  @override
  String get commonBack => 'Back';

  @override
  String get commonCancel => 'Cancel';

  @override
  String get commonConfirm => 'Confirm';

  @override
  String get commonSave => 'Save';

  @override
  String get commonDelete => 'Delete';

  @override
  String get commonRetry => 'Retry';

  @override
  String get commonMore => 'More';

  @override
  String get commonEmpty => 'No content';

  @override
  String get libraryTitle => 'My Projects';

  @override
  String get libraryActionNewWorld => 'New Project';

  @override
  String get libraryActionImport => 'Import';

  @override
  String get libraryActionSettings => 'Settings';

  @override
  String libraryFloorCount(int floor) {
    return 'Turn $floor';
  }

  @override
  String libraryPendingGrowthBadge(int count) {
    return '$count pending';
  }

  @override
  String get libraryMenuExportPng => 'Export .png Card';

  @override
  String get libraryMenuExportZip => 'Export .zip Package';

  @override
  String get libraryMenuDelete => 'Delete Project';

  @override
  String get libraryEmptyTitle => 'No projects yet';

  @override
  String get libraryEmptyBody =>
      'Create a new project, or import from a Character Card or world package.';

  @override
  String get libraryActionSamples => 'Samples';

  @override
  String get librarySampleSanguoTitle => 'Romance of the Three Kingdoms';

  @override
  String get librarySampleCamelotTitle => 'The Rise of Camelot';

  @override
  String librarySampleInstallAction(String title) {
    return 'Install $title';
  }

  @override
  String librarySampleRestoreAction(String title) {
    return 'Reset $title';
  }

  @override
  String get libraryMenuResetBundled => 'Reset Sample Project';

  @override
  String get libraryResetBundledTitle => 'Reset Sample Project';

  @override
  String libraryResetBundledBody(String title) {
    return 'Restore $title to the bundled version. Local edits in this sample will be cleared; other projects are unaffected.';
  }

  @override
  String get libraryResetBundledConfirm => 'Reset';

  @override
  String get libraryDeleteConfirmTitle => 'Delete this project?';

  @override
  String libraryDeleteConfirmBody(String title) {
    return 'This permanently removes local Worldbook files and all roleplay saves for \"$title\". This action cannot be undone.';
  }

  @override
  String libraryImportSuccess(String title) {
    return 'Imported \"$title\"';
  }

  @override
  String libraryImportError(String detail) {
    return 'Import failed: $detail';
  }

  @override
  String libraryExportSuccess(String path, String kb) {
    return 'Exported to $path ($kb KB)';
  }

  @override
  String libraryExportError(String detail) {
    return 'Export failed: $detail';
  }

  @override
  String get libraryNewDialogTitle => 'New Project';

  @override
  String get libraryNewFieldTitle => 'Project Name';

  @override
  String get libraryNewFieldTitleHint => 'e.g., Harbor of Lanterns';

  @override
  String get libraryNewFieldPremise => 'World Premise (Optional)';

  @override
  String get libraryNewFieldPremiseHint =>
      'e.g., A fog-bound archipelago port where the old lighthouse bell tolls at every high tide.';

  @override
  String get libraryNewFieldProtagonist => 'Protagonist (Optional)';

  @override
  String get libraryNewFieldProtagonistHint => 'e.g., Lin Mo';

  @override
  String get libraryNewFieldOpening => 'Opening Message (Optional)';

  @override
  String get libraryNewFieldOpeningHint =>
      'At dusk, bronze lanterns along the wooden pier flicker to life one by one…';

  @override
  String get libraryNewCreateAction => 'Create Project';

  @override
  String get libraryNewTitleRequired => 'Enter a project name or world premise';

  @override
  String get libraryNewAdvancedToggle => 'Advanced';

  @override
  String get libraryImportDialogTitle => 'Select a File to Import';

  @override
  String get settingsTitle => 'Settings';

  @override
  String get settingsAutoSavingStatus => 'Saving…';

  @override
  String get settingsAutoSavedStatus => 'Saved';

  @override
  String get settingsAutoSaveFailedStatus => 'Save failed';

  @override
  String get settingsSectionPrimary => 'Primary Model';

  @override
  String get settingsSectionPrimaryLead =>
      'Fill in these 3 fields to get started. Reused by background tasks unless a separate Background Model is enabled.';

  @override
  String get settingsFieldBaseUrl => 'API Base URL';

  @override
  String get settingsFieldBaseUrlHint => 'https://api.openai.com/v1';

  @override
  String get settingsFieldApiKey => 'API Key';

  @override
  String get settingsFieldApiKeyHint =>
      'Encrypted during cloud sync when enabled.';

  @override
  String get settingsFieldModel => 'Model Name';

  @override
  String get settingsFieldModelHint =>
      'e.g., gpt-4o, deepseek-chat, gemini-2.5-pro';

  @override
  String get settingsModelsRefreshTooltip => 'Refresh available models';

  @override
  String get settingsModelsSelectTooltip => 'Select model';

  @override
  String settingsModelsFetchFailed(String detail) {
    return 'Failed to load models: $detail';
  }

  @override
  String get settingsReasoningEffortLabel => 'Reasoning Effort';

  @override
  String get settingsReasoningEffortPrefix => 'Reasoning effort: ';

  @override
  String get reasoningEffortDefault => 'Default';

  @override
  String get reasoningEffortLow => 'Low';

  @override
  String get reasoningEffortMedium => 'Medium';

  @override
  String get reasoningEffortHigh => 'High';

  @override
  String get settingsTestConnection => 'Test Connection';

  @override
  String get settingsTestingConnection => 'Testing…';

  @override
  String settingsTestPassed(int ms, String preview) {
    return 'Connected ($ms ms): $preview';
  }

  @override
  String settingsTestFailed(String detail) {
    return 'Connection failed: $detail';
  }

  @override
  String get settingsPrimaryParamsHeading => 'Sampling Parameters (Optional)';

  @override
  String get settingsSectionAdvanced => 'Advanced';

  @override
  String get settingsSectionAdvancedLead =>
      'Configure a separate Background Model, response format, and built-in skill permissions.';

  @override
  String get settingsSeparateBookkeeper => 'Use separate Background Model';

  @override
  String get settingsSeparateBookkeeperDesc =>
      'Background state updates and lightweight tasks omit chat history, so a smaller model can be used.';

  @override
  String get settingsBookkeeperBaseUrl => 'Background Model API Base URL';

  @override
  String get settingsBookkeeperApiKey => 'Background Model API Key';

  @override
  String get settingsBookkeeperModel => 'Background Model Name';

  @override
  String get settingsResponseModeLabel => 'Background Response Format';

  @override
  String get settingsResponseModePromptJson => 'Prompted JSON (Recommended)';

  @override
  String get settingsResponseModeJsonSchema => 'Structured output json_schema';

  @override
  String get settingsTemperatureLabel => 'Temperature';

  @override
  String get settingsMaxTokensHint => 'Leave blank for model default';

  @override
  String get settingsMaxTokensLabel => 'Max Tokens';

  @override
  String get settingsSectionReading => 'Reading';

  @override
  String get settingsThemePresetLabel => 'Theme';

  @override
  String get settingsThemeModeLabel => 'Color Mode';

  @override
  String get settingsLanguageLabel => 'Language';

  @override
  String get settingsLanguageSystem => 'System';

  @override
  String get settingsLanguageEn => 'English';

  @override
  String get settingsLanguageZh => '简体中文';

  @override
  String settingsFontSizeLabel(String size) {
    return 'Body Font Size: $size pt';
  }

  @override
  String settingsLineHeightLabel(String height) {
    return 'Line Height: $height';
  }

  @override
  String get settingsReadingPreviewText =>
      'Autumn rain fell across the flagstone lane as lantern light swayed beneath wet eaves. Distant watch drums marked the deepening night.';

  @override
  String get settingsSectionDiagnostics => 'Engine Diagnostics';

  @override
  String get settingsDiagnosticsSubtitle =>
      'Inspect engine status and run self-checks';

  @override
  String get settingsOpenDiagnostics => 'Open Diagnostics';

  @override
  String get playMenuCanonize => 'Import Chat History';

  @override
  String get playMenuExportPng => 'Export .png Card';

  @override
  String get playMenuExportZip => 'Export .zip Package';

  @override
  String get playMenuSaves => 'Saves';

  @override
  String get playTooltipGrowthInbox => 'Lore Updates';

  @override
  String get playTooltipStateDrawer => 'Current State';

  @override
  String get playTooltipWorldViewer => 'World';

  @override
  String get playPlayerLabel => 'You';

  @override
  String get playOpeningTag => 'Opening';

  @override
  String playFloorTag(int floor) {
    return 'Turn $floor';
  }

  @override
  String get playStreamingStatus => 'Generating…';

  @override
  String get playBookkeepingStatus => 'Updating state…';

  @override
  String get playStopGeneration => 'Stop';

  @override
  String get playInputHint => 'Enter an action or dialogue…';

  @override
  String get playSendTooltip => 'Send';

  @override
  String get playActionRegenerate => 'Regenerate';

  @override
  String get playActionRollback => 'Undo Turn';

  @override
  String get playRollbackConfirmTitle => 'Undo last turn?';

  @override
  String playRollbackConfirmBody(int floor) {
    return 'Reverts Turn $floor prose and its state updates.';
  }

  @override
  String get playRollbackWithGrowthLabel =>
      'Also revert Lore Updates from this turn';

  @override
  String playRollbackWithGrowthCountLabel(int count) {
    return 'Also revert Lore Updates from this turn ($count)';
  }

  @override
  String get playModelNotConfiguredTitle => 'Model not configured';

  @override
  String get playModelNotConfiguredBody =>
      'You can inspect the opening, current state, and world settings. Configure a model to start roleplay.';

  @override
  String get playOpeningGreetingSection => 'Opening Message';

  @override
  String get playOpeningGreetingModePreset => 'Preset';

  @override
  String get playOpeningGreetingModeAi => 'AI Generated';

  @override
  String get playOpeningGreetingModeCustom => 'Custom';

  @override
  String get playOpeningGreetingFallbackNotice =>
      'This plan has no dedicated opening message, so its overview is shown. Switch to AI Generated to draft the first scene.';

  @override
  String get playOpeningGreetingAiHintLabel => 'Opening Prompt (Optional)';

  @override
  String get playOpeningGreetingAiHintPlaceholder =>
      'e.g., Begin on a rainy night entering the city, focusing on the street atmosphere';

  @override
  String get playOpeningGreetingCustomLabel => 'Opening Message Body';

  @override
  String get playOpeningGreetingCustomHint => 'Write the opening scene…';

  @override
  String get playOpeningGreetingCustomRequired => 'Enter an opening message';

  @override
  String get playOpeningGenerateAction => 'Generate Opening';

  @override
  String get playOpeningEmptyHint =>
      'This save has no opening message yet. Generate one or type directly to begin.';

  @override
  String get playGoConfigureModel => 'Configure Model';

  @override
  String get playBookkeeperWarningPrefix => 'Prose kept. State update note: ';

  @override
  String get playSavesSheetTitle => 'Saves';

  @override
  String get playSavesCreateAction => 'New Save';

  @override
  String get playSavesCreateHint => 'Save name (e.g., Branch Two)';

  @override
  String get playSavesActiveTag => 'Active';

  @override
  String get playSavesRenameAction => 'Rename';

  @override
  String get playSavesRenameDialogTitle => 'Rename Save';

  @override
  String get playSavesNameRequired => 'Enter a save name';

  @override
  String get playSavesDeleteConfirmTitle => 'Delete Save';

  @override
  String playSavesDeleteConfirmBody(String name) {
    return 'Delete save \"$name\"? This cannot be undone.';
  }

  @override
  String playSavesResetConfirmBody(String name) {
    return '\"$name\" is the only save. Deleting it creates a new default save.';
  }

  @override
  String get growthSheetTitle => 'Lore Updates';

  @override
  String get growthSheetEmpty =>
      'No Lore Updates waiting for review. Newly introduced characters and locations will appear here as you play.';

  @override
  String growthPendingCountLabel(int count) {
    return '$count pending';
  }

  @override
  String get growthKindRole => 'Character';

  @override
  String get growthKindLocation => 'Location';

  @override
  String get growthKindFaction => 'Faction';

  @override
  String get growthKindEquipment => 'Equipment';

  @override
  String get growthKindEvent => 'Event';

  @override
  String get growthKindStateChange => 'State Change';

  @override
  String get growthStatusPending => 'Pending';

  @override
  String get growthStatusAccepted => 'Accepted';

  @override
  String get growthStatusEdited => 'Edited';

  @override
  String get growthStatusDiscarded => 'Discarded';

  @override
  String get growthActionAccept => 'Accept';

  @override
  String get growthAcceptAllAction => 'Accept All';

  @override
  String get growthAutoApproveSwitchLabel => 'Auto-approve';

  @override
  String growthInlineViewMore(int count) {
    return 'View $count more';
  }

  @override
  String get growthActionEdit => 'Edit';

  @override
  String get growthActionDiscard => 'Discard';

  @override
  String get growthEditDialogTitle => 'Edit Item';

  @override
  String get growthEditFieldTitle => 'Name';

  @override
  String get growthEditFieldSummary => 'Summary';

  @override
  String get stateDrawerTitle => 'Current State';

  @override
  String get stateDrawerReadonlyBadge => 'Read-only';

  @override
  String get stateSectionAnchor => 'Scene Anchor';

  @override
  String get stateLabelWorldline => 'Storyline';

  @override
  String get stateLabelWorldlineDefault => 'Initial Storyline';

  @override
  String get stateLabelTime => 'Current Time';

  @override
  String get stateLabelLocation => 'Current Location';

  @override
  String get stateSectionPresent => 'Characters';

  @override
  String get statePresentTag => 'Present';

  @override
  String get stateAppearedTag => 'Appeared';

  @override
  String get statePlayerTag => 'Player';

  @override
  String get stateSectionVariables => 'Session Variables';

  @override
  String get stateSectionHooks => 'Active Hooks';

  @override
  String get stateSectionReceipts => 'Recent Updates';

  @override
  String get viewerReadonlyBadge => 'Read-only';

  @override
  String get viewerTabTree => 'Event Tree';

  @override
  String get viewerTabCharacters => 'Characters';

  @override
  String get viewerTabWorld => 'World Settings';

  @override
  String get viewerAllWorldlines => 'All Storylines';

  @override
  String get viewerResetZoom => 'Reset Zoom';

  @override
  String get viewerLegendCurrent => 'Current';

  @override
  String get viewerLegendOccurred => 'Occurred';

  @override
  String get viewerLegendUpcoming => 'Upcoming';

  @override
  String get viewerLegendDynamic => 'Dynamic';

  @override
  String get viewerEventTime => 'Time';

  @override
  String get viewerEventBranch => 'Branch';

  @override
  String get viewerEventParticipants => 'Participants';

  @override
  String get viewerEventLocations => 'Locations';

  @override
  String get viewerEventPreconditions => 'Prerequisites';

  @override
  String get viewerEventSummary => 'Summary';

  @override
  String get viewerSearchHint => 'Filter by name, alias, or keyword…';

  @override
  String get viewerEmptyTree =>
      'No event nodes yet. Events will be recorded as roleplay progresses.';

  @override
  String get viewerEmptyCharacters => 'No matching character profiles';

  @override
  String get viewerEmptySettings => 'No matching world settings';

  @override
  String get viewerSectionLocations => 'Locations';

  @override
  String get viewerSectionFactions => 'Factions';

  @override
  String get viewerSectionEquipments => 'Equipment';

  @override
  String get viewerSectionOverview => 'World Overview';

  @override
  String get viewerProfileBasicInfo => 'Basic Info';

  @override
  String get viewerProfileImpression => 'Character Voice & Persona';

  @override
  String get viewerProfileActiveTag => 'Active Stage';

  @override
  String viewerParentLocation(String parent) {
    return 'Parent: $parent';
  }

  @override
  String get canonizeDialogTitle => 'Import Chat History';

  @override
  String get canonizeDialogSubtitle =>
      'Extract story progress from an external .jsonl chat log and create a continuation opening plan in the Worldbook.';

  @override
  String get canonizePickFileAction => 'Select .jsonl File';

  @override
  String get canonizePlanIdLabel => 'Opening Plan Name (Optional)';

  @override
  String get canonizePlanIdHint => 'Leave blank to name by timestamp';

  @override
  String canonizePreviewSummary(int floors, int yggFloors, int turns) {
    return '$floors turns ($yggFloors with snapshots) · $turns dialogue turns';
  }

  @override
  String canonizePatchedFilesTitle(int count) {
    return 'Files to Write ($count)';
  }

  @override
  String get canonizeApplyAction => 'Import';

  @override
  String canonizeAppliedSuccess(String planId) {
    return 'Chat history imported. Opening plan created: $planId';
  }

  @override
  String get libraryMenuEnterNovel => 'Open Writing';

  @override
  String libraryNovelChapterBadge(int count) {
    return '$count ch';
  }

  @override
  String get worldModePlay => 'Roleplay';

  @override
  String get worldModeNovel => 'Writing';

  @override
  String get novelTitleFallback => 'Writing';

  @override
  String get novelDrawerTooltip => 'Chapters';

  @override
  String get novelModeEdit => 'Edit';

  @override
  String get novelModePreview => 'Read';

  @override
  String get novelEmptyTitle => 'No chapters yet';

  @override
  String get novelEmptyBody =>
      'Manuscripts are stored separately inside the project and do not affect Worldbook checks or Character Card exports.';

  @override
  String get novelCreateFirstChapter => 'New First Chapter';

  @override
  String get novelChapterTitleHint => 'Chapter title…';

  @override
  String get novelBodyHint => 'Start writing in Markdown.';

  @override
  String novelWordCount(int count) {
    return '$count chars';
  }

  @override
  String get novelStatusDraft => 'Draft';

  @override
  String get novelStatusPolishing => 'Polishing';

  @override
  String get novelStatusFinal => 'Final';

  @override
  String get novelSaveStatusSaved => 'Saved';

  @override
  String get novelSaveStatusSaving => 'Saving…';

  @override
  String get novelAnchorEditTooltip => 'Chapter Anchor';

  @override
  String get novelAnchorOmniscient => 'Omniscient';

  @override
  String novelAnchorPovLabel(String name) {
    return 'POV: $name';
  }

  @override
  String get novelAnchorTimeUnset => 'Time unset';

  @override
  String novelSourceFloorTag(int from, int to) {
    return 'Adapted from turns $from–$to';
  }

  @override
  String get novelToolPovContinue => 'Continue';

  @override
  String get novelToolContinueShort => 'Continue';

  @override
  String get novelToolConsistency => 'Continuity Check';

  @override
  String get novelToolWorldRef => 'World Ref';

  @override
  String get novelToolExport => 'Export';

  @override
  String novelStreamingBannerTitle(int count) {
    return 'Draft continuation ($count future events hidden)';
  }

  @override
  String get novelStreamingRunning => 'Continuing…';

  @override
  String get novelStreamingAccept => 'Append';

  @override
  String get novelStreamingDiscard => 'Discard';

  @override
  String get novelStreamingStop => 'Stop';

  @override
  String get novelStreamingAppendedToast => 'Draft appended to chapter';

  @override
  String get novelModelNotConfiguredBody =>
      'You can write, edit Chapter Anchors, and run Continuity Checks anytime. Configure a model to use continuation, AI review, or adaptation from roleplay.';

  @override
  String get novelDrawerHeaderBookMeta => 'Book Info';

  @override
  String get novelDrawerAdaptFromPlay => 'Adapt from Roleplay';

  @override
  String get novelDrawerNewChapter => 'New Chapter';

  @override
  String get novelDrawerNewBranch => 'New Storyline';

  @override
  String get novelDrawerEmptyBranch => 'No chapters yet';

  @override
  String get novelMenuRename => 'Rename';

  @override
  String get novelMenuMoveUp => 'Move Up';

  @override
  String get novelMenuMoveDown => 'Move Down';

  @override
  String get novelMenuDelete => 'Delete';

  @override
  String get novelDialogNewChapterTitle => 'New Chapter';

  @override
  String get novelDialogRenameChapterTitle => 'Rename Chapter';

  @override
  String get novelDialogChapterTitleLabel => 'Chapter Title';

  @override
  String get novelDialogChapterTitleHint => 'e.g., Chapter 1: The Harbor Bell';

  @override
  String get novelDialogDeleteChapterTitle => 'Delete chapter?';

  @override
  String novelDialogDeleteChapterBody(String title) {
    return 'Permanently deletes \"$title\" and its manuscript file without modifying the Worldbook.';
  }

  @override
  String get novelDialogNewBranchTitle => 'New Storyline';

  @override
  String get novelDialogEditBranchTitle => 'Edit Storyline';

  @override
  String get novelDialogBranchTitleLabel => 'Storyline Name';

  @override
  String get novelDialogBranchTitleHint => 'e.g., What if the Oath Failed';

  @override
  String get novelDialogBranchPremiseLabel => 'Branch Premise';

  @override
  String get novelDialogBranchPremiseHint =>
      'Describe the starting premise or turning point for this storyline…';

  @override
  String get novelDialogBranchBaseTimeLabel => 'Branch Time';

  @override
  String get novelDialogBranchExcludeEventsLabel =>
      'Excluded Events (Optional)';

  @override
  String get novelDialogDeleteBranchTitle => 'Delete storyline?';

  @override
  String novelDialogDeleteBranchBody(String title) {
    return 'Deletes storyline \"$title\" and all chapters inside it.';
  }

  @override
  String get novelDialogBookMetaTitle => 'Book Info';

  @override
  String get novelDialogBookTitleLabel => 'Book Title';

  @override
  String get novelDialogAuthorNoteLabel =>
      'Author Note (included at the start of exports)';

  @override
  String get novelDialogDefaultStyleLabel => 'Default Style Guide';

  @override
  String get novelAnchorSheetTitle => 'Chapter Anchor';

  @override
  String get novelAnchorFieldWorldline => 'Storyline';

  @override
  String get novelAnchorFieldTime => 'Time';

  @override
  String get novelAnchorFieldEvent => 'Related Event (Optional)';

  @override
  String get novelAnchorFieldPov => 'POV';

  @override
  String get novelAnchorFieldTargetEvent => 'Setup Event (Optional)';

  @override
  String get novelAnchorFieldOutline => 'Scene Outline';

  @override
  String get novelAnchorFieldOutlineHint =>
      'Outline key beats, cast, and conflict for this chapter…';

  @override
  String get novelAnchorOptionNone => 'Any';

  @override
  String get novelAnchorSaveAction => 'Save Anchor';

  @override
  String get novelAnchorSavedToast => 'Chapter Anchor saved';

  @override
  String get novelCheckSheetTitle => 'Continuity Check';

  @override
  String get novelCheckDeterministicHeader => 'Rule Checks';

  @override
  String novelCheckStatsSummary(int events, int characters) {
    return 'Scanned $events future events and $characters character groups';
  }

  @override
  String get novelCheckAllClearTitle => 'Continuity Check passed';

  @override
  String get novelCheckAllClearBody =>
      'No future spoilers, timeline mismatches, or character state conflicts found.';

  @override
  String get novelCheckDeepHeader => 'AI Review';

  @override
  String get novelCheckRunDeepAction => 'Run AI Review';

  @override
  String get novelCheckDeepRunning => 'Reviewing…';

  @override
  String get novelCheckDeepEmpty =>
      'No obvious voice drift or POV leaks found.';

  @override
  String get novelCheckEvidenceLabel => 'Worldbook Source';

  @override
  String get novelCheckSuggestionLabel => 'Suggestion';

  @override
  String get novelCheckSeverityError => 'Conflict';

  @override
  String get novelCheckSeverityWarning => 'Warning';

  @override
  String get novelCheckSeverityInfo => 'Note';

  @override
  String get novelWorldRefTitle => 'World Reference (Read-only)';

  @override
  String novelWorldRefZeroSpoilerBadge(int count) {
    return '$count future events hidden';
  }

  @override
  String get novelWorldRefCharactersTitle => 'Characters Visible to POV';

  @override
  String get novelWorldRefEventsTitle => 'Events Before This Time';

  @override
  String get novelWorldRefPovTag => 'POV';

  @override
  String get novelWorldRefParticipatedTag => 'Witnessed';

  @override
  String get novelWorldRefEmptyEvents => 'No events before this time';

  @override
  String get novelWorldRefEmptyChars =>
      'No character profiles visible to this POV';

  @override
  String get novelAdaptTitle => 'Adapt from Roleplay';

  @override
  String get novelAdaptSubtitle =>
      'Choose a roleplay save and turn range, draft a chapter plan, then generate prose.';

  @override
  String get novelAdaptSaveLabel => 'Roleplay Save';

  @override
  String get novelAdaptFromFloor => 'From Turn';

  @override
  String get novelAdaptToFloor => 'To Turn';

  @override
  String get novelAdaptStylePresetLabel => 'Style Preset';

  @override
  String get novelAdaptStyleLabel => 'Style Notes (Optional)';

  @override
  String get novelAdaptStyleHint =>
      'e.g., restrained prose, terse dialogue, taut pacing';

  @override
  String get novelAdaptPreviewPlanAction => 'Draft Plan';

  @override
  String get novelAdaptPlanSectionTitle => 'Chapter Plan';

  @override
  String novelAdaptSectionFloorSpan(int from, int to, int count) {
    return 'Turns $from–$to · $count turns';
  }

  @override
  String get novelAdaptGenerateAction => 'Generate Chapter';

  @override
  String get novelAdaptGenerating => 'Generating chapter…';

  @override
  String novelAdaptCreatedToast(String title) {
    return 'Chapter created: \"$title\"';
  }

  @override
  String get novelExportDialogTitle => 'Export Manuscript';

  @override
  String get novelExportScopeLabel => 'Scope';

  @override
  String get novelExportScopeAll => 'All Storylines';

  @override
  String get novelExportScopeCurrentChapter => 'Current Chapter Only';

  @override
  String get novelExportFormatLabel => 'Format';

  @override
  String get novelExportFormatMd => 'Markdown';

  @override
  String get novelExportFormatEpub => 'EPUB 3';

  @override
  String get novelExportFormatTxt => 'Plain Text';

  @override
  String get novelExportAction => 'Export';

  @override
  String novelExportSuccess(int chapters, String kb, String path) {
    return 'Exported $chapters chapters ($kb KB) to $path';
  }

  @override
  String libraryRecentLocalFileCount(int count) {
    return '$count files';
  }

  @override
  String get libraryNewLocalDirLabel => 'Use custom folder';

  @override
  String get libraryNewLocalDirHint =>
      'Choose an empty folder or enter a new folder path';

  @override
  String get libraryNewLocalPickDir => 'Browse';

  @override
  String get libraryOpenLocalDialogTitle => 'Select Project Folder';

  @override
  String get ideSearchBoxPlaceholder => 'Search files or commands…';

  @override
  String get ideSearchShortcutHint => 'Ctrl+P';

  @override
  String get ideToolInspectNow => 'Re-check';

  @override
  String get ideToolNewEntity => 'New Entry…';

  @override
  String get ideToolFormatPreview => 'Batch Format';

  @override
  String get ideToolMigratePreview => 'Migrate Profiles';

  @override
  String get ideToolImportCard => 'Import Card…';

  @override
  String get ideToolExportPng => 'Export .png Card';

  @override
  String get ideToolExportZip => 'Export .zip Package';

  @override
  String get ideExplorerTitle => 'Files';

  @override
  String get ideExplorerFilterHint => 'Filter file paths…';

  @override
  String get ideExplorerNewEntityTooltip => 'New Entry';

  @override
  String get ideExplorerRefreshTooltip => 'Refresh files';

  @override
  String get ideExplorerSectionWorldbook => 'Worldbook';

  @override
  String get ideExplorerSectionFace => 'Card Manifest';

  @override
  String get ideExplorerSectionAppearance => 'Appearance';

  @override
  String get ideExplorerSectionNovel => 'Manuscripts';

  @override
  String get ideExplorerEmptyFilter => 'No matching files';

  @override
  String get ideExplorerMenuNewHere => 'New Entry';

  @override
  String get ideExplorerMenuRename => 'Rename';

  @override
  String get ideExplorerMenuDelete => 'Delete File';

  @override
  String get ideExplorerMenuDiff => 'View Changes';

  @override
  String get ideViewYaml => 'YAML';

  @override
  String get ideViewForm => 'Form';

  @override
  String get ideViewDiff => 'Changes';

  @override
  String get ideActionSoftWrap => 'Word Wrap';

  @override
  String get ideActionFormatFile => 'Format';

  @override
  String get ideActionSave => 'Save';

  @override
  String get ideActionSaved => 'Saved';

  @override
  String get ideActionAutocomplete => 'Complete Ref';

  @override
  String get ideActionGotoDef => 'Go to Definition';

  @override
  String get ideExternalChangeBanner => 'This file was modified externally';

  @override
  String get ideExternalReload => 'Reload';

  @override
  String get ideExternalKeep => 'Keep Current';

  @override
  String get ideExternalViewDiff => 'View Changes';

  @override
  String ideFoldLinesIndicator(int count) {
    return '$count lines folded';
  }

  @override
  String ideYamlStatusLine(int line, int total) {
    return 'Line $line · $total lines';
  }

  @override
  String get ideAutocompleteTitle => 'Reference Completions';

  @override
  String get ideAutocompleteEmpty => 'No matches';

  @override
  String ideGotoDefNotFound(String token) {
    return 'Definition not found for \"$token\"';
  }

  @override
  String ideFormExtraFieldsNotice(int count) {
    return '$count extra fields and header comments are preserved on save.';
  }

  @override
  String get ideFormUnsupportedTitle =>
      'Form view is unavailable for this file';

  @override
  String get ideFormBackToYaml => 'Back to YAML';

  @override
  String get ideFormAddItem => 'Add';

  @override
  String get ideFormPickRef => 'Pick Reference';

  @override
  String get ideFormListItemHint => 'Type an item and press Enter…';

  @override
  String get ideFormYamlBlockHint =>
      'Structured YAML block (2-space indentation)';

  @override
  String get ideDiffTitleDiskVsBuffer => 'Saved content vs current edits';

  @override
  String ideDiffTitleToolPreview(String tool, String path) {
    return '$tool preview: $path';
  }

  @override
  String get ideDiffLeftDisk => 'Saved';

  @override
  String get ideDiffRightBuffer => 'Current';

  @override
  String get ideDiffLeftBefore => 'Before';

  @override
  String get ideDiffRightAfter => 'Preview';

  @override
  String get ideDiffNoChanges => 'Both texts are identical.';

  @override
  String get ideDiffApplyChanges => 'Apply Changes';

  @override
  String get ideDiffDiscardChanges => 'Discard Unsaved Changes';

  @override
  String ideDiffStats(int added, int removed) {
    return '+$added / -$removed';
  }

  @override
  String get ideTabDiagnostics => 'Diagnostics';

  @override
  String get ideTabToolOutput => 'Output';

  @override
  String get ideDiagFilterAll => 'All';

  @override
  String get ideDiagFilterError => 'Errors';

  @override
  String get ideDiagFilterWarning => 'Warnings';

  @override
  String get ideDiagFilterHint => 'Hints';

  @override
  String get ideDiagGroupByFile => 'By File';

  @override
  String get ideDiagGroupBySeverity => 'By Severity';

  @override
  String get ideDiagSearchHint => 'Filter';

  @override
  String get ideDiagEmpty => 'No issues match the current filter.';

  @override
  String get ideDiagSendToTerminal => 'Send to Terminal';

  @override
  String get ideToolOutputEmpty =>
      'No format or migration tasks run yet. Start a preview from Tools.';

  @override
  String get ideToolFormatName => 'Batch Format';

  @override
  String get ideToolMigrateName => 'Profile Migration';

  @override
  String ideToolSummaryLine(int scanned, int changed, int errors) {
    return '$scanned scanned · $changed files changed · $errors errors';
  }

  @override
  String get ideToolApplyAll => 'Apply All Changes';

  @override
  String get ideToolAppliedBadge => 'Applied';

  @override
  String get ideToolClear => 'Clear';

  @override
  String get ideToolActionCreate => 'Create';

  @override
  String get ideToolActionUpdate => 'Update';

  @override
  String get ideToolActionDelete => 'Delete';

  @override
  String get idePaletteSearchHint =>
      'Type a file name, entry name, or > command…';

  @override
  String get idePaletteEmpty => 'No matching files, entries, or commands';

  @override
  String get idePaletteKindFile => 'File';

  @override
  String get idePaletteKindCommand => 'Command';

  @override
  String get idePaletteHintKeys => '↑↓ navigate, Enter open, Esc close';

  @override
  String get ideNewEntityDialogTitle => 'New Entry';

  @override
  String get ideNewEntityKindLabel => 'Entry Kind';

  @override
  String get ideNewEntityIdLabel => 'ID';

  @override
  String get ideNewEntityIdHint => 'e.g., QinglanFord, SuQing, SpringRain';

  @override
  String get ideNewEntityNameLabel => 'Display Name (Optional)';

  @override
  String get ideNewEntityLibraryLabel => 'Entry Library';

  @override
  String get ideNewEntityGroupLabel => 'Character Group ID';

  @override
  String get ideNewEntityCreateAction => 'Create';

  @override
  String get ideEntityKindEvent => 'Event';

  @override
  String get ideEntityKindChain => 'Event Arc';

  @override
  String get ideEntityKindGroup => 'Character Group';

  @override
  String get ideEntityKindProfile => 'Profile';

  @override
  String get ideEntityKindEntry => 'Entry';

  @override
  String get ideEntityKindWorldline => 'Worldline';

  @override
  String get ideEntityKindOpeningPlan => 'Opening Plan';

  @override
  String get ideEntityKindFace => 'Card Manifest';

  @override
  String get ideRenameDialogTitle => 'Rename File';

  @override
  String get ideRenamePathLabel => 'New Path';

  @override
  String get ideDeleteDialogTitle => 'Delete file?';

  @override
  String ideDeleteDialogBody(String path) {
    return 'Permanently removes \"$path\" from the project folder. This action cannot be undone.';
  }

  @override
  String ideToastSaved(String path) {
    return 'Saved $path';
  }

  @override
  String ideToastCreated(String path) {
    return 'Created entry: $path';
  }

  @override
  String get ideToastFormattedFile => 'Formatted current file';

  @override
  String ideToastBatchApplied(int count) {
    return 'Applied $count changes and re-checked';
  }

  @override
  String ideToastImportedCard(int count) {
    return 'Imported Character Card into project ($count files)';
  }

  @override
  String ideToastExported(String path, String kb) {
    return 'Exported to $path ($kb KB)';
  }

  @override
  String ideToastOperationError(String detail) {
    return 'Operation failed: $detail';
  }

  @override
  String get ideSearchShortcutHintMac => '⌘P';

  @override
  String get ideVisWorldTree => 'Event Tree';

  @override
  String get ideVisRelationGraph => 'Relationship Graph';

  @override
  String get ideVisCharacterProfiles => 'Character Profiles';

  @override
  String get ideVisWhatIf => 'What-If';

  @override
  String get ideVisContextPreview => 'Context Preview';

  @override
  String get ideVisRefresh => 'Refresh';

  @override
  String get ideVisOpenSource => 'Open Source';

  @override
  String get ideVisLoading => 'Loading view…';

  @override
  String get ideVisEmpty => 'No data available in this Worldbook yet';

  @override
  String get ideVisAllWorldlines => 'All Storylines';

  @override
  String get ideVisSearchEventsHint =>
      'Search event titles, IDs, or participants…';

  @override
  String get ideVisZoomFitAll => 'Fit Canvas';

  @override
  String ideVisTreeStats(int nodes, int edges) {
    return '$nodes events · $edges links';
  }

  @override
  String get ideVisNodeTimeRange => 'Time Window';

  @override
  String get ideVisNodeChain => 'Event Arc';

  @override
  String get ideVisNodeSummary => 'Summary';

  @override
  String ideVisNodeBranches(int count) {
    return 'Branches ($count)';
  }

  @override
  String get ideVisNodeParticipants => 'Core Participants';

  @override
  String get ideVisNodeLocations => 'Locations';

  @override
  String get ideVisNodeUnreachable => 'Unreachable under current conditions';

  @override
  String get ideVisNodeDefaultBranch => 'Default';

  @override
  String get ideVisSelectNodePrompt => 'Select a node to view details.';

  @override
  String get ideVisRelSearchHint =>
      'Search characters, factions, events, or locations…';

  @override
  String get ideVisRelFilterAll => 'All Links';

  @override
  String get ideVisRelFilterCharacter => 'Relationships';

  @override
  String get ideVisRelFilterCoOccur => 'Co-occurrences';

  @override
  String get ideVisRelFilterEvent => 'Event Links';

  @override
  String get ideVisRelFilterAffiliation => 'Affiliations';

  @override
  String get ideVisRelTypeGroup => 'Character Group';

  @override
  String get ideVisRelTypeFaction => 'Faction';

  @override
  String get ideVisRelTypeEvent => 'Event';

  @override
  String get ideVisRelTypeLocation => 'Location';

  @override
  String ideVisRelFocusHint(String name, int count) {
    return 'Focus: $name ($count direct links)';
  }

  @override
  String get ideVisRelClearFocus => 'Clear Focus';

  @override
  String get ideVisRelNeighborsTitle => 'Connections';

  @override
  String get ideVisCharSearchHint =>
      'Search group names, aliases, or categories…';

  @override
  String ideVisCharPeriodCount(int count) {
    return '$count stages';
  }

  @override
  String get ideVisCharGroupBasicTitle => 'Basic Info';

  @override
  String get ideVisCharVersionsTitle => 'Variants';

  @override
  String get ideVisCharTimelineTitle => 'Stage Timeline';

  @override
  String get ideVisCharDefaultBadge => 'Default Stage';

  @override
  String get ideVisCharOverrideBadge => 'Stage Override';

  @override
  String get ideVisCharConditionLabel => 'Activation Condition';

  @override
  String get ideVisCharEffectiveFieldsTitle => 'Active Profile';

  @override
  String get ideVisCharDeltaTitle => 'Changes from Previous';

  @override
  String get ideVisCharDeltaEmpty => 'No changes from previous stage';

  @override
  String get ideVisCharDeltaAdded => 'Added';

  @override
  String get ideVisCharDeltaChanged => 'Changed';

  @override
  String get ideVisCharDeltaRemoved => 'Removed';

  @override
  String get ideVisCharAbilitiesTitle => 'Abilities';

  @override
  String get ideVisCharImpressionTitle => 'Character Voice & Persona';

  @override
  String get ideVisWhatIfControlTitle => 'Simulation Settings';

  @override
  String get ideVisWhatIfWorldline => 'Storyline';

  @override
  String get ideVisWhatIfPlan => 'Opening Plan';

  @override
  String get ideVisWhatIfPlanDefault => 'Default (No plan)';

  @override
  String get ideVisWhatIfExcluded => 'Excluded Events';

  @override
  String get ideVisWhatIfBranches => 'Forced Branches';

  @override
  String get ideVisWhatIfDisabledGroups => 'Disabled Character Groups';

  @override
  String get ideVisWhatIfRun => 'Run Simulation';

  @override
  String get ideVisWhatIfReset => 'Reset';

  @override
  String ideVisWhatIfAxisEnd(String end) {
    return 'End of timeline: $end';
  }

  @override
  String ideVisWhatIfStatRemoved(int count) {
    return 'Dropped $count';
  }

  @override
  String ideVisWhatIfStatAdded(int count) {
    return 'Added $count';
  }

  @override
  String ideVisWhatIfStatBranch(int count) {
    return 'Changed $count';
  }

  @override
  String ideVisWhatIfStatStopped(int count) {
    return 'Stalled arcs $count';
  }

  @override
  String ideVisWhatIfStatChars(int count) {
    return 'Affected $count';
  }

  @override
  String get ideVisWhatIfIdleNotice =>
      'Adjust settings and select Run Simulation to compare timelines.';

  @override
  String get ideVisWhatIfNoDiff =>
      'No difference from the default timeline. Try excluding an event, forcing a branch, or disabling a group.';

  @override
  String get ideVisWhatIfSectionRemoved => 'Dropped Events';

  @override
  String get ideVisWhatIfSectionAdded => 'Added Events';

  @override
  String get ideVisWhatIfSectionBranch => 'Changed Branches';

  @override
  String get ideVisWhatIfSectionStopped => 'Stalled Event Arcs';

  @override
  String get ideVisWhatIfSectionChars => 'Affected Characters';

  @override
  String get ideVisWhatIfSectionAnomalies => 'Anomalies';

  @override
  String get ideVisCtxControlTitle => 'Preview Settings';

  @override
  String get ideVisCtxTimeAnchor => 'Time (blank for default)';

  @override
  String get ideVisCtxTimeHint => 'e.g., Year 0184-02-01';

  @override
  String get ideVisCtxLocation => 'Current Location';

  @override
  String get ideVisCtxLocationAuto => 'Auto (default opening)';

  @override
  String get ideVisCtxLocationFilter => 'Filter by name or ID…';

  @override
  String get ideVisCtxCharacterFilter => 'Filter by name, alias, or ID…';

  @override
  String get ideVisCtxFilterEmpty => 'No matches';

  @override
  String get ideVisCtxPresentGroups => 'Present Groups';

  @override
  String get ideVisCtxInputLabel => 'Simulated Player Input';

  @override
  String get ideVisCtxInputHint =>
      'Enter dialogue or an action to trigger mentions…';

  @override
  String get ideVisCtxBookkeeping => 'Include state update rules';

  @override
  String get ideVisCtxRun => 'Update Preview';

  @override
  String get ideVisCtxIdleNotice =>
      'Adjust preview settings and select Update Preview to inspect assembled context.';

  @override
  String ideVisCtxTotalChars(int count) {
    return 'Total chars: $count';
  }

  @override
  String get ideVisCtxSectionsTitle => 'Section Breakdown';

  @override
  String get ideVisCtxHitsTitle => 'Matched Items';

  @override
  String get ideVisCtxHitsExpand => 'Expand All';

  @override
  String get ideVisCtxHitsCollapse => 'Collapse';

  @override
  String get ideVisCtxHitExperienced => 'Confirmed Events';

  @override
  String get ideVisCtxHitCandidates => 'Candidate Events';

  @override
  String get ideVisCtxHitCharacters => 'Present Characters';

  @override
  String get ideVisCtxHitEntries => 'Matched Entries';

  @override
  String get ideVisCtxRenderedTitle => 'Rendered Context';

  @override
  String get ideVisCtxCopy => 'Copy Context';

  @override
  String get ideVisCtxCopiedToast => 'Context copied to clipboard';

  @override
  String get ideTabTerminal => 'Terminal';

  @override
  String get ideTerminalNew => 'New Terminal';

  @override
  String get ideTerminalClose => 'Close Terminal';

  @override
  String get ideTerminalDockToRight => 'Dock Right';

  @override
  String get ideTerminalDockToBottom => 'Dock Bottom';

  @override
  String get ideTerminalEmpty =>
      'No terminal open yet. Select New Terminal to launch a shell in the project folder.';

  @override
  String ideTerminalSessionTitle(int index) {
    return 'Terminal $index';
  }

  @override
  String ideTerminalSentDiagToast(String rule) {
    return 'Sent diagnostic to terminal: $rule';
  }

  @override
  String idePlayReloadedToast(int count) {
    return 'Reloaded Worldbook ($count files)';
  }

  @override
  String get ideLocalModePreparing => 'Loading Workbench…';

  @override
  String get ideCmdOpenWorldTree => 'Open Event Tree';

  @override
  String get ideCmdOpenRelationGraph => 'Open Relationship Graph';

  @override
  String get ideCmdOpenCharacterProfiles => 'Open Character Profiles';

  @override
  String get ideCmdOpenWhatIf => 'Open What-If';

  @override
  String get ideCmdOpenContextPreview => 'Open Context Preview';

  @override
  String get ideCmdNewTerminal => 'Terminal: New Terminal';

  @override
  String get ideCmdHotReloadWorldbook => 'Reload Worldbook';

  @override
  String get ideWelcomeActionOpenLocalTitle => 'Open Folder';

  @override
  String get ideWelcomeActionNewLocalTitle => 'New Project';

  @override
  String get ideWelcomeActionImportTitle => 'Import';

  @override
  String get ideWelcomeProjectsTitle => 'My Projects';

  @override
  String get ideBackToWelcome => 'Back to Welcome';

  @override
  String get ideSwitchProjectTooltip => 'Switch Project';

  @override
  String get ideSwitchProjectOpenFolder => 'Open Folder…';

  @override
  String get idePlayHotReloadShort => 'Reload Worldbook';

  @override
  String get ideVisRelDenseLabelsHint =>
      'Many links present. Zoom in or hover items in the list to inspect link labels.';

  @override
  String get wbRailNovel => 'Writing';

  @override
  String get wbRailPlay => 'Roleplay';

  @override
  String get wbRailWorld => 'World';

  @override
  String get wbRailFiles => 'Files';

  @override
  String get wbRailTools => 'Tools';

  @override
  String get wbDrawerNovelTitle => 'Manuscripts';

  @override
  String get wbDrawerPlayTitle => 'Roleplay';

  @override
  String get wbDrawerPlaySectionSaves => 'Saves';

  @override
  String get wbDrawerWorldTitle => 'World';

  @override
  String get wbDrawerWorldSplitRightTooltip => 'Open in Split Pane';

  @override
  String get wbDrawerToolsTitle => 'Tools';

  @override
  String get wbDrawerToolsSectionCheck => 'Check';

  @override
  String get wbDrawerToolsSectionPackage => 'Export';

  @override
  String get wbDrawerToolsSectionTerminal => 'Terminal';

  @override
  String get wbDrawerToolsOpenTerminal => 'Toggle Terminal';

  @override
  String get wbToggleLeftSidebar => 'Toggle Sidebar';

  @override
  String get wbToggleBottomPanel => 'Toggle Bottom Panel';

  @override
  String wbStatusClean(int hints) {
    return '0 err · $hints hint';
  }

  @override
  String wbStatusErrors(int errors, int hints) {
    return '$errors err · $hints hint';
  }

  @override
  String wbStatusUnsaved(int count) {
    return '$count unsaved';
  }

  @override
  String get wbStatusTerminal => 'Terminal';

  @override
  String wbStatusTerminalCount(int count) {
    return 'Terminal ($count)';
  }

  @override
  String get wbPaneSplitTooltip => 'Split Pane';

  @override
  String get wbPaneSplitLabel => 'Split';

  @override
  String get wbPaneSplitRight => 'Split Right';

  @override
  String get wbPaneSplitDown => 'Split Down';

  @override
  String get wbPaneClosePane => 'Close Pane';

  @override
  String get wbTabMenuClose => 'Close';

  @override
  String get wbTabMenuCloseOthers => 'Close Others';

  @override
  String get wbTabMenuSplitRight => 'Split Right';

  @override
  String get wbTabMenuSplitDown => 'Split Down';

  @override
  String get wbTabMenuMoveToOtherPane => 'Move to Other Pane';

  @override
  String get wbTabNovelTitle => 'Writing';

  @override
  String get wbTabPlayTitle => 'Roleplay';

  @override
  String get wbPaneEmptyTitle => 'Empty Pane';

  @override
  String wbPaneEmptyHint(String shortcut) {
    return 'Open Writing, Roleplay, World, or Files from the sidebar, or press $shortcut to search.';
  }

  @override
  String get wbDropCenterHint => 'Merge into Pane';

  @override
  String get wbDropLeftHint => 'Split Left';

  @override
  String get wbDropRightHint => 'Split Right';

  @override
  String get wbDropTopHint => 'Split Up';

  @override
  String get wbDropBottomHint => 'Split Down';

  @override
  String get ideVisDensityPrefix => 'View: ';

  @override
  String get ideVisDensityAutoShort => 'Auto';

  @override
  String get ideVisDensityMicroShort => 'Minimal';

  @override
  String get ideVisDensityCompactShort => 'Compact';

  @override
  String get ideVisDensityStandardShort => 'Standard';

  @override
  String get ideVisDensityDetailShort => 'Detailed';

  @override
  String get ideVisZoomInTooltip => 'Zoom In';

  @override
  String get ideVisZoomOutTooltip => 'Zoom Out';

  @override
  String get ideVisZoomFitShort => 'Fit';

  @override
  String get ideVisRelFilterPrefix => 'Links: ';

  @override
  String get ideDiagSeverityPrefix => 'Severity: ';

  @override
  String get ideVisNarrowParams => 'Settings';

  @override
  String get ideVisNarrowResults => 'Results';

  @override
  String get ideVisCharSelectPrefix => 'Character: ';

  @override
  String get menuAppAbout => 'About Yggdrasill';

  @override
  String get menuAppSettings => 'Settings…';

  @override
  String get menuFile => 'File';

  @override
  String get menuFileNewEntity => 'New Entry…';

  @override
  String get menuFileSave => 'Save';

  @override
  String get menuFileCloseTab => 'Close Tab';

  @override
  String get menuFileBackWelcome => 'Back to Welcome';

  @override
  String get menuEdit => 'Edit';

  @override
  String get menuEditCommandPalette => 'Command Palette…';

  @override
  String get menuEditFormatFile => 'Format Current File';

  @override
  String get menuView => 'View';

  @override
  String get menuViewSplitRight => 'Split Right';

  @override
  String get menuViewSplitDown => 'Split Down';

  @override
  String get menuViewToggleSidebar => 'Toggle Sidebar';

  @override
  String get menuViewToggleBottom => 'Toggle Bottom Panel';

  @override
  String get menuViewToggleTheme => 'Toggle Theme';

  @override
  String get menuWindow => 'Window';

  @override
  String get menuWindowZoom => 'Zoom';

  @override
  String get aboutLicenseNotice =>
      'The client and core engine are dual-licensed under GNU AGPL-3.0-only and a commercial license. You retain full copyright over your works and Worldbooks.';

  @override
  String get settingsSectionAbout => 'About';

  @override
  String get novelStorylineDefault => 'Initial Storyline';

  @override
  String get novelDrawerStorylinesSection => 'Storylines';

  @override
  String get novelExportScopeCurrentStoryline => 'Current Storyline';

  @override
  String novelExportScopeStoryline(String title) {
    return 'Storyline: $title';
  }

  @override
  String get ideWelcomeRemoveRecent => 'Remove from List';

  @override
  String get wbToggleAgentPanel => 'Toggle AI Assistant';

  @override
  String get menuViewToggleAgent => 'Toggle AI Assistant';

  @override
  String get agentPanelTitle => 'AI Assistant';

  @override
  String get agentSkillsBtn => 'Skills';

  @override
  String get agentHistoryBtn => 'Changes';

  @override
  String get agentCollapseTooltip => 'Collapse Panel';

  @override
  String get agentInputHint => 'Enter instructions…';

  @override
  String get agentSendTooltip => 'Send';

  @override
  String get agentStopAction => 'Stop';

  @override
  String get agentRunningStatus => 'Working…';

  @override
  String agentSubcallRunning(String model) {
    return 'Calling model: $model';
  }

  @override
  String agentSubcallDone(String model) {
    return 'Model call complete: $model';
  }

  @override
  String agentSubcallFailed(String model) {
    return 'Model call failed: $model';
  }

  @override
  String agentSkillLoadedTag(String skill) {
    return 'Loaded skill: $skill';
  }

  @override
  String agentToolRunning(String tool) {
    return 'Running: $tool';
  }

  @override
  String agentToolSuccess(String tool) {
    return 'Done: $tool';
  }

  @override
  String agentToolFailed(String tool) {
    return 'Failed: $tool';
  }

  @override
  String agentStepSummary(int steps) {
    return '$steps steps run';
  }

  @override
  String get agentStepLimitReached =>
      'Step limit reached. Send another instruction to continue.';

  @override
  String get agentCancelledNotice => 'Stopped this turn.';

  @override
  String get agentModelNotConfiguredBody =>
      'Configure a primary model to invoke built-in skills, edit Worldbook files, and review changes here.';

  @override
  String get agentQuickStartHeading => 'Quick Start';

  @override
  String get agentQuickGroupWorld => 'Worldbuilding';

  @override
  String get agentQuickGroupNovel => 'Writing';

  @override
  String get agentQuickGroupMap => 'Spatial Map';

  @override
  String get agentQuickPromptWorldCheck =>
      'Check the current Worldbook, list issues to fix, and propose edits.';

  @override
  String get agentQuickPromptWorldRole =>
      'Help me design a new character and create their profile files following project conventions.';

  @override
  String get agentQuickPromptNovelOutline =>
      'Scan the writing directory and outline the scenes and cast for the next chapter.';

  @override
  String get agentQuickPromptNovelReview =>
      'Run a Continuity Check on the current chapter and flag timeline or character conflicts.';

  @override
  String get agentQuickPromptMapCheck =>
      'Review location scales and route coordinates in the Worldbook to verify spatial consistency.';

  @override
  String get agentQuickPromptMapBasemap =>
      'Plan and draw a static SVG terrain basemap based on the current location coordinates.';

  @override
  String get agentChangesCardTitle => 'File Changes';

  @override
  String agentChangesCountBadge(int count) {
    return '$count files';
  }

  @override
  String get agentChangeKindCreated => 'Added';

  @override
  String get agentChangeKindModified => 'Modified';

  @override
  String get agentChangeKindDeleted => 'Deleted';

  @override
  String get agentRollbackAction => 'Undo Changes';

  @override
  String get agentRolledBackBadge => 'Undone';

  @override
  String get agentRollbackConfirmTitle => 'Undo these changes?';

  @override
  String agentRollbackConfirmBody(int count) {
    return 'Restores the $count changed files to their contents before this turn.';
  }

  @override
  String agentRollbackSuccessToast(int count) {
    return 'Reverted $count files';
  }

  @override
  String get agentHistorySheetTitle => 'Change History';

  @override
  String get agentHistoryEmpty =>
      'No AI Assistant file changes recorded for this project yet.';

  @override
  String get agentSkillsSheetTitle => 'Skills';

  @override
  String agentSkillsVersionBadge(String tag, int count) {
    return 'Version $tag · $count skills';
  }

  @override
  String get agentSkillsOptionalTag => 'Optional';

  @override
  String get agentSkillCatWorldbuildingTitle => 'Worldbuilding';

  @override
  String get agentSkillCatWorldbuildingDesc =>
      'Build or organize project settings, characters, locations, and event arcs.';

  @override
  String get agentSkillCatNovelTitle => 'Writing';

  @override
  String get agentSkillCatNovelDesc =>
      'Write chapters across storylines, check continuity, and export manuscripts.';

  @override
  String get agentSkillCatCardExportTitle => 'Card Export';

  @override
  String get agentSkillCatCardExportDesc =>
      'Optional tools to import existing Character Cards, style themes, and pack builds.';

  @override
  String get agentSkillGuideName => 'Project Guide';

  @override
  String get agentSkillGuideSummary =>
      'Inspect project progress and gaps, then suggest the next setup or editing steps.';

  @override
  String get agentSkillReadName => 'Source Reader';

  @override
  String get agentSkillReadSummary =>
      'Read long source texts or outlines to extract characters, locations, factions, and timelines.';

  @override
  String get agentSkillFoundationName => 'Foundation';

  @override
  String get agentSkillFoundationSummary =>
      'Create base declarations including calendar, classifications, variables, and World Overview.';

  @override
  String get agentSkillEntriesName => 'Entries';

  @override
  String get agentSkillEntriesSummary =>
      'Organize shared entries for locations, factions, items, and abilities, one file per item.';

  @override
  String get agentSkillSkeletonName => 'Story Skeleton';

  @override
  String get agentSkillSkeletonSummary =>
      'Set up character groups, event prerequisites, storylines, and opening plans.';

  @override
  String get agentSkillProfileName => 'Character Profiles';

  @override
  String get agentSkillProfileSummary =>
      'Write stage-based basic info and relationships while keeping each stage perspective consistent.';

  @override
  String get agentSkillScenesName => 'Event Scenes';

  @override
  String get agentSkillScenesSummary =>
      'Flesh out event narratives, Character Perspectives, and key dialogue.';

  @override
  String get agentSkillEditName => 'Targeted Edits';

  @override
  String get agentSkillEditSummary =>
      'Apply scoped edits to existing settings or prose and run required checks.';

  @override
  String get agentSkillNovelName => 'Writing';

  @override
  String get agentSkillNovelSummary =>
      'Organize chapters and branch storylines, continue in POV, check continuity, and export.';

  @override
  String get agentSkillMigrateName => 'Card Migration';

  @override
  String get agentSkillMigrateSummary =>
      'Convert existing Character Cards or Lorebooks into a structured Worldbook directory.';

  @override
  String get agentSkillThemeName => 'Theme Styling';

  @override
  String get agentSkillThemeSummary =>
      'Configure colors and layout styles for exported Character Cards with local preview.';

  @override
  String get agentSkillPackName => 'Card Packing';

  @override
  String get agentSkillPackSummary =>
      'Pack Character Card files offline after verifying card metadata and output integrity.';

  @override
  String get agentSkillPlaytestName => 'Card Playtest';

  @override
  String get agentSkillPlaytestSummary =>
      'Test packed Character Cards offline to verify triggers and baseline runtime behavior.';

  @override
  String get agentSkillCanonizeName => 'Import Chat History';

  @override
  String get agentSkillCanonizeSummary =>
      'Extract new events and character changes from external chat logs and write them after review.';

  @override
  String get agentSkillMapName => 'Spatial Map';

  @override
  String get agentSkillMapSummary =>
      'Plan physical scales, location coordinates, and routes; measure distances and draw aligned static SVG basemaps.';

  @override
  String get agentModelUnset => 'No model selected';

  @override
  String get agentModelRefreshAction => 'Refresh models';

  @override
  String get agentModelDropdownTooltip => 'Switch model';

  @override
  String get agentEffortDropdownTooltip => 'Switch reasoning effort';

  @override
  String get agentToolNameReadFile => 'Read file';

  @override
  String get agentToolNameWriteFile => 'Write file';

  @override
  String get agentToolNameEditFile => 'Edit file';

  @override
  String get agentToolNameDeleteFile => 'Delete file';

  @override
  String get agentToolNameListFiles => 'List files';

  @override
  String get agentToolNameSearchFiles => 'Search files';

  @override
  String get agentToolNameListSkills => 'List skills';

  @override
  String get agentToolNameLoadSkill => 'Load skill';

  @override
  String get agentToolNameCheck => 'Check Worldbook';

  @override
  String get agentToolNameStatus => 'Project status';

  @override
  String get agentToolNameContext => 'Preview context';

  @override
  String get agentToolNameWhatIf => 'Simulate What-If';

  @override
  String get agentToolNameTree => 'Build Event Tree';

  @override
  String get agentToolNameFormat => 'Format files';

  @override
  String get agentToolNameMigrate => 'Migrate profiles';

  @override
  String get agentToolNameNovel => 'Update manuscript';

  @override
  String get agentToolNamePack => 'Pack card';

  @override
  String get agentToolNameSubcall => 'Auxiliary model call';

  @override
  String get novelToolSync => 'Sync Lore';

  @override
  String get novelToolPlayFromChapter => 'Roleplay from Chapter';

  @override
  String get novelAccountedBadge => 'Synced';

  @override
  String get novelSyncSheetTitle => 'Sync to Worldbook';

  @override
  String novelSyncReadyNotice(String model) {
    return 'Uses current model \"$model\" to extract new or changed Worldbook facts from this chapter for review.';
  }

  @override
  String get novelSyncStartAction => 'Start Sync';

  @override
  String get novelSyncExtracting => 'Extracting changes from chapter…';

  @override
  String get novelSyncValidating => 'Validating proposal and building preview…';

  @override
  String get novelSyncApplying => 'Writing to Worldbook and marking chapter…';

  @override
  String get novelSyncRetryExtract => 'Re-extract';

  @override
  String get novelSyncApplyAction => 'Update Worldbook';

  @override
  String get novelSyncEmptyProposal =>
      'No new or updated Worldbook facts found in this chapter.';

  @override
  String get novelSyncCheckPassedBadge => '0 errors';

  @override
  String get novelSyncSectionRoles => 'New Characters';

  @override
  String get novelSyncSectionEntries => 'New Entries';

  @override
  String get novelSyncSectionEvents => 'Dynamic Events';

  @override
  String get novelSyncSectionConfirm => 'Confirm Events';

  @override
  String novelSyncSectionFiles(int count) {
    return 'Files to Write ($count)';
  }

  @override
  String novelSyncAppliedToast(int count) {
    return 'Synced lore and wrote $count files';
  }

  @override
  String get novelSyncNoModelNotice =>
      'Configure a primary model before running Sync to Worldbook.';

  @override
  String novelStartPlaySuccessToast(String name) {
    return 'Created roleplay save from chapter: $name';
  }

  @override
  String get novelStartPlayDialogTitle => 'Roleplay from Chapter';

  @override
  String get novelStartPlaySaveNameLabel => 'Save Name (Optional)';

  @override
  String get novelStartPlaySaveNameHint => 'Leave blank to use chapter title';

  @override
  String get novelStartPlayConfirmAction => 'Start Roleplay';

  @override
  String get settingsProviderPresetTooltip => 'Select provider preset';

  @override
  String get providerPresetDeepSeek => 'DeepSeek';

  @override
  String get providerPresetMiniMax => 'MiniMax';

  @override
  String get providerPresetGoogleAiStudio => 'Google AI Studio';

  @override
  String get providerPresetOpenAi => 'OpenAI';

  @override
  String get providerPresetOpenRouter => 'OpenRouter';

  @override
  String get providerPresetSiliconFlow => 'SiliconFlow';

  @override
  String get settingsOnboardingAction => 'Onboarding';

  @override
  String onboardingStepProgress(int current, int total) {
    return 'Step $current of $total';
  }

  @override
  String get onboardingSkipAction => 'Skip';

  @override
  String get onboardingLaterAction => 'Later';

  @override
  String get onboardingPrevAction => 'Back';

  @override
  String get onboardingNextAction => 'Next';

  @override
  String get onboardingStep1Title => 'Welcome to Yggdrasill';

  @override
  String get onboardingStep1Lead =>
      'Write, roleplay, and organize Worldbooks in one workbench.';

  @override
  String get onboardingFeatureNovelTitle => 'Writing';

  @override
  String get onboardingFeatureNovelDesc =>
      'Advance chapters and storylines with Continuity Checks at any step.';

  @override
  String get onboardingFeaturePlayTitle => 'Roleplay';

  @override
  String get onboardingFeaturePlayDesc =>
      'Interact freely with your world while tracking character and event changes.';

  @override
  String get onboardingFeatureWorldTitle => 'Worldbook';

  @override
  String get onboardingFeatureWorldDesc =>
      'Structure full world settings with Character Profiles, Event Trees, and Relationship Graphs.';

  @override
  String get onboardingStep2Title => 'Configure Model';

  @override
  String get onboardingStep2Lead =>
      'Pick a provider and enter your API key, or skip and configure it later in Settings.';

  @override
  String get onboardingStep3Title => 'Start Creating';

  @override
  String get onboardingStep3Body =>
      'Open the bundled sample project to explore, or enter the Workbench directly.';

  @override
  String onboardingModelReadyNotice(String model) {
    return 'Primary model ready: $model.';
  }

  @override
  String get onboardingModelPendingNotice =>
      'No primary model configured yet. You can add one anytime in Settings.';

  @override
  String get onboardingOpenSampleAction => 'Open Sample Project';

  @override
  String get onboardingEnterWorkbenchAction => 'Enter Workbench';

  @override
  String get ideTerminalCloseActive => 'Close Active Terminal';

  @override
  String get playOpeningDialogTitle => 'Edit Start';

  @override
  String get playOpeningPlanSection => 'Opening Plan';

  @override
  String get playOpeningModeRoleplay => 'Existing Character';

  @override
  String get playOpeningModeCustom => 'New Character';

  @override
  String get playOpeningRoleSearchHint => 'Search characters';

  @override
  String get playOpeningRoleEmpty =>
      'No playable characters yet. Switch to New Character instead.';

  @override
  String get playOpeningCustomNameLabel => 'Character Name';

  @override
  String get playOpeningCustomNameHint => 'e.g., Lin Yuan';

  @override
  String get playOpeningCustomBioLabel => 'Identity Summary (Optional)';

  @override
  String get playOpeningCustomBioHint =>
      'e.g., A traveling scholar seeking old chronicles';

  @override
  String get playOpeningCustomAppearanceLabel => 'Appearance (Optional)';

  @override
  String get playOpeningCustomAppearanceHint =>
      'e.g., Slate robe, tied hair, steady gaze';

  @override
  String get playOpeningSaveNameLabel => 'Save Name (Optional)';

  @override
  String get playOpeningSaveNameHint =>
      'Leave blank to name after the character';

  @override
  String get playOpeningPreviewSection => 'Start Preview';

  @override
  String get playOpeningSubmitAction => 'Create Save';

  @override
  String get playOpeningAdjustSubmitAction => 'Confirm Start';

  @override
  String get playOpeningRoleRequired => 'Select a character to roleplay';

  @override
  String get playOpeningActionTooltip => 'Edit Start';

  @override
  String get playIdentitySection => 'Current Identity';

  @override
  String playIdentityRoleplayTag(String name) {
    return 'Playing: $name';
  }

  @override
  String playIdentityCustomTag(String name) {
    return 'Custom: $name';
  }

  @override
  String get playIdentityCustomUnnamed => 'Custom Character';

  @override
  String get playOpeningPromptTitle => 'No roleplay identity selected';

  @override
  String get playOpeningPromptBody =>
      'Choose a Worldbook character or create a custom character to begin.';

  @override
  String get playOpeningPromptAction => 'Choose Identity';

  @override
  String get webdavTitle => 'Cloud Sync';

  @override
  String get webdavEndpoint => 'WebDAV URL';

  @override
  String get webdavEndpointDesc =>
      'Synced files are stored in the Yggdrasill folder at this address.';

  @override
  String get webdavUsername => 'Username';

  @override
  String get webdavPassword => 'Password';

  @override
  String get webdavPassphrase => 'Sync Passphrase';

  @override
  String get webdavShowSecret => 'Show secret';

  @override
  String get webdavHideSecret => 'Hide secret';

  @override
  String get webdavStartup => 'Sync automatically on startup';

  @override
  String get webdavEncryptWorks => 'Encrypt project contents';

  @override
  String get webdavEncryptDesc =>
      'Settings and API keys are always encrypted. Enable to also encrypt manuscripts, Worldbooks, and saves.';

  @override
  String get webdavPassphraseDesc =>
      'Use the same passphrase on every device to read encrypted content.';

  @override
  String get webdavTest => 'Test Connection';

  @override
  String get webdavConnected => 'Connected';

  @override
  String get webdavSyncNow => 'Sync Now';

  @override
  String get webdavRunning => 'Syncing…';

  @override
  String get webdavBackups => 'Cloud Backups';

  @override
  String get webdavBackupAction => 'Back Up Now';

  @override
  String get webdavConvertAction => 'Enable Sync';

  @override
  String get webdavBackupsEmpty => 'No cloud backups yet';

  @override
  String get webdavBackupsDesc =>
      'Backups are ZIP files. Restoring creates a new project.';

  @override
  String get webdavBackupConfirmDesc =>
      'Uploads an openable ZIP archive containing project files and saves.';

  @override
  String get webdavRestoreAction => 'Restore';

  @override
  String get webdavLoadingBackups => 'Loading cloud backups…';

  @override
  String get webdavRestoring => 'Restoring…';

  @override
  String get webdavNotSynced => 'Not synced yet';

  @override
  String get webdavConflictDetails => 'Conflict Details';

  @override
  String get webdavConfigReadFailed => 'Unable to read cloud sync settings';

  @override
  String get webdavConfigSaveFailed => 'Unable to save cloud sync settings';

  @override
  String get webdavNeedEndpoint => 'Enter a WebDAV URL first';

  @override
  String get webdavBadEndpoint => 'Enter a valid WebDAV URL';

  @override
  String get webdavNeedPassphrase => 'Enter a sync passphrase first';

  @override
  String get webdavAuthenticationFailed =>
      'Sync passphrase mismatch, or encrypted cloud data is corrupted.';

  @override
  String get webdavNetworkFailed =>
      'Cannot reach WebDAV. Check the URL and network connection.';

  @override
  String get webdavRemoteBusy =>
      'Cloud sync is in progress on another device. Try again shortly.';

  @override
  String get webdavLocalBusy => 'Sync is already running on this device';

  @override
  String get webdavLocalChanged => 'Local files changed. Run sync again.';

  @override
  String get webdavInvalidData =>
      'Cloud files failed verification. Check the backup or synced files.';

  @override
  String get webdavOperationFailed => 'Operation incomplete. Try again';

  @override
  String get webdavMergedConflict => 'Merged conflict';

  @override
  String webdavObjects(int works, int uploaded, int downloaded, int deleted) {
    return 'Synced $works projects. Uploaded $uploaded, downloaded $downloaded, deleted $deleted.';
  }

  @override
  String webdavConflictCount(int count) {
    return '$count conflicts found';
  }

  @override
  String webdavLastRun(String time) {
    return 'Last synced $time';
  }

  @override
  String webdavHttpError(String code) {
    return 'WebDAV returned HTTP $code';
  }

  @override
  String webdavBackupCreated(String name) {
    return 'Backed up \"$name\"';
  }

  @override
  String webdavRestored(String title) {
    return 'Restored as \"$title\"';
  }

  @override
  String webdavConverted(String title) {
    return 'Enabled sync for \"$title\"';
  }

  @override
  String webdavBackupSize(String size) {
    return '$size KB';
  }

  @override
  String get webdavForceUnlockAction => 'Unlock Cloud';

  @override
  String get webdavForceUnlockConfirmTitle => 'Unlock cloud sync?';

  @override
  String get webdavForceUnlockConfirmBody =>
      'Make sure no other device is syncing before clearing the lock and resuming.';

  @override
  String get webdavCancelAction => 'Cancel Sync';

  @override
  String get webdavCancelling => 'Cancelling…';

  @override
  String get webdavCancelled => 'Sync cancelled';

  @override
  String get webdavStageConnecting => 'Connecting to cloud…';

  @override
  String get webdavStageSettings => 'Syncing settings…';

  @override
  String get webdavStageAgent => 'Syncing Agent extensions…';

  @override
  String get webdavStageNorms => 'Syncing Writing Rules…';

  @override
  String webdavStageWork(String title) {
    return 'Syncing \"$title\"';
  }

  @override
  String webdavStageWorkCount(String title, int done, int total) {
    return 'Syncing \"$title\" ($done/$total)';
  }

  @override
  String webdavStageWorksParallel(
    String title,
    int active,
    int done,
    int total,
  ) {
    return 'Syncing \"$title\" and $active others ($done/$total)';
  }

  @override
  String get ideUnsavedConfirmTitle => 'Save Changes';

  @override
  String ideUnsavedConfirmBody(String files) {
    return 'Save unsaved changes in $files before closing?';
  }

  @override
  String get ideUnsavedDiscardAction => 'Don\'t Save';

  @override
  String get novelMultiSceneReadonlyNotice =>
      'This chapter contains multiple scene files and is read-only here. Edit individual scenes from Files.';

  @override
  String novelSyncWarningsTitle(int count) {
    return 'Sync Notes ($count)';
  }

  @override
  String get novelSyncExtractFailedNotice =>
      'The model returned incomplete output and the sync proposal could not be parsed. Try again later.';

  @override
  String get novelSyncTruncatedNotice =>
      'Model output reached the length limit and was truncated. Leave Max Tokens blank or raise it in Settings, then retry.';

  @override
  String get novelCheckDeepFailedNotice =>
      'The model returned an invalid review format and could not be parsed. Try again later.';

  @override
  String get novelCheckDeepTruncatedNotice =>
      'Model output reached the length limit before the review finished. Leave Max Tokens blank or raise it in Settings, then retry.';

  @override
  String get novelSaveStatusFailed => 'Save failed';

  @override
  String get novelSaveFailedSwitchBlocked =>
      'Current chapter failed to save. Retry saving before switching chapters.';

  @override
  String get playBusySwitchSaveBlocked =>
      'Generation is still running. Wait for it to finish or stop it before switching saves.';

  @override
  String get settingsAllowEditBuiltinSkills => 'Allow editing built-in skills';

  @override
  String get settingsAllowEditBuiltinSkillsDesc =>
      'Use AGENTS.md or custom skills for everyday rules. Disabling this restores built-in defaults immediately.';

  @override
  String get agentExtTabSkills => 'Skills';

  @override
  String get agentExtTabInstructions => 'Instructions';

  @override
  String get agentExtImportAction => 'Import';

  @override
  String get agentExtNewSkillAction => 'New';

  @override
  String get agentExtImportFolderAction => 'Select Folder';

  @override
  String get agentExtImportFileAction => 'Select File';

  @override
  String get agentSkillCatCustomTitle => 'Custom Skills';

  @override
  String get agentSkillCatCustomDesc =>
      'Custom skills created or imported inside the app.';

  @override
  String get agentExtCustomEmpty =>
      'No custom skills yet. Create or import one.';

  @override
  String get agentExtOverriddenBadge => 'Modified';

  @override
  String get agentExtOfficialUpdatedBadge => 'Updated';

  @override
  String get agentExtReadonlyBadge => 'Read-only';

  @override
  String get agentExtOfficialViewBadge => 'Official';

  @override
  String get agentExtViewOfficialAction => 'View Official';

  @override
  String get agentExtBackToEditedAction => 'Back to Edited';

  @override
  String get agentExtResetDefaultAction => 'Restore Default';

  @override
  String get agentExtResetConfirmTitle => 'Restore Default Content';

  @override
  String get agentExtResetConfirmBody =>
      'Removes local edits to this built-in skill and restores the official version.';

  @override
  String get agentExtDeleteSkillAction => 'Delete Skill';

  @override
  String get agentExtDeleteSkillConfirmTitle => 'Delete Custom Skill';

  @override
  String agentExtDeleteSkillConfirmBody(String name) {
    return 'Delete \"$name\" and all its reference files?';
  }

  @override
  String get agentExtAddRefAction => 'Add Reference';

  @override
  String get agentExtDeleteRefAction => 'Delete Reference';

  @override
  String get agentExtRefPathLabel => 'Reference Path';

  @override
  String get agentExtRefPathHint => 'e.g., references/guide.md';

  @override
  String get agentExtNewSkillTitle => 'New Custom Skill';

  @override
  String get agentExtSkillIdLabel => 'Skill ID';

  @override
  String get agentExtSkillIdHint =>
      'Lowercase letters, digits, or hyphens (not starting with ygg-)';

  @override
  String get agentExtSkillNameLabel => 'Display Name';

  @override
  String get agentExtSkillSummaryLabel => 'Short Summary';

  @override
  String get agentExtOverwriteOption => 'Overwrite if skill exists';

  @override
  String agentExtImportSummaryToast(String skillId, int files, int skipped) {
    return 'Imported \"$skillId\" ($files files, $skipped skipped)';
  }

  @override
  String get agentExtSavedToast => 'Saved';

  @override
  String get agentExtResetDoneToast => 'Restored default content';

  @override
  String get agentExtDeletedToast => 'Deleted';

  @override
  String get agentExtReadonlyNotice =>
      'Built-in skills are read-only. Enable \"Allow editing built-in skills\" in Settings to edit.';

  @override
  String get agentExtOfficialUpdatedNotice =>
      'A newer official version is available. View official content or restore default.';

  @override
  String get agentExtScopeGlobalTab => 'Global';

  @override
  String get agentExtScopeProjectTab => 'Project';

  @override
  String get agentExtGlobalDesc =>
      'Applies to all projects as persistent AI Assistant instructions.';

  @override
  String get agentExtProjectDesc =>
      'Applies only to this project and takes priority over global instructions.';

  @override
  String get agentExtInstructionsHint =>
      'Write instructions in plain Markdown…';

  @override
  String agentExtInstructionsSizeMeta(String used, int limit) {
    return '$used KB (limit $limit KB)';
  }

  @override
  String get agentExtInstructionsTruncateWarn =>
      'Content exceeds the 16 KB limit. Extra text will be truncated during conversations.';

  @override
  String get agentExtNoProjectNotice =>
      'No project is open. Only global instructions can be edited.';

  @override
  String get ideVisWorldMap => 'Map';

  @override
  String get ideCmdOpenWorldMap => 'Open Map';

  @override
  String get ideMapWorldRoot => 'World';

  @override
  String get ideMapSpacePrefix => 'Space: ';

  @override
  String get ideMapFloorPrefix => 'Elevation: ';

  @override
  String get ideMapFloorAll => 'All';

  @override
  String get ideMapEditToggle => 'Edit Positions';

  @override
  String get ideMapMeasureToggle => 'Measure';

  @override
  String get ideMapEmpty => 'No locations to display in this Worldbook yet';

  @override
  String get ideMapAutoLayoutNotice =>
      'Some locations lack coordinates and were auto-arranged. Enable Edit Positions to drag and save them.';

  @override
  String get ideMapAutoLayoutBadge => 'Auto';

  @override
  String get ideMapPositionedBadge => 'Placed';

  @override
  String get ideMapIndependentBadge => 'Independent';

  @override
  String get ideMapMissingParentBadge => 'Missing Parent Coord';

  @override
  String get ideMapActiveNovelBadge => 'Chapter Location';

  @override
  String get ideMapActivePlayBadge => 'Current';

  @override
  String get ideMapVisitedBadge => 'Visited';

  @override
  String get ideMapNorthShort => 'N';

  @override
  String ideMapScaleUnitFallback(String value) {
    return '$value units';
  }

  @override
  String ideMapNodeStatsBadge(int chars, int events) {
    return '$chars chars · $events events';
  }

  @override
  String ideMapHasChildrenHint(int count) {
    return '$count sub-locations';
  }

  @override
  String ideMapExitToLabel(String name) {
    return 'To $name';
  }

  @override
  String get ideMapCrossSpaceTag => 'Cross-space';

  @override
  String get ideMapEnterSublevel => 'Enter Level';

  @override
  String get ideMapBackToParent => 'Parent Level';

  @override
  String get ideMapSetNovelLocation => 'Set Chapter Location';

  @override
  String get ideMapSetNovelLocationNotice =>
      'Open a chapter in Writing before setting its location.';

  @override
  String ideMapSetNovelLocationToast(String name) {
    return 'Chapter location set to \"$name\"';
  }

  @override
  String get ideMapTravelHere => 'Travel Here';

  @override
  String ideMapTravelCommand(String name) {
    return 'Travel to $name';
  }

  @override
  String ideMapTravelPrefilledToast(String command) {
    return 'Prefilled \"$command\" in Roleplay input';
  }

  @override
  String get ideMapSectionCoords => 'Coordinates';

  @override
  String ideMapCoordOffset(String coord) {
    return 'Offset: $coord';
  }

  @override
  String ideMapCoordGlobal(String coord) {
    return 'Global: $coord';
  }

  @override
  String get ideMapCoordUnset => 'No coordinates set';

  @override
  String get ideMapCoordAxisX => 'X (East +)';

  @override
  String get ideMapCoordAxisY => 'Y (North +)';

  @override
  String get ideMapCoordAxisZ => 'Z (Height)';

  @override
  String get ideMapCoordApplyBtn => 'Apply';

  @override
  String get ideMapCoordInputHint =>
      'Enter a number or declared unit, e.g., 2 li';

  @override
  String get ideMapCoordInputNumericHint =>
      'Plain numbers accepted; initialize spatial units on submit';

  @override
  String get ideMapCoordInvalidError =>
      'Invalid coordinate format. Enter a finite number or declared unit.';

  @override
  String get ideMapSectionSlice => 'Nearby Overview';

  @override
  String get ideMapSliceLoading => 'Loading nearby overview…';

  @override
  String get ideMapSliceEmpty => 'No nearby location data';

  @override
  String ideMapSectionDirectChars(int count) {
    return 'Local Characters ($count)';
  }

  @override
  String ideMapSectionSubChars(int count) {
    return 'Sub-level Characters ($count)';
  }

  @override
  String ideMapSectionDirectEvents(int count) {
    return 'Local Events ($count)';
  }

  @override
  String ideMapSectionSubEvents(int count) {
    return 'Sub-level Events ($count)';
  }

  @override
  String ideMapFromChildTag(String name) {
    return 'In $name';
  }

  @override
  String ideMapSectionSubLocations(int count) {
    return 'Sub-locations ($count)';
  }

  @override
  String get ideMapTimelineAll => 'All';

  @override
  String get ideMapTimelineFilter => 'By Time';

  @override
  String ideMapTimelinePointLabel(String label, int count) {
    return '$label · $count events';
  }

  @override
  String get ideMapMeasurePromptStart =>
      'Click any location on the map as the starting point.';

  @override
  String ideMapMeasurePromptEnd(String name) {
    return 'Start set to \"$name\". Click another location to compare distances.';
  }

  @override
  String get ideMapMeasureTitle => 'Distance Comparison';

  @override
  String get ideMapMeasureClear => 'Clear';

  @override
  String get ideMapMeasureStraight => 'Straight';

  @override
  String get ideMapMeasureRoute => 'Route';

  @override
  String get ideMapMeasureUnreachable => 'Unreachable';

  @override
  String get ideMapMeasureCrossSpace =>
      'Cannot compute straight distance across independent spaces';

  @override
  String ideMapMeasureVia(String nodes) {
    return 'Via: $nodes';
  }

  @override
  String ideMapMeasureDistancePair(String physical, String effective) {
    return 'Path $physical · Effective $effective';
  }

  @override
  String get ideMapMeasureLoading => 'Calculating distance…';

  @override
  String ideMapDragOffsetPreview(String offset) {
    return 'Offset $offset';
  }

  @override
  String ideMapDragNearestPreview(
    String name,
    String bearing,
    String distance,
  ) {
    return '$bearing of \"$name\": $distance';
  }

  @override
  String ideMapDragDurationApprox(String mode, String duration, String unit) {
    return '$mode ~$duration $unit';
  }

  @override
  String ideMapDragDurationLessThan(String mode, String unit) {
    return '$mode <0.1 $unit';
  }

  @override
  String ideMapSavedCoordToast(String name) {
    return 'Updated coordinates for \"$name\"';
  }

  @override
  String get ideMapInitSpatialTitle => 'Initialize Spatial Settings';

  @override
  String get ideMapInitSpatialBody =>
      'No spatial unit settings exist yet. Choose a preset to create the spatial YAML file and save this coordinate, or save plain numbers only.';

  @override
  String get ideMapPresetAncientTitle => 'Historical';

  @override
  String get ideMapPresetAncientDesc =>
      'Pace, zhang, li; walk, ride, march; road, mountain trail, waterway.';

  @override
  String get ideMapPresetModernTitle => 'Modern';

  @override
  String get ideMapPresetModernDesc =>
      'Meter, kilometer; walk, drive, rail; highway, mountain road, air route.';

  @override
  String get ideMapPresetScifiTitle => 'Interstellar';

  @override
  String get ideMapPresetScifiDesc =>
      'AU, light-year; sublight, warp; lane, nebula.';

  @override
  String get ideMapInitSpatialConfirm => 'Apply Preset & Save';

  @override
  String get ideMapInitSpatialNumericOnly => 'Save Numbers Only';

  @override
  String ideMapInitSpatialSavedToast(String name) {
    return 'Created spatial settings and saved \"$name\"';
  }

  @override
  String get ideMapPresentHereTag => 'Present';

  @override
  String get ideMapDetailsCollapse => 'Collapse';

  @override
  String get ideMapDetailsExpand => 'Expand';

  @override
  String get ideMapBearingEast => 'E';

  @override
  String get ideMapBearingNortheast => 'NE';

  @override
  String get ideMapBearingNorth => 'N';

  @override
  String get ideMapBearingNorthwest => 'NW';

  @override
  String get ideMapBearingWest => 'W';

  @override
  String get ideMapBearingSouthwest => 'SW';

  @override
  String get ideMapBearingSouth => 'S';

  @override
  String get ideMapBearingSoutheast => 'SE';

  @override
  String get ideMapBearingSame => 'Same';

  @override
  String get ideExplorerSectionMaps => 'Maps';

  @override
  String get ideExplorerBitmapMapNotice =>
      'Open this basemap in Map view to inspect or calibrate it';

  @override
  String get agentToolNameMapTree => 'View map structure';

  @override
  String get agentToolNameMapDistance => 'Calculate distance';

  @override
  String get agentToolNameMapSlice => 'View nearby locations';

  @override
  String get agentToolNameMapCanvas => 'Read map coordinates';

  @override
  String get agentToolNameMapSaveBasemap => 'Save SVG basemap';

  @override
  String get ideMapBasemapTooltip => 'Basemap';

  @override
  String get ideMapBasemapImport => 'Import Basemap';

  @override
  String get ideMapBasemapChooseExisting => 'Choose Existing';

  @override
  String get ideMapBasemapCalibrate => 'Calibrate';

  @override
  String get ideMapBasemapShow => 'Show Basemap';

  @override
  String get ideMapBasemapHide => 'Hide Basemap';

  @override
  String get ideMapBasemapOpacityLabel => 'Opacity';

  @override
  String get ideMapBasemapRemove => 'Remove Basemap';

  @override
  String get ideMapBasemapDrawWithAgent => 'Draw with Assistant';

  @override
  String get ideMapBasemapExistingEmpty => 'No basemaps in map folder yet';

  @override
  String get ideMapBasemapImportTitle => 'Select Basemap File';

  @override
  String ideMapBasemapImportedToast(String file) {
    return 'Imported basemap \"$file\"';
  }

  @override
  String ideMapBasemapSavedToast(String file) {
    return 'Saved basemap \"$file\"';
  }

  @override
  String get ideMapBasemapRemovedToast => 'Detached basemap from current layer';

  @override
  String ideMapBasemapErrorMissing(String file) {
    return 'Basemap file \"$file\" is missing. Re-import or detach it.';
  }

  @override
  String ideMapBasemapErrorInvalid(String file, String reason) {
    return 'Basemap \"$file\" cannot be loaded: $reason';
  }

  @override
  String get ideMapBasemapSvgUnsafeReason => 'Does not meet static SVG rules';

  @override
  String get ideMapBasemapDecodeFailedReason => 'Image decode failed';

  @override
  String get ideMapBasemapDismissNotice => 'Dismiss';

  @override
  String get ideMapBasemapAgentPromptWorld =>
      'Draw a static SVG terrain basemap for the world root layer. Call ygg_map_canvas first to obtain physical bounds, viewBox, and location pixel coordinates, then call ygg_map_save_svg_basemap to save and bind it.';

  @override
  String ideMapBasemapAgentPromptLayer(String layer, String layerId) {
    return 'Draw a static SVG basemap for \"$layer\". Call ygg_map_canvas first to query physical bounds, viewBox, and sub-location pixel coordinates for \"$layerId\", then call ygg_map_save_svg_basemap to save and bind it.';
  }

  @override
  String get ideMapBasemapAgentPrefilledToast =>
      'Drafted basemap request in AI Assistant. Add style notes and send.';

  @override
  String get ideMapCalibTitle => 'Basemap Calibration';

  @override
  String get ideMapCalibModeTwoPoints => 'Two-Point';

  @override
  String get ideMapCalibModeRuler => 'Ruler';

  @override
  String get ideMapCalibModeManual => 'Manual Bounds';

  @override
  String get ideMapCalibAnchorOne => 'Anchor 1';

  @override
  String get ideMapCalibAnchorTwo => 'Anchor 2';

  @override
  String get ideMapCalibPointOne => 'Start';

  @override
  String get ideMapCalibPointTwo => 'End';

  @override
  String get ideMapCalibSelectLocation => 'Location: ';

  @override
  String get ideMapCalibCustomCoord => 'Custom Coord';

  @override
  String get ideMapCalibTapImageHint =>
      'Click two reference points on the basemap preview.';

  @override
  String get ideMapCalibRulerHint =>
      'Click two points on the preview, then enter the known physical distance.';

  @override
  String get ideMapCalibManualHint =>
      'Enter physical bounds for the four edges (west < east, south < north).';

  @override
  String get ideMapCalibRulerDistanceLabel => 'Known Distance';

  @override
  String get ideMapCalibRulerDistanceHint => 'e.g., 100 li';

  @override
  String get ideMapCalibCenterXLabel => 'Center X';

  @override
  String get ideMapCalibCenterYLabel => 'Center Y';

  @override
  String get ideMapCalibWestLabel => 'West';

  @override
  String get ideMapCalibSouthLabel => 'South';

  @override
  String get ideMapCalibEastLabel => 'East';

  @override
  String get ideMapCalibNorthLabel => 'North';

  @override
  String ideMapCalibPreviewBounds(String bounds) {
    return 'Computed bounds: $bounds';
  }

  @override
  String ideMapCalibFitError(String error) {
    return 'Fit error: $error';
  }

  @override
  String ideMapCalibPixelPos(String x, String y) {
    return 'Pixel: $x, $y';
  }

  @override
  String get ideMapCalibPickPointPrompt => 'Click image to pick';

  @override
  String get ideMapCalibSaveAction => 'Save Basemap';

  @override
  String get ideMapCalibInvalidBounds =>
      'Enter valid bounds with west < east and south < north.';

  @override
  String get ideMapCalibNeedTwoPoints =>
      'Pick two reference points and enter their coordinates first.';

  @override
  String get ideMapCalibNeedRuler =>
      'Pick both ruler endpoints and enter a positive distance first.';

  @override
  String get ideMapCalibExistingTitle => 'Choose Existing Basemap';

  @override
  String ideMapCalibFileLabel(String file) {
    return 'Basemap file: $file';
  }

  @override
  String get ideExplorerSectionNorms => 'Rules';

  @override
  String get normsManageTitle => 'Presets';

  @override
  String get normsManageAction => 'Manage Presets';

  @override
  String get normsCategoryText => 'Writing Rules';

  @override
  String get normsCategoryStyle => 'Style';

  @override
  String get normsCategoryNarrator => 'Narrator';

  @override
  String get normsProjectDefaultsTitle => 'Project Defaults';

  @override
  String get normsScopeBuiltin => 'Built-in';

  @override
  String get normsScopeGlobal => 'Global';

  @override
  String get normsScopeProject => 'Project';

  @override
  String get normsBindingFollow => 'Follow project default';

  @override
  String normsBindingFollowWithCurrent(String current) {
    return 'Follow project default (current: $current)';
  }

  @override
  String get normsBindingOff => 'Off';

  @override
  String get normsBindingBuiltin => 'Built-in Default';

  @override
  String get normsBindingUnset => 'Any';

  @override
  String get normsActionNew => 'New';

  @override
  String get normsActionCopyBuiltin => 'Duplicate';

  @override
  String get normsActionEdit => 'Edit';

  @override
  String get normsActionDelete => 'Delete';

  @override
  String get normsActionSave => 'Save';

  @override
  String get normsFieldName => 'Preset Name';

  @override
  String get normsFieldNameHint => 'e.g., Crisp Minimal';

  @override
  String get normsFieldScope => 'Save Scope';

  @override
  String get normsFieldTitle => 'Title';

  @override
  String get normsFieldSummary => 'Summary';

  @override
  String get normsFieldPov => 'Person';

  @override
  String get normsFieldLength => 'Turn Length';

  @override
  String get normsFieldNarratorName => 'Name';

  @override
  String get normsFieldNarratorRole => 'Role';

  @override
  String get normsFieldNarratorTraits => 'Traits & Stance';

  @override
  String get normsFieldNarratorVoice => 'Voice';

  @override
  String get normsFieldBody => 'Body';

  @override
  String get normsFieldBodyHint => 'Write rules in plain Markdown.';

  @override
  String get normsDeleteConfirmTitle => 'Delete Preset';

  @override
  String normsDeleteConfirmBody(String name) {
    return 'Delete \"$name\"? Project defaults referencing it will reset.';
  }

  @override
  String get normsReadonlyHint =>
      'Built-in presets are read-only. Duplicate to customize.';

  @override
  String get normsNameRequired => 'Enter a preset name';

  @override
  String get normsSavedNotice => 'Preset saved';

  @override
  String get normsDeletedNotice => 'Preset deleted';

  @override
  String get normsProjectDefaultSaved => 'Project default updated';

  @override
  String get normsProjectUnavailable =>
      'No project open. Only global presets can be managed.';

  @override
  String get normsMissingPresetBadge => 'Missing';

  @override
  String get normsEmptyCategory => 'No presets';

  @override
  String get playPrefsTooltip => 'Preferences';

  @override
  String get playPrefsSheetTitle => 'Roleplay Preferences';

  @override
  String get playPrefsSectionTextNorms => 'Writing Rules';

  @override
  String get playPrefsCustomNormsLabel => 'Extra Rules';

  @override
  String get playPrefsCustomNormsHint =>
      'Optional, appended after the active Writing Rules';

  @override
  String get playPrefsSectionStyle => 'Style';

  @override
  String get playPrefsStyleModeOff => 'Off';

  @override
  String get playPrefsStyleCustomOnly => 'Notes only';

  @override
  String get playPrefsStylePresetLabel => 'Style Preset';

  @override
  String get playPrefsStyleCustomLabel => 'Style Notes';

  @override
  String get playPrefsStylePovLabel => 'Person';

  @override
  String get playPrefsStylePovHint => 'e.g., Third person';

  @override
  String get playPrefsStyleLengthLabel => 'Turn Length';

  @override
  String get playPrefsStyleLengthHint => 'e.g., ~600 chars';

  @override
  String get playPrefsSectionNarrator => 'Narrator';

  @override
  String get playPrefsNarratorEnable => 'Enable narrator';

  @override
  String get playPrefsNarratorPresetLabel => 'Narrator Preset';

  @override
  String get playPrefsNarratorNone => 'None';

  @override
  String get playPrefsLivingTitle => 'Allow Lore Updates';

  @override
  String get playPrefsLivingDesc =>
      'Lets background state updates propose new characters, locations, or items for review.';

  @override
  String get playPrefsTurnOptionsTitle => 'Action Choices';

  @override
  String get playPrefsTurnOptionsDesc =>
      'Splits numbered suggestions at the end into tappable buttons without writing them to prose.';

  @override
  String get playPrefsOpenGlobalSettings => 'Global Settings';

  @override
  String get playPrefsOpeningFoldTitle => 'Roleplay Preferences';

  @override
  String get playPrefsOpeningFoldHint => 'Optional';

  @override
  String playPrefsSaveFailed(String error) {
    return 'Failed to save preferences: $error';
  }

  @override
  String get playTurnOptionsStripLabel => 'Action Choices';

  @override
  String get novelPrefsTooltip => 'Writing Preferences';

  @override
  String get novelPrefsSheetTitle => 'Writing Preferences';

  @override
  String novelPrefsStorylineTitle(String title) {
    return 'Storyline ($title)';
  }

  @override
  String get novelNormsTextLabel => 'Writing Rules';

  @override
  String get novelNormsStyleLabel => 'Style Preset';

  @override
  String novelNormsEffectiveSummary(String textNorms, String style) {
    return 'Active: $textNorms · $style';
  }

  @override
  String novelNormsSaveFailed(String error) {
    return 'Failed to update rules: $error';
  }

  @override
  String get normsImportStAction => 'Import Preset';

  @override
  String get stImportStepPick => 'Pick Entries';

  @override
  String get stImportStepConvert => 'Convert & Save';

  @override
  String get stImportPickFileBtn => 'Choose JSON File';

  @override
  String get stImportRepickFileBtn => 'Change File';

  @override
  String get stImportEmptyTitle => 'Import SillyTavern Preset';

  @override
  String get stImportEmptyBody =>
      'Supports preset JSON files up to 16 MB. Strips extension scripts, converts macros, and filters placeholder noise.';

  @override
  String get stImportParsingNotice => 'Parsing preset…';

  @override
  String stImportFileLabel(String name) {
    return 'File: $name';
  }

  @override
  String stImportSummaryLine(int enabled, int disabled, int filtered) {
    return '$enabled enabled · $disabled disabled · $filtered filtered';
  }

  @override
  String stImportUnwrappedVarsBadge(int count) {
    return '$count vars unwrapped';
  }

  @override
  String stImportExtensionsStripped(String size) {
    return 'Stripped extensions ($size)';
  }

  @override
  String stImportExtensionsStrippedRegex(String size, int count) {
    return 'Stripped extensions ($size, $count regexes)';
  }

  @override
  String get stImportSamplingLabel => 'Sampling';

  @override
  String get stImportHintPlayRule => 'Roleplay Rule';

  @override
  String get stImportHintShell => 'Host Wrapper';

  @override
  String get stImportFlagMacros => 'Macros';

  @override
  String get stImportFlagEjs => 'EJS';

  @override
  String get stImportFlagHtml => 'HTML';

  @override
  String get stImportFlagCot => 'CoT';

  @override
  String get stImportFlagJailbreak => 'Jailbreak';

  @override
  String get stImportNoiseMarker => 'Marker';

  @override
  String get stImportNoiseSeparator => 'Separator';

  @override
  String get stImportNoiseVarReset => 'Var Reset';

  @override
  String get stImportNoiseRandom => 'Noise';

  @override
  String get stImportNoiseXml => 'Empty XML';

  @override
  String get stImportNoiseSlotWrapper => 'Slot Shell';

  @override
  String get stImportNoisePrefillStub => 'Prefill Stub';

  @override
  String stImportShellSkippedNotice(int count) {
    return 'Skipped $count host wrapper entries by default. Check manually to include.';
  }

  @override
  String get stImportConflictTitle => 'Conflicts';

  @override
  String stImportConflictAgency(String names) {
    return 'Player agency conflict: $names';
  }

  @override
  String stImportConflictPov(String values, String names) {
    return 'Person conflict ($values): $names';
  }

  @override
  String stImportConflictLength(String values, String names) {
    return 'Length conflict ($values): $names';
  }

  @override
  String stImportConflictMultiStyle(String names) {
    return 'Multiple styles in one file: $names';
  }

  @override
  String get stImportOfflineSplitTab => 'Split by Category';

  @override
  String get stImportOfflineSingleTab => 'Merge Single File';

  @override
  String get stImportOfflineSplitEmptyNotice =>
      'No presets generated from the current selection. Adjust entries and retry.';

  @override
  String stImportDisabledSection(int count) {
    return 'Disabled Optional Entries ($count)';
  }

  @override
  String stImportFilteredSection(int count) {
    return 'Filtered Noise ($count)';
  }

  @override
  String stImportCharCount(int count) {
    return '$count chars';
  }

  @override
  String stImportSelectedCount(int count) {
    return '$count selected';
  }

  @override
  String get stImportNextBtn => 'Next';

  @override
  String get stImportBackBtn => 'Back';

  @override
  String get stImportModeAi => 'AI Organize';

  @override
  String get stImportModeOffline => 'Direct Merge';

  @override
  String get stImportAiUnconfiguredBody =>
      'No primary model configured for AI organization. Configure one in Settings or switch to Direct Merge.';

  @override
  String get stImportSwitchOfflineBtn => 'Use Direct Merge';

  @override
  String get stImportAiGoalLabel => 'Organization Goal';

  @override
  String get stImportAiGoalHint =>
      'Optional, e.g., keep anti-cliche rules and crisp pacing';

  @override
  String get stImportAiStartBtn => 'Organize';

  @override
  String get stImportAiStopBtn => 'Stop';

  @override
  String get stImportAiStreamingNotice => 'Receiving organized drafts…';

  @override
  String stImportAiFailedNotice(String detail) {
    return 'Organization failed: $detail';
  }

  @override
  String get stImportAiEmptyModelReplyNotice =>
      'The model returned no usable content. Retry.';

  @override
  String get stImportDraftEnable => 'Enable';

  @override
  String get stImportDroppedNotesTitle => 'Dropped Items';

  @override
  String get stImportSetProjectDefault => 'Set as project default';

  @override
  String get stImportSaveDraftsBtn => 'Save Selected';

  @override
  String get stImportSaveOfflineBtn => 'Save Preset';

  @override
  String get stImportOfflineCategoryLabel => 'Category';

  @override
  String get stImportOfflinePreviewBtn => 'Preview';

  @override
  String get stImportSavingNotice => 'Saving…';

  @override
  String get stImportNoDraftSelectedNotice =>
      'Enable at least one preset draft.';

  @override
  String stImportReadFileFailed(String detail) {
    return 'Failed to read preset file: $detail';
  }

  @override
  String get stImportPickUnsupportedNotice => 'No valid file content found.';

  @override
  String get stImportNeedEntriesNotice => 'Select at least one preset entry.';

  @override
  String stImportSaveErrorNotice(String detail) {
    return 'Save failed: $detail';
  }

  @override
  String get stImportExpandPreview => 'Expand Preview';

  @override
  String get stImportCollapsePreview => 'Collapse Preview';

  @override
  String stImportAiDefaultModelBadge(String model) {
    return 'Model: $model';
  }

  @override
  String get stImportGlobalOnlyHint =>
      'No project open. Saved to global scope.';

  @override
  String get settingsBackendApi => 'API';

  @override
  String get settingsBackendCli => 'Local CLI';

  @override
  String get settingsCliPrimaryLead =>
      'Uses a locally signed-in CLI tool. Reused by background tasks unless a separate Background Model is enabled.';

  @override
  String get settingsCliPresetLabel => 'CLI Tool';

  @override
  String get settingsCliPresetCustom => 'Custom Command';

  @override
  String get settingsCliPresetDetected => 'Detected';

  @override
  String get settingsCliPresetMissing => 'Not installed';

  @override
  String get settingsCliAdapterLabel => 'Protocol';

  @override
  String get settingsCliAdapterAcp => 'ACP';

  @override
  String get settingsCliAdapterCodex => 'Codex';

  @override
  String get settingsCliCommandLabel => 'Executable Path';

  @override
  String get settingsCliCommandHint => 'e.g., /usr/local/bin/my-agent';

  @override
  String get settingsCliArgsLabel => 'Arguments';

  @override
  String get settingsCliArgsHint => 'Optional, space-separated';

  @override
  String get settingsCliModelHint => 'Leave blank to follow CLI default';

  @override
  String get settingsCliModelDefault => 'Default Model';

  @override
  String get settingsCliEmptyModelOption => 'Follow Default';

  @override
  String get settingsCliRefreshModelsTooltip => 'Refresh models';

  @override
  String get settingsCliThoughtLabel => 'Reasoning Effort';

  @override
  String get settingsCliThoughtDefault => 'Default';

  @override
  String get settingsCliPermissionLabel => 'Permission Mode';

  @override
  String get settingsSectionCreative => 'Creative';

  @override
  String get settingsCreativeInteractionTitle => 'Roleplay';

  @override
  String get settingsAutoApproveGrowthTitle => 'Auto-approve Lore Updates';

  @override
  String get settingsAutoApproveGrowthDesc =>
      'Applies new character, location, equipment, or event updates automatically. You can still edit or discard them anytime.';

  @override
  String get settingsGlobalNormsTitle => 'Global Default Rules';

  @override
  String get settingsGlobalNormsLead =>
      'Projects without custom rules inherit these default Writing Rules and Style Preset.';

  @override
  String settingsGlobalNormsSaveFailed(String error) {
    return 'Failed to save default rules: $error';
  }

  @override
  String get settingsCliProxyLabel => 'Proxy';

  @override
  String get settingsCliProxyFollow => 'System';

  @override
  String get settingsCliProxyCustom => 'Custom';

  @override
  String get settingsCliProxyDirect => 'Direct';

  @override
  String get settingsCliProxyUrlLabel => 'Proxy URL';

  @override
  String get settingsCliProxyUrlHint => 'http://127.0.0.1:7890';

  @override
  String settingsCliTestPassed(int ms, int count) {
    return 'Connected ($ms ms, $count models)';
  }

  @override
  String settingsCliTestFailed(String detail) {
    return 'Connection failed: $detail';
  }

  @override
  String get settingsSectionMcp => 'External MCP';

  @override
  String get settingsMcpLead =>
      'Connect external clients to Yggdrasill tools, with optional read-only mode.';

  @override
  String get settingsMcpReadOnly => 'Read-only mode';

  @override
  String get settingsMcpReadOnlyDesc =>
      'Exposes query tools only and hides all write operations.';

  @override
  String get settingsMcpCopyBtn => 'Copy MCP Config';

  @override
  String get settingsMcpCopiedToast => 'MCP config copied to clipboard';

  @override
  String get settingsMcpSourceBundled => 'Bundled';

  @override
  String get settingsMcpSourceCli => 'ygg CLI';

  @override
  String settingsMcpLoadFailed(String detail) {
    return 'Failed to load MCP config: $detail';
  }

  @override
  String get agentNewSessionTooltip => 'New Session';

  @override
  String get agentSessionsBtn => 'Sessions';

  @override
  String get agentSessionsSheetTitle => 'Sessions';

  @override
  String get agentSessionsSearchHint => 'Search titles or messages…';

  @override
  String get agentSessionsFilterAll => 'All';

  @override
  String get agentSessionsFilterApi => 'API';

  @override
  String get agentSessionsFilterCli => 'Local CLI';

  @override
  String get agentSessionsEmpty => 'No sessions yet';

  @override
  String agentSessionsTurnCount(int count) {
    return '$count turns';
  }

  @override
  String get agentSessionsRunningBadge => 'Running';

  @override
  String get agentSessionsRenameTooltip => 'Rename';

  @override
  String get agentSessionsRenameLabel => 'Session Title';

  @override
  String get agentSessionsDeleteTooltip => 'Delete Session';

  @override
  String get agentSessionsDeleteRunningTooltip => 'Cannot delete while running';

  @override
  String get agentSessionsDeleteTitle => 'Delete session?';

  @override
  String agentSessionsDeleteBody(String title) {
    return 'Delete \"$title\"? This cannot be undone.';
  }

  @override
  String get agentSessionsDeleteSnapshotsLabel =>
      'Also clear linked file changes';

  @override
  String get agentSessionsClearFinishedBtn => 'Clear Finished';

  @override
  String get agentSessionsClearFinishedTitle => 'Clear finished sessions?';

  @override
  String get agentSessionsClearFinishedBody =>
      'Removes all idle sessions for this project.';

  @override
  String agentSessionsClearedToast(int count) {
    return 'Cleared $count sessions';
  }

  @override
  String agentSessionsSkippedRunningToast(int count) {
    return 'Skipped $count running sessions';
  }

  @override
  String get agentBackendApiShort => 'API';

  @override
  String get agentBackendCliShort => 'CLI';

  @override
  String get agentPermissionTooltip => 'Permission Mode';

  @override
  String get agentPermissionAutoApprove => 'Auto-approve';

  @override
  String get agentPermissionInteractive => 'Ask Every Time';

  @override
  String get agentPermissionReadOnly => 'Read-only';

  @override
  String get agentThoughtHeader => 'Thinking';

  @override
  String get agentApprovalTitle => 'Permission Required';

  @override
  String agentApprovalResolvedTag(String choice) {
    return 'Handled: $choice';
  }

  @override
  String get agentApprovalAllowOnce => 'Allow Once';

  @override
  String get agentApprovalAllowAlways => 'Allow in Session';

  @override
  String get agentApprovalReject => 'Reject';

  @override
  String agentApprovalFailedToast(String detail) {
    return 'Failed to submit decision: $detail';
  }

  @override
  String get agentUserInputTitle => 'Waiting for Input';

  @override
  String get agentUserInputOptionalTag => 'Optional';

  @override
  String get agentUserInputOtherOption => 'Other';

  @override
  String get agentUserInputOtherHint => 'Enter custom value';

  @override
  String get agentUserInputInputHint => 'Enter answer';

  @override
  String get agentUserInputBooleanYes => 'Yes';

  @override
  String get agentUserInputBooleanNo => 'No';

  @override
  String get agentUserInputSubmitBtn => 'Submit';

  @override
  String get agentUserInputSkipBtn => 'Skip';

  @override
  String get agentUserInputSubmittedTag => 'Submitted';

  @override
  String get agentUserInputSkippedTag => 'Skipped';

  @override
  String get agentUserInputSecretMasked => 'Hidden';

  @override
  String get agentUserInputShowSecretTooltip => 'Show content';

  @override
  String get agentUserInputHideSecretTooltip => 'Hide content';

  @override
  String agentUserInputRangeHint(int min, int max) {
    return 'Select $min to $max items';
  }

  @override
  String agentUserInputMinHint(int min) {
    return 'Select at least $min items';
  }

  @override
  String agentUserInputMaxHint(int max) {
    return 'Select at most $max items';
  }

  @override
  String get agentUserInputErrRequired => 'Required';

  @override
  String get agentUserInputErrOtherEmpty => 'Enter a custom value';

  @override
  String agentUserInputErrTooFew(int min) {
    return 'Select at least $min items';
  }

  @override
  String agentUserInputErrTooMany(int max) {
    return 'Select at most $max items';
  }

  @override
  String get agentUserInputErrInvalidInt => 'Enter a whole number';

  @override
  String get agentUserInputErrInvalidNum => 'Enter a valid number';

  @override
  String get agentUserInputErrInvalidOption => 'Select a valid option';

  @override
  String agentUserInputFailedToast(String detail) {
    return 'Failed to submit answer: $detail';
  }

  @override
  String get agentCliNotConfiguredBody =>
      'Select a local CLI preset or enter a custom command path in Settings.';

  @override
  String get markdownCopyCodeTooltip => 'Copy code';

  @override
  String get markdownCodeCopiedTooltip => 'Copied';

  @override
  String get menuEditCut => 'Cut';

  @override
  String get menuEditCopy => 'Copy';

  @override
  String get menuEditPaste => 'Paste';

  @override
  String get menuEditSelectAll => 'Select All';

  @override
  String get agentCopyReplyTooltip => 'Copy reply';

  @override
  String get ideExplorerSectionAuthorNotes => 'Author Notes';

  @override
  String get ideExplorerSectionSourceMaterials => 'Source Materials';

  @override
  String get ideActionRevealFolder => 'Open Folder';

  @override
  String get ideActionImportSources => 'Import Sources';

  @override
  String get ideImportSourcesDialogTitle => 'Select Source Files';

  @override
  String ideToastImportedSources(int count) {
    return 'Imported source materials ($count files)';
  }

  @override
  String get libraryNewStorageNote =>
      'Without a custom folder, projects are stored in app data. You can add files anytime using Open Folder or Import Sources.';

  @override
  String get ideActionImportNewWork => 'Import New Project…';

  @override
  String get cardImportDialogTitle => 'Import Character Card';

  @override
  String cardImportCardSubtitle(String title) {
    return 'Card to import: \"$title\"';
  }

  @override
  String cardImportNoticeBoth(int saves, int conflicts) {
    return 'This project has $saves saves and $conflicts name conflicts.';
  }

  @override
  String cardImportNoticeSaves(int saves) {
    return 'This project has $saves saves. Continuing may affect existing progress.';
  }

  @override
  String cardImportNoticeConflicts(int conflicts) {
    return '$conflicts name conflicts found. Choose how to handle them.';
  }

  @override
  String get cardImportIncomingSection => 'Incoming Content';

  @override
  String cardImportConflictsSection(int count) {
    return 'Name Conflicts ($count)';
  }

  @override
  String get cardImportEmptyIncoming => 'No new content found';

  @override
  String cardImportCountRoles(int count) {
    return 'Characters $count';
  }

  @override
  String cardImportCountEntries(int count) {
    return 'Entries $count';
  }

  @override
  String cardImportCountSettings(int count) {
    return 'Settings $count';
  }

  @override
  String cardImportCountPresets(int count) {
    return 'Presets $count';
  }

  @override
  String get cardImportGroupRoles => 'Characters';

  @override
  String get cardImportGroupEntries => 'Entries';

  @override
  String get cardImportGroupSettings => 'Settings';

  @override
  String get cardImportGroupPresets => 'Presets';

  @override
  String get cardImportModeNewWorkTitle => 'New Separate Project';

  @override
  String get cardImportModeNewWorkDesc =>
      'Creates and opens a new project while leaving the current project unchanged.';

  @override
  String get cardImportModeMergeTitle => 'Merge into Current';

  @override
  String get cardImportModeMergeDesc =>
      'Preserves current card metadata, declarations, and saves; adds new content only.';

  @override
  String get cardImportConflictSkip => 'Skip Conflicts';

  @override
  String get cardImportConflictRename => 'Keep Both';

  @override
  String get cardImportModeOverwriteTitle => 'Overwrite Conflicts';

  @override
  String get cardImportModeOverwriteDesc =>
      'Replaces listed items with matching names. May affect existing saves.';

  @override
  String get cardImportConfirmNewWork => 'Create Project';

  @override
  String get cardImportConfirmMerge => 'Merge';

  @override
  String get cardImportConfirmOverwrite => 'Overwrite';

  @override
  String cardImportToastMergedSkip(String title, int written, int skipped) {
    return 'Merged into \"$title\": $written written, $skipped skipped';
  }

  @override
  String cardImportToastMergedRename(String title, int written, int renamed) {
    return 'Merged into \"$title\": $written written, $renamed renamed';
  }

  @override
  String cardImportToastOverwritten(
    String title,
    int written,
    int overwritten,
  ) {
    return 'Imported into \"$title\": $written written, $overwritten overwritten';
  }
}
