import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTargetWorldVector,
  normalizeOrientation,
  orientationMatrix,
  projectTargetToViewport
} from '../public/panorama-orientation.mjs';

const zero = { alpha: 0, beta: 0, gamma: 0 };
const upright = { alpha: 0, beta: 90, gamma: 0 };

test('normalizes only complete finite device orientation readings', () => {
  assert.deepEqual(normalizeOrientation({ alpha: 12, beta: -4, gamma: 7 }), {
    alpha: 12, beta: -4, gamma: 7
  });
  assert.throws(() => normalizeOrientation({ alpha: 1, beta: null, gamma: 2 }), /pełnych danych/);
});

test('identity orientation points the camera along the local negative Z axis', () => {
  const matrix = orientationMatrix(zero);
  const forward = matrix.map(row => row[2] * -1);
  assert.ok(Math.abs(forward[0]) < 1e-10);
  assert.ok(Math.abs(forward[1]) < 1e-10);
  assert.ok(Math.abs(forward[2] + 1) < 1e-10);
});

test('a positive horizontal yaw target appears to the right of the centred camera', () => {
  const target = createTargetWorldVector(upright, 20, 0);
  const result = projectTargetToViewport(target, upright, 400, 600);
  assert.ok(result.x > 200);
  assert.ok(result.angularErrorDeg > 19 && result.angularErrorDeg < 21);
});

test('turning the phone to the target yaw brings the target to screen centre', () => {
  const target = createTargetWorldVector(upright, 20, 0);
  const result = projectTargetToViewport(target, { alpha: -20, beta: 90, gamma: 0 }, 400, 600);
  assert.ok(Math.abs(result.x - 200) < 1e-8);
  assert.ok(Math.abs(result.y - 300) < 1e-8);
  assert.ok(result.angularErrorDeg < 1e-6);
});

test('a raised horizontal row aligns only after the phone is tilted upward', () => {
  const target = createTargetWorldVector(upright, 0, 12);
  const result = projectTargetToViewport(target, { alpha: 0, beta: 102, gamma: 0 }, 400, 600);
  assert.ok(Math.abs(result.x - 200) < 1e-8);
  assert.ok(Math.abs(result.y - 300) < 1e-8);
  assert.ok(result.angularErrorDeg < 1e-6);
});

test('a lower capture target appears below the camera centre and aligns when the phone tilts down', () => {
  const target = createTargetWorldVector(upright, 0, -45);
  const levelView = projectTargetToViewport(target, upright, 400, 600);
  assert.ok(levelView.y > 300, 'a target below the horizon must appear below the centre');
  const tiltedDownView = projectTargetToViewport(target, { alpha: 0, beta: 45, gamma: 0 }, 400, 600);
  assert.ok(Math.abs(tiltedDownView.x - 200) < 1e-8);
  assert.ok(Math.abs(tiltedDownView.y - 300) < 1e-8);
  assert.ok(tiltedDownView.angularErrorDeg < 1e-6);
});

test('target projection rejects invalid viewport sizes and orientations', () => {
  const target = createTargetWorldVector(upright, 18, 0);
  assert.throws(() => projectTargetToViewport(target, zero, 0, 600), /Nieprawidłowy rozmiar/);
  assert.throws(() => projectTargetToViewport(target, { alpha: 1, beta: NaN, gamma: 2 }, 400, 600), /pełnych danych/);
});

test('all points in a horizontal 360 degree row have the same Earth-level elevation', () => {
  const slightlyTiltedReference = { alpha: 43, beta: 76, gamma: -9 };
  for (let offset = 0; offset < 360; offset += 30) {
    const target = createTargetWorldVector(slightlyTiltedReference, offset, 0);
    assert.ok(Math.abs(target[2]) < 1e-10, `point at ${offset}° must stay on the horizon`);
    assert.ok(Math.abs(Math.hypot(...target) - 1) < 1e-10);
  }
});

test('each point in a separate raised row has the same elevation regardless of azimuth', () => {
  const reference = { alpha: 221, beta: 83, gamma: 14 };
  const expectedUp = Math.sin(10 * Math.PI / 180);
  for (let offset = 30; offset <= 360; offset += 30) {
    const target = createTargetWorldVector(reference, offset, 10);
    assert.ok(Math.abs(target[2] - expectedUp) < 1e-10);
  }
});

test('twelve 30 degree steps complete exactly one horizontal circle', () => {
  const targets = Array.from({ length: 12 }, (_, index) =>
    createTargetWorldVector(upright, (index + 1) * 30, 0)
  );
  const first = targets[0];
  const last = targets[11];
  assert.ok(Math.abs(first[2] - last[2]) < 1e-10);
  assert.ok(Math.hypot(first[0] - last[0], first[1] - last[1]) > 0.49);
  const baseline = createTargetWorldVector(upright, 0, 0);
  assert.ok(Math.hypot(last[0] - baseline[0], last[1] - baseline[1]) < 1e-10);
});

test('horizontal target creation rejects a camera pointed straight up or invalid elevation', () => {
  assert.throws(() => createTargetWorldVector({ alpha: 0, beta: 0, gamma: 0 }, 30, 0), /Nieprawidłowy wektor/);
  assert.throws(() => createTargetWorldVector(upright, 30, 90), /Nieprawidłowy kąt/);
});
