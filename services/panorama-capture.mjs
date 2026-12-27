const PANORAMA_DB_NAME = 'szlakownik_panorama_360_v1';
const PANORAMA_DB_VERSION = 1;

const RINGS = [
  {
    key: 'horizon',
    label: 'Poziom — dookoła',
    tilt: 0,
    instruction: 'Trzymaj telefon pionowo, obiektywem na wysokości oczu. Obracaj całe ciało w miejscu.'
  },
  {
    key: 'upper',
    label: 'Górny rząd',
    tilt: 45,
    instruction: 'Skieruj obiektyw około 45° w górę. Pozostań w tym samym miejscu.'
  },
  {
    key: 'lower',
    label: 'Dolny rząd',
    tilt: -45,
    instruction: 'Skieruj obiektyw około 45° w dół. Nie przesuwaj stóp.'
  }
];

function buildPlan() {
  const result = [];
  for (const ring of RINGS) {
    for (let step = 0; step < 12; step += 1) {
      const bearing = step * 30;
      result.push(Object.freeze({
        index: result.length,
        ring: ring.key,
        ringLabel: ring.label,
        tilt: ring.tilt,
        bearing,
        directionLabel: step === 0
          ? 'Kierunek początkowy'
          : 'Obróć się o około 30°',
        instruction: ring.instruction
      }));
    }
  }
  result.push(Object.freeze({
    index: result.length,
    ring: 'zenith',
    ringLabel: 'Ujęcie w górę',
    tilt: 90,
    bearing: null,
    directionLabel: 'Zenit',
    instruction: 'Nie zmieniając miejsca, skieruj obiektyw pionowo w górę.'
  }));
  result.push(Object.freeze({
    index: result.length,
    ring: 'nadir',
    ringLabel: 'Ujęcie w dół',
    tilt: -90,
    bearing: null,
    directionLabel: 'Nadir',
    instruction: 'Nie zmieniając miejsca, skieruj obiektyw pionowo w dół.'
  }));
  return Object.freeze(result);
}

export const PANORAMA_CAPTURE_PLAN = buildPlan();

export function normalizePanoramaContext(context = {}) {
  const latitude = Number(context.latitude ?? context.lat);
  const longitude = Number(context.longitude ?? context.lng);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new TypeError('Brakuje prawidłowej szerokości GPS.');
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new TypeError('Brakuje prawidłowej długości GPS.');
  }
  const accuracyValue = context.accuracyM ?? context.accuracy;
  const accuracyM = accuracyValue == null ? null : Number(accuracyValue);
  if (accuracyM !== null && (!Number.isFinite(accuracyM) || accuracyM < 0)) {
    throw new TypeError('Dokładność GPS jest nieprawidłowa.');
  }
  return {
    latitude,
    longitude,
    accuracyM,
    capturedAt: Number.isFinite(Number(context.capturedAt)) ? Number(context.capturedAt) : Date.now(),
    captureMode: 'pedestrian',
    locationSource: 'navigation-gps-before-camera'
  };
}

function openPanoramaDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('Ta przeglądarka nie udostępnia lokalnej bazy panoram.'));
      return;
    }
    const request = indexedDB.open(PANORAMA_DB_NAME, PANORAMA_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('frames')) {
        const frames = db.createObjectStore('frames', { keyPath: ['sessionId', 'index'] });
        frames.createIndex('bySession', 'sessionId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Nie udało się otworzyć lokalnej bazy panoram.'));
    request.onblocked = () => reject(new Error('Lokalna baza panoram jest zablokowana przez inną kartę.'));
  });
}

function waitForTransaction(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Nie udało się zapisać panoramy.'));
    transaction.onabort = () => reject(transaction.error || new Error('Zapis panoramy został przerwany.'));
  });
}

function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'pano-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

export async function createLocalPanoramaSession(context) {
  const gps = normalizePanoramaContext(context);
  const session = {
    id: makeId(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    status: 'capturing',
    planVersion: 'pano-38-v1',
    totalFrames: PANORAMA_CAPTURE_PLAN.length,
    frameCount: 0,
    capturedIndices: [],
    gps
  };
  const db = await openPanoramaDatabase();
  try {
    const transaction = db.transaction('sessions', 'readwrite');
    transaction.objectStore('sessions').put(session);
    await waitForTransaction(transaction);
    return session;
  } finally {
    db.close();
  }
}

export async function saveLocalPanoramaFrame(sessionId, index, blob, metadata = {}) {
  if (typeof sessionId !== 'string' || !sessionId) throw new TypeError('Brakuje identyfikatora serii.');
  if (!Number.isInteger(index) || index < 0 || index >= PANORAMA_CAPTURE_PLAN.length) {
    throw new RangeError('Numer ujęcia panoramy jest nieprawidłowy.');
  }
  if (!(blob instanceof Blob) || blob.size <= 0 || blob.type !== 'image/jpeg') {
    throw new TypeError('Ujęcie panoramy musi być zapisane jako JPEG.');
  }
  const db = await openPanoramaDatabase();
  try {
    const transaction = db.transaction(['sessions', 'frames'], 'readwrite');
    const sessions = transaction.objectStore('sessions');
    const frames = transaction.objectStore('frames');
    frames.put({
      sessionId,
      index,
      blob,
      capturedAt: Date.now(),
      width: Number(metadata.width) || null,
      height: Number(metadata.height) || null,
      byteSize: blob.size,
      mimeType: 'image/jpeg'
    });
    const sessionRequest = sessions.get(sessionId);
    sessionRequest.onsuccess = () => {
      const session = sessionRequest.result;
      if (!session) {
        try { transaction.abort(); } catch (_) {}
        return;
      }
      const indices = new Set(Array.isArray(session.capturedIndices) ? session.capturedIndices : []);
      indices.add(index);
      session.capturedIndices = [...indices].sort((a, b) => a - b);
      session.frameCount = session.capturedIndices.length;
      session.updatedAt = Date.now();
      sessions.put(session);
    };
    await waitForTransaction(transaction);
    return true;
  } finally {
    db.close();
  }
}

export async function listLocalPanoramaFrames(sessionId) {
  const db = await openPanoramaDatabase();
  try {
    const transaction = db.transaction('frames', 'readonly');
    const request = transaction.objectStore('frames').index('bySession').getAll(sessionId);
    const frames = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error || new Error('Nie udało się odczytać ujęć panoramy.'));
    });
    return frames.sort((a, b) => a.index - b.index);
  } finally {
    db.close();
  }
}

export async function listLocalPanoramaSessions() {
  const db = await openPanoramaDatabase();
  try {
    const transaction = db.transaction('sessions', 'readonly');
    const request = transaction.objectStore('sessions').getAll();
    const sessions = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error || new Error('Nie udało się odczytać zapisanych serii.'));
    });
    return sessions.sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
  } finally {
    db.close();
  }
}

export async function updateLocalPanoramaSession(sessionId, patch = {}) {
  const db = await openPanoramaDatabase();
  try {
    const transaction = db.transaction('sessions', 'readwrite');
    const store = transaction.objectStore('sessions');
    const request = store.get(sessionId);
    request.onsuccess = () => {
      const current = request.result;
      if (current) store.put({ ...current, ...patch, updatedAt: Date.now() });
    };
    await waitForTransaction(transaction);
  } finally {
    db.close();
  }
}

export async function deleteLocalPanoramaSession(sessionId) {
  const db = await openPanoramaDatabase();
  try {
    const transaction = db.transaction(['sessions', 'frames'], 'readwrite');
    transaction.objectStore('sessions').delete(sessionId);
    const index = transaction.objectStore('frames').index('bySession');
    const cursorRequest = index.openCursor(IDBKeyRange.only(sessionId));
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    await waitForTransaction(transaction);
  } finally {
    db.close();
  }
}

export async function captureVideoFrameAsJpeg(video, options = {}) {
  if (!video || !Number.isFinite(video.videoWidth) || video.videoWidth <= 0 ||
      !Number.isFinite(video.videoHeight) || video.videoHeight <= 0) {
    throw new Error('Aparat nie jest jeszcze gotowy. Poczekaj na obraz z kamery.');
  }
  const maxSide = Math.max(800, Math.min(2400, Number(options.maxSide) || 1800));
  const quality = Math.max(0.65, Math.min(0.95, Number(options.quality) || 0.88));
  const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Nie udało się przygotować obrazu z aparatu.');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(video, 0, 0, width, height);
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(value => value ? resolve(value) : reject(new Error('Nie udało się zapisać ujęcia JPEG.')), 'image/jpeg', quality);
  });
  canvas.width = 0;
  canvas.height = 0;
  if (!blob.size) throw new Error('Aparat zwrócił pusty obraz.');
  return { blob, width, height };
}
