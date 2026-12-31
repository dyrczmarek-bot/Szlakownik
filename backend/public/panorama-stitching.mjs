/**
 * Returns a bounded working size without changing the source image aspect ratio.
 * Feature coordinates are later interpreted as camera rays, so stretching a
 * 16:9 camera frame into a 4:3 canvas corrupts both matches and FOV estimates.
 */
export function getAspectPreservingDimensions(sourceWidth, sourceHeight, maxDimension = 320) {
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) ||
      sourceWidth < 32 || sourceHeight < 32) {
    throw new TypeError('Nieprawidłowe wymiary źródłowego zdjęcia.');
  }
  const limit = Number.isFinite(maxDimension)
    ? Math.max(32, Math.min(1200, Math.floor(maxDimension)))
    : 320;
  const scale = Math.min(1, limit / Math.max(sourceWidth, sourceHeight));
  return {
    width: Math.max(32, Math.round(sourceWidth * scale)),
    height: Math.max(32, Math.round(sourceHeight * scale))
  };
}

const DESCRIPTOR_BITS = 256;
const DESCRIPTOR_WORDS = DESCRIPTOR_BITS / 32;
const BRIEF_RADIUS = 8;
const FAST_CIRCLE = [
  [-3, 0], [-3, -1], [-2, -2], [-1, -3],
  [0, -3], [1, -3], [2, -2], [3, -1],
  [3, 0], [3, 1], [2, 2], [1, 3],
  [0, 3], [-1, 3], [-2, 2], [-3, 1]
];

function makeBriefPattern() {
  let seed = 0x5a17c9e3;
  const next = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed >>> 0;
  };
  const pattern = [];
  while (pattern.length < DESCRIPTOR_BITS) {
    const point = () => ({
      x: (next() % (BRIEF_RADIUS * 2 + 1)) - BRIEF_RADIUS,
      y: (next() % (BRIEF_RADIUS * 2 + 1)) - BRIEF_RADIUS
    });
    const first = point();
    const second = point();
    if (first.x === second.x && first.y === second.y) continue;
    if (first.x * first.x + first.y * first.y > BRIEF_RADIUS * BRIEF_RADIUS) continue;
    if (second.x * second.x + second.y * second.y > BRIEF_RADIUS * BRIEF_RADIUS) continue;
    pattern.push([first, second]);
  }
  return pattern;
}

const BRIEF_PATTERN = makeBriefPattern();

function grayscale(data, width, height) {
  if (!data || data.length < width * height * 4) {
    throw new TypeError('Brakuje danych pikseli do wykrywania cech obrazu.');
  }
  const output = new Uint8Array(width * height);
  for (let pixel = 0, offset = 0; pixel < output.length; pixel += 1, offset += 4) {
    output[pixel] = Math.round(
      data[offset] * 0.2126 + data[offset + 1] * 0.7152 + data[offset + 2] * 0.0722
    );
  }
  return output;
}

function fastCornerScore(gray, width, x, y, threshold) {
  const centre = gray[y * width + x];
  let best = 0;
  for (let start = 0; start < FAST_CIRCLE.length; start += 1) {
    let bright = 255;
    let dark = 255;
    for (let step = 0; step < 9; step += 1) {
      const [dx, dy] = FAST_CIRCLE[(start + step) % FAST_CIRCLE.length];
      const difference = gray[(y + dy) * width + x + dx] - centre;
      bright = Math.min(bright, difference);
      dark = Math.min(dark, -difference);
      if (bright <= best && dark <= best) break;
    }
    best = Math.max(best, bright, dark);
  }
  return best > threshold ? best : 0;
}

function featureOrientation(gray, width, x, y) {
  let momentX = 0;
  let momentY = 0;
  for (let offsetY = -BRIEF_RADIUS; offsetY <= BRIEF_RADIUS; offsetY += 1) {
    for (let offsetX = -BRIEF_RADIUS; offsetX <= BRIEF_RADIUS; offsetX += 1) {
      if (offsetX * offsetX + offsetY * offsetY > BRIEF_RADIUS * BRIEF_RADIUS) continue;
      const intensity = gray[(y + offsetY) * width + x + offsetX];
      momentX += offsetX * intensity;
      momentY += offsetY * intensity;
    }
  }
  if (Math.abs(momentX) + Math.abs(momentY) < 1e-6) return 0;
  return Math.atan2(momentY, momentX);
}

function describeFeature(gray, width, x, y, angle) {
  const descriptor = new Uint32Array(DESCRIPTOR_WORDS);
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  for (let bit = 0; bit < DESCRIPTOR_BITS; bit += 1) {
    const [first, second] = BRIEF_PATTERN[bit];
    const firstX = Math.round(first.x * cosine - first.y * sine);
    const firstY = Math.round(first.x * sine + first.y * cosine);
    const secondX = Math.round(second.x * cosine - second.y * sine);
    const secondY = Math.round(second.x * sine + second.y * cosine);
    const firstValue = gray[(y + firstY) * width + x + firstX];
    const secondValue = gray[(y + secondY) * width + x + secondX];
    if (firstValue < secondValue) {
      descriptor[bit >>> 5] |= (1 << (bit & 31));
    }
  }
  return descriptor;
}

function distanceSquared(left, right) {
  const dx = left.x - right.x;
  const dy = left.y - right.y;
  return dx * dx + dy * dy;
}

export function detectBriefFeatures(imageData, width, height, options = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 32 || height < 32) {
    throw new TypeError('Obraz do wykrywania cech jest za mały.');
  }
  const threshold = Number.isFinite(options.threshold) ? options.threshold : 16;
  const maxFeatures = Number.isFinite(options.maxFeatures)
    ? Math.max(32, Math.min(1200, Math.floor(options.maxFeatures)))
    : 520;
  const gray = grayscale(imageData.data || imageData, width, height);
  const margin = BRIEF_RADIUS + 2;
  const scores = new Uint8Array(width * height);
  const candidates = [];

  for (let y = margin; y < height - margin; y += 1) {
    for (let x = margin; x < width - margin; x += 1) {
      const score = fastCornerScore(gray, width, x, y, threshold);
      if (score) {
        const index = y * width + x;
        scores[index] = score;
        candidates.push({ x, y, score });
      }
    }
  }

  const maxima = candidates.filter(point => {
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        if (scores[(point.y + dy) * width + point.x + dx] > point.score) return false;
      }
    }
    return true;
  });
  maxima.sort((left, right) => right.score - left.score);

  const cellSize = 18;
  const columns = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);
  const cellCounts = new Uint8Array(columns * rows);
  const selected = [];
  const minDistanceSquared = 36;
  for (const point of maxima) {
    const cell = Math.floor(point.y / cellSize) * columns + Math.floor(point.x / cellSize);
    if (cellCounts[cell] >= 7) continue;
    let separated = true;
    for (const existing of selected) {
      if (distanceSquared(point, existing) < minDistanceSquared) {
        separated = false;
        break;
      }
    }
    if (!separated) continue;
    cellCounts[cell] += 1;
    selected.push(point);
    if (selected.length >= maxFeatures) break;
  }

  return selected.map(point => {
    const angle = featureOrientation(gray, width, point.x, point.y);
    return {
      x: point.x,
      y: point.y,
      score: point.score,
      angle,
      descriptor: describeFeature(gray, width, point.x, point.y, angle)
    };
  });
}

function popcount32(input) {
  let value = input >>> 0;
  value -= (value >>> 1) & 0x55555555;
  value = (value & 0x33333333) + ((value >>> 2) & 0x33333333);
  return (((value + (value >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function hammingDistance(left, right) {
  let distance = 0;
  for (let word = 0; word < DESCRIPTOR_WORDS; word += 1) {
    distance += popcount32(left[word] ^ right[word]);
  }
  return distance;
}

function inRegion(feature, region, width, height) {
  if (!region) return true;
  const left = (region.minXRatio ?? 0) * width;
  const right = (region.maxXRatio ?? 1) * width;
  const top = (region.minYRatio ?? 0) * height;
  const bottom = (region.maxYRatio ?? 1) * height;
  return feature.x >= left && feature.x <= right &&
    feature.y >= top && feature.y <= bottom;
}

export function matchBriefFeatures(firstFeatures, secondFeatures, options = {}) {
  const width = Number.isFinite(options.width) ? options.width : 320;
  const height = Number.isFinite(options.height) ? options.height : 240;
  const firstRegion = options.firstRegion || {
    minXRatio: 0.4, maxXRatio: 0.99, minYRatio: 0.04, maxYRatio: 0.96
  };
  const secondRegion = options.secondRegion || {
    minXRatio: 0.01, maxXRatio: 0.6, minYRatio: 0.04, maxYRatio: 0.96
  };
  const ratio = Number.isFinite(options.ratio) ? options.ratio : 0.84;
  const maxDistance = Number.isFinite(options.maxDistance) ? options.maxDistance : 88;
  const first = firstFeatures.filter(feature =>
    inRegion(feature, firstRegion, width, height));
  const second = secondFeatures.filter(feature =>
    inRegion(feature, secondRegion, width, height));
  if (first.length < 2 || second.length < 2) return [];

  const forward = new Int32Array(first.length);
  forward.fill(-1);
  const forwardDistance = new Uint16Array(first.length);
  const reverse = new Int32Array(second.length);
  reverse.fill(-1);
  const reverseDistance = new Uint16Array(second.length);

  for (let i = 0; i < first.length; i += 1) {
    let best = 257;
    let nextBest = 257;
    let bestIndex = -1;
    for (let j = 0; j < second.length; j += 1) {
      const distance = hammingDistance(first[i].descriptor, second[j].descriptor);
      if (distance < best) {
        nextBest = best;
        best = distance;
        bestIndex = j;
      } else if (distance < nextBest) {
        nextBest = distance;
      }
    }
    if (bestIndex >= 0 && best <= maxDistance && best < nextBest * ratio) {
      forward[i] = bestIndex;
      forwardDistance[i] = best;
    }
  }

  for (let j = 0; j < second.length; j += 1) {
    let best = 257;
    let bestIndex = -1;
    for (let i = 0; i < first.length; i += 1) {
      const distance = hammingDistance(second[j].descriptor, first[i].descriptor);
      if (distance < best) {
        best = distance;
        bestIndex = i;
      }
    }
    if (bestIndex >= 0) {
      reverse[j] = bestIndex;
      reverseDistance[j] = best;
    }
  }

  const matches = [];
  for (let i = 0; i < forward.length; i += 1) {
    const j = forward[i];
    if (j < 0 || reverse[j] !== i || forwardDistance[i] !== reverseDistance[j]) continue;
    matches.push({
      a: { x: first[i].x, y: first[i].y },
      b: { x: second[j].x, y: second[j].y },
      distance: forwardDistance[i]
    });
  }
  return matches;
}


/**
 * Validates visual rotation estimates. Handheld recovery may use a slightly
 * lower inlier ratio, but only when the consensus is supported across several
 * spatial cells in both frames and retains a bounded angular reprojection error.
 */
function assessMultiFovSparseConsensus(alignment, strategy = {}) {
  const minimumInliers = Number.isFinite(strategy.sparseConsensusMinimumInliers)
    ? Math.max(5, Math.floor(strategy.sparseConsensusMinimumInliers))
    : 6;
  const minimumFovCount = Number.isFinite(strategy.sparseConsensusMinimumFovCount)
    ? Math.max(2, Math.floor(strategy.sparseConsensusMinimumFovCount))
    : 3;
  const minimumFovInliers = Number.isFinite(strategy.sparseConsensusMinimumFovInliers)
    ? Math.max(4, Math.floor(strategy.sparseConsensusMinimumFovInliers))
    : 5;
  const maximumRotationSpreadDeg = Number.isFinite(strategy.sparseConsensusMaximumRotationSpreadDeg)
    ? Math.max(0.25, strategy.sparseConsensusMaximumRotationSpreadDeg)
    : 2.5;
  const maximumFovRmseDeg = Number.isFinite(strategy.sparseConsensusMaximumFovRmseDeg)
    ? Math.max(0.25, strategy.sparseConsensusMaximumFovRmseDeg)
    : 1.80;
  const minimumCellsPerFrame = Number.isFinite(strategy.sparseConsensusMinimumSpatialCellsPerFrame)
    ? Math.max(2, Math.floor(strategy.sparseConsensusMinimumSpatialCellsPerFrame))
    : 4;
  const minimumCoverage = Number.isFinite(strategy.sparseConsensusMinimumSpatialCoverage)
    ? Math.max(0.1, Math.min(1, strategy.sparseConsensusMinimumSpatialCoverage))
    : 0.35;
  const minimumInlierRatio = Number.isFinite(strategy.sparseConsensusMinimumInlierRatio)
    ? Math.max(0.05, Math.min(0.5, strategy.sparseConsensusMinimumInlierRatio))
    : 0.10;

  const candidates = Array.isArray(alignment?.fovCandidateDiagnostics)
    ? alignment.fovCandidateDiagnostics
    : [];
  const usable = candidates
    .filter(item => item?.accepted && Number.isFinite(item.horizontalFovDeg) &&
      item.rotation && Number(item.inlierCount || 0) >= minimumFovInliers &&
      Number(item.spatialCellsA || 0) >= minimumCellsPerFrame &&
      Number(item.spatialCellsB || 0) >= minimumCellsPerFrame &&
      Number.isFinite(item.rmseDeg) && item.rmseDeg <= maximumFovRmseDeg &&
      Number.isFinite(item.spatialCoverage) && item.spatialCoverage >= minimumCoverage)
    .map(item => ({
      horizontalFovDeg: item.horizontalFovDeg,
      rotation: item.rotation,
      matchCount: Number(item.matchCount || alignment?.matchCount || 0),
      inlierCount: Number(item.inlierCount || 0),
      rmseDeg: item.rmseDeg,
      spatialCellsA: Number(item.spatialCellsA || 0),
      spatialCellsB: Number(item.spatialCellsB || 0),
      spatialCoverage: item.spatialCoverage,
      supportScore: Number(item.supportScore || 0)
    }));
  const distinct = Array.from(new Map(
    usable.map(item => [item.horizontalFovDeg, item])
  ).values());

  const qualityScore = item =>
    item.supportScore ||
    item.inlierCount * (0.55 + 0.45 * item.spatialCoverage) /
      (1 + Math.max(0, item.rmseDeg));
  const clusters = [];
  for (const anchor of distinct) {
    const nearAnchor = distinct.filter(item =>
      rotationAngularDifferenceDeg(anchor.rotation, item.rotation) <= maximumRotationSpreadDeg
    ).sort((left, right) =>
      qualityScore(right) - qualityScore(left) ||
      left.horizontalFovDeg - right.horizontalFovDeg
    );
    const cluster = [];
    for (const candidate of nearAnchor) {
      if (cluster.every(member =>
        rotationAngularDifferenceDeg(member.rotation, candidate.rotation) <= maximumRotationSpreadDeg
      )) cluster.push(candidate);
    }
    if (cluster.length) clusters.push(cluster);
  }
  clusters.sort((left, right) =>
    right.length - left.length ||
    right.reduce((sum, item) => sum + qualityScore(item), 0) -
      left.reduce((sum, item) => sum + qualityScore(item), 0)
  );
  const supportingCandidates = clusters[0] || [];

  let consensusEstimate = null;
  let consensusFovDeg = null;
  let rotationSpreadDeg = null;
  if (supportingCandidates.length) {
    const medoid = supportingCandidates.map(candidate => ({
      candidate,
      totalDistance: supportingCandidates.reduce((sum, other) =>
        sum + rotationAngularDifferenceDeg(candidate.rotation, other.rotation), 0)
    })).sort((left, right) =>
      left.totalDistance - right.totalDistance ||
      qualityScore(right.candidate) - qualityScore(left.candidate)
    )[0].candidate;
    rotationSpreadDeg = Math.max(...supportingCandidates.flatMap((item, index) =>
      supportingCandidates.slice(index + 1).map(other =>
        rotationAngularDifferenceDeg(item.rotation, other.rotation)
      )
    ), 0);
    consensusFovDeg = medoid.horizontalFovDeg;
    consensusEstimate = {
      rotation: medoid.rotation,
      horizontalFovDeg: medoid.horizontalFovDeg,
      matchCount: medoid.matchCount,
      inlierCount: medoid.inlierCount,
      rmseDeg: medoid.rmseDeg,
      spatialCellsA: medoid.spatialCellsA,
      spatialCellsB: medoid.spatialCellsB,
      spatialCoverage: medoid.spatialCoverage,
      confidence: Math.min(1, medoid.inlierCount /
        Math.max(1, medoid.matchCount * 0.45))
    };
  }

  const inlierRatio = consensusEstimate?.matchCount > 0
    ? consensusEstimate.inlierCount / consensusEstimate.matchCount
    : 0;
  const accepted = Boolean(strategy.allowMultiFovSparseConsensus) &&
    Boolean(consensusEstimate?.rotation) &&
    consensusEstimate.inlierCount >= minimumInliers &&
    inlierRatio >= minimumInlierRatio &&
    consensusEstimate.spatialCellsA >= minimumCellsPerFrame &&
    consensusEstimate.spatialCellsB >= minimumCellsPerFrame &&
    consensusEstimate.spatialCoverage >= minimumCoverage &&
    consensusEstimate.rmseDeg <= maximumFovRmseDeg &&
    supportingCandidates.length >= minimumFovCount &&
    rotationSpreadDeg <= maximumRotationSpreadDeg;

  const candidateDiagnostics = candidates.map(item => {
    const difference = consensusEstimate?.rotation && item?.rotation
      ? rotationAngularDifferenceDeg(consensusEstimate.rotation, item.rotation)
      : null;
    return {
      horizontalFovDeg: item.horizontalFovDeg,
      rotationFound: Boolean(item.rotation),
      inlierCount: Number(item.inlierCount || 0),
      rmseDeg: Number.isFinite(item.rmseDeg) ? item.rmseDeg : null,
      spatialCellsA: Number(item.spatialCellsA || 0),
      spatialCellsB: Number(item.spatialCellsB || 0),
      spatialCoverage: Number.isFinite(item.spatialCoverage) ? item.spatialCoverage : null,
      rotationDifferenceDeg: Number.isFinite(difference) ? difference : null,
      eligible: distinct.some(candidate => candidate.horizontalFovDeg === item.horizontalFovDeg),
      supporting: supportingCandidates.some(candidate =>
        candidate.horizontalFovDeg === item.horizontalFovDeg
      )
    };
  });

  return {
    accepted,
    supportingFovCount: supportingCandidates.length,
    requiredFovCount: minimumFovCount,
    supportingFovs: supportingCandidates.map(item => item.horizontalFovDeg),
    consensusFovDeg,
    consensusRotation: consensusEstimate?.rotation || null,
    consensusEstimate,
    rotationSpreadDeg,
    maximumRotationSpreadDeg,
    inlierRatio,
    minimumInlierRatio,
    minimumInliers,
    spatialCellsA: consensusEstimate?.spatialCellsA || 0,
    spatialCellsB: consensusEstimate?.spatialCellsB || 0,
    spatialCoverage: consensusEstimate?.spatialCoverage || 0,
    minimumSpatialCoverage: minimumCoverage,
    rmseDeg: Number.isFinite(consensusEstimate?.rmseDeg) ? consensusEstimate.rmseDeg : null,
    maximumRmseDeg: maximumFovRmseDeg,
    candidateDiagnostics
  };
}

export function assessFeatureAlignmentQuality(alignment, strategy = {}) {
  const thresholdDeg = Number.isFinite(strategy.thresholdDeg)
    ? strategy.thresholdDeg
    : Number.isFinite(alignment?.thresholdDeg) ? alignment.thresholdDeg : 2.5;
  const minimumInliers = Number.isFinite(strategy.minimumInliers)
    ? strategy.minimumInliers
    : Number.isFinite(alignment?.minimumInliers) ? alignment.minimumInliers : 7;
  const minimumInlierRatio = Number.isFinite(strategy.minimumInlierRatio)
    ? strategy.minimumInlierRatio
    : 0.15;
  const minimumSpatialCellsPerFrame = Number.isFinite(strategy.minimumSpatialCellsPerFrame)
    ? Math.max(1, Math.floor(strategy.minimumSpatialCellsPerFrame))
    : 2;
  const minimumSpatialCoverage = Number.isFinite(strategy.minimumSpatialCoverage)
    ? strategy.minimumSpatialCoverage
    : 0.15;
  const maximumRmseMultiplier = Number.isFinite(strategy.maximumRmseMultiplier)
    ? Math.max(0.1, strategy.maximumRmseMultiplier)
    : 0.65;
  const multiFovSparseConsensus = assessMultiFovSparseConsensus(alignment, strategy);
  // When several independent FOV estimates agree, use the consensus medoid
  // for the pose-graph edge rather than a potentially stronger-scoring outlier.
  const effectiveAlignment = multiFovSparseConsensus.accepted &&
    multiFovSparseConsensus.consensusEstimate
    ? { ...alignment, ...multiFovSparseConsensus.consensusEstimate }
    : alignment;
  const inlierCount = Number(effectiveAlignment?.inlierCount || 0);
  const matchCount = Number(effectiveAlignment?.matchCount || 0);
  const inlierRatio = matchCount > 0 ? inlierCount / matchCount : 0;
  const spatialCellsA = Number(effectiveAlignment?.spatialCellsA || 0);
  const spatialCellsB = Number(effectiveAlignment?.spatialCellsB || 0);
  const spatialCoverage = Number(effectiveAlignment?.spatialCoverage || 0);
  const rmseDeg = Number.isFinite(effectiveAlignment?.rmseDeg) ? effectiveAlignment.rmseDeg : NaN;
  const maximumRmseDeg = thresholdDeg * maximumRmseMultiplier;
  let rejectionReason = null;

  if (!alignment?.rotation) rejectionReason = 'brak wiarygodnego obrotu';
  else if (inlierCount < minimumInliers) rejectionReason = 'za mało inlierów';
  else if (inlierRatio < minimumInlierRatio && !multiFovSparseConsensus.accepted) {
    rejectionReason = 'zbyt niski udział poprawnych dopasowań';
  }
  else if (spatialCellsA < minimumSpatialCellsPerFrame ||
      spatialCellsB < minimumSpatialCellsPerFrame ||
      spatialCoverage < minimumSpatialCoverage) {
    rejectionReason = 'punkty są zbyt skupione w jednym fragmencie zdjęcia';
  } else if (!Number.isFinite(rmseDeg) || rmseDeg > maximumRmseDeg) {
    rejectionReason = 'zbyt duży błąd geometryczny po dopasowaniu';
  }

  return {
    accepted: rejectionReason === null,
    rejectionReason,
    thresholdDeg,
    minimumInliers,
    minimumInlierRatio,
    minimumSpatialCellsPerFrame,
    minimumSpatialCoverage,
    maximumRmseDeg,
    inlierRatio,
    spatialCellsA,
    spatialCellsB,
    spatialCoverage,
    rmseDeg: Number.isFinite(rmseDeg) ? rmseDeg : null,
    multiFovSparseConsensus
  };
}

/**
 * Ranks candidate frame pairs by cheap, spatially balanced descriptor evidence.
 * Sensor poses are useful hints, but handheld capture can make their relative
 * angles inaccurate. This prefilter searches the image content before the
 * expensive geometric RANSAC validation is attempted.
 */
export function rankVisualOverlapCandidates(candidates, featureSets, options = {}) {
  const width = Number.isFinite(options.width) ? options.width : 320;
  const height = Number.isFinite(options.height) ? options.height : 240;
  const maximumPerCell = Number.isFinite(options.maximumPerCell)
    ? Math.max(2, Math.min(20, Math.floor(options.maximumPerCell)))
    : 10;
  const ratio = Number.isFinite(options.ratio) ? options.ratio : 0.9;
  const maxDistance = Number.isFinite(options.maxDistance)
    ? Math.max(1, Math.min(256, Math.floor(options.maxDistance)))
    : 96;
  const scoreByPair = options.scoreByPair instanceof Map ? options.scoreByPair : null;

  const pairKey = (first, second) => first < second
    ? first + ':' + second
    : second + ':' + first;
  const sampleSpatially = features => {
    const cells = Array.from({ length: 12 }, () => []);
    for (const feature of features || []) {
      const column = Math.max(0, Math.min(3, Math.floor(feature.x / width * 4)));
      const row = Math.max(0, Math.min(2, Math.floor(feature.y / height * 3)));
      const cell = cells[row * 4 + column];
      if (cell.length < maximumPerCell) cell.push(feature);
    }
    return cells.flat();
  };
  const subsetCache = new Map();
  const subsetFor = index => {
    if (!subsetCache.has(index)) {
      subsetCache.set(index, sampleSpatially(featureSets.get(index)?.features || []));
    }
    return subsetCache.get(index);
  };
  const cellFor = point => {
    const column = Math.max(0, Math.min(3, Math.floor(point.x / width * 4)));
    const row = Math.max(0, Math.min(2, Math.floor(point.y / height * 3)));
    return row * 4 + column;
  };

  const enriched = (Array.isArray(candidates) ? candidates : []).map(candidate => {
    const key = pairKey(candidate.fromIndex, candidate.toIndex);
    let evidence = scoreByPair?.get(key);
    if (!evidence) {
      const matches = matchBriefFeatures(
        subsetFor(candidate.fromIndex),
        subsetFor(candidate.toIndex),
        {
          width,
          height,
          firstRegion: { minXRatio: 0, maxXRatio: 1, minYRatio: 0, maxYRatio: 1 },
          secondRegion: { minXRatio: 0, maxXRatio: 1, minYRatio: 0, maxYRatio: 1 },
          ratio,
          maxDistance
        }
      );
      const cellsA = new Set(matches.map(match => cellFor(match.a)));
      const cellsB = new Set(matches.map(match => cellFor(match.b)));
      const spatialCoverage = (cellsA.size + cellsB.size) / 24;
      evidence = {
        visualMatchCount: matches.length,
        visualSpatialCoverage: spatialCoverage,
        visualScore: matches.length * (0.55 + 0.45 * spatialCoverage)
      };
    }
    return { ...candidate, ...evidence };
  });

  // Sort within each disconnected-component pair, then interleave groups so
  // one visually repetitive pair cannot consume the entire bridge-search budget.
  const bridgeGroups = new Map();
  const loopCandidates = [];
  for (const candidate of enriched) {
    if (!candidate.crossesComponents) {
      loopCandidates.push(candidate);
      continue;
    }
    const group = bridgeGroups.get(candidate.componentPairKey) || [];
    group.push(candidate);
    bridgeGroups.set(candidate.componentPairKey, group);
  }
  const compareVisual = (left, right) =>
    right.visualScore - left.visualScore ||
    right.visualMatchCount - left.visualMatchCount ||
    left.angleDeg - right.angleDeg ||
    left.fromIndex - right.fromIndex ||
    left.toIndex - right.toIndex;
  for (const group of bridgeGroups.values()) group.sort(compareVisual);
  loopCandidates.sort(compareVisual);

  const orderedBridgeGroups = Array.from(bridgeGroups.values())
    .sort((left, right) => compareVisual(left[0], right[0]));
  const diversifiedBridges = [];
  let hasMore = true;
  while (hasMore) {
    hasMore = false;
    for (const group of orderedBridgeGroups) {
      if (!group.length) continue;
      diversifiedBridges.push(group.shift());
      hasMore = true;
    }
  }
  return [...diversifiedBridges, ...loopCandidates];
}

function normalize3(vector) {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  if (!Number.isFinite(length) || length < 1e-10) return null;
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function dot3(left, right) {
  return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
}

function cross3(left, right) {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0]
  ];
}

function multiply3(left, right) {
  const result = Array.from({ length: 3 }, () => [0, 0, 0]);
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      for (let k = 0; k < 3; k += 1) {
        result[row][column] += left[row][k] * right[k][column];
      }
    }
  }
  return result;
}

function transpose3(matrix) {
  return [
    [matrix[0][0], matrix[1][0], matrix[2][0]],
    [matrix[0][1], matrix[1][1], matrix[2][1]],
    [matrix[0][2], matrix[1][2], matrix[2][2]]
  ];
}

function multiply3Vector(matrix, vector) {
  return [
    dot3(matrix[0], vector),
    dot3(matrix[1], vector),
    dot3(matrix[2], vector)
  ];
}

function cameraRay(point, width, height, horizontalFovDeg) {
  const focal = (width / 2) / Math.tan(horizontalFovDeg * Math.PI / 360);
  return normalize3([
    (point.x - (width - 1) / 2) / focal,
    -((point.y - (height - 1) / 2) / focal),
    1
  ]);
}

function basisFromTwoVectors(first, second) {
  const axisX = normalize3(first);
  if (!axisX) return null;
  const projection = dot3(second, axisX);
  const axisY = normalize3([
    second[0] - projection * axisX[0],
    second[1] - projection * axisX[1],
    second[2] - projection * axisX[2]
  ]);
  if (!axisY) return null;
  const axisZ = normalize3(cross3(axisX, axisY));
  if (!axisZ) return null;
  return [
    [axisX[0], axisY[0], axisZ[0]],
    [axisX[1], axisY[1], axisZ[1]],
    [axisX[2], axisY[2], axisZ[2]]
  ];
}

function rotationFromTwoMatches(first, second, raysA, raysB) {
  const basisA = basisFromTwoVectors(raysA[first], raysA[second]);
  const basisB = basisFromTwoVectors(raysB[first], raysB[second]);
  if (!basisA || !basisB) return null;
  return multiply3(basisB, transpose3(basisA));
}

function axisAngleMatrix(vector) {
  const angle = Math.hypot(vector[0], vector[1], vector[2]);
  if (angle < 1e-12) {
    return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  }
  const axis = vector.map(value => value / angle);
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c]
  ];
}

function angularErrorRadians(rotation, rayA, rayB) {
  const predicted = normalize3(multiply3Vector(rotation, rayA));
  return Math.acos(Math.max(-1, Math.min(1, dot3(predicted, rayB))));
}

function scoreRotation(
  rotation,
  raysA,
  raysB,
  thresholdRadians,
  matches = [],
  width = 320,
  height = 240
) {
  const inliers = [];
  let squaredError = 0;
  const cellsA = new Set();
  const cellsB = new Set();
  const cellFor = point => {
    const column = Math.max(0, Math.min(3, Math.floor(point.x / width * 4)));
    const row = Math.max(0, Math.min(2, Math.floor(point.y / height * 3)));
    return row * 4 + column;
  };
  for (let index = 0; index < raysA.length; index += 1) {
    const error = angularErrorRadians(rotation, raysA[index], raysB[index]);
    if (error <= thresholdRadians) {
      inliers.push(index);
      squaredError += error * error;
      const match = matches[index];
      if (match?.a && match?.b) {
        cellsA.add(cellFor(match.a));
        cellsB.add(cellFor(match.b));
      }
    }
  }
  // With hand-held capture, translation/parallax can create a dense local
  // cluster that fits a false rotation. Prefer consensus spread across both frames.
  const spatialCoverage = (cellsA.size + cellsB.size) / 24;
  const supportScore = inliers.length * (0.55 + 0.45 * spatialCoverage);
  return {
    inliers,
    rmseDeg: inliers.length
      ? Math.sqrt(squaredError / inliers.length) * 180 / Math.PI
      : Infinity,
    spatialCellsA: cellsA.size,
    spatialCellsB: cellsB.size,
    spatialCoverage,
    supportScore
  };
}

export function estimateRelativeRotation(matches, options = {}) {
  const width = Number.isFinite(options.width) ? options.width : 320;
  const height = Number.isFinite(options.height) ? options.height : 240;
  const horizontalFovDeg = Number.isFinite(options.horizontalFovDeg)
    ? options.horizontalFovDeg
    : 68;
  const thresholdDeg = Number.isFinite(options.thresholdDeg) ? options.thresholdDeg : 2.5;
  const minimumInliers = Number.isFinite(options.minimumInliers)
    ? Math.max(4, Math.floor(options.minimumInliers))
    : 7;
  const iterations = Number.isFinite(options.iterations)
    ? Math.max(40, Math.min(1200, Math.floor(options.iterations)))
    : 360;
  if (!(horizontalFovDeg > 10 && horizontalFovDeg < 150)) {
    throw new TypeError('Nieprawidłowe poziome pole widzenia aparatu.');
  }
  if (!Array.isArray(matches) || matches.length < minimumInliers) return null;

  const raysA = [];
  const raysB = [];
  for (const match of matches) {
    const a = cameraRay(match.a, width, height, horizontalFovDeg);
    const b = cameraRay(match.b, width, height, horizontalFovDeg);
    if (a && b) {
      raysA.push(a);
      raysB.push(b);
    }
  }
  if (raysA.length < minimumInliers) return null;

  const thresholdRadians = thresholdDeg * Math.PI / 180;
  const minimumPairAngle = 7 * Math.PI / 180;
  let seed = (raysA.length * 0x9e3779b1 + width * 0x85ebca6b + height) >>> 0;
  const randomIndex = max => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) % max;
  };
  let bestRotation = null;
  let bestScore = { inliers: [], rmseDeg: Infinity, supportScore: 0 };

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const first = randomIndex(raysA.length);
    let second = randomIndex(raysA.length - 1);
    if (second >= first) second += 1;
    if (Math.acos(Math.max(-1, Math.min(1, dot3(raysA[first], raysA[second])))) < minimumPairAngle) {
      continue;
    }
    const rotation = rotationFromTwoMatches(first, second, raysA, raysB);
    if (!rotation) continue;
    const score = scoreRotation(rotation, raysA, raysB, thresholdRadians, matches, width, height);
    if (score.supportScore > bestScore.supportScore + 1e-9 ||
        (Math.abs(score.supportScore - bestScore.supportScore) <= 1e-9 &&
          (score.inliers.length > bestScore.inliers.length ||
            (score.inliers.length === bestScore.inliers.length &&
              score.rmseDeg < bestScore.rmseDeg)))) {
      bestRotation = rotation;
      bestScore = score;
    }
  }

  if (!bestRotation || bestScore.inliers.length < minimumInliers) return null;

  let rotation = bestRotation;
  let score = bestScore;
  for (let pass = 0; pass < 6; pass += 1) {
    let correctionX = 0;
    let correctionY = 0;
    let correctionZ = 0;
    let count = 0;
    for (const index of score.inliers) {
      const predicted = normalize3(multiply3Vector(rotation, raysA[index]));
      const cross = cross3(predicted, raysB[index]);
      correctionX += cross[0];
      correctionY += cross[1];
      correctionZ += cross[2];
      count += 1;
    }
    if (!count) break;
    const correction = [correctionX / count, correctionY / count, correctionZ / count];
    const magnitude = Math.hypot(...correction);
    if (magnitude < 1e-7) break;
    const capped = magnitude > 1.5 * Math.PI / 180
      ? correction.map(value => value * (1.5 * Math.PI / 180 / magnitude))
      : correction;
    rotation = multiply3(axisAngleMatrix(capped), rotation);
    score = scoreRotation(rotation, raysA, raysB, thresholdRadians, matches, width, height);
  }

  if (score.inliers.length < minimumInliers) return null;
  return {
    rotation,
    matchCount: matches.length,
    inlierCount: score.inliers.length,
    rmseDeg: score.rmseDeg,
    spatialCellsA: score.spatialCellsA,
    spatialCellsB: score.spatialCellsB,
    spatialCoverage: score.spatialCoverage,
    supportScore: score.supportScore,
    confidence: Math.min(1, score.inliers.length / Math.max(minimumInliers, matches.length * 0.45))
  };
}

export function compareFovEstimateReliability(left, right, preferredFovDeg = 68) {
  const score = item => Number.isFinite(item?.estimate?.supportScore)
    ? item.estimate.supportScore
    : Math.max(0, Number(item?.estimate?.inlierCount || 0)) *
      (0.55 + 0.45 * Math.max(0, Math.min(1,
        Number.isFinite(item?.estimate?.spatialCoverage) ? item.estimate.spatialCoverage : 1
      )));
  const leftScore = score(left);
  const rightScore = score(right);
  if (Math.abs(rightScore - leftScore) > 1e-9) return rightScore - leftScore;

  const leftCoverage = Number.isFinite(left?.estimate?.spatialCoverage)
    ? left.estimate.spatialCoverage : 1;
  const rightCoverage = Number.isFinite(right?.estimate?.spatialCoverage)
    ? right.estimate.spatialCoverage : 1;
  if (Math.abs(rightCoverage - leftCoverage) > 1e-9) return rightCoverage - leftCoverage;

  const inlierDifference = (right?.estimate?.inlierCount || 0) -
    (left?.estimate?.inlierCount || 0);
  if (inlierDifference) return inlierDifference;

  const rmseDifference = (left?.estimate?.rmseDeg ?? Infinity) -
    (right?.estimate?.rmseDeg ?? Infinity);
  if (Math.abs(rmseDifference) > 1e-9) return rmseDifference;

  return Math.abs((left?.horizontalFovDeg ?? Infinity) - preferredFovDeg) -
    Math.abs((right?.horizontalFovDeg ?? Infinity) - preferredFovDeg);
}

export function estimateRelativeRotationAcrossFov(matches, options = {}) {
  const preferredFov = Number.isFinite(options.preferredHorizontalFovDeg)
    ? options.preferredHorizontalFovDeg
    : Number.isFinite(options.horizontalFovDeg) ? options.horizontalFovDeg : 68;
  const requested = Array.isArray(options.horizontalFovCandidates)
    ? options.horizontalFovCandidates
    : [preferredFov];
  const candidates = Array.from(new Set([
    ...requested,
    preferredFov
  ].filter(value => Number.isFinite(value) && value > 10 && value < 150)))
    .sort((left, right) =>
      Math.abs(left - preferredFov) - Math.abs(right - preferredFov) || left - right
    );
  const candidateResults = candidates.map(horizontalFovDeg => ({
    horizontalFovDeg,
    estimate: estimateRelativeRotation(matches, {
      ...options,
      horizontalFovDeg
    })
  }));
  const attempts = candidateResults.filter(item => item.estimate);
  // Rank focal-length hypotheses by spatially supported consensus first.
  // Raw inlier count alone can prefer an overly narrow FOV when parallax creates
  // a locally dense cluster of matches.
  attempts.sort((left, right) =>
    compareFovEstimateReliability(left, right, preferredFov)
  );
  const best = attempts[0] || null;
  return {
    ...(best?.estimate || {
      rotation: null,
      matchCount: Array.isArray(matches) ? matches.length : 0,
      inlierCount: 0,
      rmseDeg: null,
      confidence: 0
    }),
    horizontalFovDeg: best?.horizontalFovDeg ?? null,
    testedFovDegs: candidates,
    candidateDiagnostics: candidateResults.map(item => ({
      horizontalFovDeg: item.horizontalFovDeg,
      accepted: Boolean(item.estimate),
      rotation: item.estimate?.rotation ?? null,
      inlierCount: item.estimate?.inlierCount || 0,
      rmseDeg: item.estimate?.rmseDeg ?? null,
      spatialCoverage: item.estimate?.spatialCoverage ?? null,
      supportScore: item.estimate?.supportScore ?? 0,
      matchCount: item.estimate?.matchCount || (Array.isArray(matches) ? matches.length : 0),
      spatialCellsA: item.estimate?.spatialCellsA || 0,
      spatialCellsB: item.estimate?.spatialCellsB || 0
    }))
  };
}


/**
 * Estimates one camera field of view from the reliable pairwise alignments.
 * A single lens setting is shared by all captured frames, so the final
 * spherical projection must not use a different focal length for each pair.
 */
/**
 * Selects a single camera FOV only when the evidence separates it from the
 * competing hypotheses. Similar inlier counts across adjacent FOV values are
 * not a calibration: in that case callers must use a clearly labelled
 * provisional value rather than treating the first/tiniest numerical winner
 * as a measured focal length.
 */
export function assessGlobalFovCandidates(candidateDiagnostics, options = {}) {
  const preferredFovDeg = Number.isFinite(options.preferredFovDeg)
    ? options.preferredFovDeg
    : 68;
  const minimumRelativeGap = Number.isFinite(options.minimumRelativeGap)
    ? Math.max(0, Math.min(0.5, options.minimumRelativeGap))
    : 0.05;
  const minimumAcceptedPairs = Number.isFinite(options.minimumAcceptedPairs)
    ? Math.max(2, Math.floor(options.minimumAcceptedPairs))
    : 8;
  const ranked = (Array.isArray(candidateDiagnostics) ? candidateDiagnostics : [])
    .filter(item => item && Number.isFinite(item.horizontalFovDeg) &&
      Number.isFinite(item.testedPairs) && item.testedPairs > 0 &&
      Number.isFinite(item.acceptedPairs) && item.acceptedPairs >= minimumAcceptedPairs)
    .map(item => {
      const acceptanceRate = item.acceptedPairs / item.testedPairs;
      const support = Number.isFinite(item.averageSupportScore)
        ? Math.max(0, item.averageSupportScore)
        : Math.max(0, Number(item.averageInliers || 0));
      const rmsePenalty = Number.isFinite(item.averageRmseDeg)
        ? 1 / (1 + Math.pow(item.averageRmseDeg / 2.5, 2))
        : 1;
      const spatialCoverage = Number.isFinite(item.averageSpatialCoverage)
        ? Math.max(0, Math.min(1, item.averageSpatialCoverage))
        : 0;
      const score = acceptanceRate * support * rmsePenalty;
      return {
        horizontalFovDeg: item.horizontalFovDeg,
        testedPairs: item.testedPairs,
        acceptedPairs: item.acceptedPairs,
        acceptanceRate,
        averageInliers: Number(item.averageInliers || 0),
        averageSupportScore: support,
        averageSpatialCoverage: spatialCoverage,
        averageRmseDeg: Number.isFinite(item.averageRmseDeg) ? item.averageRmseDeg : null,
        score
      };
    })
    .sort((left, right) =>
      right.score - left.score ||
      right.acceptedPairs - left.acceptedPairs ||
      Math.abs(left.horizontalFovDeg - preferredFovDeg) -
        Math.abs(right.horizontalFovDeg - preferredFovDeg)
    );
  const best = ranked[0] || null;
  const runnerUp = ranked[1] || null;
  const relativeGap = best && runnerUp && best.score > 1e-9
    ? (best.score - runnerUp.score) / best.score
    : best ? 1 : 0;
  const ambiguous = Boolean(best && runnerUp && relativeGap < minimumRelativeGap);
  return {
    preferredFovDeg,
    minimumRelativeGap,
    bestCandidate: best,
    runnerUp,
    relativeGap,
    ambiguous,
    selectedFovDeg: best && !ambiguous ? best.horizontalFovDeg : null,
    provisionalFovDeg: preferredFovDeg,
    reason: !best
      ? 'insufficient-calibration-pairs'
      : ambiguous
        ? 'competing-fov-hypotheses-too-close'
        : 'distinct-fov-hypothesis'
  };
}

/**
 * Selects a small set of plausible horizontal-FOV hypotheses for recovering
 * cross-component bridge rotations. The preview projection still uses the
 * separately calibrated/provisional shared FOV; these values are hypotheses
 * only for pairwise geometric matching.
 *
 * Keeping close competing calibration hypotheses is important when the global
 * calibration curve is ambiguous (for example 36° vs 40°). Restricting bridge
 * matching to the provisional projection FOV can otherwise reject every true
 * overlap before its geometry is tested.
 */
/**
 * Pose-graph edges must all use the same camera intrinsics. Calibration may
 * compare several FOV hypotheses, but those alternatives must never be mixed
 * inside one graph because they encode different camera-ray geometry.
 */
export function selectSharedPoseGraphFovCandidates(horizontalFovDeg) {
  if (!Number.isFinite(horizontalFovDeg) ||
      horizontalFovDeg <= 10 || horizontalFovDeg >= 150) {
    throw new TypeError('Nieprawidłowe wspólne poziome pole widzenia grafu.');
  }
  return [horizontalFovDeg];
}

export function selectBridgeHorizontalFovCandidates(candidateDiagnostics, preferredFovDeg, options = {}) {
  const preferred = Number.isFinite(preferredFovDeg) && preferredFovDeg > 10 &&
    preferredFovDeg < 150 ? preferredFovDeg : 68;
  const maximumCandidates = Number.isFinite(options.maximumCandidates)
    ? Math.max(1, Math.min(9, Math.floor(options.maximumCandidates)))
    : 5;
  const minimumAcceptedPairs = Number.isFinite(options.minimumAcceptedPairs)
    ? Math.max(1, Math.floor(options.minimumAcceptedPairs))
    : 8;
  const minimumScoreRatio = Number.isFinite(options.minimumScoreRatio)
    ? Math.max(0, Math.min(1, options.minimumScoreRatio))
    : 0.72;

  const ranked = (Array.isArray(candidateDiagnostics) ? candidateDiagnostics : [])
    .filter(item => item && Number.isFinite(item.horizontalFovDeg) &&
      item.horizontalFovDeg > 10 && item.horizontalFovDeg < 150 &&
      Number.isFinite(item.testedPairs) && item.testedPairs > 0 &&
      Number.isFinite(item.acceptedPairs) &&
      item.acceptedPairs >= minimumAcceptedPairs)
    .map(item => {
      const acceptanceRate = item.acceptedPairs / item.testedPairs;
      const support = Number.isFinite(item.averageSupportScore)
        ? Math.max(0, item.averageSupportScore)
        : Math.max(0, Number(item.averageInliers || 0));
      const coverage = Number.isFinite(item.averageSpatialCoverage)
        ? Math.max(0, Math.min(1, item.averageSpatialCoverage))
        : 0;
      const rmsePenalty = Number.isFinite(item.averageRmseDeg)
        ? 1 / (1 + Math.pow(item.averageRmseDeg / 2.5, 2))
        : 0.5;
      return {
        horizontalFovDeg: item.horizontalFovDeg,
        score: acceptanceRate * support * rmsePenalty * (0.75 + 0.25 * coverage)
      };
    })
    .filter(item => Number.isFinite(item.score) && item.score > 0)
    .sort((left, right) =>
      right.score - left.score ||
      Math.abs(left.horizontalFovDeg - preferred) -
        Math.abs(right.horizontalFovDeg - preferred)
    );

  const bestScore = ranked[0]?.score || 0;
  const selected = ranked
    .filter(item => item.score >= bestScore * minimumScoreRatio)
    .slice(0, Math.max(0, maximumCandidates - 1))
    .map(item => item.horizontalFovDeg);
  selected.push(preferred);
  return Array.from(new Set(selected)).sort((left, right) =>
    Math.abs(left - preferred) - Math.abs(right - preferred) || left - right
  );
}

export function estimateGlobalHorizontalFov(alignments, options = {}) {
  const fallbackFovDeg = Number.isFinite(options.fallbackFovDeg)
    ? options.fallbackFovDeg
    : 68;
  const minimumInliers = Number.isFinite(options.minimumInliers)
    ? Math.max(4, Math.floor(options.minimumInliers))
    : 8;
  const maximumRmseDeg = Number.isFinite(options.maximumRmseDeg)
    ? Math.max(0.1, options.maximumRmseDeg)
    : 2.5;
  const minimumHorizontalFovDeg = Number.isFinite(options.minimumHorizontalFovDeg)
    ? Math.max(10, Math.min(140, options.minimumHorizontalFovDeg))
    : 10;
  const samples = (Array.isArray(alignments) ? alignments : [])
    .filter(item => item && item.rotation &&
      Number.isFinite(item.horizontalFovDeg) &&
      item.horizontalFovDeg > 10 && item.horizontalFovDeg < 150 &&
      Number.isFinite(item.inlierCount) && item.inlierCount >= minimumInliers &&
      Number.isFinite(item.rmseDeg) && item.rmseDeg <= maximumRmseDeg)
    .map(item => {
      const confidence = Number.isFinite(item.confidence)
        ? Math.max(0.05, Math.min(1, item.confidence))
        : 1;
      const spatialCoverage = Number.isFinite(item.spatialCoverage)
        ? Math.max(0, Math.min(1, item.spatialCoverage))
        : 1;
      return {
        horizontalFovDeg: item.horizontalFovDeg,
        spatialCoverage,
        weight: Math.max(1, item.inlierCount) * confidence *
          (0.55 + 0.45 * spatialCoverage)
      };
    })
    .sort((left, right) => left.horizontalFovDeg - right.horizontalFovDeg);

  if (!samples.length) {
    return {
      horizontalFovDeg: fallbackFovDeg,
      estimatedFovDeg: null,
      minimumHorizontalFovDeg,
      sampleCount: 0,
      totalWeight: 0,
      usedFallback: true,
      layoutSupported: false,
      fallbackReason: 'no-reliable-pair-estimates'
    };
  }

  const totalWeight = samples.reduce((sum, item) => sum + item.weight, 0);
  let cumulativeWeight = 0;
  let horizontalFovDeg = samples[samples.length - 1].horizontalFovDeg;
  for (const sample of samples) {
    cumulativeWeight += sample.weight;
    if (cumulativeWeight >= totalWeight / 2) {
      horizontalFovDeg = sample.horizontalFovDeg;
      break;
    }
  }

  const layoutSupported = horizontalFovDeg >= minimumHorizontalFovDeg;
  return {
    // Keep the measured FOV even when it exposes a gap in the capture plan.
    // Replacing it with a wider fallback makes the preview look more covered
    // by geometrically stretching pixels into areas the camera never captured.
    horizontalFovDeg,
    estimatedFovDeg: horizontalFovDeg,
    minimumHorizontalFovDeg,
    sampleCount: samples.length,
    totalWeight,
    averageSpatialCoverage: samples.reduce((sum, item) =>
      sum + (Number.isFinite(item.spatialCoverage) ? item.spatialCoverage : 1) * item.weight,
      0
    ) / totalWeight,
    usedFallback: false,
    layoutSupported,
    fallbackReason: layoutSupported ? null : 'too-narrow-for-vertical-row-spacing'
  };
}

export function isSphericalPreviewReady(
  graph,
  coveredPercent,
  minimumCoveragePercent = 98,
  fovCalibration = null
) {
  const minimumCoverage = Number.isFinite(minimumCoveragePercent)
    ? Math.max(0, Math.min(100, minimumCoveragePercent))
    : 98;
  const cameraLayoutSupported = !fovCalibration || (
    fovCalibration.layoutSupported === true &&
    fovCalibration.usedFallback === false
  );
  return Boolean(cameraLayoutSupported &&
    graph &&
    graph.connectedComponents === 1 &&
    Number.isFinite(graph.cycleRank) &&
    graph.cycleRank > 0 &&
    Number.isFinite(coveredPercent) &&
    coveredPercent >= minimumCoverage);
}

/**
 * Summarizes capture metadata without reading, decoding, or changing image blobs.
 * Frame indices are rendered as one-based numbers for the user-facing report.
 */
/**
 * Removes only strongly inconsistent redundant pose-graph edges.
 *
 * A bad loop-closure can pull an otherwise useful component apart. We first
 * optimize the complete graph, then inspect post-optimization residuals.
 * An edge is eligible only when its residual is extreme, or when it is both
 * clearly inconsistent and weakly weighted. It is removed only if the same
 * connected-component partition is preserved, so this pass can never split
 * a component or pretend that missing visual evidence has been recovered.
 */
export function pruneInconsistentPoseGraphLoopEdges(nodeIds, edges, optimizedGraph, options = {}) {
  if (!Array.isArray(nodeIds) || nodeIds.length < 2 || !Array.isArray(edges)) {
    throw new TypeError('Kontrola błędnych połączeń wymaga listy kadrów i krawędzi grafu.');
  }

  const residualThresholdDeg = Number.isFinite(options.residualThresholdDeg)
    ? Math.max(1, options.residualThresholdDeg)
    : 12;
  const severeResidualDeg = Number.isFinite(options.severeResidualDeg)
    ? Math.max(residualThresholdDeg, options.severeResidualDeg)
    : 45;
  const maximumWeakEdgeWeight = Number.isFinite(options.maximumWeakEdgeWeight)
    ? Math.max(0, options.maximumWeakEdgeWeight)
    : 0.25;
  const pairKey = (left, right) => left < right
    ? left + ':' + right
    : right + ':' + left;
  const samePartition = (left, right) => {
    if (left.componentCount !== right.componentCount) return false;
    for (let first = 0; first < nodeIds.length; first += 1) {
      for (let second = first + 1; second < nodeIds.length; second += 1) {
        const sameBefore = left.componentByNode.get(nodeIds[first]) ===
          left.componentByNode.get(nodeIds[second]);
        const sameAfter = right.componentByNode.get(nodeIds[first]) ===
          right.componentByNode.get(nodeIds[second]);
        if (sameBefore !== sameAfter) return false;
      }
    }
    return true;
  };

  const retainedEdges = edges.slice();
  const beforeConnectivity = inspectRotationPoseGraph(nodeIds, retainedEdges);
  const residuals = (Array.isArray(optimizedGraph?.edgeResiduals)
    ? optimizedGraph.edgeResiduals
    : []).slice().sort((left, right) =>
      (Number(right?.residualDeg) || 0) - (Number(left?.residualDeg) || 0)
    );
  const removedEdges = [];

  for (const residual of residuals) {
    if (!Number.isFinite(residual?.residualDeg)) continue;
    const edgeIndex = retainedEdges.findIndex(edge =>
      pairKey(edge.fromIndex, edge.toIndex) === pairKey(residual.fromIndex, residual.toIndex)
    );
    if (edgeIndex < 0) continue;

    const edge = retainedEdges[edgeIndex];
    const weight = Number.isFinite(edge.weight) ? edge.weight : 1;
    const severe = residual.residualDeg >= severeResidualDeg;
    const weakAndInconsistent = residual.residualDeg >= residualThresholdDeg &&
      weight <= maximumWeakEdgeWeight;
    if (!severe && !weakAndInconsistent) continue;

    const proposedEdges = retainedEdges.filter((_, index) => index !== edgeIndex);
    const proposedConnectivity = inspectRotationPoseGraph(nodeIds, proposedEdges);
    if (!samePartition(beforeConnectivity, proposedConnectivity)) continue;

    retainedEdges.splice(edgeIndex, 1);
    removedEdges.push({
      fromIndex: edge.fromIndex,
      toIndex: edge.toIndex,
      kind: edge.kind || residual.kind || null,
      residualDeg: residual.residualDeg,
      initialResidualDeg: Number.isFinite(residual.initialResidualDeg)
        ? residual.initialResidualDeg
        : null,
      weight,
      reason: severe
        ? 'skrajnie niespójna krawędź pętli'
        : 'słaba i niespójna krawędź pętli'
    });
  }

  const afterConnectivity = inspectRotationPoseGraph(nodeIds, retainedEdges);
  return {
    edges: retainedEdges,
    removedEdges,
    beforeComponentCount: beforeConnectivity.componentCount,
    afterComponentCount: afterConnectivity.componentCount,
    beforeCycleRank: beforeConnectivity.cycleRank,
    afterCycleRank: afterConnectivity.cycleRank,
    residualThresholdDeg,
    severeResidualDeg,
    maximumWeakEdgeWeight
  };
}

/**
 * Validates a newly proposed visual edge against independent pose-graph
 * evidence. A cross-component bridge has no independent path yet, so its
 * optimized residual is not a loop-closure measurement and must not be used
 * to reject it. Bridges still need to pass local geometric feature quality;
 * once connected, later cycle-closing edges can validate the global geometry.
 */
export function assessPoseGraphCandidateConsistency(residualDeg, options = {}) {
  const maximumResidualDeg = Number.isFinite(options.maximumResidualDeg)
    ? Math.max(1, Math.min(90, options.maximumResidualDeg))
    : 20;

  if (options.crossesComponents === true) {
    return {
      accepted: true,
      checked: false,
      residualDeg: null,
      maximumResidualDeg,
      rejectionReason: null
    };
  }

  if (!Number.isFinite(residualDeg)) {
    return {
      accepted: false,
      checked: true,
      residualDeg: null,
      maximumResidualDeg,
      rejectionReason: 'brak wiarygodnej reszty globalnej'
    };
  }
  const normalizedResidualDeg = Math.max(0, residualDeg);
  const accepted = normalizedResidualDeg <= maximumResidualDeg;
  return {
    accepted,
    checked: true,
    residualDeg: normalizedResidualDeg,
    maximumResidualDeg,
    rejectionReason: accepted ? null : 'zbyt duża reszta po optymalizacji grafu'
  };
}

export function summarizePanoramaFrameMetadata(frameRecords) {
  const frames = Array.isArray(frameRecords) ? frameRecords : [];
  const frameNumber = (frame, index) =>
    Number.isInteger(frame?.index) ? frame.index + 1 : index + 1;
  const hasValidOrientation = frame => Boolean(
    frame?.orientation &&
    ['alpha', 'beta', 'gamma'].every(key => Number.isFinite(frame.orientation[key]))
  );
  const cameraFrames = frames.filter(frame =>
    frame?.cameraInfo && typeof frame.cameraInfo === 'object'
  );
  const imageDimensions = Array.from(new Set(frames
    .filter(frame => Number.isFinite(frame?.width) && frame.width > 0 &&
      Number.isFinite(frame?.height) && frame.height > 0)
    .map(frame => frame.width + '×' + frame.height)))
    .sort();

  return {
    frameCount: frames.length,
    orientationFrameCount: frames.filter(hasValidOrientation).length,
    missingOrientationFrameNumbers: frames
      .map((frame, index) => hasValidOrientation(frame) ? null : frameNumber(frame, index))
      .filter(Number.isInteger),
    cameraInfoFrameCount: cameraFrames.length,
    missingCameraInfoFrameNumbers: frames
      .map((frame, index) =>
        frame?.cameraInfo && typeof frame.cameraInfo === 'object'
          ? null
          : frameNumber(frame, index)
      )
      .filter(Number.isInteger),
    verifiedOneXCount: cameraFrames.filter(frame =>
      frame.cameraInfo.zoomOneXVerified === true
    ).length,
    rearCameraFrameCount: cameraFrames.filter(frame =>
      frame.cameraInfo.facingMode === 'environment'
    ).length,
    imageDimensions
  };
}

/**
 * Returns the largest post-optimization edge residuals for diagnostics.
 * The helper only copies summary fields and never changes graph edges.
 */
export function summarizePoseGraphEdgeResiduals(edgeResiduals, limit = 8) {
  const maximum = Number.isFinite(limit)
    ? Math.max(1, Math.min(50, Math.floor(limit)))
    : 8;
  const rows = (Array.isArray(edgeResiduals) ? edgeResiduals : [])
    .filter(item => item && Number.isFinite(item.residualDeg))
    .slice()
    .sort((left, right) => right.residualDeg - left.residualDeg);

  return {
    edgeCount: rows.length,
    worstEdges: rows.slice(0, maximum).map(item => ({
      fromFrame: Number.isFinite(item.fromIndex) ? item.fromIndex + 1 : item.fromIndex,
      toFrame: Number.isFinite(item.toIndex) ? item.toIndex + 1 : item.toIndex,
      kind: item.kind || null,
      residualDeg: item.residualDeg,
      initialResidualDeg: Number.isFinite(item.initialResidualDeg)
        ? item.initialResidualDeg
        : null,
      weight: Number.isFinite(item.weight) ? item.weight : null
    }))
  };
}

/**
 * Counts and ranks still-untried cross-component image pairs.
 * This makes an exhausted bridge-search budget distinguishable from a truly
 * exhausted candidate pool.
 */
export function summarizeRemainingBridgeCandidates(candidates, options = {}) {
  const minimumVisualMatchCount = Number.isFinite(options.minimumVisualMatchCount)
    ? Math.max(1, Math.floor(options.minimumVisualMatchCount))
    : 4;
  const limit = Number.isFinite(options.limit)
    ? Math.max(1, Math.min(50, Math.floor(options.limit)))
    : 12;
  const eligible = (Array.isArray(candidates) ? candidates : [])
    .filter(item => item && item.crossesComponents === true &&
      Number.isFinite(item.visualMatchCount) &&
      item.visualMatchCount >= minimumVisualMatchCount)
    .slice()
    .sort((left, right) =>
      (Number(right.visualScore) || 0) - (Number(left.visualScore) || 0) ||
      right.visualMatchCount - left.visualMatchCount ||
      (Number(left.angleDeg) || 0) - (Number(right.angleDeg) || 0)
    );

  return {
    candidateCount: eligible.length,
    candidates: eligible.slice(0, limit).map(item => ({
      fromIndex: item.fromIndex,
      toIndex: item.toIndex,
      angleDeg: Number.isFinite(item.angleDeg) ? item.angleDeg : null,
      visualMatchCount: item.visualMatchCount,
      visualSpatialCoverage: Number.isFinite(item.visualSpatialCoverage)
        ? item.visualSpatialCoverage
        : null,
      visualScore: Number.isFinite(item.visualScore) ? item.visualScore : null,
      componentPairKey: item.componentPairKey || null
    }))
  };
}

export function rotationAngularDifferenceDeg(left, right) {
  const relative = multiply3(transpose3(left), right);
  const trace = relative[0][0] + relative[1][1] + relative[2][2];
  return Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) * 180 / Math.PI;
}

function rotationLogVector(matrix) {
  const trace = matrix[0][0] + matrix[1][1] + matrix[2][2];
  const angle = Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2)));
  if (angle < 1e-8) {
    return [
      (matrix[2][1] - matrix[1][2]) / 2,
      (matrix[0][2] - matrix[2][0]) / 2,
      (matrix[1][0] - matrix[0][1]) / 2
    ];
  }
  if (Math.PI - angle < 1e-5) {
    const axis = normalize3([
      Math.sqrt(Math.max(0, (matrix[0][0] + 1) / 2)),
      Math.sqrt(Math.max(0, (matrix[1][1] + 1) / 2)),
      Math.sqrt(Math.max(0, (matrix[2][2] + 1) / 2))
    ]);
    if (!axis) throw new TypeError('Nie można wyznaczyć osi korekty domknięcia panoramy.');
    const signs = [
      matrix[2][1] - matrix[1][2],
      matrix[0][2] - matrix[2][0],
      matrix[1][0] - matrix[0][1]
    ];
    const dominant = Math.abs(axis[0]) >= Math.abs(axis[1]) && Math.abs(axis[0]) >= Math.abs(axis[2])
      ? 0
      : Math.abs(axis[1]) >= Math.abs(axis[2]) ? 1 : 2;
    if (signs[dominant] < 0) {
      return axis.map(value => -value * angle);
    }
    return axis.map(value => value * angle);
  }
  const scale = angle / (2 * Math.sin(angle));
  return [
    (matrix[2][1] - matrix[1][2]) * scale,
    (matrix[0][2] - matrix[2][0]) * scale,
    (matrix[1][0] - matrix[0][1]) * scale
  ];
}

function rotationPower(matrix, exponent) {
  return axisAngleMatrix(rotationLogVector(matrix).map(value => value * exponent));
}

/**
 * Distributes a measured 360-degree loop-closure error across the camera poses
 * while keeping the first pose fixed. Matrices map camera coordinates to world.
 */
export function distributeLoopClosureCorrection(cameraPoses, predictedStartPose) {
  if (!Array.isArray(cameraPoses) || cameraPoses.length < 2) {
    throw new TypeError('Domknięcie panoramy wymaga co najmniej dwóch pozycji aparatu.');
  }
  const validateMatrix = matrix => Array.isArray(matrix) &&
    matrix.length === 3 &&
    matrix.every(row => Array.isArray(row) && row.length === 3 &&
      row.every(Number.isFinite));
  if (!cameraPoses.every(validateMatrix) || !validateMatrix(predictedStartPose)) {
    throw new TypeError('Nieprawidłowa macierz obrotu przy korekcie domknięcia panoramy.');
  }

  const startPose = cameraPoses[0];
  const delta = multiply3(predictedStartPose, transpose3(startPose));
  const errorBeforeDeg = rotationAngularDifferenceDeg(
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    delta
  );
  const errorVector = rotationLogVector(delta);
  const correctedPoses = cameraPoses.map((pose, index) => {
    const fraction = index / (cameraPoses.length - 1);
    const correction = axisAngleMatrix(errorVector.map(value => -value * fraction));
    return multiply3(correction, pose);
  });
  const correctedPrediction = multiply3(
    rotationPower(delta, -1),
    predictedStartPose
  );
  const errorAfterDeg = rotationAngularDifferenceDeg(startPose, correctedPrediction);
  return {
    correctedPoses,
    errorBeforeDeg,
    errorAfterDeg,
    correctionPerStepDeg: errorBeforeDeg / (cameraPoses.length - 1)
  };
}




function poseGraphPairKey(firstIndex, secondIndex) {
  return firstIndex < secondIndex
    ? firstIndex + ':' + secondIndex
    : secondIndex + ':' + firstIndex;
}

export function inspectRotationPoseGraph(nodeIds, edges = []) {
  if (!Array.isArray(nodeIds) || nodeIds.length < 1) {
    throw new TypeError('Graf panoramy wymaga listy kadrów.');
  }
  const adjacency = new Map(nodeIds.map(id => [id, []]));
  for (const edge of edges) {
    if (!edge || !adjacency.has(edge.fromIndex) || !adjacency.has(edge.toIndex) ||
        edge.fromIndex === edge.toIndex) {
      throw new TypeError('Nieprawidłowa krawędź podczas analizy spójności grafu.');
    }
    adjacency.get(edge.fromIndex).push(edge.toIndex);
    adjacency.get(edge.toIndex).push(edge.fromIndex);
  }
  const unseen = new Set(nodeIds);
  const components = [];
  while (unseen.size) {
    const queue = [unseen.values().next().value];
    const component = [];
    unseen.delete(queue[0]);
    while (queue.length) {
      const current = queue.pop();
      component.push(current);
      for (const neighbor of adjacency.get(current)) {
        if (unseen.has(neighbor)) {
          unseen.delete(neighbor);
          queue.push(neighbor);
        }
      }
    }
    components.push(component);
  }
  const componentByNode = new Map();
  components.forEach((component, index) => {
    for (const id of component) componentByNode.set(id, index);
  });
  return {
    components,
    componentByNode,
    componentCount: components.length,
    cycleRank: Math.max(0, edges.length - nodeIds.length + components.length),
    componentSizes: components.map(component => component.length).sort((a, b) => b - a)
  };
}

export function selectPoseGraphCandidatePairs(initialPoses, acceptedEdges = [], attemptedPairs = [], options = {}) {
  if (!(initialPoses instanceof Map) || initialPoses.size < 2) {
    throw new TypeError('Dobór par wymaga co najmniej dwóch pozycji aparatu.');
  }
  const nodeIds = Array.from(initialPoses.keys());
  const connectivity = inspectRotationPoseGraph(nodeIds, acceptedEdges);
  const attemptedKeys = new Set(attemptedPairs.map(item =>
    poseGraphPairKey(item.fromIndex, item.toIndex)
  ));
  const acceptedKeys = new Set(acceptedEdges.map(item =>
    poseGraphPairKey(item.fromIndex, item.toIndex)
  ));
  const maximumAngle = Number.isFinite(options.maxCenterAngleDeg)
    ? Math.max(1, Math.min(180, options.maxCenterAngleDeg))
    : 88;
  const limit = Number.isFinite(options.limit)
    ? Math.max(1, Math.min(2000, Math.floor(options.limit)))
    : 160;
  const candidates = [];

  for (let first = 0; first < nodeIds.length; first += 1) {
    const firstId = nodeIds[first];
    const firstMatrix = initialPoses.get(firstId);
    if (!Array.isArray(firstMatrix) || firstMatrix.length !== 3 ||
        firstMatrix.some(row => !Array.isArray(row) || row.length !== 3)) continue;
    const firstForward = normalize3([
      firstMatrix[0][2], firstMatrix[1][2], firstMatrix[2][2]
    ]);
    for (let second = first + 1; second < nodeIds.length; second += 1) {
      const secondId = nodeIds[second];
      const key = poseGraphPairKey(firstId, secondId);
      if (attemptedKeys.has(key) || acceptedKeys.has(key)) continue;
      const secondMatrix = initialPoses.get(secondId);
      if (!Array.isArray(secondMatrix) || secondMatrix.length !== 3 ||
          secondMatrix.some(row => !Array.isArray(row) || row.length !== 3)) continue;
      const secondForward = normalize3([
        secondMatrix[0][2], secondMatrix[1][2], secondMatrix[2][2]
      ]);
      const angleDeg = Math.acos(Math.max(-1, Math.min(1,
        dot3(firstForward, secondForward)))) * 180 / Math.PI;
      if (!Number.isFinite(angleDeg) || angleDeg > maximumAngle) continue;
      const firstComponent = connectivity.componentByNode.get(firstId);
      const secondComponent = connectivity.componentByNode.get(secondId);
      const crossesComponents = firstComponent !== secondComponent;
      const componentPairKey = crossesComponents
        ? (firstComponent < secondComponent
            ? firstComponent + ':' + secondComponent
            : secondComponent + ':' + firstComponent)
        : null;
      candidates.push({
        fromIndex: firstId,
        toIndex: secondId,
        angleDeg,
        crossesComponents,
        componentPairKey
      });
    }
  }

  candidates.sort((left, right) =>
    Number(right.crossesComponents) - Number(left.crossesComponents) ||
    left.angleDeg - right.angleDeg ||
    left.fromIndex - right.fromIndex ||
    left.toIndex - right.toIndex
  );

  // Do not spend the bridge-search budget on many nearly identical attempts
  // between the same two disconnected groups. First test the best candidate
  // for every distinct component pair, then the second-best candidate for
  // each pair, and so on. This gives small/disconnected groups a fair chance
  // to connect before one promising-looking pair consumes the whole budget.
  const bridgeGroups = new Map();
  const loopCandidates = [];
  for (const candidate of candidates) {
    if (!candidate.crossesComponents) {
      loopCandidates.push(candidate);
      continue;
    }
    const group = bridgeGroups.get(candidate.componentPairKey) || [];
    group.push(candidate);
    bridgeGroups.set(candidate.componentPairKey, group);
  }

  const diversifiedBridges = [];
  let hasMoreBridgeCandidates = true;
  while (hasMoreBridgeCandidates) {
    hasMoreBridgeCandidates = false;
    for (const group of bridgeGroups.values()) {
      if (!group.length) continue;
      diversifiedBridges.push(group.shift());
      hasMoreBridgeCandidates = true;
    }
  }

  return {
    candidates: [...diversifiedBridges, ...loopCandidates].slice(0, limit),
    componentCount: connectivity.componentCount,
    cycleRank: connectivity.cycleRank,
    componentSizes: connectivity.componentSizes
  };
}

/**
 * Globally refines camera-to-world rotations from pairwise image constraints.
 * Each edge rotation maps rays from camera A to camera B:
 * C_B = C_A * transpose(R_AB).
 */
export function optimizeRotationPoseGraph(initialPoses, edges, options = {}) {
  if (!(initialPoses instanceof Map) || initialPoses.size < 2) {
    throw new TypeError('Graf panoramy wymaga co najmniej dwóch pozycji aparatu.');
  }
  if (!Array.isArray(edges)) {
    throw new TypeError('Połączenia grafu panoramy muszą być tablicą.');
  }

  const validateMatrix = matrix => Array.isArray(matrix) &&
    matrix.length === 3 &&
    matrix.every(row => Array.isArray(row) && row.length === 3 &&
      row.every(Number.isFinite));
  const cloneMatrix = matrix => matrix.map(row => [...row]);
  const nodes = Array.from(initialPoses.keys());
  for (const [id, matrix] of initialPoses) {
    if (!validateMatrix(matrix)) {
      throw new TypeError('Nieprawidłowa początkowa pozycja aparatu: ' + id + '.');
    }
  }

  const nodeSet = new Set(nodes);
  const adjacency = new Map(nodes.map(id => [id, []]));
  const validEdges = edges.map((edge, index) => {
    if (!edge || !nodeSet.has(edge.fromIndex) || !nodeSet.has(edge.toIndex) ||
        edge.fromIndex === edge.toIndex || !validateMatrix(edge.rotation)) {
      throw new TypeError('Nieprawidłowe połączenie grafu panoramy: ' + index + '.');
    }
    const weight = Number.isFinite(edge.weight) ? edge.weight : 1;
    if (weight <= 0) {
      throw new TypeError('Waga połączenia grafu panoramy musi być dodatnia.');
    }
    const normalized = { ...edge, weight };
    adjacency.get(edge.fromIndex).push(normalized);
    adjacency.get(edge.toIndex).push(normalized);
    return normalized;
  });

  const poses = new Map(nodes.map(id => [id, cloneMatrix(initialPoses.get(id))]));
  const priors = new Map(nodes.map(id => [id, cloneMatrix(initialPoses.get(id))]));
  const fixedNodes = new Set(
    Array.isArray(options.fixedNodeIds) ? options.fixedNodeIds : [nodes[0]]
  );
  for (const id of fixedNodes) {
    if (!nodeSet.has(id)) throw new TypeError('Nieznany stały węzeł grafu panoramy: ' + id + '.');
  }

  // With incomplete sensor metadata, nominal capture-plan poses are only
  // placeholders. Seed each connected component from its strongest visual
  // spanning tree so every tree edge is satisfied before loop optimization.
  // This avoids relying on dozens of small coordinate updates to rotate a
  // long chain of handheld frames away from arbitrary nominal bearings.
  const initializeFromEdges = options.initializeFromEdges === true;
  if (initializeFromEdges) {
    const connectivity = inspectRotationPoseGraph(nodes, validEdges);
    const sortedAdjacency = new Map(nodes.map(id => [
      id,
      [...adjacency.get(id)].sort((left, right) =>
        right.weight - left.weight ||
        left.fromIndex - right.fromIndex ||
        left.toIndex - right.toIndex
      )
    ]));

    for (const component of connectivity.components) {
      const componentSet = new Set(component);
      const root = nodes.find(id => fixedNodes.has(id) && componentSet.has(id)) ?? component[0];
      const visited = new Set([root]);
      const queue = [root];

      while (queue.length) {
        const current = queue.shift();
        const currentPose = poses.get(current);
        for (const edge of sortedAdjacency.get(current)) {
          const neighbor = edge.fromIndex === current ? edge.toIndex : edge.fromIndex;
          if (!componentSet.has(neighbor) || visited.has(neighbor) || fixedNodes.has(neighbor)) {
            continue;
          }
          const propagatedPose = edge.fromIndex === current
            ? multiply3(currentPose, transpose3(edge.rotation))
            : multiply3(currentPose, edge.rotation);
          poses.set(neighbor, propagatedPose);
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
  }

  const iterations = Number.isFinite(options.iterations)
    ? Math.max(1, Math.min(120, Math.floor(options.iterations)))
    : 48;
  const priorWeight = Number.isFinite(options.priorWeight)
    ? Math.max(0, Math.min(1, options.priorWeight))
    : 0.035;
  const huberDeltaRad = (Number.isFinite(options.huberDeltaDeg)
    ? Math.max(0.1, options.huberDeltaDeg)
    : 2.5) * Math.PI / 180;
  const damping = Number.isFinite(options.damping)
    ? Math.max(0.05, Math.min(1, options.damping))
    : 0.72;
  const maxUpdateRad = (Number.isFinite(options.maxUpdateDeg)
    ? Math.max(0.1, options.maxUpdateDeg)
    : 4) * Math.PI / 180;
  const convergenceRad = (Number.isFinite(options.convergenceDeg)
    ? Math.max(0.001, options.convergenceDeg)
    : 0.015) * Math.PI / 180;

  const vectorMagnitude = vector => Math.hypot(vector[0], vector[1], vector[2]);
  const robustWeight = residual => residual <= huberDeltaRad
    ? 1
    : huberDeltaRad / Math.max(residual, 1e-12);

  const edgeResidual = (edge, poseMap) => {
    const predictedTo = multiply3(poseMap.get(edge.fromIndex), transpose3(edge.rotation));
    return rotationAngularDifferenceDeg(predictedTo, poseMap.get(edge.toIndex));
  };
  const measureEdges = poseMap => validEdges.map(edge => ({
    kind: edge.kind || (edge.fromIndex + '→' + edge.toIndex),
    fromIndex: edge.fromIndex,
    toIndex: edge.toIndex,
    weight: edge.weight,
    residualDeg: edgeResidual(edge, poseMap)
  }));
  const summarizeResiduals = residuals => {
    if (!residuals.length) return { averageDeg: null, weightedAverageDeg: null, maxDeg: null };
    const totalWeight = residuals.reduce((sum, item) => sum + item.weight, 0);
    const totalWeighted = residuals.reduce((sum, item) => sum + item.residualDeg * item.weight, 0);
    return {
      averageDeg: residuals.reduce((sum, item) => sum + item.residualDeg, 0) / residuals.length,
      weightedAverageDeg: totalWeight ? totalWeighted / totalWeight : null,
      maxDeg: Math.max(...residuals.map(item => item.residualDeg))
    };
  };

  const beforeResiduals = measureEdges(poses);
  const before = summarizeResiduals(beforeResiduals);
  let completedIterations = 0;
  let converged = false;

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    let maximumUpdate = 0;

    for (const nodeId of nodes) {
      if (fixedNodes.has(nodeId)) continue;
      const current = poses.get(nodeId);
      const currentTranspose = transpose3(current);
      const correction = [0, 0, 0];
      let totalWeight = 0;

      for (const edge of adjacency.get(nodeId)) {
        const isFrom = edge.fromIndex === nodeId;
        const neighborId = isFrom ? edge.toIndex : edge.fromIndex;
        const neighborPose = poses.get(neighborId);
        const target = isFrom
          ? multiply3(neighborPose, edge.rotation)
          : multiply3(neighborPose, transpose3(edge.rotation));
        const delta = multiply3(target, currentTranspose);
        const errorVector = rotationLogVector(delta);
        const residual = vectorMagnitude(errorVector);
        const weight = edge.weight * robustWeight(residual);
        if (!weight) continue;
        correction[0] += errorVector[0] * weight;
        correction[1] += errorVector[1] * weight;
        correction[2] += errorVector[2] * weight;
        totalWeight += weight;
      }

      if (priorWeight > 0) {
        const priorDelta = multiply3(priors.get(nodeId), currentTranspose);
        const priorVector = rotationLogVector(priorDelta);
        const priorResidual = vectorMagnitude(priorVector);
        const weight = priorWeight * robustWeight(priorResidual);
        correction[0] += priorVector[0] * weight;
        correction[1] += priorVector[1] * weight;
        correction[2] += priorVector[2] * weight;
        totalWeight += weight;
      }

      if (!totalWeight) continue;
      let step = correction.map(value => value / totalWeight * damping);
      const magnitude = vectorMagnitude(step);
      if (magnitude > maxUpdateRad) {
        step = step.map(value => value * maxUpdateRad / magnitude);
      }
      const appliedMagnitude = vectorMagnitude(step);
      if (appliedMagnitude > 0) {
        poses.set(nodeId, multiply3(axisAngleMatrix(step), current));
        maximumUpdate = Math.max(maximumUpdate, appliedMagnitude);
      }
    }

    completedIterations = iteration + 1;
    if (maximumUpdate <= convergenceRad) {
      converged = true;
      break;
    }
  }

  const afterResiduals = measureEdges(poses);
  const after = summarizeResiduals(afterResiduals);

  const connectivity = inspectRotationPoseGraph(nodes, validEdges);

  return {
    poses,
    edgeResiduals: afterResiduals.map((item, index) => ({
      ...item,
      initialResidualDeg: beforeResiduals[index].residualDeg
    })),
    diagnostics: {
      nodeCount: nodes.length,
      edgeCount: validEdges.length,
      connectedComponents: connectivity.componentCount,
      cycleRank: connectivity.cycleRank,
      componentSizes: connectivity.componentSizes,
      components: connectivity.components.map(component => [...component]),
      iterations: completedIterations,
      converged,
      initializedFromEdges: initializeFromEdges,
      averageResidualBeforeDeg: before.averageDeg,
      averageResidualAfterDeg: after.averageDeg,
      weightedResidualBeforeDeg: before.weightedAverageDeg,
      weightedResidualAfterDeg: after.weightedAverageDeg,
      maxResidualAfterDeg: after.maxDeg
    }
  };
}
