import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {checkWorldbookCore} from '../checker/core.mjs';
import {createCalendar} from '../core/calendar.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {applyCommands} from '../core/commands.mjs';
import {RESERVED_IDS} from '../core/contract.mjs';
import {formatWorldbookCore} from '../core/format-core.mjs';
import {createProtocol, seal} from '../core/protocol.mjs';
import {loadRouter, route} from '../core/router.mjs';
import {readSettings} from '../core/settings.mjs';
import {validateSpatialDeclaration} from '../core/spatial.mjs';
import {whatIf} from '../core/what-if.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const fogWorldbook = path.join(repo, 'test/fixtures/雾港/世界书');

async function makeTempDir(t, prefix = 'ygg-en-schema-') {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

async function writeTree(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, ...rel.split('/'));
    await fs.mkdir(path.dirname(full), {recursive: true});
    await fs.writeFile(full, content, 'utf8');
  }
}

function buildEnglishProjectFiles() {
  return {
    'yggdrasill.yaml': `settings:
  experiences:
    count: 6
    chars: 3000
  candidates:
    count: 4
    chars: 4000
  foreshadowing:
    count: 4
    chars: 1500
  present_characters:
    full_count: 6
    chars: 12000
  entry_chars:
    default: 1500
    locations: 2000
    factions: 1200
  mention_window: 2
`,
    'maps/britain.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="0" y="0" width="100" height="100" fill="#eee"/></svg>\n`,
    'author/sources/chronicle.yaml': `- event_id: Sword in the Stone
  character_group_id: Arthur
  line: Stand back, Kay, let me try the hilt.
  source: Chronicle I.4
`,
    'worldbook/settings/calendar.yaml': `prefix: "AR "
year_digits: 3
months: 12
days_per_month: 30
`,
    'worldbook/settings/ranks.yaml': `Martial:
  - Squire
  - Knight
  - Champion
Power:
  - Mortal
  - Heroic
  - Mythic
`,
    'worldbook/settings/abilities.yaml': `dimensions:
  Combat:
    type: rank_map
    rank: Martial
    keys:
      - Sword
      - Lance
  Standing:
    type: single_rank
    rank: Power
    overall_power: true
  KnownSkills:
    type: set
    member:
      library: skills
      where:
        category: Chivalry
skill_rules:
  - when:
      category: Martial
    rule: rank_threshold
    dimension: Combat
    key_field: weapon
    rank_field: min_rank
  - when:
      category: Chivalry
    rule: set_member
    dimension: KnownSkills
`,
    'worldbook/settings/event-types.yaml': `main_types:
  - World Event
  - Personal Event
world_event: World Event
tags:
  - Coronation
  - Battle
  - Oath
outcomes:
  CrownClaimed:
    - plot_flags
    - profile_transition
    - equipment
    - Standing
  OathSworn:
    - loyalty
  BattleWon:
    - location
    - appearance_changes
`,
    'worldbook/settings/libraries.yaml': `locations:
  organization: hierarchy
  allowed_parents:
    Region: []
    City:
      - Region
    Sanctuary: []
  fields:
    type:
      required: true
      values:
        - Region
        - City
        - Sanctuary
    summary:
      required: true
      shape: text
equipment:
  organization: category
  levels:
    - category
  fields:
    category:
      required: true
      values:
        - Weapon
        - Armor
    summary:
      required: true
      shape: text
skills:
  organization: category
  levels:
    - category
  fields:
    category:
      required: true
      values:
        - Martial
        - Chivalry
    weapon:
      values: abilities.Combat
    min_rank:
      values: ranks.Martial
    summary:
      required: true
      shape: text
factions:
  organization: category
  levels:
    - kind
  fields:
    kind:
      required: true
      values:
        - Order
        - House
    type:
      required: true
      values:
        - Knightly
        - Noble
    summary:
      required: true
      shape: text
    hq:
      applies_to:
        - Knightly
      ref: locations
`,
    'worldbook/settings/session-vars.yaml': `vocab:
  equipment_state:
    - Carried
    - Worn
    - Lost
character:
  loyalty:
    values:
      - Steadfast
      - Wavering
world:
  stability:
    number:
      - 0
      - 100
max_step_delta: 20
`,
    'worldbook/settings/plot-flags.yaml': `SwordDrawn:
  - Unknown
  - Drawn
  - Sealed
`,
    'worldbook/settings/character-types.yaml': `packs:
  - Core
categories:
  - Hero
`,
    'worldbook/settings/text-rules.yaml': `banned_words:
  - placeholder
id_rules:
  locations_id: {}
extra_profile_fields:
  basic_info:
    motto:
      shape: text
  persona:
    burden:
      shape: text
length_budgets:
  same_name_note: 300
  basic_info: 500
  persona: 600
  event: 800
`,
    'worldbook/settings/time-loop.yaml': `enabled: true
subjects:
  - player
retained_fields:
  - world.plot_flags.SwordDrawn
  - character.<subject>.loyalty
  - character.<subject>.equipment
checkpoint_strategy: monotonic
private_memory_limit:
  count: 8
  chars: 2400
`,
    'worldbook/settings/space.yaml': `base_unit: mile
unit_conversions:
  mile: 1
  league: 3
time_unit: day
travel_rates:
  march: 20mile/day
  gallop: 2mile/hour
default_mode: march
terrain_factors:
  road: 1
  marsh: 2
`,
    'worldbook/overview/realm.txt': `summary: Britain waits for a rightful king across fractured duchies.
`,
    'worldbook/overview/worldlines/Main/era.txt': `summary: The age of Camelot begins when the blade yields.
`,
    'worldbook/roleplay-rules/tone.txt': `summary: Keep dialogue spare, dignified, and grounded in physical space.
`,
    'worldbook/locations/locations.txt': `summary: Lands and citadels of old Britain.
basemap:
  file: britain.svg
  bounds:
    - 0
    - 0
    - 100
    - 100
`,
    'worldbook/locations/Britain/Britain.txt': `id: Britain
name: Britain
type: Region
summary: Island realm of rival barons and ancient stones.
coords:
  - 0
  - 0
`,
    'worldbook/locations/Britain/Camelot/Camelot.txt': `id: Camelot
name: Camelot
type: City
summary: White-walled citadel overlooking the river plain.
coords:
  - 10mile
  - 20mile
channels:
  - target: Avalon
    terrain: marsh
    bidirectional: true
    mode: ferry
`,
    'worldbook/locations/Avalon.txt': `id: Avalon
name: Avalon
type: Sanctuary
summary: Mist-wrapped isle outside mortal reckoning.
isolated_space: true
`,
    'worldbook/equipment/equipment.txt': `summary: Arms and relics carried by knights and kings.
`,
    'worldbook/equipment/Weapon/Excalibur.txt': `id: Excalibur
name: Excalibur
unique: true
category: Weapon
summary: Royal blade drawn from the churchyard stone.
`,
    'worldbook/skills/skills.txt': `summary: Martial arts and knightly vows.
`,
    'worldbook/skills/Martial/Blade Strike.txt': `id: Blade Strike
name: Blade Strike
category: Martial
weapon: Sword
min_rank: Squire
summary: Clean downward cut aimed to break a guard.
`,
    'worldbook/skills/Chivalry/Round Table Oath.txt': `id: Round Table Oath
name: Round Table Oath
category: Chivalry
summary: Sworn pledge to defend the weak and keep justice.
`,
    'worldbook/factions/factions.txt': `summary: Noble houses and sworn orders.
`,
    'worldbook/factions/Order/Round Table.txt': `id: Round Table
name: Round Table
kind: Order
type: Knightly
summary: Fellowship of knights pledged to Camelot.
hq: Camelot
`,
    'worldbook/characters/Arthur/group.yaml': `display_name: Arthur Pendragon
aliases:
  - Wart
pack: Core
category: Hero
enabled_by_default: true
init_mode: on_appearance
initial_location: Camelot
profiles:
  - profile_id: Squire
    default: true
    initial_abilities:
      Combat:
        Sword: Squire
      Standing: Mortal
      KnownSkills:
        - Round Table Oath
  - profile_id: King
    parent_profile: Squire
    condition:
      event_confirmed:
        event_id: Sword in the Stone
        branch_id: Drawn
    initial_abilities:
      Combat:
        Sword: Knight
      Standing: Heroic
      KnownSkills:
        - Round Table Oath
    initial_equipment:
      - equipment_id: Excalibur
        state: Carried
        position: Belt
`,
    'worldbook/characters/Arthur/basic-info.txt': `name: Arthur
titles:
  - Young Squire
gender: Male
birth_year: "AR 001"
species: Human
origin: Forest manor under Sir Ector
appearance:
  hair: Sandy brown
  eyes: Grey
  build: Lean and steady
  features:
    - Calloused sword hand
attire:
  - Simple wool tunic
abilities:
  traits:
    - Quick to learn under pressure
  skill_notes:
    - skill_id: Blade Strike
      expression:
        - Favors balance over force
      limits:
        - Short reach against taller foes
motto: Justice before glory
`,
    'worldbook/characters/Arthur/profiles/Squire/persona.txt': `core_identity:
  - Earnest foster squire
principles:
  - Protect the weak before chasing fame
  - Keep every promise made in daylight
values:
  - Loyalty
  - Fairness
speech:
  self_and_address: Calls elders by title and knights as sir
  sentence_style:
    - Direct and polite
  tone_shifts:
    - Under mockery: Quiet and resolute
  situational_variance:
    - In council: Listens before speaking
  inner_vs_outer:
    - Hides doubt behind calm duty
  verbal_tics:
    - By my troth
general_reactions:
  - When wronged: Holds his temper and asks for proof
  - When challenged: Steps forward without boasting
relationship_behavior:
  - With allies: Shares credit readily
taboos:
  - Never break an oath
  - Do not mock the fallen
burden: Doubts his own right to rule
`,
    'worldbook/characters/Arthur/profiles/King/basic-info.txt': `titles:
  - High King of Britain
attire:
  - Mail coat with golden dragon cloak
`,
    'worldbook/characters/Arthur/profiles/King/persona.txt': `core_identity:
  - Sovereign sworn to unite Britain
principles:
  - Rule by law rather than fear
  - Stand first in the shield wall
values:
  - Justice
  - Mercy
speech:
  self_and_address: Speaks as sovereign yet greets equals warmly
  sentence_style:
    - Measured and clear
  tone_shifts:
    - Before battle: Steady and rallying
  situational_variance:
    - In court: Formal and impartial
  inner_vs_outer:
    - Carries exhaustion in silence
  verbal_tics:
    - By my troth
general_reactions:
  - When defied: Weighs mercy before steel
  - When betrayed: Grieves quietly then enforces law
relationship_behavior:
  - With knights: Treats sworn comrades as brothers
taboos:
  - Must not betray sworn vassals
  - Avoid cruel retribution
`,
    'worldbook/history/events/Sword in the Stone/event.txt': `event_id: Sword in the Stone
title: Sword in the Stone
summary: Arthur draws the royal blade during the London tournament.
main_type: Personal Event
tags:
  - Coronation
outcomes:
  - CrownClaimed
scope: Shifts succession across Britain.
trigger_time:
  earliest: "AR 018-01-01"
  latest: "AR 018-01-10"
location:
  - Camelot
confirmation_policy: conditional
core_participants:
  - Arthur
narrative_conditions: Arthur reaches the churchyard in search of a sword.
public_info:
  - Witnesses see the blade slide free without resistance.
default_branch: Drawn
branches:
  - branch_id: Drawn
    branch_conditions: Arthur grips the hilt and draws cleanly.
    branch_outcomes: Arthur is hailed as rightful king.
    changes:
      - path: world.plot_flags.SwordDrawn
        op: set
        value: Drawn
      - path: character.Arthur.Standing
        op: set
        value: Heroic
      - path: character.Arthur.equipment.Excalibur
        op: set
        value:
          state: Carried
          position: Belt
  - branch_id: Refused
    branch_conditions: Arthur steps back from the stone.
    branch_outcomes: The blade remains sealed for now.
    changes:
      - path: world.plot_flags.SwordDrawn
        op: set
        value: Sealed
`,
    'worldbook/history/events/Sword in the Stone/characters/Arthur.txt': `event_id: Sword in the Stone
character_group_id: Arthur
character_summary: Arthur discovers his lineage through the blade.
character_role:
  - Reluctant heir
applies_to_branches:
  - Drawn
  - Refused
entry_conditions: Seeking a replacement blade for Kay.
knowledge:
  - Knows only what Sir Ector has told him.
subjective_memory:
  - Remembers the hush of the winter courtyard.
by_branch:
  Drawn:
    character_summary: Arthur accepts the shock of sudden kingship.
trigger_dialogue:
  - situation: Before drawing the sword
    lines:
      - Stand back, Kay, let me try the hilt.
    purpose: Reveal humility and urgency
    emotion: Earnest
`,
    'worldbook/history/events/Battle of Badon/event.txt': `event_id: Battle of Badon
title: Battle of Badon
summary: The new king rallies British lords on Badon hill.
main_type: Personal Event
tags:
  - Battle
outcomes:
  - OathSworn
scope: Secures fragile peace across the realm.
trigger_time:
  earliest: "AR 020-05-01"
  latest: "AR 020-05-15"
location:
  - Camelot
confirmation_policy: auto
core_participants:
  - Arthur
prerequisites:
  event_confirmed:
    event_id: Sword in the Stone
    branch_id: Drawn
public_info:
  - Banners gather beneath the dragon standard.
default_branch: Victory
branches:
  - branch_id: Victory
    branch_conditions: The lords hold the ridge until dusk.
    branch_outcomes: Peace descends on the western valleys.
    changes:
      - path: character.Arthur.loyalty
        op: set
        value: Steadfast
`,
    'worldbook/history/arcs/Rise of Camelot.yaml': `summary: From churchyard blade to secured crown.
events:
  - Sword in the Stone
  - Battle of Badon
endings:
  - event_id: Battle of Badon
    branch_id: Victory
`,
    'worldbook/history/worldlines/Main.yaml': `summary: Canonical rise of Arthur and Camelot.
default: true
character_groups:
  Arthur:
    enabled: true
`,
    'worldbook/history/opening-options.yaml': `free_combination: true
options:
  - event_id: Sword in the Stone
    question: Did Arthur draw the sword?
    choices:
      Drawn: Arthur claimed the crown in the churchyard.
      not_occurred: The sword remained untouched in the stone.
`,
    'worldbook/history/opening-plans/Young Squire.yaml': `worldline: Main
summary: Begin before the tournament while Arthur is still a squire.
start_time: "AR 019-01-01"
start_location: Camelot
character_groups:
  Arthur:
    enabled: true
history_choices:
  Sword in the Stone: not_occurred
`,
    'worldbook/history/opening-plans/King of Britain.yaml': `worldline: Main
summary: Begin after the coronation in Camelot.
start_time: "AR 019-06-01"
start_location: Camelot
character_groups:
  Arthur:
    enabled: true
history_choices:
  Sword in the Stone: Drawn
`,
  };
}

test('pure English worldbook passes compileWorldbook and checkWorldbookCore with 0 errors and 0 hints', async t => {
  assert.ok(RESERVED_IDS.includes('player'));
  const project = await makeTempDir(t);
  await writeTree(project, buildEnglishProjectFiles());
  const wb = path.join(project, 'worldbook');

  const compiled = await compileWorldbook(wb, {fs, path});
  assert.deepEqual(compiled.issues, [], `compileWorldbook issues: ${JSON.stringify(compiled.issues)}`);
  assert.equal(compiled.decl.schemaLocale, 'en');
  assert.equal(compiled.catalog.schemaLocale, 'en');
  assert.equal(compiled.catalog.diskPathMap['设定/纪年.yaml'], 'settings/calendar.yaml');
  assert.equal(compiled.catalog.diskPathMap['角色/Arthur/角色组.yaml'], 'characters/Arthur/group.yaml');
  assert.equal(compiled.catalog.diskPathMap['历史/事件/Sword in the Stone/事件.txt'], 'history/events/Sword in the Stone/event.txt');
  assert.equal(compiled.catalog.diskPathMap['作者资料/出处/chronicle.yaml'], 'author/sources/chronicle.yaml');

  const settings = await readSettings(project, {fs, path, decl: compiled.decl});
  assert.equal(settings.条目字符.地点, 2000);
  assert.equal(settings.条目字符.factions, 1200);

  const check = await checkWorldbookCore(wb, {fs, path, sampling: true, checkBasemapFiles: true});
  assert.deepEqual(check.errors, [], `check errors: ${JSON.stringify(check.errors, null, 2)}`);
  assert.deepEqual(check.hints, [], `check hints: ${JSON.stringify(check.hints, null, 2)}`);
});

test('pure English worldbook reports real English disk paths for errors, taboos, verbal_tics, and missing maps', async t => {
  const project = await makeTempDir(t);
  const files = buildEnglishProjectFiles();
  files['worldbook/settings/calendar.yaml'] = `prefix: "  AR "\nyear_digits: 3\nmonths: 12\ndays_per_month: 30\n`;
  files['worldbook/characters/Arthur/profiles/Squire/persona.txt'] = files['worldbook/characters/Arthur/profiles/Squire/persona.txt']
    .replace('By my troth', 'By the ancient oath of kings')
    .replace('Never break an oath', 'Always strike the first blow');
  delete files['maps/britain.svg'];
  await writeTree(project, files);

  const check = await checkWorldbookCore(path.join(project, 'worldbook'), {fs, path, sampling: false, checkBasemapFiles: true});
  assert.ok(check.errors.some(e => e.文件 === 'settings/calendar.yaml' && e.规则 === '设定.纪年'));
  assert.ok(check.errors.some(e => e.文件 === 'characters/Arthur/profiles/Squire/persona.txt' && e.规则 === '档案.形态' && e.说明.includes('24字符')));
  assert.ok(check.errors.some(e => e.文件 === 'characters/Arthur/profiles/Squire/persona.txt' && e.规则 === '档案.形态' && e.说明.includes('禁区')));
  assert.ok(check.errors.some(e => e.文件 === 'locations/locations.txt' && e.规则 === '空间.底图文件' && e.说明.includes('maps/britain.svg')));
});

test('calendar supports ISO and CJK bidirectional parsing, empty prefix, and trailing single space', () => {
  const isoCal = createCalendar({prefix: 'AD ', year_digits: 4, months: 12, days_per_month: 30});
  assert.equal(isoCal.style, 'iso');
  assert.equal(isoCal.format(512), 'AD 0512');
  assert.equal(isoCal.format(-5), 'AD -0005');
  assert.deepEqual(isoCal.time('AD 0512-05-01'), isoCal.time('AD 0512年05月01日'));
  assert.equal(isoCal.formatDay(isoCal.time('AD 0512-05-01')[0]), 'AD 0512-05-01');

  const bareCal = createCalendar({prefix: '', year_digits: 4, months: 12, days_per_month: 30});
  assert.equal(bareCal.format(512), '0512');
  assert.equal(bareCal.formatDay(bareCal.time('0512-05-01')[0]), '0512-05-01');

  const cjkCal = createCalendar({前缀: '中平', 年位数: 3, 月数: 12, 每月天数: 30});
  assert.equal(cjkCal.style, 'cjk');
  assert.equal(cjkCal.format(1), '中平001年');
  assert.deepEqual(cjkCal.time('中平001-04-02'), cjkCal.time('中平001年04月02日'));

  assert.throws(() => createCalendar({prefix: ' AD', year_digits: 4, months: 12, days_per_month: 30}));
  assert.throws(() => createCalendar({prefix: 'AD  ', year_digits: 4, months: 12, days_per_month: 30}));
  assert.throws(() => createCalendar({prefix: 'AD\n', year_digits: 4, months: 12, days_per_month: 30}));
});

test('spatial declaration converts mixed mile/day and mile/hour travel rates', () => {
  const res = validateSpatialDeclaration({
    base_unit: 'mile',
    unit_conversions: {mile: 1, league: 3},
    time_unit: 'day',
    travel_rates: {march: '20mile/day', gallop: '2mile/hour'},
    default_mode: 'march',
    terrain_factors: {road: 1, marsh: 2},
  });
  assert.deepEqual(res.issues, []);
  assert.equal(res.spatial.行程速率.march, 20);
  assert.equal(res.spatial.行程速率.gallop, 48);
});

test('English protocol commands, router, and whatIf work on pure English worldbook', async t => {
  const project = await makeTempDir(t);
  await writeTree(project, buildEnglishProjectFiles());
  const wb = path.join(project, 'worldbook');
  const {catalog, decl} = await compileWorldbook(wb, {fs, path});
  const protocol = createProtocol({catalog, decl});
  const sealed = seal(protocol, {方案: 'Young Squire', 开局时间: 'AR 019-01-01'});
  assert.equal(sealed.事件['Sword in the Stone'].状态, 2);

  const kingState = seal(protocol, {方案: 'King of Britain', 开局时间: 'AR 019-06-01'});
  const applied = applyCommands(protocol, kingState, [
    {write_scene: {current_time: 'AR 019-06-02', current_location: {landmark: 'Camelot', scene: 'Great Hall'}, present: {Arthur: true}}},
    {dynamic_event: {event_id: 'Council Oath', summary: 'Knights swear fealty', participants: ['Arthur'], changes: [{path: 'world.stability', op: 'delta', value: 5}]}},
    {foreshadowing: {op: 'add', id: 'Mordred Whisper', content: 'A rumor drifts from the north', characters: ['Arthur'], due_time: 'AR 020-01-01'}},
    {set_checkpoint: {name: 'Coronation Eve', note: 'Before Badon'}},
    {trigger_rollback: {summary: 'Arthur recalls a dark omen', retained_changes: []}},
  ]);
  assert.deepEqual(applied.失败, [], `command failures: ${JSON.stringify(applied.失败)}`);
  assert.equal(applied.state.时间回溯.累计回溯次数, 1);

  const {router} = await loadRouter(wb, {fs, path});
  const routed = route(router, applied.state, ['Arthur speaks in Camelot']);
  assert.ok(routed.context?.在场角色);

  const branch = whatIf(catalog, decl, {排除: ['Sword in the Stone']});
  assert.deepEqual(branch.异常, []);
});

test('formatWorldbookCore preserves English key order for English files and Chinese key order for Chinese fixture', async t => {
  const project = await makeTempDir(t);
  await writeTree(project, buildEnglishProjectFiles());
  const eventFile = path.join(project, 'worldbook/history/events/Sword in the Stone/event.txt');
  const shuffled = `branches:
  - changes:
      - value: Drawn
        op: set
        path: world.plot_flags.SwordDrawn
    branch_outcomes: Arthur is hailed as rightful king.
    branch_conditions: Arthur grips the hilt and draws cleanly.
    branch_id: Drawn
default_branch: Drawn
confirmation_policy: conditional
core_participants:
  - Arthur
trigger_time:
  latest: "AR 018-01-10"
  earliest: "AR 018-01-01"
outcomes:
  - CrownClaimed
tags:
  - Coronation
main_type: Personal Event
summary: Arthur draws the royal blade during the London tournament.
event_id: Sword in the Stone
`;
  await fs.writeFile(eventFile, shuffled, 'utf8');
  const res = await formatWorldbookCore(path.join(project, 'worldbook'), {fs, path, write: true});
  assert.equal(res.项目.异常, 0);
  const formatted = await fs.readFile(eventFile, 'utf8');
  assert.ok(formatted.indexOf('event_id:') < formatted.indexOf('summary:'));
  assert.ok(formatted.indexOf('earliest:') < formatted.indexOf('latest:'));
  assert.ok(formatted.indexOf('path:') < formatted.indexOf('op:') && formatted.indexOf('op:') < formatted.indexOf('value:'));
  assert.doesNotMatch(formatted, /事件ID:|最早:|路径:/u);

  const fogCheck = await formatWorldbookCore(fogWorldbook, {fs, path, write: false});
  assert.equal(fogCheck.项目.异常, 0);
  assert.ok(fogCheck.项目.文件 > 20);
});

test('bilingual directory and key conflicts fail fast', async t => {
  // 1. settings/ + 设定/ conflict
  const p1 = await makeTempDir(t);
  const f1 = buildEnglishProjectFiles();
  f1['worldbook/设定/纪年.yaml'] = `前缀: AR\n年位数: 3\n月数: 12\n每月天数: 30\n`;
  await writeTree(p1, f1);
  const c1 = await checkWorldbookCore(path.join(p1, 'worldbook'), {fs, path, sampling: false});
  assert.ok(c1.errors.some(e => e.规则 === '目录.双语冲突'));

  // 2. maps/ + 地图/ conflict
  const p2 = await makeTempDir(t);
  const f2 = buildEnglishProjectFiles();
  f2['地图/britain.svg'] = f2['maps/britain.svg'];
  await writeTree(p2, f2);
  const c2 = await checkWorldbookCore(path.join(p2, 'worldbook'), {fs, path, sampling: false, checkBasemapFiles: true});
  assert.ok(c2.errors.some(e => e.规则 === '目录.双语冲突' && e.文件 === 'maps'));

  // 3. event_id + 事件ID conflict
  const p3 = await makeTempDir(t);
  const f3 = buildEnglishProjectFiles();
  f3['worldbook/history/events/Sword in the Stone/event.txt'] += '\n事件ID: Sword in the Stone\n';
  await writeTree(p3, f3);
  const c3 = await checkWorldbookCore(path.join(p3, 'worldbook'), {fs, path, sampling: false});
  assert.ok(c3.errors.some(e => e.规则 === '字段.双语冲突'));

  // 4. not_occurred + 未发生 conflict in opening-options.yaml
  const p4 = await makeTempDir(t);
  const f4 = buildEnglishProjectFiles();
  f4['worldbook/history/opening-options.yaml'] = `free_combination: true
options:
  - event_id: Sword in the Stone
    question: Did Arthur draw the sword?
    choices:
      Drawn: Arthur claimed the crown.
      not_occurred: The sword stayed in the stone.
      未发生: 剑仍在石中。
`;
  await writeTree(p4, f4);
  const c4 = await checkWorldbookCore(path.join(p4, 'worldbook'), {fs, path, sampling: false});
  assert.ok(c4.errors.some(e => e.规则 === '字段.双语冲突'));

  // 5. settings + 运行参数 conflict in yggdrasill.yaml
  const p5 = await makeTempDir(t);
  const f5 = buildEnglishProjectFiles();
  f5['yggdrasill.yaml'] += '\n运行参数:\n  提及窗口: 2\n';
  await writeTree(p5, f5);
  await assert.rejects(() => readSettings(p5, {fs, path}), err => err.code === '字段.双语冲突');
});
