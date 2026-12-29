import assert from 'node:assert/strict';
import test from 'node:test';
import { measureVoiceWindow, summarizeVoiceCalibration, type VoiceWindow } from '../src/audio/voiceCalibration.ts';

function windows(amplitude: number, count = 60): VoiceWindow[] {
  return Array.from({ length: count }, () => measureVoiceWindow(new Float32Array(2048).fill(amplitude))!);
}

test('RMS and peak use dBFS, with a finite silence floor and invalid data rejection', () => {
  const measured = measureVoiceWindow(new Float32Array([0.5, -0.5]))!;
  assert.ok(Math.abs(measured.rmsDb + 6.0206) < 0.001);
  assert.equal(measured.rmsDb, measured.peakDb);
  assert.equal(measureVoiceWindow(new Float32Array(10))!.rmsDb, -120);
  assert.equal(measureVoiceWindow(new Float32Array([NaN])), null);
  assert.equal(measureVoiceWindow(new Float32Array()), null);
});

test('healthy speech is detected over the measured noise floor', () => {
  const report = summarizeVoiceCalibration(windows(0.002), windows(0.08))!;
  assert.equal(report.advice, 'healthy');
  assert.ok(report.voiceDb! > -23 && report.voiceDb! < -21);
  assert.ok(report.noiseDb < -50);
});

test('near-full-scale sample is prioritized even when typical speech is healthy', () => {
  const report = summarizeVoiceCalibration(windows(0.002), [...windows(0.08), ...windows(0.99, 1)])!;
  assert.equal(report.advice, 'clipping');
  assert.equal(report.nearClip, true);
});

test('no detected voice and incomplete capture are not reported as healthy', () => {
  assert.equal(summarizeVoiceCalibration(windows(0.002), windows(0.002))!.advice, 'noVoice');
  assert.equal(summarizeVoiceCalibration(windows(0.002), windows(0.002))!.voiceDb, null);
  assert.equal(summarizeVoiceCalibration(windows(0.002, 5), windows(0.08)), null);
  assert.equal(summarizeVoiceCalibration(windows(0.002), windows(0.08, 10)), null);
});

test('quiet and noisy speech produce separate recommendations', () => {
  assert.equal(summarizeVoiceCalibration(windows(0.002), windows(0.015))!.advice, 'quiet');
  assert.equal(summarizeVoiceCalibration(windows(0.02), windows(0.08))!.advice, 'noisy');
});

test('silence between speech windows does not drag down the speech estimate', () => {
  const report = summarizeVoiceCalibration(windows(0.002), [...windows(0.002, 90), ...windows(0.08, 12)])!;
  assert.equal(report.advice, 'healthy');
  assert.ok(report.voiceDb! > -23);
});
