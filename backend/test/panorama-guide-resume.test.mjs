import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../public/panorama-guide.mjs', import.meta.url), 'utf8');

test('guided panorama session restores calibration and point progress from sessionStorage', () => {
  assert.match(source, /const GUIDE_SESSION_KEY = 'szlakownik_panorama_guide_session_v1'/);
  assert.match(source, /const savedGuideSession = readSavedGuideSession\(\)/);
  for (const field of ['referenceOrientation', 'targetWorldVector', 'targetYawOffset', 'targetIndex', 'rowNumber', 'rowElevationDeg', 'rowComplete']) {
    assert.match(source, new RegExp(field));
  }
});

test('switching apps pauses camera and sensors without clearing the guided session', () => {
  assert.match(source, /window\.addEventListener\('pagehide', \(\) => pauseTest\(\)\)/);
  assert.match(source, /if \(document\.hidden && stream\) pauseTest\(\)/);
  const pauseFunction = source.match(/function pauseTest\([\s\S]*?\n\}/)?.[0];
  assert.ok(pauseFunction, 'pauseTest must exist');
  assert.match(pauseFunction, /track\.stop\(\)/);
  assert.match(pauseFunction, /saveGuideSession\(\)/);
  assert.doesNotMatch(pauseFunction, /clearGuideSession\(\)|referenceOrientation = null|targetWorldVector = null/);
});

test('manual stop remains an explicit reset and clears the saved guided session', () => {
  const stopFunction = source.match(/function stopTest\([\s\S]*?\n\}/)?.[0];
  assert.ok(stopFunction, 'stopTest must exist');
  assert.match(stopFunction, /clearGuideSession\(\)/);
  assert.match(stopFunction, /referenceOrientation = null/);
  assert.match(stopFunction, /targetWorldVector = null/);
});

test('a completed row stays completed after the phone returns at a different orientation', () => {
  assert.match(source, /if \(rowComplete\) \{[\s\S]*?nextRowButton\.hidden = false;[\s\S]*?nextRowButton\.disabled = false;/);
});
