import test from 'node:test';
import assert from 'node:assert/strict';
import { MISSIONS, PAINTS, VEHICLES } from './data.js';
import { RULEBOOK_SECTIONS } from './rulebookContent.js';
import { RULEBOOK_INDEX, searchRulebook } from './rulebookSearch.js';

const has = (query, id) => searchRulebook(query).some(result => result.entryId === id);
const entries = RULEBOOK_SECTIONS.flatMap(section => section.entries);

test('the unified index covers every topic with unique, usable navigation targets', () => {
  assert.equal(RULEBOOK_INDEX.length, entries.length);
  const ids = RULEBOOK_INDEX.map(entry => entry.entryId);
  assert.equal(new Set(ids).size, ids.length);
  for (const section of RULEBOOK_SECTIONS) {
    for (const entry of section.entries) {
      const indexed = RULEBOOK_INDEX.find(row => row.entryId === entry.id);
      assert.equal(indexed.sectionId, section.id);
      assert.equal(indexed.title, entry.title);
      assert.equal(indexed.sectionTitle, section.title);
      assert.ok(has(entry.title, entry.id), `title missing: ${entry.id}`);
    }
  }
});

test('all rulebook paragraphs, list steps, keywords and illustration captions are searchable', () => {
  for (const entry of entries) {
    const texts = [...entry.body, ...entry.keywords, ...(entry.steps || []), entry.caption, entry.alt].filter(Boolean);
    for (const value of texts) {
      assert.ok(has(value, entry.id), `missing ${entry.id}: ${value}`);
    }
  }
});

test('a body-only search returns a useful plain-text preview from that explanation', () => {
  const { entry, paragraph } = entries.flatMap(topic => topic.body.map(paragraph => ({ entry: topic, paragraph })))
    .sort((a, b) => b.paragraph.length - a.paragraph.length)[0];
  const result = searchRulebook(paragraph).find(match => match.entryId === entry.id);
  assert.ok(result?.excerpt);
  assert.ok(result.excerpt.includes([...paragraph].slice(0, 30).join('')));
  assert.ok([...result.excerpt].length <= 102);
});

test('all nine mission names, identifiers, mission details and lesson chord forms are indexed', () => {
  for (const [index, mission] of MISSIONS.entries()) {
    for (const query of [mission.id, mission.name, mission.contact, mission.tagline, mission.location, mission.description, `미션 ${String(index + 1).padStart(2, '0')}`, ...mission.objectives, ...(mission.form || []), ...(mission.notes?.flat() || [])]) {
      assert.ok(has(query, mission.id), `mission ${mission.id}: ${query}`);
    }
  }
});

test('live garage and paint metadata is searchable', () => {
  for (const vehicle of VEHICLES) assert.ok(has(vehicle.name, 'garage'), vehicle.name);
  for (const paint of PAINTS) assert.ok(has(paint.name, 'paints'), paint.name);
});

test('Korean spacing and Unicode variants, mission numbers, controls and chord aliases resolve correctly', () => {
  for (const [query, entry] of [
    ['롤북', 'start'], ['룰북', 'start'], ['통합검색', 'start'],
    ['슬립 스트림', 'slipstream'], ['SLIPSTREAM', 'slipstream'],
    ['사이드 브레이크', 'drift'], ['핸드브레이크', 'drift'],
    ['짐쏠림', 'cargo'], ['지름길', 'shortcut'], ['차단기', 'shortcut'],
    ['R 키', 'recovery'], ['SPACE', 'keyboard'], ['F1', 'keyboard'], ['?', 'keyboard'], ['RT', 'gamepad'],
    ['차량 내리기', 'keyboard'], ['탑승', 'keyboard'], ['근접 추적', 'camera'], ['체크무늬 깃발', 'missions'],
    ['사이드브레이크를 놓으세요', 'drift'], ['추월 가속', 'slipstream'], ['큰 쏠림', 'cargo'], ['가마 라디오 88.4', 'radio'],
    ['88.4', 'radio'], ['750', 'police'], ['750원', 'police'], ['500원', 'recovery'], ['35,000원', 'garage'], ['35000원', 'garage'], ['35000', 'garage'],
    ['＊ＷＡＳＤ＊', 'keyboard'], ['미니맵', 'map'], ['내비게이션', 'waypoint'],
    ['미션 04', 'blues-twelve'], ['blues-jazz', 'blues-jazz'],
    ['퀵 체인지', 'blues-quick'], ['퀵체인지'.normalize('NFD'), 'blues-quick'],
    ['투 파이브 원', 'blues-jazz'], ['ii7–V7–I7', 'blues-jazz'], ['Ⅱ7 / Ⅴ7 / Ⅰ7', 'blues-jazz'],
    ['2-5-1', 'blues-jazz'],
    ['B♭7', 'blues-f'], ['Bb7', 'blues-f'], ['B-flat 7', 'blues-f'],
  ]) assert.ok(has(query, entry), `alias ${query} → ${entry}`);

  assert.deepEqual(searchRulebook('B♭7'), searchRulebook('Bb7'));
  assert.deepEqual(searchRulebook('B-flat 7'), searchRulebook('Bb7'));
});

test('multiple query words stay within one topic and exact titles rank ahead of incidental body words', () => {
  assert.ok(has('퀵체인지 가이드톤', 'blues-quick'));
  assert.ok(has('부두 차단기', 'shortcut'));
  assert.ok(has('재즈 블루스 Dm7', 'blues-jazz'));
  assert.deepEqual(searchRulebook('퀵체인지 반드시없는검색어'), []);
  for (const mission of MISSIONS) assert.equal(searchRulebook(mission.name)[0].entryId, mission.id);
  assert.equal(searchRulebook('SLIPSTREAM')[0].entryId, 'slipstream');
});

test('empty, punctuation-only and unmatched searches have no results; order and scores are stable', () => {
  for (const query of ['', '   ', '…', '!!!!', '#', '⟨?⟩', 'zzzzunmatched123456']) assert.deepEqual(searchRulebook(query), []);
  const matches = searchRulebook('블루스');
  assert.deepEqual(matches, searchRulebook('블루스'));
  for (const mission of MISSIONS.filter(mission => mission.form)) assert.ok(matches.some(result => result.entryId === mission.id), mission.id);
  for (const match of matches) assert.ok(Number.isFinite(match.score) && match.score > 0);
  for (let i = 1; i < matches.length; i++) assert.ok(matches[i - 1].score >= matches[i].score);
});
