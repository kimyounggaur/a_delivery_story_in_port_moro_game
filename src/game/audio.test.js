import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GameAudio } from './audio.js';
import { MUSIC_MISSIONS } from './music.js';

class Parameter {
  value = 0;
  events = [];
  setValueAtTime(value, time) { this.events.push(['set', value, time]); this.value = value; }
  setTargetAtTime(value, time, constant) { this.events.push(['target', value, time, constant]); }
  linearRampToValueAtTime(value, time) { this.events.push(['linear', value, time]); }
  exponentialRampToValueAtTime(value, time) { this.events.push(['exponential', value, time]); }
  cancelScheduledValues(time) { this.events.push(['cancel', time]); }
  cancelAndHoldAtTime(time) { this.events.push(['hold', time]); }
}

class AudioNode {
  connections = [];
  gain = new Parameter();
  frequency = new Parameter();
  Q = new Parameter();
  pan = new Parameter();
  starts = [];
  stops = [];
  connect(node) { this.connections.push(node); }
  disconnect() { this.connections = []; }
  start(time) { this.starts.push(time); }
  stop(time) { this.stops.push(time); }
}

class AudioContext {
  currentTime = 10;
  sampleRate = 120;
  destination = new AudioNode();
  createGain() { return new AudioNode(); }
  createOscillator() { return new AudioNode(); }
  createBufferSource() { return new AudioNode(); }
  createBiquadFilter() { return new AudioNode(); }
  createStereoPanner() { return new AudioNode(); }
  createBuffer(channels, length) { return { getChannelData: () => new Float32Array(length) }; }
  close() { this.closed = true; }
}

function setupAudio(t) {
  const previous = globalThis.window;
  globalThis.window = { AudioContext };
  const audio = new GameAudio({ volume: .6, music: .4 });
  audio.start();
  assert.equal(audio.started, true);
  t.after(() => {
    audio.dispose();
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  return audio;
}

test('driving effects have an independent gain with attack, hold and recovery', t => {
  const audio = setupAudio(t);
  assert.deepEqual(audio.drivingBus.connections, [audio.master]);
  assert.deepEqual(audio.music.connections, [audio.context.destination]);
  audio.updateDrivingEffects({ wind: .6, tire: .5 });
  assert.equal(audio.drivingLoops.size, 2);
  assert.equal(audio.drivingVoices.size, 2);
  for (const { gain } of audio.drivingLoops.values()) {
    assert.deepEqual(gain.connections, [audio.drivingBus]);
  }
  audio.updateDrivingEffects({ wind: .6, tire: .5 });
  assert.equal(audio.drivingVoices.size, 2);
  audio.duckDrivingEffects();
  assert.deepEqual(audio.drivingBus.gain.events, [
    ['hold', 10], ['linear', .25, 10.015], ['set', .25, 10.365], ['linear', 1, 10.615],
  ]);
  assert.deepEqual(audio.master.gain.events, []);
  assert.deepEqual(audio.music.gain.events, []);

  audio.setSettings({ volume: .2, music: .7 });
  assert.deepEqual(audio.master.gain.events, [['target', .2 * .36, 10, .1]]);
  assert.deepEqual(audio.music.gain.events, [['target', .7 * .15, 10, .1]]);
  assert.equal(audio.drivingLoops.size, 2);
});

test('mute, mission cleanup and disposal clear scheduled driving audio', t => {
  const audio = setupAudio(t);
  audio.updateDrivingEffects({ wind: 1, tire: .9 });
  audio.drivingEffect('cargo');
  audio.drivingEffect('drift');
  audio.drivingEffect('boost');
  audio.duckDrivingEffects();
  const voices = [...audio.drivingVoices];
  assert.equal(voices.length, 7);
  audio.stopDrivingEffects();
  assert.equal(audio.drivingVoices.size, 0);
  assert.equal(audio.drivingLoops.size, 0);
  assert.deepEqual(audio.drivingBus.gain.events.slice(-2), [['cancel', 10], ['set', 1, 10]]);
  for (const { source, nodes } of voices) {
    assert.ok(source.stops.length > 0);
    assert.deepEqual(source.connections, []);
    assert.equal(source.onended, null);
    for (const node of nodes) assert.deepEqual(node.connections, []);
  }
  audio.updateDrivingEffects({ tire: .3 });
  assert.equal(audio.drivingVoices.size, 1);
  audio.setSettings({ volume: 0, music: .4 });
  for (const effect of ['wind', 'drift', 'boost', 'cargo']) audio.drivingEffect(effect);
  audio.updateDrivingEffects({ tire: 1, wind: 1 });
  audio.duckDrivingEffects();
  assert.equal(audio.drivingVoices.size, 0);
  assert.deepEqual(audio.drivingBus.gain.events.slice(-2), [['cancel', 10], ['set', 1, 10]]);
  audio.setSettings({ volume: .3, music: .4 });
  audio.updateDrivingEffects({ wind: 1 });
  const context = audio.context;
  audio.dispose();
  assert.equal(audio.drivingVoices.size, 0);
  assert.equal(audio.started, false);
  assert.equal(context.closed, true);
});

test('music jobs preserve each chord voicing and the final return to the first chord', t => {
  const audio = setupAudio(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const m of MUSIC_MISSIONS) {
    const frequencies = [];
    audio.tone = (frequency, duration, gain, type, bus = audio.master) => {
      assert.equal(type, 'triangle');
      assert.equal(bus, audio.master);
      frequencies.push(frequency);
    };
    for (let stage = 0; stage <= m.chords.length; stage++) {
      if (stage === 4) audio.duckDrivingEffects();
      audio.chord(m.chords[stage % m.chords.length]);
      t.mock.timers.tick(61);
    }
    assert.deepEqual(frequencies, [...m.chords, m.chords[0]].flat(), m.id);
  }
});
