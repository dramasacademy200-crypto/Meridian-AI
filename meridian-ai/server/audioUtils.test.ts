import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPronunciationDictionary,
  chunkLongFormText,
  concatenateWavBuffers,
  estimateWavDurationSeconds,
  formatSegmentsToSrt,
  formatSegmentsToVtt,
  parseMultiSpeakerScript,
} from './audioUtils';
import { wrapPcmAsWav } from './providers';

test('chunkLongFormText preserves paragraphs and respects maxChars bounds', () => {
  const text = [
    'Paragraph one introduces the acoustic scene with clarity.',
    'Paragraph two continues the story with balanced pacing and clear pronunciation cues.',
    'Paragraph three concludes the opening chapter.',
  ].join('\n\n');

  const chunks = chunkLongFormText(text, 85);
  assert.equal(chunks.length, 3);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 85);
  }
});

test('parseMultiSpeakerScript groups dialogue turns by speaker label', () => {
  const script = `
    Alex: Welcome back to Meridian Studio.
    Continuing the intro line.
    Sam: Glad to be here today.
  `;
  const turns = parseMultiSpeakerScript(script);
  assert.equal(turns.length, 2);
  assert.deepEqual(turns[0], {
    speaker: 'Alex',
    text: 'Welcome back to Meridian Studio. Continuing the intro line.',
  });
  assert.deepEqual(turns[1], {
    speaker: 'Sam',
    text: 'Glad to be here today.',
  });
});

test('concatenateWavBuffers merges PCM frames and updates WAV duration accurately', () => {
  // 24000 Hz * 2 bytes * 0.5 sec = 24000 bytes each
  const pcmA = Buffer.alloc(24000, 1);
  const pcmB = Buffer.alloc(24000, 2);
  const wavA = wrapPcmAsWav(pcmA, 24000);
  const wavB = wrapPcmAsWav(pcmB, 24000);

  const merged = concatenateWavBuffers([wavA, wavB]);
  assert.equal(merged.toString('ascii', 0, 4), 'RIFF');
  assert.equal(merged.toString('ascii', 8, 12), 'WAVE');
  assert.equal(estimateWavDurationSeconds(merged), 1);
});

test('formatSegmentsToSrt and formatSegmentsToVtt output valid timestamped captions', () => {
  const segments = [
    { id: 1, start: 0.5, end: 2.25, text: 'Hello studio.', speaker: 'Alex' },
    { id: 2, start: 2.5, end: 5.0, text: 'Recording active.' },
  ];
  const srt = formatSegmentsToSrt(segments);
  assert.ok(srt.includes('00:00:00,500 --> 00:00:02,250'));
  assert.ok(srt.includes('[Alex] Hello studio.'));

  const vtt = formatSegmentsToVtt(segments);
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:02.500 --> 00:00:05.000'));
  assert.ok(vtt.includes('<v Alex>Hello studio.'));
});

test('applyPronunciationDictionary replaces whole-word custom terms', () => {
  const output = applyPronunciationDictionary('Welcome to Meridian and SQLite API.', [
    { term: 'SQLite', replacement: 'Ess Cue Lite' },
    { term: 'API', replacement: 'A P I' },
  ]);
  assert.equal(output, 'Welcome to Meridian and Ess Cue Lite A P I.');
});
