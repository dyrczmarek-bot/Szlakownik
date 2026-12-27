import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PANORAMA_CAPTURE_PLAN,
  normalizePanoramaContext
} from '../services/panorama-capture.mjs';

test('360 capture plan contains three overlapping 12-shot rings and two pole shots', () => {
  assert.equal(PANORAMA_CAPTURE_PLAN.length, 38);
  const rings = ['horizon', 'upper', 'lower'];
  for (const ring of rings) {
    const shots = PANORAMA_CAPTURE_PLAN.filter(item => item.ring === ring);
    assert.equal(shots.length, 12);
    assert.deepEqual(shots.map(item => item.bearing), [
      0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330
    ]);
  }
  assert.equal(PANORAMA_CAPTURE_PLAN[36].ring, 'zenith');
  assert.equal(PANORAMA_CAPTURE_PLAN[37].ring, 'nadir');
  assert.equal(new Set(PANORAMA_CAPTURE_PLAN.map(item => item.index)).size, 38);
});

test('panorama capture context requires valid GPS and always records pedestrian mode', () => {
  const normalized = normalizePanoramaContext({
    latitude: 50.84,
    longitude: 16.48,
    accuracyM: 12.5,
    capturedAt: 1800000000000
  });
  assert.equal(normalized.latitude, 50.84);
  assert.equal(normalized.longitude, 16.48);
  assert.equal(normalized.accuracyM, 12.5);
  assert.equal(normalized.captureMode, 'pedestrian');
  assert.equal(normalized.locationSource, 'navigation-gps-before-camera');
  assert.throws(() => normalizePanoramaContext({ latitude: 91, longitude: 16 }), /szerokości GPS/);
  assert.throws(() => normalizePanoramaContext({ latitude: 50, longitude: 181 }), /długości GPS/);
  assert.throws(() => normalizePanoramaContext({ latitude: 50, longitude: 16, accuracyM: -1 }), /Dokładność GPS/);
});


test('saved local panorama sessions remain resumable for review after closing the dialog', async () => {
  const ui = await (await import('node:fs/promises')).readFile(
    new URL('../services/panorama-capture-ui.mjs', import.meta.url),
    'utf8'
  );
  assert.match(ui, /item\.status === 'capturing' \|\| item\.status === 'review' \|\| item\.status === 'local_saved'/);
});
