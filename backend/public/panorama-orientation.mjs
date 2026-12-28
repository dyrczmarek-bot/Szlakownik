const DEG = Math.PI / 180;

function multiplyMatrices(left, right) {
  return left.map((row, rowIndex) =>
    row.map((_, columnIndex) =>
      row.reduce((sum, value, index) => sum + value * right[index][columnIndex], 0)
    )
  );
}

function transpose(matrix) {
  return matrix[0].map((_, columnIndex) => matrix.map(row => row[columnIndex]));
}

function normalizeVector(vector) {
  const magnitude = Math.hypot(...vector);
  if (!Number.isFinite(magnitude) || magnitude < 1e-9) {
    throw new TypeError('Nieprawidłowy wektor kierunku.');
  }
  return vector.map(value => value / magnitude);
}

export function normalizeOrientation(event) {
  if ([event?.alpha, event?.beta, event?.gamma].some(value =>
    value === null || value === undefined || !Number.isFinite(Number(value))
  )) {
    throw new TypeError('Brakuje pełnych danych orientacji telefonu.');
  }
  const alpha = Number(event.alpha);
  const beta = Number(event.beta);
  const gamma = Number(event.gamma);
  if (![alpha, beta, gamma].every(Number.isFinite)) {
    throw new TypeError('Brakuje pełnych danych orientacji telefonu.');
  }
  return { alpha, beta, gamma };
}

// DeviceOrientation uses rotations around Z, then X, then Y.
// The matrix maps a vector from the phone's local frame into the
// absolute reference frame supplied by the browser.
export function orientationMatrix(orientation) {
  const { alpha, beta, gamma } = normalizeOrientation(orientation);
  const a = alpha * DEG;
  const b = beta * DEG;
  const g = gamma * DEG;
  const ca = Math.cos(a), sa = Math.sin(a);
  const cb = Math.cos(b), sb = Math.sin(b);
  const cg = Math.cos(g), sg = Math.sin(g);

  const rz = [
    [ca, -sa, 0],
    [sa, ca, 0],
    [0, 0, 1]
  ];
  const rx = [
    [1, 0, 0],
    [0, cb, -sb],
    [0, sb, cb]
  ];
  const ry = [
    [cg, 0, sg],
    [0, 1, 0],
    [-sg, 0, cg]
  ];
  return multiplyMatrices(multiplyMatrices(rz, rx), ry);
}

function multiplyMatrixVector(matrix, vector) {
  return matrix.map(row => row.reduce((sum, value, index) => sum + value * vector[index], 0));
}

// Absolute DeviceOrientation readings use the Earth's ENU frame:
// X = east, Y = north, Z = up. Build each target in that world frame,
// not in the phone's slightly tilted local plane. This keeps every point
// in a row at exactly the same elevation while azimuth changes.
export function createTargetWorldVector(referenceOrientation, yawOffsetDeg = 30, elevationDeg = 0) {
  if (!Number.isFinite(yawOffsetDeg) || !Number.isFinite(elevationDeg) ||
      Math.abs(elevationDeg) >= 90) {
    throw new TypeError('Nieprawidłowy kąt poziomy lub pionowy celu.');
  }

  const deviceToEarth = orientationMatrix(referenceOrientation);
  const forwardEarth = multiplyMatrixVector(deviceToEarth, [0, 0, -1]);
  const horizontalForward = normalizeVector([forwardEarth[0], forwardEarth[1], 0]);

  // A positive yaw offset moves the target to the phone's right.
  // In ENU coordinates: right = forward × up.
  const rightEarth = normalizeVector([
    horizontalForward[1],
    -horizontalForward[0],
    0
  ]);

  const yaw = yawOffsetDeg * DEG;
  const elevation = elevationDeg * DEG;
  const horizontalDirection = [
    horizontalForward[0] * Math.cos(yaw) + rightEarth[0] * Math.sin(yaw),
    horizontalForward[1] * Math.cos(yaw) + rightEarth[1] * Math.sin(yaw),
    0
  ];

  return normalizeVector([
    horizontalDirection[0] * Math.cos(elevation),
    horizontalDirection[1] * Math.cos(elevation),
    Math.sin(elevation)
  ]);
}

export function projectTargetToViewport(targetWorldVector, currentOrientation, width, height, horizontalFovDeg = 68) {
  if (!Array.isArray(targetWorldVector) || targetWorldVector.length !== 3 ||
      !targetWorldVector.every(Number.isFinite)) {
    throw new TypeError('Nieprawidłowy kierunek celu.');
  }
  if (![width, height, horizontalFovDeg].every(Number.isFinite) ||
      width <= 0 || height <= 0 || horizontalFovDeg <= 1 || horizontalFovDeg >= 170) {
    throw new TypeError('Nieprawidłowy rozmiar podglądu lub pole widzenia.');
  }

  const cameraVector = multiplyMatrixVector(
    transpose(orientationMatrix(currentOrientation)),
    normalizeVector(targetWorldVector)
  );
  const depth = -cameraVector[2];
  const inFront = depth > 0.02;
  const focalLength = (width / 2) / Math.tan((horizontalFovDeg * DEG) / 2);
  const safeDepth = Math.max(0.02, depth);
  const x = width / 2 + (cameraVector[0] / safeDepth) * focalLength;
  const y = height / 2 - (cameraVector[1] / safeDepth) * focalLength;
  const forwardDot = Math.max(-1, Math.min(1, -cameraVector[2]));
  const angularErrorDeg = Math.acos(forwardDot) / DEG;

  return {
    x,
    y,
    inFront,
    angularErrorDeg,
    cameraVector
  };
}

export function wrapAngleDelta(value, origin) {
  if (!Number.isFinite(value) || !Number.isFinite(origin)) return null;
  return ((value - origin + 540) % 360) - 180;
}
