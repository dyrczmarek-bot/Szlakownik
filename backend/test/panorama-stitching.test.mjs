import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectBriefFeatures,
  getAspectPreservingDimensions,
  matchBriefFeatures,
  rankVisualOverlapCandidates,
  assessFeatureAlignmentQuality,
  estimateRelativeRotation,
  estimateRelativeRotationAcrossFov,
  compareFovEstimateReliability,
  estimateGlobalHorizontalFov,
  assessGlobalFovCandidates,
  rotationAngularDifferenceDeg,
  optimizeRotationPoseGraph,
  inspectRotationPoseGraph,
  selectPoseGraphCandidatePairs,
  isSphericalPreviewReady,
  distributeLoopClosureCorrection,
  summarizePanoramaFrameMetadata,
  summarizePoseGraphEdgeResiduals,
  summarizeRemainingBridgeCandidates,
  pruneInconsistentPoseGraphLoopEdges,
  assessPoseGraphCandidateConsistency,
  selectSharedPoseGraphFovCandidates,
  selectBridgeHorizontalFovCandidates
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

function rotateAroundZ(degrees) {
  const angle = degrees * Math.PI / 180;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return [
    [cosine, -sine, 0],
    [sine, cosine, 0],
    [0, 0, 1]
  ];
}

function structuredTexture(width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const offset = pixel * 4;
    data[offset] = 118;
    data[offset + 1] = 118;
    data[offset + 2] = 118;
    data[offset + 3] = 255;
  }
  let seed = 0x7f4a7c15;
  const random = max => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed % max;
  };
  const rect = (left, top, rectWidth, rectHeight, value) => {
    for (let y = top; y < top + rectHeight; y += 1) {
      for (let x = left; x < left + rectWidth; x += 1) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const offset = (y * width + x) * 4;
        data[offset] = value;
        data[offset + 1] = value;
        data[offset + 2] = value;
      }
    }
  };
  for (let index = 0; index < 70; index += 1) {
    const x = 16 + random(width - 36);
    const y = 16 + random(height - 36);
    const w = 7 + random(17);
    const h = 7 + random(17);
    const value = 20 + random(216);
    rect(x, y, w, h, value);
    if (index % 3 === 0) rect(x + 2, y + 2, Math.max(2, w - 4), 2, 255 - value);
  }
  return data;
}

function rotateImageData(data, width, height, degrees) {
  const output = new Uint8ClampedArray(data.length);
  const radians = -degrees * Math.PI / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const centreX = (width - 1) / 2;
  const centreY = (height - 1) / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x - centreX;
      const dy = y - centreY;
      const sourceX = Math.round(centreX + dx * cosine - dy * sine);
      const sourceY = Math.round(centreY + dx * sine + dy * cosine);
      const targetOffset = (y * width + x) * 4;
      if (sourceX < 0 || sourceY < 0 || sourceX >= width || sourceY >= height) {
        output[targetOffset] = 118;
        output[targetOffset + 1] = 118;
        output[targetOffset + 2] = 118;
        output[targetOffset + 3] = 255;
        continue;
      }
      const sourceOffset = (sourceY * width + sourceX) * 4;
      output[targetOffset] = data[sourceOffset];
      output[targetOffset + 1] = data[sourceOffset + 1];
      output[targetOffset + 2] = data[sourceOffset + 2];
      output[targetOffset + 3] = 255;
    }
  }
  return output;
}

function syntheticMatches(rotation, count = 28, horizontalFovDeg = 68) {
  const width = 320;
  const height = 240;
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

test('feature working dimensions preserve landscape, portrait and 4:3 camera aspect ratios', () => {
  assert.deepEqual(getAspectPreservingDimensions(1920, 1080), { width: 320, height: 180 });
  assert.deepEqual(getAspectPreservingDimensions(1080, 1920), { width: 180, height: 320 });
  assert.deepEqual(getAspectPreservingDimensions(1600, 1200), { width: 320, height: 240 });
  assert.throws(() => getAspectPreservingDimensions(0, 1080), /Nieprawidłowe wymiary/);
});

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

test('oriented BRIEF descriptors keep matches under small handheld camera roll', () => {
  const width = 320;
  const height = 240;
  const original = structuredTexture(width, height);
  const rotated = rotateImageData(original, width, height, 7);
  const first = detectBriefFeatures(original, width, height, {
    maxFeatures: 520,
    threshold: 12
  });
  const second = detectBriefFeatures(rotated, width, height, {
    maxFeatures: 520,
    threshold: 12
  });
  const fullFrame = {
    minXRatio: 0.06,
    maxXRatio: 0.94,
    minYRatio: 0.06,
    maxYRatio: 0.94
  };
  const matches = matchBriefFeatures(first, second, {
    width,
    height,
    firstRegion: fullFrame,
    secondRegion: fullFrame,
    ratio: 0.9,
    maxDistance: 104
  });
  assert.ok(first.some(feature => Number.isFinite(feature.angle)),
    'detected features should carry a local orientation');
  assert.ok(matches.length >= 8,
    'rotated images should retain enough mutually consistent local descriptors');

  const estimate = estimateRelativeRotationAcrossFov(matches, {
    width,
    height,
    preferredHorizontalFovDeg: 68,
    horizontalFovCandidates: [60, 64, 68, 72, 76],
    thresholdDeg: 2.5,
    minimumInliers: 7,
    iterations: 500
  });
  assert.ok(estimate.rotation,
    'the high-recall feature matches should support a verified camera rotation');
  assert.ok(estimate.inlierCount >= 7,
    'the recovered rotation must be supported by at least seven inliers');
});

test('high-recall mutual bridge matching does not discard more candidates than the standard ratio test', () => {
  const width = 320;
  const height = 240;
  const original = structuredTexture(width, height);
  const rotated = rotateImageData(original, width, height, 7);
  const first = detectBriefFeatures(original, width, height, {
    maxFeatures: 520,
    threshold: 12
  });
  const second = detectBriefFeatures(rotated, width, height, {
    maxFeatures: 520,
    threshold: 12
  });
  const fullFrame = { minXRatio: 0, maxXRatio: 1, minYRatio: 0, maxYRatio: 1 };
  const standard = matchBriefFeatures(first, second, {
    width, height, firstRegion: fullFrame, secondRegion: fullFrame,
    ratio: 0.90, maxDistance: 104
  });
  const highRecall = matchBriefFeatures(first, second, {
    width, height, firstRegion: fullFrame, secondRegion: fullFrame,
    ratio: 1.00, maxDistance: 128
  });
  assert.ok(highRecall.length >= standard.length);
  assert.ok(highRecall.length >= 8,
    'relaxed mutual matching should retain enough candidates for robust geometric verification');
});


test('visual bridge ranking prefers real shared image features over sensor-angle order', () => {
  const makeFeatures = (count, repeated = false) => Array.from({ length: count }, (_, index) => {
    const column = index % 4;
    const row = Math.floor(index / 4) % 3;
    const descriptor = new Uint32Array(8);
    if (!repeated) descriptor[index >>> 5] = (1 << (index & 31)) >>> 0;
    return {
      x: 40 + column * 78,
      y: 35 + row * 82,
      score: 100 - index,
      descriptor
    };
  });
  const shared = makeFeatures(12);
  const unrelated = makeFeatures(12, true);
  const featureSets = new Map([
    [0, { features: shared }],
    [1, { features: shared.map(feature => ({ ...feature, descriptor: feature.descriptor.slice() })) }],
    [2, { features: unrelated }]
  ]);
  const ranked = rankVisualOverlapCandidates([
    {
      fromIndex: 0, toIndex: 2, angleDeg: 8,
      crossesComponents: true, componentPairKey: '0:2'
    },
    {
      fromIndex: 0, toIndex: 1, angleDeg: 65,
      crossesComponents: true, componentPairKey: '0:1'
    }
  ], featureSets, { width: 320, height: 240 });

  assert.equal(ranked[0].fromIndex, 0);
  assert.equal(ranked[0].toIndex, 1);
  assert.equal(ranked[0].visualMatchCount, 12);
  assert.ok(ranked[0].visualSpatialCoverage > 0.9);
  assert.equal(ranked[1].visualMatchCount, 0);
});

test('manual alignment accepts a modest inlier ratio only with broad spatial support', () => {
  const result = assessFeatureAlignmentQuality({
    rotation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    matchCount: 70,
    inlierCount: 10,
    spatialCellsA: 5,
    spatialCellsB: 5,
    spatialCoverage: 0.42,
    rmseDeg: 4.6
  }, {
    thresholdDeg: 6,
    minimumInliers: 10,
    minimumInlierRatio: 0.12,
    minimumSpatialCellsPerFrame: 4,
    minimumSpatialCoverage: 0.25,
    maximumRmseMultiplier: 0.85
  });

  assert.equal(result.accepted, true);
  assert.equal(result.rejectionReason, null);
  assert.ok(result.inlierRatio > 0.14 && result.inlierRatio < 0.15);
  assert.ok(Math.abs(result.maximumRmseDeg - 5.1) < 1e-9);
});

test('manual alignment still rejects weak or concentrated feature evidence', () => {
  const rotation = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const concentrated = assessFeatureAlignmentQuality({
    rotation, matchCount: 70, inlierCount: 10,
    spatialCellsA: 2, spatialCellsB: 2, spatialCoverage: 0.17, rmseDeg: 2.0
  }, {
    thresholdDeg: 6, minimumInliers: 10, minimumInlierRatio: 0.12,
    minimumSpatialCellsPerFrame: 4, minimumSpatialCoverage: 0.25
  });
  assert.equal(concentrated.accepted, false);
  assert.equal(concentrated.rejectionReason, 'punkty są zbyt skupione w jednym fragmencie zdjęcia');

  const lowSupport = assessFeatureAlignmentQuality({
    rotation, matchCount: 100, inlierCount: 9,
    spatialCellsA: 5, spatialCellsB: 5, spatialCoverage: 0.42, rmseDeg: 2.0
  }, {
    thresholdDeg: 6, minimumInliers: 10, minimumInlierRatio: 0.12,
    minimumSpatialCellsPerFrame: 4, minimumSpatialCoverage: 0.25
  });
  assert.equal(lowSupport.accepted, false);
  assert.equal(lowSupport.rejectionReason, 'za mało inlierów');

  const excessiveError = assessFeatureAlignmentQuality({
    rotation, matchCount: 70, inlierCount: 10,
    spatialCellsA: 5, spatialCellsB: 5, spatialCoverage: 0.42, rmseDeg: 5.2
  }, {
    thresholdDeg: 6, minimumInliers: 10, minimumInlierRatio: 0.12,
    minimumSpatialCellsPerFrame: 4, minimumSpatialCoverage: 0.25,
    maximumRmseMultiplier: 0.85
  });
  assert.equal(excessiveError.accepted, false);
  assert.equal(excessiveError.rejectionReason, 'zbyt duży błąd geometryczny po dopasowaniu');
});

test('standard alignment keeps its stricter inlier-ratio requirement', () => {
  const result = assessFeatureAlignmentQuality({
    rotation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    matchCount: 70,
    inlierCount: 10,
    spatialCellsA: 5,
    spatialCellsB: 5,
    spatialCoverage: 0.42,
    rmseDeg: 1.0
  }, {
    thresholdDeg: 2.5,
    minimumInliers: 7,
    minimumInlierRatio: 0.15
  });
  assert.equal(result.accepted, false);
  assert.equal(result.rejectionReason, 'zbyt niski udział poprawnych dopasowań');
});

test('sparse bridge recovery accepts five inliers only with broad support and low angular error', () => {
  const rotation = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const strategy = {
    thresholdDeg: 3,
    minimumInliers: 5,
    minimumInlierRatio: 0.25,
    minimumSpatialCellsPerFrame: 2,
    minimumSpatialCoverage: 0.17,
    maximumRmseMultiplier: 0.60
  };
  const supported = assessFeatureAlignmentQuality({
    rotation,
    matchCount: 16,
    inlierCount: 5,
    spatialCellsA: 3,
    spatialCellsB: 3,
    spatialCoverage: 0.25,
    rmseDeg: 1.2
  }, strategy);

  assert.equal(supported.accepted, true);
  assert.equal(supported.rejectionReason, null);
  assert.ok(Math.abs(supported.maximumRmseDeg - 1.8) < 1e-9);

  const concentrated = assessFeatureAlignmentQuality({
    rotation,
    matchCount: 16,
    inlierCount: 5,
    spatialCellsA: 1,
    spatialCellsB: 2,
    spatialCoverage: 0.125,
    rmseDeg: 1.2
  }, strategy);

  assert.equal(concentrated.accepted, false);
  assert.equal(concentrated.rejectionReason,
    'punkty są zbyt skupione w jednym fragmencie zdjęcia');
});

test('sparse bridge accepts a low inlier ratio only with stable multi-FOV rotation consensus', () => {
  const rotation = rotateAroundY(23);
  const alignment = {
    rotation,
    matchCount: 50,
    inlierCount: 6,
    spatialCellsA: 5,
    spatialCellsB: 5,
    spatialCoverage: 0.42,
    rmseDeg: 1.47,
    fovCandidateDiagnostics: [48, 44, 40, 36].map(horizontalFovDeg => ({
      horizontalFovDeg,
      accepted: true,
      rotation,
      inlierCount: 6,
      rmseDeg: 1.47,
      spatialCellsA: 5,
      spatialCellsB: 5,
      spatialCoverage: 0.42
    }))
  };
  const result = assessFeatureAlignmentQuality(alignment, {
    thresholdDeg: 3,
    minimumInliers: 5,
    minimumInlierRatio: 0.25,
    minimumSpatialCellsPerFrame: 2,
    minimumSpatialCoverage: 0.17,
    maximumRmseMultiplier: 0.60,
    allowMultiFovSparseConsensus: true,
    sparseConsensusMinimumInliers: 6,
    sparseConsensusMinimumFovCount: 3,
    sparseConsensusMinimumFovInliers: 5,
    sparseConsensusMaximumRotationSpreadDeg: 2.5,
    sparseConsensusMinimumSpatialCellsPerFrame: 4,
    sparseConsensusMinimumSpatialCoverage: 0.35,
    sparseConsensusMaximumFovRmseDeg: 1.55,
    sparseConsensusMinimumInlierRatio: 0.10
  });

  assert.equal(result.accepted, true);
  assert.equal(result.rejectionReason, null);
  assert.ok(Math.abs(result.inlierRatio - 0.12) < 1e-9);
  assert.equal(result.multiFovSparseConsensus.accepted, true);
  assert.equal(result.multiFovSparseConsensus.supportingFovCount, 4);
  assert.ok(result.multiFovSparseConsensus.rotationSpreadDeg < 0.01);
});

test('sparse bridge selects a multi-FOV rotation cluster instead of a single-FOV outlier', () => {
  const result = assessFeatureAlignmentQuality({
    // The highest scoring individual FOV is deliberately an outlier.
    rotation: rotateAroundY(20),
    matchCount: 50,
    inlierCount: 6,
    spatialCellsA: 5,
    spatialCellsB: 5,
    spatialCoverage: 0.42,
    rmseDeg: 1.47,
    fovCandidateDiagnostics: [
      { horizontalFovDeg: 68, accepted: true, rotation: rotateAroundY(20),
        inlierCount: 6, rmseDeg: 1.40, spatialCellsA: 5, spatialCellsB: 5,
        spatialCoverage: 0.42, supportScore: 100 },
      { horizontalFovDeg: 48, accepted: true, rotation: rotateAroundY(23),
        inlierCount: 6, rmseDeg: 1.47, spatialCellsA: 5, spatialCellsB: 5,
        spatialCoverage: 0.42, supportScore: 7 },
      { horizontalFovDeg: 44, accepted: true, rotation: rotateAroundY(23.5),
        inlierCount: 6, rmseDeg: 1.45, spatialCellsA: 5, spatialCellsB: 5,
        spatialCoverage: 0.42, supportScore: 7 },
      { horizontalFovDeg: 40, accepted: true, rotation: rotateAroundY(24),
        inlierCount: 6, rmseDeg: 1.50, spatialCellsA: 5, spatialCellsB: 5,
        spatialCoverage: 0.42, supportScore: 7 },
      { horizontalFovDeg: 36, accepted: true, rotation: rotateAroundY(42),
        inlierCount: 6, rmseDeg: 1.40, spatialCellsA: 5, spatialCellsB: 5,
        spatialCoverage: 0.42, supportScore: 90 }
    ]
  }, {
    thresholdDeg: 3,
    minimumInliers: 5,
    minimumInlierRatio: 0.25,
    minimumSpatialCellsPerFrame: 2,
    minimumSpatialCoverage: 0.17,
    maximumRmseMultiplier: 0.60,
    allowMultiFovSparseConsensus: true,
    sparseConsensusMinimumInliers: 6,
    sparseConsensusMinimumFovCount: 3,
    sparseConsensusMinimumFovInliers: 5,
    sparseConsensusMaximumRotationSpreadDeg: 2.5,
    sparseConsensusMinimumSpatialCellsPerFrame: 4,
    sparseConsensusMinimumSpatialCoverage: 0.35,
    sparseConsensusMaximumFovRmseDeg: 1.55,
    sparseConsensusMinimumInlierRatio: 0.10
  });

  assert.equal(result.accepted, true);
  assert.equal(result.multiFovSparseConsensus.supportingFovCount, 3);
  assert.deepEqual(result.multiFovSparseConsensus.supportingFovs, [40, 44, 48]);
  assert.equal(result.multiFovSparseConsensus.consensusFovDeg, 44);
  assert.ok(rotationAngularDifferenceDeg(
    result.multiFovSparseConsensus.consensusRotation,
    rotateAroundY(23.5)
  ) < 0.6);
  assert.ok(Math.abs(result.inlierRatio - 0.12) < 1e-9);
});

test('sparse bridge still rejects low-ratio matches with only one FOV support', () => {
  const rotation = rotateAroundY(23);
  const result = assessFeatureAlignmentQuality({
    rotation,
    matchCount: 50,
    inlierCount: 6,
    spatialCellsA: 5,
    spatialCellsB: 5,
    spatialCoverage: 0.42,
    rmseDeg: 1.47,
    fovCandidateDiagnostics: [{
      horizontalFovDeg: 36, accepted: true, rotation,
      inlierCount: 6, rmseDeg: 1.47, spatialCellsA: 5, spatialCellsB: 5, spatialCoverage: 0.42
    }]
  }, {
    thresholdDeg: 3,
    minimumInliers: 5,
    minimumInlierRatio: 0.25,
    minimumSpatialCellsPerFrame: 2,
    minimumSpatialCoverage: 0.17,
    maximumRmseMultiplier: 0.60,
    allowMultiFovSparseConsensus: true,
    sparseConsensusMinimumInliers: 6,
    sparseConsensusMinimumFovCount: 2,
    sparseConsensusMinimumFovInliers: 5,
    sparseConsensusMaximumRotationSpreadDeg: 2.5,
    sparseConsensusMinimumSpatialCellsPerFrame: 4,
    sparseConsensusMinimumSpatialCoverage: 0.35,
    sparseConsensusMaximumFovRmseDeg: 1.80,
    sparseConsensusMinimumInlierRatio: 0.10
  });

  assert.equal(result.accepted, false);
  assert.equal(result.rejectionReason, 'zbyt niski udział poprawnych dopasowań');
  assert.equal(result.multiFovSparseConsensus.supportingFovCount, 1);
});

test('sparse bridge accepts two close FOV hypotheses with broad spatial support', () => {
  const result = assessFeatureAlignmentQuality({
    rotation: rotateAroundY(23),
    matchCount: 50,
    inlierCount: 6,
    spatialCellsA: 5,
    spatialCellsB: 5,
    spatialCoverage: 0.42,
    rmseDeg: 1.47,
    fovCandidateDiagnostics: [
      {
        horizontalFovDeg: 48, accepted: true, rotation: rotateAroundY(67),
        inlierCount: 6, rmseDeg: 1.53, spatialCellsA: 4, spatialCellsB: 4,
        spatialCoverage: 0.33
      },
      {
        horizontalFovDeg: 44, accepted: true, rotation: rotateAroundY(67),
        inlierCount: 6, rmseDeg: 1.42, spatialCellsA: 4, spatialCellsB: 4,
        spatialCoverage: 0.33
      },
      {
        horizontalFovDeg: 40, accepted: true, rotation: rotateAroundY(24.3),
        inlierCount: 6, rmseDeg: 1.66, spatialCellsA: 5, spatialCellsB: 5,
        spatialCoverage: 0.42
      },
      {
        horizontalFovDeg: 36, accepted: true, rotation: rotateAroundY(23),
        inlierCount: 6, rmseDeg: 1.47, spatialCellsA: 5, spatialCellsB: 5,
        spatialCoverage: 0.42
      }
    ]
  }, {
    thresholdDeg: 3,
    minimumInliers: 5,
    minimumInlierRatio: 0.25,
    minimumSpatialCellsPerFrame: 2,
    minimumSpatialCoverage: 0.17,
    maximumRmseMultiplier: 0.60,
    allowMultiFovSparseConsensus: true,
    sparseConsensusMinimumInliers: 6,
    sparseConsensusMinimumFovCount: 2,
    sparseConsensusMinimumFovInliers: 5,
    sparseConsensusMaximumRotationSpreadDeg: 2.5,
    sparseConsensusMinimumSpatialCellsPerFrame: 4,
    sparseConsensusMinimumSpatialCoverage: 0.35,
    sparseConsensusMaximumFovRmseDeg: 1.80,
    sparseConsensusMinimumInlierRatio: 0.10
  });

  assert.equal(result.accepted, true);
  assert.equal(result.rejectionReason, null);
  assert.equal(result.multiFovSparseConsensus.supportingFovCount, 2);
  assert.deepEqual(result.multiFovSparseConsensus.supportingFovs, [36, 40]);
  assert.ok(Math.abs(result.multiFovSparseConsensus.rotationSpreadDeg - 1.3) < 0.1);
  assert.ok(Math.abs(result.inlierRatio - 0.12) < 1e-9);
  assert.equal(result.multiFovSparseConsensus.candidateDiagnostics
    .find(item => item.horizontalFovDeg === 44).eligible, false);
  assert.equal(result.multiFovSparseConsensus.candidateDiagnostics
    .find(item => item.horizontalFovDeg === 48).eligible, false);
});

test('sparse bridge rejects FOV hypotheses that disagree on the estimated rotation', () => {
  const rotation = rotateAroundY(23);
  const result = assessFeatureAlignmentQuality({
    rotation,
    matchCount: 50,
    inlierCount: 6,
    spatialCellsA: 5,
    spatialCellsB: 5,
    spatialCoverage: 0.42,
    rmseDeg: 1.47,
    fovCandidateDiagnostics: [36, 40, 44, 48].map((horizontalFovDeg, index) => ({
      horizontalFovDeg, accepted: true,
      rotation: rotateAroundY(index * 8),
      inlierCount: 6, rmseDeg: 1.47, spatialCellsA: 5, spatialCellsB: 5, spatialCoverage: 0.42
    }))
  }, {
    thresholdDeg: 3,
    minimumInliers: 5,
    minimumInlierRatio: 0.25,
    minimumSpatialCellsPerFrame: 2,
    minimumSpatialCoverage: 0.17,
    maximumRmseMultiplier: 0.60,
    allowMultiFovSparseConsensus: true,
    sparseConsensusMinimumInliers: 6,
    sparseConsensusMinimumFovCount: 3,
    sparseConsensusMinimumFovInliers: 5,
    sparseConsensusMaximumRotationSpreadDeg: 2.5,
    sparseConsensusMinimumSpatialCellsPerFrame: 4,
    sparseConsensusMinimumSpatialCoverage: 0.35,
    sparseConsensusMaximumFovRmseDeg: 1.55,
    sparseConsensusMinimumInlierRatio: 0.10
  });

  assert.equal(result.accepted, false);
  assert.equal(result.rejectionReason, 'zbyt niski udział poprawnych dopasowań');
  assert.equal(result.multiFovSparseConsensus.supportingFovCount, 1);
});

test('sparse rotation estimation can recover five coherent correspondences from a small overlap', () => {
  const expected = rotateAroundY(23);
  const input = syntheticMatches(expected, 5, 40);
  const result = estimateRelativeRotationAcrossFov(input.matches, {
    width: input.width,
    height: input.height,
    preferredHorizontalFovDeg: 68,
    horizontalFovCandidates: [68, 40],
    thresholdDeg: 2.5,
    minimumInliers: 5,
    iterations: 1200
  });

  assert.ok(result.rotation);
  assert.equal(result.inlierCount, 5);
  assert.equal(result.horizontalFovDeg, 40);
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 0.8);
});

test('RANSAC estimates an optical-axis roll as well as a yaw rotation', () => {
  const expected = rotateAroundZ(8);
  const input = syntheticMatches(expected);
  const result = estimateRelativeRotation(input.matches, {
    width: input.width,
    height: input.height,
    horizontalFovDeg: input.horizontalFovDeg,
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });
  assert.ok(result, 'a handheld roll should be recoverable');
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 0.8,
    'the estimated optical-axis roll should match the known rotation');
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

test('rotation estimator reports how widely inliers are spread across both frames', () => {
  const expected = rotateAroundY(-30);
  const input = syntheticMatches(expected, 28, 68);
  const result = estimateRelativeRotation(input.matches, {
    width: input.width,
    height: input.height,
    horizontalFovDeg: input.horizontalFovDeg,
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });
  assert.ok(result.rotation);
  assert.ok(result.spatialCellsA >= 3);
  assert.ok(result.spatialCellsB >= 3);
  assert.ok(result.spatialCoverage > 0.2 && result.spatialCoverage <= 1);
  assert.ok(result.supportScore > 0);
});

test('FOV candidate ranking prefers spatial support over a larger but concentrated inlier count', () => {
  const concentrated = {
    horizontalFovDeg: 36,
    estimate: {
      inlierCount: 35,
      spatialCoverage: 0.05,
      supportScore: 35 * (0.55 + 0.45 * 0.05),
      rmseDeg: 0.4
    }
  };
  const distributed = {
    horizontalFovDeg: 52,
    estimate: {
      inlierCount: 25,
      spatialCoverage: 1,
      supportScore: 25,
      rmseDeg: 0.7
    }
  };
  assert.ok(
    compareFovEstimateReliability(distributed, concentrated, 68) < 0,
    'distributed support should rank before a larger but locally concentrated consensus'
  );
});

test('global FOV candidate assessment rejects a flat score curve instead of choosing a false precise value', () => {
  const candidates = [
    { horizontalFovDeg: 36, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 19.9, averageSupportScore: 15.06,
      averageSpatialCoverage: 0.46, averageRmseDeg: 0.70 },
    { horizontalFovDeg: 40, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 19.8, averageSupportScore: 14.90,
      averageSpatialCoverage: 0.45, averageRmseDeg: 0.70 },
    { horizontalFovDeg: 44, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 19.6, averageSupportScore: 14.80,
      averageSpatialCoverage: 0.45, averageRmseDeg: 0.71 },
    { horizontalFovDeg: 68, testedPairs: 62, acceptedPairs: 26,
      averageInliers: 19.4, averageSupportScore: 14.60,
      averageSpatialCoverage: 0.45, averageRmseDeg: 0.72 }
  ];
  const result = assessGlobalFovCandidates(candidates, {
    preferredFovDeg: 68,
    minimumRelativeGap: 0.05
  });
  assert.equal(result.ambiguous, true);
  assert.equal(result.selectedFovDeg, null);
  assert.equal(result.provisionalFovDeg, 68);
  assert.equal(result.reason, 'competing-fov-hypotheses-too-close');
  assert.ok(result.relativeGap < 0.05);
});

test('RANSAC tolerates small manual capture shifts while rejecting unrelated feature matches', () => {
  const expected = rotateAroundY(-27);
  const input = syntheticMatches(expected, 32, 68);
  const shiftedMatches = input.matches.map((match, index) => {
    const phase = index + 1;
    return {
      ...match,
      a: {
        x: match.a.x + Math.sin(phase * 1.7) * 5,
        y: match.a.y + Math.cos(phase * 1.1) * 5
      },
      b: {
        x: match.b.x + Math.cos(phase * 1.3) * 5,
        y: match.b.y + Math.sin(phase * 0.9) * 5
      }
    };
  });
  const result = estimateRelativeRotation(shiftedMatches, {
    width: input.width,
    height: input.height,
    horizontalFovDeg: input.horizontalFovDeg,
    thresholdDeg: 4.5,
    minimumInliers: 12,
    iterations: 900
  });
  assert.ok(result, 'moderate handheld capture variation should not destroy a valid rotation estimate');
  assert.ok(result.inlierCount >= 20, 'most genuine correspondences should remain inliers');
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 3,
    'the recovered rotation should remain close to the underlying camera motion');
});

test('global FOV candidate assessment accepts a clearly superior hypothesis', () => {
  const result = assessGlobalFovCandidates([
    { horizontalFovDeg: 36, testedPairs: 62, acceptedPairs: 15,
      averageInliers: 11, averageSupportScore: 7, averageSpatialCoverage: 0.25,
      averageRmseDeg: 2.2 },
    { horizontalFovDeg: 68, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 22, averageSupportScore: 19, averageSpatialCoverage: 0.72,
      averageRmseDeg: 0.6 }
  ], { preferredFovDeg: 68, minimumRelativeGap: 0.05 });
  assert.equal(result.ambiguous, false);
  assert.equal(result.selectedFovDeg, 68);
  assert.equal(result.reason, 'distinct-fov-hypothesis');
});

test('global FOV weighted median downweights spatially concentrated pair estimates', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const result = estimateGlobalHorizontalFov([
    { rotation: identity, horizontalFovDeg: 36, inlierCount: 35, rmseDeg: 0.4,
      confidence: 1, spatialCoverage: 0.05 },
    { rotation: identity, horizontalFovDeg: 52, inlierCount: 25, rmseDeg: 0.7,
      confidence: 1, spatialCoverage: 1 }
  ]);
  assert.equal(result.horizontalFovDeg, 52);
  assert.equal(result.sampleCount, 2);
  assert.ok(result.averageSpatialCoverage > 0.5);
});

test('FOV estimator exposes accepted and rejected diagnostics for every tested candidate', () => {
  const expected = rotateAroundY(-30);
  const input = syntheticMatches(expected, 28, 68);
  const result = estimateRelativeRotationAcrossFov(input.matches, {
    width: input.width,
    height: input.height,
    preferredHorizontalFovDeg: 68,
    horizontalFovCandidates: [36, 52, 68],
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });
  assert.deepEqual(
    result.candidateDiagnostics.map(item => item.horizontalFovDeg).sort((a, b) => a - b),
    [36, 52, 68]
  );
  assert.ok(result.candidateDiagnostics.every(item =>
    typeof item.accepted === 'boolean' &&
    Number.isFinite(item.inlierCount) &&
    Number.isFinite(item.supportScore)
  ));
});

test('adaptive FOV estimation recovers a camera rotation with a different true field of view', () => {
  const expected = rotateAroundY(-30);
  const input = syntheticMatches(expected, 28, 80);
  const result = estimateRelativeRotationAcrossFov(input.matches, {
    width: input.width,
    height: input.height,
    preferredHorizontalFovDeg: 68,
    horizontalFovCandidates: [60, 64, 68, 72, 76, 80, 84],
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });
  assert.ok(result.rotation, 'a supported FOV candidate should recover the rotation');
  assert.equal(result.horizontalFovDeg, 80, 'the true FOV should be selected');
  assert.ok(result.inlierCount >= 24, 'real correspondences should dominate the outliers');
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 0.8);
  assert.deepEqual(result.testedFovDegs, [68, 64, 72, 60, 76, 80, 84]
    .sort((left, right) => Math.abs(left - 68) - Math.abs(right - 68) || left - right));
});

test('adaptive FOV search can recover a camera field of view below the previous 60-degree limit', () => {
  const expected = rotateAroundY(-30);
  const input = syntheticMatches(expected, 28, 52);
  const result = estimateRelativeRotationAcrossFov(input.matches, {
    width: input.width,
    height: input.height,
    preferredHorizontalFovDeg: 68,
    horizontalFovCandidates: [48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 88],
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });
  assert.ok(result.rotation, 'a lower-FOV candidate should recover the rotation');
  assert.equal(result.horizontalFovDeg, 52, 'the true sub-60-degree FOV should be selected');
  assert.ok(result.inlierCount >= 24, 'real correspondences should dominate the outliers');
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 0.8);
});


test('adaptive FOV estimation recovers a camera field of view below 48 degrees', () => {
  const expected = rotateAroundY(-30);
  const input = syntheticMatches(expected, 28, 44);
  const candidates = [36, 40, 44, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 88, 92];
  const result = estimateRelativeRotationAcrossFov(input.matches, {
    width: input.width,
    height: input.height,
    preferredHorizontalFovDeg: 68,
    horizontalFovCandidates: candidates,
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });
  assert.ok(result.rotation, 'a lower-FOV candidate should recover the rotation');
  assert.equal(result.horizontalFovDeg, 44, 'the true lower FOV should be selected');
  assert.ok(result.inlierCount >= 24);
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 0.8);
});

test('a locked shared FOV tests exactly one candidate instead of adding the default 68 degrees', () => {
  const expected = rotateAroundY(-30);
  const input = syntheticMatches(expected, 28, 52);
  const result = estimateRelativeRotationAcrossFov(input.matches, {
    width: input.width,
    height: input.height,
    preferredHorizontalFovDeg: 52,
    horizontalFovCandidates: [52],
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });
  assert.ok(result.rotation, 'the locked candidate should recover the known rotation');
  assert.equal(result.horizontalFovDeg, 52);
  assert.deepEqual(result.testedFovDegs, [52],
    'the explicitly locked shared FOV must be the only tested candidate');
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 0.8);
});

test('global FOV calibration uses a weighted median of reliable pair estimates', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const samples = [
    { rotation: identity, horizontalFovDeg: 48, inlierCount: 22, rmseDeg: 0.4, confidence: 0.9 },
    { rotation: identity, horizontalFovDeg: 48, inlierCount: 16, rmseDeg: 0.6, confidence: 0.8 },
    { rotation: identity, horizontalFovDeg: 52, inlierCount: 9, rmseDeg: 0.7, confidence: 0.7 },
    { rotation: identity, horizontalFovDeg: 80, inlierCount: 30, rmseDeg: 4.2, confidence: 1 },
    { rotation: null, horizontalFovDeg: 36, inlierCount: 18, rmseDeg: 0.2, confidence: 1 },
    { rotation: identity, horizontalFovDeg: 88, inlierCount: 5, rmseDeg: 0.2, confidence: 1 }
  ];
  const result = estimateGlobalHorizontalFov(samples);
  assert.equal(result.horizontalFovDeg, 48);
  assert.equal(result.sampleCount, 3);
  assert.equal(result.usedFallback, false);
  assert.equal(result.layoutSupported, true);
});

test('global FOV calibration preserves a measured narrow field of view and reports capture gaps', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const result = estimateGlobalHorizontalFov([
    { rotation: identity, horizontalFovDeg: 36, inlierCount: 22, rmseDeg: 0.4, confidence: 0.9 },
    { rotation: identity, horizontalFovDeg: 36, inlierCount: 18, rmseDeg: 0.6, confidence: 0.8 }
  ], {
    fallbackFovDeg: 68,
    minimumHorizontalFovDeg: 57.6
  });
  assert.equal(result.horizontalFovDeg, 36,
    'the projection must keep the measured FOV instead of inventing a wider one');
  assert.equal(result.estimatedFovDeg, 36);
  assert.equal(result.minimumHorizontalFovDeg, 57.6);
  assert.equal(result.sampleCount, 2);
  assert.equal(result.usedFallback, false);
  assert.equal(result.layoutSupported, false);
  assert.equal(result.fallbackReason, 'too-narrow-for-vertical-row-spacing');
});

test('global FOV calibration falls back when there are no reliable estimates', () => {
  const result = estimateGlobalHorizontalFov([
    { rotation: null, horizontalFovDeg: 48, inlierCount: 20, rmseDeg: 0.2 }
  ], { fallbackFovDeg: 68 });
  assert.equal(result.horizontalFovDeg, 68);
  assert.equal(result.sampleCount, 0);
  assert.equal(result.usedFallback, true);
  assert.equal(result.layoutSupported, false);
});

test('spherical preview is ready only with a connected graph, a control cycle and at least 98% coverage', () => {
  const completeGraph = { connectedComponents: 1, cycleRank: 1 };
  assert.equal(isSphericalPreviewReady(completeGraph, 98), true);
  assert.equal(isSphericalPreviewReady(completeGraph, 100), true);
  assert.equal(isSphericalPreviewReady({ connectedComponents: 2, cycleRank: 1 }, 100), false);
  assert.equal(isSphericalPreviewReady({ connectedComponents: 1, cycleRank: 0 }, 100), false);
  assert.equal(isSphericalPreviewReady(completeGraph, 97.99), false);
  assert.equal(isSphericalPreviewReady(completeGraph, Number.NaN), false);
  assert.equal(isSphericalPreviewReady(null, 100), false);
  assert.equal(isSphericalPreviewReady(completeGraph, 95, 95), true);
});

test('frame metadata summary reports missing orientation and camera calibration without touching frames', () => {
  const frames = [
    {
      index: 0,
      width: 4000,
      height: 3000,
      orientation: { alpha: 10, beta: 20, gamma: 30 },
      cameraInfo: { facingMode: 'environment', zoomOneXVerified: true }
    },
    { index: 1, width: 4000, height: 3000 },
    {
      index: 2,
      width: 1920,
      height: 1080,
      orientation: { alpha: 10, beta: null, gamma: 30 },
      cameraInfo: { facingMode: 'user', zoomOneXVerified: false }
    }
  ];
  const result = summarizePanoramaFrameMetadata(frames);

  assert.equal(result.frameCount, 3);
  assert.equal(result.orientationFrameCount, 1);
  assert.deepEqual(result.missingOrientationFrameNumbers, [2, 3]);
  assert.equal(result.cameraInfoFrameCount, 2);
  assert.deepEqual(result.missingCameraInfoFrameNumbers, [2]);
  assert.equal(result.verifiedOneXCount, 1);
  assert.equal(result.rearCameraFrameCount, 1);
  assert.deepEqual(result.imageDimensions, ['1920×1080', '4000×3000']);
  assert.equal(frames[0].orientation.alpha, 10, 'source metadata must remain unchanged');
});

test('pose graph residual summary ranks post-optimization errors without mutating edges', () => {
  const edges = [
    { fromIndex: 0, toIndex: 1, kind: 'small', residualDeg: 0.4, initialResidualDeg: 2.1, weight: 1 },
    { fromIndex: 2, toIndex: 3, kind: 'large', residualDeg: 8.2, initialResidualDeg: 1.5, weight: 0.5 },
    { fromIndex: 4, toIndex: 5, kind: 'middle', residualDeg: 2.3, initialResidualDeg: 3.2, weight: 0.8 }
  ];
  const result = summarizePoseGraphEdgeResiduals(edges, 2);

  assert.equal(result.edgeCount, 3);
  assert.deepEqual(result.worstEdges.map(item => item.kind), ['large', 'middle']);
  assert.equal(result.worstEdges[0].fromFrame, 3);
  assert.equal(result.worstEdges[0].toFrame, 4);
  assert.equal(result.worstEdges[0].initialResidualDeg, 1.5);
  assert.equal(edges[0].residualDeg, 0.4, 'input edge diagnostics must remain unchanged');
});

test('remaining bridge summary counts and ranks only untried cross-component candidates', () => {
  const result = summarizeRemainingBridgeCandidates([
    { fromIndex: 0, toIndex: 3, crossesComponents: true, visualMatchCount: 6, visualScore: 4, angleDeg: 35 },
    { fromIndex: 1, toIndex: 4, crossesComponents: true, visualMatchCount: 8, visualScore: 9, angleDeg: 70 },
    { fromIndex: 2, toIndex: 5, crossesComponents: false, visualMatchCount: 20, visualScore: 20, angleDeg: 5 },
    { fromIndex: 6, toIndex: 7, crossesComponents: true, visualMatchCount: 3, visualScore: 2, angleDeg: 15 }
  ], { minimumVisualMatchCount: 4, limit: 1 });

  assert.equal(result.candidateCount, 2);
  assert.equal(result.candidates.length, 1);
  assert.deepEqual([result.candidates[0].fromIndex, result.candidates[0].toIndex], [1, 4]);
  assert.equal(result.candidates[0].visualMatchCount, 8);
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

test('loop-closure drift is distributed over the complete camera ring', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const poses = Array.from({ length: 12 }, () => identity.map(row => [...row]));
  const predictedStart = rotateAroundY(39.5);
  const result = distributeLoopClosureCorrection(poses, predictedStart);

  assert.equal(result.correctedPoses.length, 12);
  assert.deepEqual(result.correctedPoses[0], identity,
    'the first camera pose must remain the fixed reference');
  assert.ok(Math.abs(result.errorBeforeDeg - 39.5) < 1e-8);
  assert.ok(result.errorAfterDeg < 1e-6,
    'the corrected final pose and closing edge should return to the reference');
  assert.ok(Math.abs(result.correctionPerStepDeg - (39.5 / 11)) < 1e-8);
  assert.ok(rotationAngularDifferenceDeg(
    result.correctedPoses[11],
    rotateAroundY(-39.5)
  ) < 1e-6);
});

test('loop-closure correction leaves a perfectly closed ring unchanged', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const poses = Array.from({ length: 12 }, () => identity.map(row => [...row]));
  const result = distributeLoopClosureCorrection(poses, identity);
  assert.ok(result.errorBeforeDeg < 1e-8);
  assert.ok(result.errorAfterDeg < 1e-8);
  assert.ok(result.correctionPerStepDeg < 1e-8);
  assert.deepEqual(result.correctedPoses, poses);
});

test('loop-closure correction rejects invalid camera pose input', () => {
  assert.throws(() => distributeLoopClosureCorrection([], [[1, 0, 0], [0, 1, 0], [0, 0, 1]]),
    /co najmniej dwóch pozycji aparatu/);
  assert.throws(() => distributeLoopClosureCorrection([[[1, 0], [0, 1]], [[1, 0], [0, 1]]],
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]]),
    /Nieprawidłowa macierz obrotu/);
});



test('pose graph diagnostics retain actual node ids for disconnected components', () => {
  const poses = new Map([
    [0, [[1,0,0],[0,1,0],[0,0,1]]],
    [1, [[1,0,0],[0,1,0],[0,0,1]]],
    [2, [[1,0,0],[0,1,0],[0,0,1]]],
    [3, [[1,0,0],[0,1,0],[0,0,1]]]
  ]);
  const edge = {
    fromIndex: 0, toIndex: 1,
    rotation: [[1,0,0],[0,1,0],[0,0,1]], weight: 1
  };
  const result = optimizeRotationPoseGraph(poses, [edge], {
    fixedNodeIds: [0], iterations: 2
  });
  assert.deepEqual(result.diagnostics.components, [[0, 1], [2], [3]]);
  assert.equal(result.diagnostics.componentSizes.length, 3);
});

test('edge-seeded pose graph initializes a long visual chain independently of nominal bearings', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const truth = new Map([
    [0, identity],
    [1, rotateAroundY(30)],
    [2, rotateAroundY(60)],
    [3, rotateAroundY(90)],
    [4, rotateAroundY(120)]
  ]);
  const transpose = matrix => [
    [matrix[0][0], matrix[1][0], matrix[2][0]],
    [matrix[0][1], matrix[1][1], matrix[2][1]],
    [matrix[0][2], matrix[1][2], matrix[2][2]]
  ];
  const multiply = (left, right) => {
    const result = Array.from({ length: 3 }, () => [0, 0, 0]);
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        for (let inner = 0; inner < 3; inner += 1) {
          result[row][column] += left[row][inner] * right[inner][column];
        }
      }
    }
    return result;
  };
  const initial = new Map([
    [0, identity],
    [1, rotateAroundY(-80)],
    [2, rotateAroundY(145)],
    [3, rotateAroundY(-130)],
    [4, rotateAroundY(75)]
  ]);
  const edges = [[0, 1], [1, 2], [2, 3], [3, 4]].map(([fromIndex, toIndex]) => ({
    fromIndex,
    toIndex,
    rotation: multiply(transpose(truth.get(toIndex)), truth.get(fromIndex)),
    weight: 1
  }));
  const result = optimizeRotationPoseGraph(initial, edges, {
    fixedNodeIds: [0],
    priorWeight: 0,
    initializeFromEdges: true,
    iterations: 48
  });

  for (const index of [1, 2, 3, 4]) {
    assert.ok(rotationAngularDifferenceDeg(truth.get(index), result.poses.get(index)) < 0.01,
      'a visual spanning tree must initialize every frame from the fixed root');
  }
  assert.equal(result.diagnostics.initializedFromEdges, true);
  assert.ok(result.diagnostics.maxResidualAfterDeg < 0.01);
});

test('visual-only pose graph solves camera rotations without pulling them toward nominal capture poses', () => {
  const truth = new Map([
    [0, rotateAroundY(0)],
    [1, rotateAroundY(30)],
    [2, rotateAroundY(60)],
    [3, rotateAroundY(90)]
  ]);
  const initial = new Map([
    [0, rotateAroundY(0)],
    [1, rotateAroundY(-60)],
    [2, rotateAroundY(130)],
    [3, rotateAroundY(-120)]
  ]);
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: rotateAroundY(-30), weight: 1 },
    { fromIndex: 1, toIndex: 2, rotation: rotateAroundY(-30), weight: 1 },
    { fromIndex: 2, toIndex: 3, rotation: rotateAroundY(-30), weight: 1 }
  ];
  const result = optimizeRotationPoseGraph(initial, edges, {
    fixedNodeIds: [0],
    priorWeight: 0,
    iterations: 120,
    damping: 0.8,
    maxUpdateDeg: 8,
    convergenceDeg: 0.001
  });

  for (const index of [1, 2, 3]) {
    assert.ok(rotationAngularDifferenceDeg(truth.get(index), result.poses.get(index)) < 0.1,
      'visual constraints should determine the camera pose when sensor priors are absent');
  }
  assert.equal(result.diagnostics.connectedComponents, 1);
  assert.ok(result.diagnostics.averageResidualAfterDeg < 0.01);
});

test('global pose graph reconciles camera rows using shared visual constraints', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const truth = new Map([
    [0, identity],
    [1, rotateAroundY(30)],
    [2, rotateAroundY(60)],
    [3, rotateAroundY(90)]
  ]);
  const initial = new Map([
    [0, identity],
    [1, rotateAroundY(36)],
    [2, rotateAroundY(54)],
    [3, rotateAroundY(99)]
  ]);
  const transpose = matrix => [
    [matrix[0][0], matrix[1][0], matrix[2][0]],
    [matrix[0][1], matrix[1][1], matrix[2][1]],
    [matrix[0][2], matrix[1][2], matrix[2][2]]
  ];
  const multiply = (left, right) => {
    const result = Array.from({ length: 3 }, () => [0, 0, 0]);
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        for (let inner = 0; inner < 3; inner += 1) {
          result[row][column] += left[row][inner] * right[inner][column];
        }
      }
    }
    return result;
  };
  const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3]];
  const edges = pairs.map(([fromIndex, toIndex]) => ({
    fromIndex,
    toIndex,
    rotation: multiply(transpose(truth.get(toIndex)), truth.get(fromIndex)),
    weight: 1
  }));

  const beforeError = [1, 2, 3].reduce((sum, index) =>
    sum + rotationAngularDifferenceDeg(truth.get(index), initial.get(index)), 0) / 3;
  const result = optimizeRotationPoseGraph(initial, edges, {
    fixedNodeIds: [0],
    priorWeight: 0.001,
    iterations: 100,
    damping: 0.8,
    huberDeltaDeg: 5,
    convergenceDeg: 0.005
  });
  const afterError = [1, 2, 3].reduce((sum, index) =>
    sum + rotationAngularDifferenceDeg(truth.get(index), result.poses.get(index)), 0) / 3;

  assert.equal(result.diagnostics.nodeCount, 4);
  assert.equal(result.diagnostics.edgeCount, 6);
  assert.equal(result.diagnostics.connectedComponents, 1);
  assert.ok(afterError < beforeError * 0.15,
    'global constraints should reconcile the drift in all camera poses');
  assert.ok(result.diagnostics.averageResidualAfterDeg < 0.1,
    'consistent cross-row and loop constraints should have low final residual');
  assert.deepEqual(result.poses.get(0), identity,
    'the reference camera must remain fixed');
});

test('global pose graph reports disconnected camera groups instead of hiding them', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const initial = new Map([
    [0, identity],
    [1, rotateAroundY(5)],
    [2, rotateAroundY(15)]
  ]);
  const result = optimizeRotationPoseGraph(initial, [{
    fromIndex: 0,
    toIndex: 1,
    rotation: rotateAroundY(-5),
    weight: 1
  }], {
    fixedNodeIds: [0],
    priorWeight: 0.02,
    iterations: 20
  });
  assert.equal(result.diagnostics.connectedComponents, 2);
  assert.equal(result.diagnostics.edgeCount, 1);
  assert.equal(result.diagnostics.nodeCount, 3);
});

test('global pose graph rejects invalid edges and invalid initial poses', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  assert.throws(() => optimizeRotationPoseGraph(new Map([[0, identity]]), []),
    /co najmniej dwóch pozycji/);
  assert.throws(() => optimizeRotationPoseGraph(new Map([
    [0, identity], [1, identity]
  ]), [{
    fromIndex: 0,
    toIndex: 1,
    rotation: [[1, 0], [0, 1]],
    weight: 1
  }]), /Nieprawidłowe połączenie grafu/);
});


test('pose graph connectivity reports components and independent cycle rank', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: identity, weight: 1 },
    { fromIndex: 1, toIndex: 2, rotation: identity, weight: 1 },
    { fromIndex: 2, toIndex: 0, rotation: identity, weight: 1 },
    { fromIndex: 3, toIndex: 4, rotation: identity, weight: 1 }
  ];
  const result = inspectRotationPoseGraph([0, 1, 2, 3, 4, 5], edges);
  assert.equal(result.componentCount, 3);
  assert.equal(result.cycleRank, 1);
  assert.deepEqual(result.componentSizes, [3, 2, 1]);
});

test('pose graph candidate search prioritizes bridges and skips attempted pairs', () => {
  const rotateY = degrees => {
    const angle = degrees * Math.PI / 180;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return [[cosine, 0, sine], [0, 1, 0], [-sine, 0, cosine]];
  };
  const initial = new Map([
    [0, rotateY(0)], [1, rotateY(30)], [2, rotateY(60)],
    [3, rotateY(90)], [4, rotateY(120)]
  ]);
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: rotateY(-30), weight: 1 },
    { fromIndex: 2, toIndex: 3, rotation: rotateY(-30), weight: 1 }
  ];
  const attempts = [
    { fromIndex: 0, toIndex: 1 },
    { fromIndex: 2, toIndex: 3 },
    { fromIndex: 1, toIndex: 2 }
  ];
  const result = selectPoseGraphCandidatePairs(initial, edges, attempts, {
    maxCenterAngleDeg: 70, limit: 12
  });
  assert.equal(result.componentCount, 3);
  assert.ok(result.candidates.length > 0);
  assert.ok(result.candidates.every(item => item.crossesComponents));
  assert.ok(result.candidates.every(item =>
    !(item.fromIndex === 0 && item.toIndex === 1) &&
    !(item.fromIndex === 1 && item.toIndex === 2) &&
    !(item.fromIndex === 2 && item.toIndex === 3)
  ));
  assert.ok(Math.abs(result.candidates[0].angleDeg - 30) < 1e-8);
});

test('pose graph bridge search diversifies attempts across disconnected component pairs', () => {
  const rotateY = degrees => {
    const angle = degrees * Math.PI / 180;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return [[cosine, 0, sine], [0, 1, 0], [-sine, 0, cosine]];
  };
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const initial = new Map([
    [0, rotateY(0)], [1, rotateY(5)],
    [2, rotateY(10)], [3, rotateY(15)],
    [4, rotateY(20)], [5, rotateY(25)]
  ]);
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: identity, weight: 1 },
    { fromIndex: 2, toIndex: 3, rotation: identity, weight: 1 },
    { fromIndex: 4, toIndex: 5, rotation: identity, weight: 1 }
  ];

  const result = selectPoseGraphCandidatePairs(initial, edges, [], {
    maxCenterAngleDeg: 40,
    limit: 12
  });
  const firstThreePairGroups = result.candidates
    .slice(0, 3)
    .map(candidate => candidate.componentPairKey);

  assert.equal(result.componentCount, 3);
  assert.equal(new Set(firstThreePairGroups).size, 3,
    'the first three bridge attempts should cover all three disconnected component pairs');
  assert.ok(result.candidates.every(candidate =>
    candidate.crossesComponents && typeof candidate.componentPairKey === 'string'
  ));
});

test('pose graph candidate search can add independent cycles after connectivity', () => {
  const rotateY = degrees => {
    const angle = degrees * Math.PI / 180;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return [[cosine, 0, sine], [0, 1, 0], [-sine, 0, cosine]];
  };
  const initial = new Map([[0, rotateY(0)], [1, rotateY(30)], [2, rotateY(60)]]);
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: rotateY(-30), weight: 1 },
    { fromIndex: 1, toIndex: 2, rotation: rotateY(-30), weight: 1 }
  ];
  const result = selectPoseGraphCandidatePairs(initial, edges, [
    { fromIndex: 0, toIndex: 1 }, { fromIndex: 1, toIndex: 2 }
  ], { maxCenterAngleDeg: 90 });
  assert.equal(result.componentCount, 1);
  assert.equal(result.cycleRank, 0);
  assert.equal(result.candidates.length, 1);
  assert.deepEqual([result.candidates[0].fromIndex, result.candidates[0].toIndex], [0, 2]);
});


test('spherical preview readiness rejects unsupported or fallback FOV calibration', () => {
  const completeGraph = { connectedComponents: 1, cycleRank: 1 };
  assert.equal(isSphericalPreviewReady(completeGraph, 100, 98, {
    layoutSupported: true,
    usedFallback: false
  }), true);
  assert.equal(isSphericalPreviewReady(completeGraph, 100, 98, {
    layoutSupported: false,
    usedFallback: false
  }), false);
  assert.equal(isSphericalPreviewReady(completeGraph, 100, 98, {
    layoutSupported: true,
    usedFallback: true
  }), false);
  assert.equal(isSphericalPreviewReady(completeGraph, 100), true,
    'generic callers without a capture-plan calibration keep their previous behavior');
});


test('pose graph pruning removes a grossly inconsistent loop edge without splitting its component', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const nodes = [0, 1, 2, 3];
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: identity, weight: 1, kind: 'ring · 1→2' },
    { fromIndex: 1, toIndex: 2, rotation: identity, weight: 1, kind: 'ring · 2→3' },
    { fromIndex: 2, toIndex: 3, rotation: identity, weight: 1, kind: 'ring · 3→4' },
    { fromIndex: 3, toIndex: 0, rotation: identity, weight: 1, kind: 'ring · closure' },
    { fromIndex: 0, toIndex: 2, rotation: rotateAroundY(90), weight: 0.08, kind: 'graf dodatkowy · 1↔3' }
  ];
  const result = pruneInconsistentPoseGraphLoopEdges(nodes, edges, {
    edgeResiduals: [{
      fromIndex: 0, toIndex: 2, residualDeg: 100.94,
      initialResidualDeg: 96.21, weight: 0.08, kind: 'graf dodatkowy · 1↔3'
    }]
  });

  assert.equal(result.removedEdges.length, 1);
  assert.deepEqual(
    [result.removedEdges[0].fromIndex, result.removedEdges[0].toIndex],
    [0, 2]
  );
  assert.equal(result.beforeComponentCount, 1);
  assert.equal(result.afterComponentCount, 1,
    'removing an inconsistent loop must preserve the original connected component');
  assert.equal(result.beforeCycleRank, 2);
  assert.equal(result.afterCycleRank, 1);
  assert.equal(result.edges.length, 4);
});

test('pose graph pruning never removes a high-residual bridge that would split a component', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const nodes = [0, 1, 2];
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: identity, weight: 0.08 },
    { fromIndex: 1, toIndex: 2, rotation: identity, weight: 1 }
  ];
  const result = pruneInconsistentPoseGraphLoopEdges(nodes, edges, {
    edgeResiduals: [{
      fromIndex: 0, toIndex: 1, residualDeg: 100.94,
      initialResidualDeg: 96.21, weight: 0.08
    }]
  });

  assert.equal(result.removedEdges.length, 0);
  assert.equal(result.edges.length, 2);
  assert.equal(result.beforeComponentCount, 1);
  assert.equal(result.afterComponentCount, 1);
});

test('pose graph pruning removes a strong 40-degree inconsistent loop edge without splitting the component', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const nodes = [0, 1, 2, 3];
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: identity, weight: 1 },
    { fromIndex: 1, toIndex: 2, rotation: identity, weight: 1 },
    { fromIndex: 2, toIndex: 3, rotation: identity, weight: 1 },
    { fromIndex: 3, toIndex: 0, rotation: identity, weight: 1 },
    { fromIndex: 0, toIndex: 2, rotation: rotateAroundY(40), weight: 0.82 }
  ];
  const result = pruneInconsistentPoseGraphLoopEdges(nodes, edges, {
    edgeResiduals: [{
      fromIndex: 0, toIndex: 2, residualDeg: 40.26,
      initialResidualDeg: 40.26, weight: 0.82
    }]
  }, {
    severeResidualDeg: 25,
    residualThresholdDeg: 12,
    maximumWeakEdgeWeight: 0.25
  });

  assert.equal(result.removedEdges.length, 1,
    'a high-confidence edge cannot override a grossly contradictory independent cycle');
  assert.deepEqual(
    [result.removedEdges[0].fromIndex, result.removedEdges[0].toIndex],
    [0, 2]
  );
  assert.equal(result.beforeComponentCount, 1);
  assert.equal(result.afterComponentCount, 1,
    'the redundant loop edge may be removed only while all frames remain connected');
  assert.equal(result.beforeCycleRank, 2);
  assert.equal(result.afterCycleRank, 1);
  assert.equal(result.edges.length, 4);
});

test('pose graph pruning leaves moderately inconsistent strong loop edges for review', () => {
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const nodes = [0, 1, 2];
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: identity, weight: 1 },
    { fromIndex: 1, toIndex: 2, rotation: identity, weight: 1 },
    { fromIndex: 2, toIndex: 0, rotation: identity, weight: 0.8 }
  ];
  const result = pruneInconsistentPoseGraphLoopEdges(nodes, edges, {
    edgeResiduals: [{
      fromIndex: 2, toIndex: 0, residualDeg: 17.72,
      initialResidualDeg: 17.69, weight: 0.8
    }]
  });

  assert.equal(result.removedEdges.length, 0);
  assert.equal(result.edges.length, 3);
  assert.equal(result.afterComponentCount, 1);
});


test('cross-component bridges are not rejected by a residual without an independent loop', () => {
  const bridge = assessPoseGraphCandidateConsistency(100.94, {
    maximumResidualDeg: 20,
    crossesComponents: true
  });
  assert.equal(bridge.accepted, true,
    'a disconnected component has no independent path, so this residual cannot validate a bridge');
  assert.equal(bridge.checked, false);
  assert.equal(bridge.residualDeg, null);
  assert.equal(bridge.rejectionReason, null);

  const falseLoop = assessPoseGraphCandidateConsistency(100.94);
  assert.equal(falseLoop.accepted, false);
  assert.equal(falseLoop.checked, true);
  assert.equal(falseLoop.maximumResidualDeg, 20);
  assert.equal(falseLoop.rejectionReason, 'zbyt duża reszta po optymalizacji grafu');

  const plausibleLoop = assessPoseGraphCandidateConsistency(17.72);
  assert.equal(plausibleLoop.accepted, true);
  assert.equal(plausibleLoop.checked, true);
  assert.equal(plausibleLoop.rejectionReason, null);
});

test('pose-graph candidate consistency rejects missing global residuals conservatively', () => {
  const missing = assessPoseGraphCandidateConsistency(null);
  assert.equal(missing.accepted, false);
  assert.equal(missing.residualDeg, null);
  assert.equal(missing.rejectionReason, 'brak wiarygodnej reszty globalnej');
});

test('pose-graph candidate consistency supports a stricter caller threshold', () => {
  const result = assessPoseGraphCandidateConsistency(17.72, { maximumResidualDeg: 15 });
  assert.equal(result.accepted, false);
  assert.equal(result.maximumResidualDeg, 15);
});


test('bridge FOV hypotheses retain close competing calibration candidates and the provisional projection FOV', () => {
  const candidates = selectBridgeHorizontalFovCandidates([
    { horizontalFovDeg: 36, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 19.9, averageSupportScore: 15.06,
      averageSpatialCoverage: 0.46, averageRmseDeg: 0.70 },
    { horizontalFovDeg: 40, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 19.8, averageSupportScore: 14.90,
      averageSpatialCoverage: 0.45, averageRmseDeg: 0.73 },
    { horizontalFovDeg: 44, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 19.6, averageSupportScore: 14.80,
      averageSpatialCoverage: 0.45, averageRmseDeg: 0.75 },
    { horizontalFovDeg: 68, testedPairs: 62, acceptedPairs: 26,
      averageInliers: 19.4, averageSupportScore: 14.60,
      averageSpatialCoverage: 0.45, averageRmseDeg: 0.80 }
  ], 68, {
    maximumCandidates: 5,
    minimumAcceptedPairs: 8,
    minimumScoreRatio: 0.72
  });

  assert.ok(candidates.includes(36));
  assert.ok(candidates.includes(40),
    'near-tied calibration hypotheses must both be tried for bridge matching');
  assert.ok(candidates.includes(68),
    'the provisional shared projection FOV must remain available as a matching hypothesis');
  assert.equal(new Set(candidates).size, candidates.length);
  assert.ok(candidates.length <= 5);
});

test('pose-graph FOV candidates keep one shared camera calibration for every edge', () => {
  assert.deepEqual(selectSharedPoseGraphFovCandidates(68), [68]);
  assert.deepEqual(selectSharedPoseGraphFovCandidates(41.5), [41.5]);
  assert.throws(() => selectSharedPoseGraphFovCandidates(10),
    /Nieprawidłowe wspólne poziome pole widzenia/);
  assert.throws(() => selectSharedPoseGraphFovCandidates(150),
    /Nieprawidłowe wspólne poziome pole widzenia/);
});

test('bridge FOV hypothesis selection falls back to the provisional FOV without enough calibration support', () => {
  const candidates = selectBridgeHorizontalFovCandidates([
    { horizontalFovDeg: 36, testedPairs: 62, acceptedPairs: 3,
      averageInliers: 20, averageSupportScore: 15, averageSpatialCoverage: 0.5,
      averageRmseDeg: 0.7 }
  ], 68, { minimumAcceptedPairs: 8 });

  assert.deepEqual(candidates, [68]);
});

test('bridge matching can recover a rotation at a supported FOV different from the provisional projection FOV', () => {
  const expected = rotateAroundY(-30);
  const input = syntheticMatches(expected, 28, 40);
  const result = estimateRelativeRotationAcrossFov(input.matches, {
    width: input.width,
    height: input.height,
    preferredHorizontalFovDeg: 68,
    horizontalFovCandidates: [36, 40, 44, 68],
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });

  assert.ok(result.rotation,
    'one of the competing FOV hypotheses should support the camera rotation');
  assert.equal(result.horizontalFovDeg, 40,
    'the actual matching FOV hypothesis should win without changing the preview projection FOV');
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 0.8);
});

  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const nodes = [0, 1, 2];
  const edges = [
    { fromIndex: 0, toIndex: 1, rotation: identity, weight: 1 },
    { fromIndex: 1, toIndex: 2, rotation: identity, weight: 1 },
    { fromIndex: 2, toIndex: 0, rotation: identity, weight: 0.8 }
  ];
  const result = pruneInconsistentPoseGraphLoopEdges(nodes, edges, {
    edgeResiduals: [{
      fromIndex: 2, toIndex: 0, residualDeg: 17.72,
      initialResidualDeg: 17.69, weight: 0.8
    }]
  });

  assert.equal(result.removedEdges.length, 0);
  assert.equal(result.edges.length, 3);
  assert.equal(result.afterComponentCount, 1);
});


test('cross-component bridges are not rejected by a residual without an independent loop', () => {
  const bridge = assessPoseGraphCandidateConsistency(100.94, {
    maximumResidualDeg: 20,
    crossesComponents: true
  });
  assert.equal(bridge.accepted, true,
    'a disconnected component has no independent path, so this residual cannot validate a bridge');
  assert.equal(bridge.checked, false);
  assert.equal(bridge.residualDeg, null);
  assert.equal(bridge.rejectionReason, null);

  const falseLoop = assessPoseGraphCandidateConsistency(100.94);
  assert.equal(falseLoop.accepted, false);
  assert.equal(falseLoop.checked, true);
  assert.equal(falseLoop.maximumResidualDeg, 20);
  assert.equal(falseLoop.rejectionReason, 'zbyt duża reszta po optymalizacji grafu');

  const plausibleLoop = assessPoseGraphCandidateConsistency(17.72);
  assert.equal(plausibleLoop.accepted, true);
  assert.equal(plausibleLoop.checked, true);
  assert.equal(plausibleLoop.rejectionReason, null);
});

test('pose-graph candidate consistency rejects missing global residuals conservatively', () => {
  const missing = assessPoseGraphCandidateConsistency(null);
  assert.equal(missing.accepted, false);
  assert.equal(missing.residualDeg, null);
  assert.equal(missing.rejectionReason, 'brak wiarygodnej reszty globalnej');
});

test('pose-graph candidate consistency supports a stricter caller threshold', () => {
  const result = assessPoseGraphCandidateConsistency(17.72, { maximumResidualDeg: 15 });
  assert.equal(result.accepted, false);
  assert.equal(result.maximumResidualDeg, 15);
});


test('bridge FOV hypotheses retain close competing calibration candidates and the provisional projection FOV', () => {
  const candidates = selectBridgeHorizontalFovCandidates([
    { horizontalFovDeg: 36, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 19.9, averageSupportScore: 15.06,
      averageSpatialCoverage: 0.46, averageRmseDeg: 0.70 },
    { horizontalFovDeg: 40, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 19.8, averageSupportScore: 14.90,
      averageSpatialCoverage: 0.45, averageRmseDeg: 0.73 },
    { horizontalFovDeg: 44, testedPairs: 62, acceptedPairs: 27,
      averageInliers: 19.6, averageSupportScore: 14.80,
      averageSpatialCoverage: 0.45, averageRmseDeg: 0.75 },
    { horizontalFovDeg: 68, testedPairs: 62, acceptedPairs: 26,
      averageInliers: 19.4, averageSupportScore: 14.60,
      averageSpatialCoverage: 0.45, averageRmseDeg: 0.80 }
  ], 68, {
    maximumCandidates: 5,
    minimumAcceptedPairs: 8,
    minimumScoreRatio: 0.72
  });

  assert.ok(candidates.includes(36));
  assert.ok(candidates.includes(40),
    'near-tied calibration hypotheses must both be tried for bridge matching');
  assert.ok(candidates.includes(68),
    'the provisional shared projection FOV must remain available as a matching hypothesis');
  assert.equal(new Set(candidates).size, candidates.length);
  assert.ok(candidates.length <= 5);
});

test('pose-graph FOV candidates keep one shared camera calibration for every edge', () => {
  assert.deepEqual(selectSharedPoseGraphFovCandidates(68), [68]);
  assert.deepEqual(selectSharedPoseGraphFovCandidates(41.5), [41.5]);
  assert.throws(() => selectSharedPoseGraphFovCandidates(10),
    /Nieprawidłowe wspólne poziome pole widzenia/);
  assert.throws(() => selectSharedPoseGraphFovCandidates(150),
    /Nieprawidłowe wspólne poziome pole widzenia/);
});

test('bridge FOV hypothesis selection falls back to the provisional FOV without enough calibration support', () => {
  const candidates = selectBridgeHorizontalFovCandidates([
    { horizontalFovDeg: 36, testedPairs: 62, acceptedPairs: 3,
      averageInliers: 20, averageSupportScore: 15, averageSpatialCoverage: 0.5,
      averageRmseDeg: 0.7 }
  ], 68, { minimumAcceptedPairs: 8 });

  assert.deepEqual(candidates, [68]);
});

test('bridge matching can recover a rotation at a supported FOV different from the provisional projection FOV', () => {
  const expected = rotateAroundY(-30);
  const input = syntheticMatches(expected, 28, 40);
  const result = estimateRelativeRotationAcrossFov(input.matches, {
    width: input.width,
    height: input.height,
    preferredHorizontalFovDeg: 68,
    horizontalFovCandidates: [36, 40, 44, 68],
    thresholdDeg: 1.5,
    minimumInliers: 12,
    iterations: 500
  });

  assert.ok(result.rotation,
    'one of the competing FOV hypotheses should support the camera rotation');
  assert.equal(result.horizontalFovDeg, 40,
    'the actual matching FOV hypothesis should win without changing the preview projection FOV');
  assert.ok(rotationAngularDifferenceDeg(expected, result.rotation) < 0.8);
});
