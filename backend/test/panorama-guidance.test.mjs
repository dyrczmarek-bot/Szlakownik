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

test('a positive yaw target appears on the right before the phone is turned toward it', () => {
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

test('pitch target aligns after matching the phone pitch while yaw and roll stay fixed', () => {
  const target = createTargetWorldVector(upright, 0, 12);
  const result = projectTargetToViewport(target, { alpha: 0, beta: 102, gamma: 0 }, 400, 600);
  assert.ok(Math.abs(result.x - 200) < 1e-8);
  assert.ok(Math.abs(result.y - 300) < 1e-8);
  assert.ok(result.angularErrorDeg < 1e-6);
});

test('target projection rejects invalid viewport sizes and orientations', () => {
  const target = createTargetWorldVector(zero, 18, 0);
  assert.throws(() => projectTargetToViewport(target, zero, 0, 600), /Nieprawidłowy rozmiar/);
  assert.throws(() => projectTargetToViewport(target, { alpha: 1, beta: NaN, gamma: 2 }, 400, 600), /pełnych danych/);
});
