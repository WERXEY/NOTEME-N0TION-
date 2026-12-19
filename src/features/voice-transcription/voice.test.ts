import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRmsEnergy,
  downsampleTo16k,
  encodePcm16Wav,
  formatDuration,
  isSpeechDetected,
  parseWhisperProgress,
} from './audioUtils';

test('computeRmsEnergy and isSpeechDetected distinguish silence from speech', () => {
  const silence = new Float32Array(256).fill(0.0005);
  const voice = new Float32Array(256).fill(0.12);
  assert.ok(computeRmsEnergy(silence) < 0.01);
  assert.equal(isSpeechDetected(silence), false);
  assert.equal(isSpeechDetected(voice), true);
});

test('downsampleTo16k reduces 48 kHz buffer to 16 kHz mono length', () => {
  const input = new Float32Array(48000);
  for (let i = 0; i < input.length; i++) input[i] = Math.sin(i / 40);
  const down = downsampleTo16k(input, 48000);
  assert.equal(down.length, 16000);
  assert.equal(downsampleTo16k(down, 16000).length, 16000);
});

test('encodePcm16Wav writes valid RIFF/WAVE header and PCM16 payload size', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const wav = encodePcm16Wav(samples, 16000);
  const view = new DataView(wav);
  const tag = (offset: number) =>
    String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );

  assert.equal(wav.byteLength, 44 + samples.length * 2);
  assert.equal(tag(0), 'RIFF');
  assert.equal(tag(8), 'WAVE');
  assert.equal(tag(12), 'fmt ');
  assert.equal(view.getUint32(24, true), 16000); // sampleRate
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint16(34, true), 16); // bitsPerSample
  assert.equal(tag(36), 'data');
  assert.equal(view.getUint32(40, true), samples.length * 2);
});

test('parseWhisperProgress and formatDuration parse outputs cleanly', () => {
  assert.equal(parseWhisperProgress('whisper_print_progress_callback: progress =  42%'), 42);
  assert.equal(parseWhisperProgress('[100%] done'), 100);
  assert.equal(parseWhisperProgress('aucun pourcentage ici'), null);
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(125), '02:05');
});
