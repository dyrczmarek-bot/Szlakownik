import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectBriefFeatures,
  matchBriefFeatures,
  estimateRelativeRotation,
  rotationAngularDifferenceDeg
} from '../public/panorama-stitching.mjs';

function multiplyMatrixVector(matrix, vector) {
  return matrix.map(row => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}

function rotateAroundY(degrees) {
  const angle = degrees * Math.PI / 180;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return [
    [cosine, 0, sine],
    [0, 1, 0],
    [-sine, 0, cosine]
  ];
}

function projectRay(ray, width, height, horizontalFovDeg) {
  const focal = (width / 2) / Math.tan(horizontalFovDeg * Math.PI / 360);
  return {
    x: (width - 1) / 2 + focal * ray[0] / ray[2],
    y: (height - 1) / 2 - focal * ray[1] / ray[2]
  };
}

function syntheticMatches(rotation, count = 28) {
  const width = 320;
  const height = 240;
  const horizontalFovDeg = 68;
  const matches = [];
  for (let index = 0; index < count; index += 1) {
    const x = 0.18 + (index % 7) * 0.075;
    const y = -0.26 + Math.floor(index / 7) * 0.16 + (index % 3) * 0.025;
    const rayA = [x, y, 1];
    const length = Math.hypot(...rayA);
    const normalizedA = rayA.map(value => value / length);
    const rayB = multiplyMatrixVector(rotation, normalizedA);
    if (rayB[2] <= 0.05) continue;
    matches.push({
      a: projectRay(normalizedA, width, height, horizontalFovDeg),
      b: projectRay(rayB, width, height, horizontalFovDeg),
      distance: 12
    });
  }
  for (let index = 0; index < 7; index += 1) {
    matches.push({
      a: { x: 25 + index * 31, y: 18 + index * 23 },
      b: { x: 290 - index * 17, y: 215 - index * 19 },
      distance: 20
    });
  }
  return { matches, width, height, horizontalFovDeg };
}

test('FAST-BRIEF finds repeatable local image features and matches the same image', () => {
  const width = 160;
  const height = 120;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 0x12345678;
  const random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed >>> 24;
  };
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const value = random();
    const offset = pixel * 4;
    data[offset] = value;
    data[offset + 1] = (value * 3) & 255;
    data[offset + 2] = 255 - value;
    data[offset + 3] = 255;
  }
  const first = detectBriefFeatures(data, width, height, { maxFeatures: 360 });
  const second = detectBriefFeatures(data, width, height, { maxFeatures: 360 });
  assert.ok(first.length >= 40, 'textured input should produce a useful set of features');
  assert.equal(first.length, second.length);
  assert.deepEqual(first.slice(0, 10).map(item => [item.x, item.y, item.score]),
    second.slice(0, 10).map(item => [item.x, item.y, item.score]));
  const matches = matchBriefFeatures(first, second, {
    width, height,
    firstRegion: { minXRatio: 0, maxXRatio: 1, minYRatio: 0, maxYRatio: 1 },
    secondRegion: { minXRatio: 0, maxXRatio: 1, minYRatio: 0, maxYRatio: 1 }
  });
  assert.ok(matches.length >= 20, 'the same image should have many mutual descriptor matches');
});

test('RANSAC estimates camera rotation despite several false feature matches', () => {
  const expected = rotateAroundY(-30);
  const input = syntheticMatches(expected);
  const result = estimateRelativeRotation(input.matches, {
    width: input.width,
    height: input.height,
    horizontalFovDeg: input.horizontalFovDeg,
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });
  assert.ok(result, 'a valid relative rotation should be recovered');
  assert.ok(result.inlierCount >= 24, 'real correspondences should dominate the outliers');
  assert.ok(result.rmseDeg < 0.5, 'inlier reprojection should be angularly tight');
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 0.8,
    'estimated rotation should be close to the known camera rotation');
});

test('rotation estimator rejects too few correspondences', () => {
  assert.equal(estimateRelativeRotation([
    { a: { x: 20, y: 30 }, b: { x: 25, y: 32 } },
    { a: { x: 40, y: 30 }, b: { x: 45, y: 32 } }
  ]), null);
});

test('rotation estimator validates camera field of view', () => {
  assert.throws(() => estimateRelativeRotation([], { horizontalFovDeg: 180 }),
    /Nieprawidłowe poziome pole widzenia/);
});
