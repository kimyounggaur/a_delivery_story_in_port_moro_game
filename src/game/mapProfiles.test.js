import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLASSIC_MAP, CANDIDATE_MAP, getMapProfile, getCandidateBProfile } from './mapProfiles.js';
import { DEFAULT_SAVE, SAVE_KEY, readSave, writeSave } from './data.js';

test('candidate map is explicit opt-in, and has an isolated save slot', () => {
  assert.equal(getMapProfile(''), CLASSIC_MAP);
  assert.equal(getMapProfile('?map=b'), getCandidateBProfile('all'));
  assert.equal(getMapProfile('?map=unknown'), CLASSIC_MAP);
  assert.equal(getMapProfile('?capture'), CLASSIC_MAP);
  assert.equal(getMapProfile('?map=a&capture'), CANDIDATE_MAP);
  assert.notEqual(CANDIDATE_MAP.saveKey, SAVE_KEY);
  const previous = globalThis.localStorage;
  const entries = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  }});
  try {
    writeSave({...DEFAULT_SAVE, cash: 111}, CLASSIC_MAP.saveKey);
    writeSave({...DEFAULT_SAVE, cash: 222}, CANDIDATE_MAP.saveKey);
    assert.equal(readSave().cash, 111);
    assert.equal(readSave(CANDIDATE_MAP.saveKey).cash, 222);
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', {configurable:true, value: previous});
  }
});

test('candidate A handbook details are searchable only in the opt-in map', async () => {
  const { searchRulebook } = await import('./rulebookSearch.js');
  assert(searchRulebook('회차 마당', 'a').some(item => item.entryId === 'districts'));
  assert(!searchRulebook('회차 마당').some(item => item.entryId === 'districts'));
  assert(searchRulebook('블루스', 'a').length > 0);
});


test('B feature selectors are independent, additive and isolated from original saves', () => {
  const all = getMapProfile('?map=b');
  assert.equal(all.id, 'b');
  assert.equal(all.feature, 'all');
  assert.equal(all.bFeatures.length, 3);
  for (const key of ['roads', 'network', 'walkNetwork', 'blocks', 'reservedLots', 'protectedFeatures']) {
    assert.equal(all[key], CANDIDATE_MAP[key], key + ' must preserve original A references');
  }
  assert.equal(getMapProfile('?map=a'), CANDIDATE_MAP);
  assert.equal(getMapProfile('?map=b&feature=invalid'), all);
  const slots = new Set([CLASSIC_MAP.saveKey,CANDIDATE_MAP.saveKey,all.saveKey]);
  for (const key of ['coast','hill','diagonal']) {
    const b = getMapProfile('?map=b&feature=' + key);
    assert.equal(b.id,'b');
    assert.deepEqual(b.bFeatures.map(f=>f.key),[key]);
    assert.equal(b.network,CANDIDATE_MAP.network);
    assert(!slots.has(b.saveKey)); slots.add(b.saveKey);
  }
  assert.equal(slots.size,6);
});
