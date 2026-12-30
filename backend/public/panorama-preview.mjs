import {
  createTargetWorldVector,
  normalizeOrientation,
  projectTargetToViewport
} from './panorama-orientation.mjs';

const DB_NAME = 'szlakownik_panorama_camera_test_v1';
const DB_VERSION = 1;
const TOTAL_FRAMES = 38;
const RINGS = [
  { key: 'horizon', label: 'Rząd poziomy', tilt: 0, instruction: 'Trzymaj telefon pionowo, obiektywem na wysokości oczu. Obracaj się wokół własnej osi.' },
  { key: 'lower', label: 'Dolny rząd', tilt: -45, instruction: 'Nakieruj aparat około 45° w dół. Pozostań w tym samym miejscu i obracaj się wokół własnej osi.' },
  { key: 'upper', label: 'Górny rząd', tilt: 45, instruction: 'Nakieruj aparat około 45° w górę. Pozostań w tym samym miejscu i obracaj się wokół własnej osi.' }
];
const PLAN = [];
for (const ring of RINGS) {
  for (let step = 0; step < 12; step += 1) {
    PLAN.push({
      index: PLAN.length,
      ring: ring.key,
      label: ring.label,
      bearing: step * 30,
      instruction: ring.instruction
    });
  }
}
PLAN.push({
  index: 36, ring: 'zenith', label: 'Ujęcie pionowo w górę',
  bearing: null, instruction: 'Nie zmieniając miejsca, skieruj obiektyw pionowo w górę.'
});
PLAN.push({
  index: 37, ring: 'nadir', label: 'Ujęcie pionowo w dół',
  bearing: null, instruction: 'Nie zmieniając miejsca, skieruj obiektyw pionowo w dół.'
});

const $ = id => document.getElementById(id);
const sessionStatus = $('sessionStatus');
const sessionPanel = $('sessionPanel');
const sessionList = $('sessionList');
const newSessionButton = $('newSessionButton');
const capturePanel = $('capturePanel');
const captureProgress = $('captureProgress');
const captureRing = $('captureRing');
const captureInstruction = $('captureInstruction');
const captureStatus = $('captureStatus');
const cameraStage = $('cameraStage');
const video = $('cameraVideo');
const startCameraButton = $('startCameraButton');
const captureButton = $('captureButton');
const reviewButton = $('reviewButton');
const leaveCaptureButton = $('leaveCaptureButton');
const reviewPanel = $('reviewPanel');
const reviewSummary = $('reviewSummary');
const reviewGrid = $('reviewGrid');
const finishButton = $('finishButton');
const reviewBackButton = $('reviewBackButton');
const reviewStatus = $('reviewStatus');


const qualityPanel = document.createElement('section');
qualityPanel.className = 'panel';
qualityPanel.style.marginTop = '14px';
const qualityHeading = document.createElement('h2');
qualityHeading.textContent = 'Kontrola jakości 38 zdjęć';
const qualityHelp = document.createElement('p');
qualityHelp.className = 'note';
qualityHelp.textContent = 'Lokalna, tylko do odczytu kontrola plików przed składaniem panoramy. Nie zmienia zdjęć i niczego nie wysyła.';
const qualityButton = document.createElement('button');
qualityButton.type = 'button';
qualityButton.textContent = 'Sprawdź jakość zdjęć';
qualityButton.disabled = true;
const qualityOutput = document.createElement('pre');
qualityOutput.className = 'status';
qualityOutput.setAttribute('role', 'status');
qualityOutput.setAttribute('aria-live', 'polite');
qualityOutput.textContent = 'Kontrola będzie dostępna po otwarciu kompletnej serii 38 ujęć.';
qualityPanel.append(qualityHeading, qualityHelp, qualityButton, qualityOutput);
reviewGrid.after(qualityPanel);


const orientationPanel = document.createElement('section');
orientationPanel.className = 'panel';
const orientationHeading = document.createElement('h2');
orientationHeading.textContent = 'Sprawdzenie czujników ruchu telefonu';
const orientationHelp = document.createElement('p');
orientationHelp.className = 'note';
orientationHelp.textContent = 'To jest bezpieczny test odczytu kierunku i pochylenia. Nie robi zdjęć, nie zapisuje lokalizacji i niczego nie wysyła. Najpierw uruchom odczyt, potem ustaw punkt odniesienia i delikatnie nakieruj telefon w lewo, prawo, górę i dół.';
const orientationOutput = document.createElement('pre');
orientationOutput.className = 'status';
orientationOutput.setAttribute('role', 'status');
orientationOutput.setAttribute('aria-live', 'polite');
orientationOutput.textContent = 'Czujniki nie zostały jeszcze uruchomione.';
const orientationMessage = document.createElement('p');
orientationMessage.className = 'note';
orientationMessage.textContent = 'Ten test sprawdzi, czy Chrome udostępnia kąty potrzebne do prowadzenia aparatu po punktach.';
const orientationActions = document.createElement('div');
orientationActions.className = 'actions';
const orientationStartButton = document.createElement('button');
orientationStartButton.type = 'button';
orientationStartButton.className = 'primary';
orientationStartButton.textContent = 'Uruchom test czujników';
const orientationCalibrateButton = document.createElement('button');
orientationCalibrateButton.type = 'button';
orientationCalibrateButton.textContent = 'Ustaw punkt odniesienia';
orientationCalibrateButton.disabled = true;
const orientationStopButton = document.createElement('button');
orientationStopButton.type = 'button';
orientationStopButton.textContent = 'Zatrzymaj test';
orientationStopButton.disabled = true;
orientationActions.append(orientationStartButton, orientationCalibrateButton, orientationStopButton);
orientationPanel.append(orientationHeading, orientationHelp, orientationOutput, orientationMessage, orientationActions);
const sessionActions = sessionPanel.querySelector('.actions');
sessionPanel.insertBefore(orientationPanel, sessionActions || null);

let orientationListening = false;
let orientationBaseline = null;
let latestOrientation = null;
let orientationEventCount = 0;

function wrappedAngleDelta(value, origin) {
  if (!Number.isFinite(value) || !Number.isFinite(origin)) return null;
  return ((value - origin + 540) % 360) - 180;
}

function formatAngle(value) {
  return Number.isFinite(value) ? value.toFixed(1) + '°' : 'brak danych';
}

function renderOrientationReadout(eventType, absolute) {
  if (!latestOrientation) return;
  const sample = latestOrientation;
  const lines = [
    'Kierunek (alpha): ' + formatAngle(sample.alpha),
    'Pochylenie przód/tył (beta): ' + formatAngle(sample.beta),
    'Przechył boczny (gamma): ' + formatAngle(sample.gamma),
    'Źródło: ' + eventType + (absolute ? ' — odczyt absolutny' : ' — odczyt względny lub bez potwierdzenia'),
    'Liczba odczytów: ' + orientationEventCount
  ];
  if (orientationBaseline) {
    lines.push('');
    lines.push('Zmiana względem punktu odniesienia:');
    lines.push('Kierunek: ' + formatAngle(wrappedAngleDelta(sample.alpha, orientationBaseline.alpha)));
    lines.push('Pochylenie przód/tył: ' + formatAngle(wrappedAngleDelta(sample.beta, orientationBaseline.beta)));
    lines.push('Przechył boczny: ' + formatAngle(wrappedAngleDelta(sample.gamma, orientationBaseline.gamma)));
  }
  orientationOutput.textContent = lines.join('\n');
  orientationCalibrateButton.disabled = false;
  orientationMessage.textContent = Number.isFinite(sample.alpha)
    ? 'Chrome przekazuje kierunek alpha. Porusz delikatnie telefonem i sprawdź, czy wartości zmieniają się płynnie.'
    : 'Czujniki przekazują część danych, ale brakuje kierunku alpha. Do automatycznego celowania potrzebujemy wiarygodnego odczytu kierunku.';
}

function handleOrientation(event) {
  const sample = {
    alpha: Number.isFinite(event.alpha) ? event.alpha : null,
    beta: Number.isFinite(event.beta) ? event.beta : null,
    gamma: Number.isFinite(event.gamma) ? event.gamma : null
  };
  if (sample.alpha === null && sample.beta === null && sample.gamma === null) return;
  latestOrientation = sample;
  orientationEventCount += 1;
  const absolute = event.absolute === true || event.type === 'deviceorientationabsolute';
  renderOrientationReadout(event.type || 'deviceorientation', absolute);
}

async function startOrientationDiagnostics() {
  if (orientationListening) return;
  try {
    if (typeof window.DeviceOrientationEvent === 'undefined') {
      throw new Error('Ta przeglądarka nie udostępnia czujników orientacji urządzenia.');
    }
    const requestPermission = window.DeviceOrientationEvent.requestPermission;
    if (typeof requestPermission === 'function') {
      const permission = await requestPermission.call(window.DeviceOrientationEvent);
      if (permission !== 'granted') {
        throw new Error('Nie przyznano zgody na odczyt czujników ruchu.');
      }
    }
    latestOrientation = null;
    orientationBaseline = null;
    orientationEventCount = 0;
    window.addEventListener('deviceorientation', handleOrientation, true);
    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
    orientationListening = true;
    orientationStartButton.disabled = true;
    orientationStopButton.disabled = false;
    orientationCalibrateButton.disabled = true;
    orientationOutput.textContent = 'Oczekuję na dane z czujników telefonu…';
    orientationMessage.textContent = 'Trzymaj telefon pionowo i delikatnie nim porusz.';
  } catch (error) {
    orientationMessage.textContent = error?.message || 'Nie udało się uruchomić czujników.';
    orientationOutput.textContent = 'Test czujników nie został uruchomiony.';
  }
}

function stopOrientationDiagnostics() {
  if (orientationListening) {
    window.removeEventListener('deviceorientation', handleOrientation, true);
    window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
  }
  orientationListening = false;
  orientationStartButton.disabled = false;
  orientationStopButton.disabled = true;
  orientationCalibrateButton.disabled = true;
  orientationMessage.textContent = 'Test czujników zatrzymany.';
}

orientationStartButton.addEventListener('click', startOrientationDiagnostics);
orientationCalibrateButton.addEventListener('click', () => {
  if (!latestOrientation) return;
  orientationBaseline = { ...latestOrientation };
  renderOrientationReadout('punkt odniesienia ustawiony', false);
  orientationMessage.textContent = 'Punkt odniesienia zapisany tylko w pamięci tej karty. Delikatnie zmieniaj kierunek telefonu; obserwujemy różnicę kątów.';
});
orientationStopButton.addEventListener('click', stopOrientationDiagnostics);

let cameraStream = null;
let currentSession = null;
let currentIndex = 0;
let retakeIndex = null;
let previewUrls = [];
let cameraStarting = false;
let latestCaptureOrientation = null;
let captureOrientationSource = null;
let referenceOrientation = null;
let targetWorldVector = null;
let alignedSince = null;
let alignmentTimer = 0;
let guidanceAnimationFrame = 0;
let captureInProgress = false;
let orientationListenersActive = false;

function setStatus(node, message, state = 'info') {
  node.textContent = message;
  node.dataset.state = state;
}

// The capture screen reuses the same absolute-orientation geometry as the
// guided-point prototype. The 38-frame plan itself remains unchanged.
const captureGuidancePanel = document.createElement('section');
captureGuidancePanel.className = 'panel';
captureGuidancePanel.style.marginTop = '10px';
const captureCalibrationButton = document.createElement('button');
captureCalibrationButton.type = 'button';
captureCalibrationButton.textContent = 'Ustaw kierunek początkowy';
captureCalibrationButton.disabled = true;
captureCalibrationButton.style.width = '100%';
const captureGuidanceStatus = document.createElement('div');
captureGuidanceStatus.className = 'status';
captureGuidanceStatus.setAttribute('role', 'status');
captureGuidanceStatus.setAttribute('aria-live', 'polite');
captureGuidanceStatus.textContent = 'Uruchom aparat i czujniki, a następnie ustaw kierunek początkowy.';
const captureGuidanceHelp = document.createElement('p');
captureGuidanceHelp.className = 'note';
captureGuidanceHelp.textContent = 'Znacznik prowadzi do kolejnego ujęcia. Zdjęcie wykona się automatycznie po ustabilizowaniu celu przez chwilę. Pole widzenia jest szacowane.';
captureGuidancePanel.append(captureCalibrationButton, captureGuidanceStatus, captureGuidanceHelp);
capturePanel.insertBefore(captureGuidancePanel, captureActionsAfterStatus());

function captureActionsAfterStatus() {
  return captureStatus.nextSibling;
}

// Draw an always-visible centre reticle and a movable target marker over the
// exact camera preview bounds.
cameraStage.style.position = 'relative';
cameraStage.style.overflow = 'hidden';
cameraStage.style.background = '#07170f';
video.style.display = 'block';
video.style.width = '100%';
video.style.height = '100%';
video.style.objectFit = 'contain';
const centreReticle = document.createElement('div');
Object.assign(centreReticle.style, {
  position: 'absolute', left: '50%', top: '50%', width: '42px', height: '42px',
  transform: 'translate(-50%, -50%)', border: '2px solid rgba(255,255,255,.95)',
  borderRadius: '50%', boxShadow: '0 0 0 1px rgba(0,0,0,.55)', pointerEvents: 'none'
});
const reticleVertical = document.createElement('div');
Object.assign(reticleVertical.style, {
  position: 'absolute', left: '19px', top: '-10px', width: '2px', height: '58px',
  background: '#fff', boxShadow: '0 0 2px #000'
});
const reticleHorizontal = document.createElement('div');
Object.assign(reticleHorizontal.style, {
  position: 'absolute', left: '-10px', top: '19px', width: '58px', height: '2px',
  background: '#fff', boxShadow: '0 0 2px #000'
});
centreReticle.append(reticleVertical, reticleHorizontal);
const captureTargetMarker = document.createElement('div');
Object.assign(captureTargetMarker.style, {
  position: 'absolute', left: '50%', top: '50%', width: '48px', height: '48px',
  transform: 'translate(-50%, -50%)', border: '3px solid #ffdc52', borderRadius: '50%',
  background: '#ffdc5230', boxShadow: '0 0 0 3px #07170f88, 0 0 18px #ffdc52',
  pointerEvents: 'none', display: 'none'
});
const targetVertical = document.createElement('div');
Object.assign(targetVertical.style, {
  position: 'absolute', left: '19px', top: '-12px', width: '2px', height: '66px', background: '#ffdc52'
});
const targetHorizontal = document.createElement('div');
Object.assign(targetHorizontal.style, {
  position: 'absolute', left: '-12px', top: '19px', width: '66px', height: '2px', background: '#ffdc52'
});
captureTargetMarker.append(targetVertical, targetHorizontal);
const captureTargetLabel = document.createElement('div');
Object.assign(captureTargetLabel.style, {
  position: 'absolute', left: '50%', top: 'calc(50% + 34px)', transform: 'translateX(-50%)',
  padding: '4px 9px', borderRadius: '99px', background: '#07170fe8', color: '#fff',
  fontSize: '12px', lineHeight: '1.3', fontWeight: '800', whiteSpace: 'nowrap',
  pointerEvents: 'none', display: 'none'
});
captureTargetLabel.textContent = 'NAKIERUJ DO ŚRODKA';
cameraStage.append(centreReticle, captureTargetMarker, captureTargetLabel);
startCameraButton.textContent = 'Uruchom tylny aparat i czujniki';
captureButton.hidden = true;
captureCalibrationButton.addEventListener('click', calibrateCaptureDirection);

function makeId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'camera-test-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('frames')) {
        const store = db.createObjectStore('frames', { keyPath: ['sessionId', 'index'] });
        store.createIndex('bySession', 'sessionId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Nie udało się otworzyć lokalnej pamięci testu.'));
    request.onblocked = () => reject(new Error('Lokalna pamięć testu jest zajęta przez inną kartę.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('Nie udało się zapisać danych testowych.'));
    transaction.onabort = () => reject(transaction.error || new Error('Zapis testowy został przerwany.'));
  });
}

async function listSessions() {
  const db = await openDatabase();
  try {
    const tx = db.transaction('sessions', 'readonly');
    const request = tx.objectStore('sessions').getAll();
    const rows = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error || new Error('Nie udało się odczytać serii.'));
    });
    return rows.sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt));
  } finally {
    db.close();
  }
}

async function listFrames(sessionId) {
  const db = await openDatabase();
  try {
    const tx = db.transaction('frames', 'readonly');
    const request = tx.objectStore('frames').index('bySession').getAll(sessionId);
    const rows = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error || new Error('Nie udało się odczytać ujęć.'));
    });
    return rows.sort((a, b) => a.index - b.index);
  } finally {
    db.close();
  }
}

async function createSession() {
  const session = {
    id: makeId(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    status: 'capturing',
    planVersion: 'camera-test-38-v1',
    totalFrames: TOTAL_FRAMES,
    frameCount: 0,
    referenceOrientation: null
  };
  const db = await openDatabase();
  try {
    const tx = db.transaction('sessions', 'readwrite');
    tx.objectStore('sessions').put(session);
    await transactionDone(tx);
    return session;
  } finally {
    db.close();
  }
}

async function saveFrame(sessionId, index, blob, width, height) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['sessions', 'frames'], 'readwrite');
    const sessions = tx.objectStore('sessions');
    const frames = tx.objectStore('frames');
    frames.put({
      sessionId, index, blob, width, height,
      byteSize: blob.size,
      mimeType: 'image/jpeg',
      capturedAt: Date.now()
    });
    const countRequest = frames.index('bySession').getAllKeys(sessionId);
    countRequest.onsuccess = () => {
      const request = sessions.get(sessionId);
      request.onsuccess = () => {
        const session = request.result;
        if (!session) {
          try { tx.abort(); } catch (_) {}
          return;
        }
        const updated = {
          ...session,
          frameCount: countRequest.result.length,
          updatedAt: Date.now()
        };
        sessions.put(updated);
      };
    };
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

async function updateSession(sessionId, changes) {
  const db = await openDatabase();
  try {
    const tx = db.transaction('sessions', 'readwrite');
    const store = tx.objectStore('sessions');
    const request = store.get(sessionId);
    request.onsuccess = () => {
      if (request.result) {
        store.put({ ...request.result, ...changes, updatedAt: Date.now() });
      }
    };
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

async function deleteSession(sessionId) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['sessions', 'frames'], 'readwrite');
    tx.objectStore('sessions').delete(sessionId);
    const cursorRequest = tx.objectStore('frames').index('bySession')
      .openCursor(IDBKeyRange.only(sessionId));
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

async function captureJpeg() {
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error('Aparat nie jest jeszcze gotowy. Poczekaj na podgląd obrazu.');
  }
  const maxEdge = 1800;
  const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Nie udało się przygotować obrazu.');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(video, 0, 0, width, height);
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(result => result
      ? resolve(result)
      : reject(new Error('Nie udało się zapisać klatki aparatu.')),
    'image/jpeg', 0.88);
  });
  canvas.width = 0;
  canvas.height = 0;
  if (!blob || !blob.size || blob.type !== 'image/jpeg') {
    throw new Error('Aparat nie zwrócił prawidłowej klatki JPEG.');
  }
  return { blob, width, height };
}

function resetCaptureAlignment() {
  alignedSince = null;
  if (alignmentTimer) clearTimeout(alignmentTimer);
  alignmentTimer = 0;
  captureTargetMarker.style.borderColor = '#ffdc52';
  captureTargetMarker.style.background = '#ffdc5230';
  captureTargetMarker.style.boxShadow = '0 0 0 3px #07170f88, 0 0 18px #ffdc52';
  targetVertical.style.background = '#ffdc52';
  targetHorizontal.style.background = '#ffdc52';
}

function stopCaptureOrientationListeners() {
  if (!orientationListenersActive) return;
  window.removeEventListener('deviceorientationabsolute', onAbsoluteCaptureOrientation, true);
  window.removeEventListener('deviceorientation', onRelativeCaptureOrientation, true);
  orientationListenersActive = false;
}

function stopCamera() {
  stopCaptureOrientationListeners();
  resetCaptureAlignment();
  if (guidanceAnimationFrame) cancelAnimationFrame(guidanceAnimationFrame);
  guidanceAnimationFrame = 0;
  if (cameraStream) {
    for (const track of cameraStream.getTracks()) track.stop();
    cameraStream = null;
  }
  video.pause();
  video.srcObject = null;
  cameraStage.hidden = true;
  captureButton.disabled = true;
  captureTargetMarker.style.display = 'none';
  captureTargetLabel.style.display = 'none';
  centreReticle.style.display = 'none';
  startCameraButton.hidden = false;
  captureCalibrationButton.disabled = true;
  latestCaptureOrientation = null;
  captureOrientationSource = null;
  captureInProgress = false;
}

function clearPreviewUrls() {
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls = [];
}

function resizeCaptureStage() {
  if (!video.videoWidth || !video.videoHeight) return;
  const ratio = video.videoWidth / video.videoHeight;
  const maximumHeight = Math.floor(window.innerHeight * 0.48);
  const maximumWidth = Math.floor(maximumHeight * ratio);
  cameraStage.style.aspectRatio = video.videoWidth + ' / ' + video.videoHeight;
  cameraStage.style.width = 'min(100%, ' + maximumWidth + 'px)';
  cameraStage.style.maxHeight = maximumHeight + 'px';
}

function captureTargetForFrame(item) {
  if (item.ring === 'zenith') return [0, 0, 1];
  if (item.ring === 'nadir') return [0, 0, -1];
  const elevation = item.ring === 'upper' ? 45 : item.ring === 'lower' ? -45 : 0;
  return createTargetWorldVector(referenceOrientation, item.bearing, elevation);
}

function scheduleCaptureGuidance() {
  if (guidanceAnimationFrame || !cameraStream) return;
  guidanceAnimationFrame = requestAnimationFrame(() => {
    guidanceAnimationFrame = 0;
    renderCaptureGuidance();
  });
}

function renderCaptureGuidance() {
  if (!cameraStream || cameraStage.hidden || !latestCaptureOrientation || !referenceOrientation || !currentSession) return;
  const item = PLAN[retakeIndex === null ? currentIndex : retakeIndex];
  if (!item) return;
  const bounds = cameraStage.getBoundingClientRect();
  if (bounds.width <= 0 || bounds.height <= 0) return;

  let projection;
  try {
    projection = projectTargetToViewport(
      targetWorldVector || captureTargetForFrame(item),
      latestCaptureOrientation,
      bounds.width,
      bounds.height,
      68
    );
  } catch (error) {
    captureTargetMarker.style.display = 'none';
    captureTargetLabel.style.display = 'none';
    setStatus(captureGuidanceStatus, error?.message || 'Nie udało się obliczyć położenia celu.', 'error');
    resetCaptureAlignment();
    return;
  }

  if (!projection.inFront) {
    captureTargetMarker.style.display = 'none';
    captureTargetLabel.style.display = 'none';
    setStatus(captureGuidanceStatus, 'Cel znajduje się poza kierunkiem aparatu. Obracaj telefon powoli, aż znacznik pojawi się w podglądzie.');
    resetCaptureAlignment();
    return;
  }

  const edge = 26;
  const x = Math.max(edge, Math.min(bounds.width - edge, projection.x));
  const y = Math.max(edge, Math.min(bounds.height - edge, projection.y));
  captureTargetMarker.style.left = x + 'px';
  captureTargetMarker.style.top = y + 'px';
  captureTargetMarker.style.display = 'block';
  captureTargetLabel.style.left = x + 'px';
  captureTargetLabel.style.top = Math.min(bounds.height - 24, y + 34) + 'px';
  captureTargetLabel.style.display = 'block';

  const inBounds = projection.x >= edge && projection.x <= bounds.width - edge &&
    projection.y >= edge && projection.y <= bounds.height - edge;
  const aligned = projection.angularErrorDeg <= 4 && inBounds;
  if (aligned) {
    captureTargetMarker.style.borderColor = '#54ec9b';
    captureTargetMarker.style.background = '#54ec9b33';
    captureTargetMarker.style.boxShadow = '0 0 0 3px #07170f88, 0 0 20px #54ec9b';
    targetVertical.style.background = '#54ec9b';
    targetHorizontal.style.background = '#54ec9b';
    captureTargetLabel.textContent = 'UTRZYMAJ CHWILĘ';
    if (alignedSince === null) {
      alignedSince = performance.now();
      setStatus(captureGuidanceStatus, 'Cel jest na środku. Utrzymaj telefon spokojnie — zdjęcie wykona się automatycznie.');
      alignmentTimer = setTimeout(() => {
        alignmentTimer = 0;
        scheduleCaptureGuidance();
      }, 950);
    } else if (performance.now() - alignedSince >= 900 && !captureInProgress) {
      captureTargetLabel.textContent = 'ZDJĘCIE…';
      setStatus(captureGuidanceStatus, 'Cel ustabilizowany. Wykonuję zdjęcie automatycznie…', 'success');
      void captureFrame();
    }
    return;
  }

  resetCaptureAlignment();
  captureTargetLabel.textContent = 'NAKIERUJ DO ŚRODKA';
  if (!inBounds && projection.x < edge) {
    setStatus(captureGuidanceStatus, 'Przesuń telefon w lewo — znacznik jest przy lewej krawędzi.');
  } else if (!inBounds && projection.x > bounds.width - edge) {
    setStatus(captureGuidanceStatus, 'Przesuń telefon w prawo — znacznik jest przy prawej krawędzi.');
  } else if (!inBounds && projection.y < edge) {
    setStatus(captureGuidanceStatus, 'Skieruj telefon trochę wyżej — znacznik jest przy górnej krawędzi.');
  } else if (!inBounds && projection.y > bounds.height - edge) {
    setStatus(captureGuidanceStatus, 'Skieruj telefon trochę niżej — znacznik jest przy dolnej krawędzi.');
  } else {
    setStatus(captureGuidanceStatus, 'Nakieruj znacznik na biały celownik pośrodku obrazu.');
  }
}

function handleCaptureOrientation(event, source) {
  let orientation;
  try {
    orientation = normalizeOrientation(event);
  } catch {
    return;
  }
  if (source === 'absolutny' || event.absolute === true) {
    captureOrientationSource = 'absolutny';
    latestCaptureOrientation = orientation;
  } else if (captureOrientationSource !== 'absolutny') {
    captureOrientationSource = 'względny';
    latestCaptureOrientation = orientation;
  }
  captureCalibrationButton.disabled = captureOrientationSource !== 'absolutny' || !cameraStream;
  captureCalibrationButton.textContent = referenceOrientation
    ? 'Ustaw kierunek ponownie'
    : 'Ustaw kierunek początkowy';
  if (captureOrientationSource === 'absolutny' && referenceOrientation) {
    scheduleCaptureGuidance();
  } else if (captureOrientationSource !== 'absolutny') {
    setStatus(captureGuidanceStatus, 'Do automatycznego prowadzenia potrzebny jest absolutny odczyt kompasu. Odczyt względny nie wystarcza.', 'error');
  }
}

function onAbsoluteCaptureOrientation(event) {
  handleCaptureOrientation(event, 'absolutny');
}

function onRelativeCaptureOrientation(event) {
  handleCaptureOrientation(event, event.absolute === true ? 'absolutny' : 'względny');
}

async function calibrateCaptureDirection() {
  if (!latestCaptureOrientation || captureOrientationSource !== 'absolutny' || !currentSession) {
    setStatus(captureGuidanceStatus, 'Poczekaj na absolutny odczyt kompasu, zanim ustawisz kierunek początkowy.', 'error');
    return;
  }
  try {
    referenceOrientation = normalizeOrientation(latestCaptureOrientation);
    currentSession.referenceOrientation = referenceOrientation;
    await updateSession(currentSession.id, { referenceOrientation, calibratedAt: Date.now() });
    const item = PLAN[retakeIndex === null ? currentIndex : retakeIndex];
    targetWorldVector = item ? captureTargetForFrame(item) : null;
    resetCaptureAlignment();
    captureCalibrationButton.textContent = 'Ustaw kierunek ponownie';
    setStatus(captureGuidanceStatus, 'Kierunek początkowy zapisany. Nakieruj znacznik na biały celownik. Zdjęcia będą wykonywane automatycznie po stabilizacji.', 'success');
    scheduleCaptureGuidance();
  } catch (error) {
    setStatus(captureGuidanceStatus, error?.message || 'Nie udało się zapisać kierunku początkowego.', 'error');
  }
}

function showCaptureStep(index) {
  const item = PLAN[index];
  if (!item) return;
  capturePanel.hidden = false;
  reviewPanel.hidden = true;
  captureProgress.textContent = 'Ujęcie ' + (index + 1) + ' z ' + TOTAL_FRAMES;
  captureRing.textContent = item.label + (item.bearing === null ? '' : ' • kierunek około ' + item.bearing + '°');
  captureInstruction.textContent = item.instruction + ' Nakieruj znacznik na biały celownik. Zdjęcie wykona się automatycznie po ustabilizowaniu.';
  captureButton.textContent = retakeIndex === null ? 'Migawka automatyczna' : 'Powtórz wybrane ujęcie';
  captureButton.disabled = true;
  captureButton.hidden = true;
  resetCaptureAlignment();
  targetWorldVector = referenceOrientation ? captureTargetForFrame(item) : null;
  captureTargetMarker.style.display = 'none';
  captureTargetLabel.style.display = 'none';
  if (referenceOrientation) {
    setStatus(captureGuidanceStatus, cameraStream
      ? 'Kalibracja jest zachowana. Nakieruj znacznik na celownik.'
      : 'Kalibracja jest zachowana. Uruchom aparat i nakieruj znacznik na celownik.');
  } else {
    setStatus(captureGuidanceStatus, cameraStream
      ? 'Aparat i czujniki działają. Poczekaj na absolutny odczyt kompasu i ustaw kierunek początkowy.'
      : 'Najpierw uruchom aparat i czujniki, a potem ustaw kierunek początkowy.');
  }
  reviewButton.hidden = false;
}

async function startCamera() {
  if (cameraStarting || cameraStream) return;
  cameraStarting = true;
  startCameraButton.disabled = true;
  startCameraButton.textContent = 'Uruchamianie aparatu i czujników…';
  setStatus(captureStatus, 'Proszę trzymać telefon pionowo. Uruchamiam tylny aparat i czujniki kierunku.');
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Aparat wymaga HTTPS i obsługi kamery przez Chrome.');
    }
    if (typeof window.DeviceOrientationEvent === 'undefined') {
      throw new Error('Ta przeglądarka nie udostępnia czujników orientacji potrzebnych do automatycznego prowadzenia.');
    }
    const requestPermission = window.DeviceOrientationEvent.requestPermission;
    if (typeof requestPermission === 'function') {
      const permission = await requestPermission.call(window.DeviceOrientationEvent, true);
      if (permission !== 'granted') throw new Error('Nie przyznano zgody na czujniki ruchu.');
    }
    stopOrientationDiagnostics();
    latestCaptureOrientation = null;
    captureOrientationSource = null;
    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1600 },
        height: { ideal: 2133 }
      }
    });
    video.srcObject = cameraStream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    resizeCaptureStage();
    cameraStage.hidden = false;
    centreReticle.style.display = 'block';
    startCameraButton.hidden = true;
    captureButton.disabled = true;
    window.addEventListener('deviceorientationabsolute', onAbsoluteCaptureOrientation, true);
    window.addEventListener('deviceorientation', onRelativeCaptureOrientation, true);
    orientationListenersActive = true;
    captureCalibrationButton.disabled = true;
    captureCalibrationButton.textContent = referenceOrientation ? 'Ustaw kierunek ponownie' : 'Ustaw kierunek początkowy';
    setStatus(captureStatus, 'Aparat działa. Obracaj się wokół własnej osi i korzystaj ze znacznika.');
    if (referenceOrientation) {
      setStatus(captureGuidanceStatus, 'Wczytano zapisaną kalibrację. Poczekaj na absolutny odczyt kompasu.');
    } else {
      setStatus(captureGuidanceStatus, 'Czekam na absolutny odczyt kompasu. Następnie ustawimy kierunek początkowy.');
    }
    showCaptureStep(retakeIndex === null ? currentIndex : retakeIndex);
  } catch (error) {
    stopCamera();
    const message = error?.name === 'NotAllowedError'
      ? 'Chrome nie ma zgody na aparat lub czujniki. Zezwól na dostęp i spróbuj ponownie.'
      : error?.name === 'NotFoundError'
        ? 'Nie znaleziono tylnego aparatu w urządzeniu.'
        : error?.message || 'Nie udało się uruchomić aparatu i czujników.';
    setStatus(captureStatus, message, 'error');
  } finally {
    cameraStarting = false;
    startCameraButton.disabled = false;
    startCameraButton.textContent = 'Uruchom tylny aparat i czujniki';
  }
}

async function showSessions() {
  stopCamera();
  capturePanel.hidden = true;
  reviewPanel.hidden = true;
  sessionPanel.hidden = false;
  clearPreviewUrls();
  sessionList.replaceChildren();
  try {
    const sessions = await listSessions();
    if (!sessions.length) {
      const empty = document.createElement('p');
      empty.className = 'note';
      empty.textContent = 'Nie ma jeszcze serii testowych na tym telefonie.';
      sessionList.append(empty);
      return;
    }
    for (const item of sessions) {
      const row = document.createElement('article');
      row.className = 'session-row';
      const text = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = new Date(item.createdAt).toLocaleString();
      const meta = document.createElement('small');
      meta.textContent = item.frameCount + ' z ' + TOTAL_FRAMES + ' ujęć • ' +
        (item.status === 'saved' ? 'zapisana seria testowa' : 'niedokończony test');
      text.append(title, meta);
      const actions = document.createElement('div');
      const open = document.createElement('button');
      open.type = 'button';
      open.textContent = 'Otwórz';
      open.addEventListener('click', () => openSession(item.id));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Usuń';
      remove.addEventListener('click', async () => {
        if (!window.confirm('Usunąć tę serię testową i jej lokalne ujęcia z tego telefonu?')) return;
        try {
          await deleteSession(item.id);
          await showSessions();
        } catch (error) {
          setStatus(sessionStatus, error?.message || 'Nie udało się usunąć serii.', 'error');
        }
      });
      actions.append(open, remove);
      row.append(text, actions);
      sessionList.append(row);
    }
  } catch (error) {
    const message = document.createElement('p');
    message.className = 'note';
    message.textContent = error?.message || 'Nie udało się wczytać lokalnych serii.';
    sessionList.append(message);
  }
}

async function openSession(sessionId) {
  const sessions = await listSessions();
  currentSession = sessions.find(item => item.id === sessionId) || null;
  if (!currentSession) {
    setStatus(sessionStatus, 'Nie znaleziono lokalnej serii testowej.', 'error');
    return;
  }
  const frames = await listFrames(sessionId);
  const captured = new Set(frames.map(item => item.index));
  currentIndex = PLAN.findIndex(item => !captured.has(item.index));
  referenceOrientation = currentSession.referenceOrientation || null;
  if (!referenceOrientation && frames.length > 0) {
    captureGuidanceHelp.textContent = 'Ta seria zawiera ' + frames.length + ' wcześniej zapisane ujęcia wykonane bez prowadzenia. Możesz je pozostawić albo — jeśli zechcesz — powtórzyć po kalibracji ze znacznikiem.';
  } else {
    captureGuidanceHelp.textContent = 'Znacznik prowadzi do kolejnego ujęcia. Zdjęcie wykona się automatycznie po ustabilizowaniu celu przez chwilę. Pole widzenia jest szacowane.';
  }
  targetWorldVector = null;
  latestCaptureOrientation = null;
  captureOrientationSource = null;
  retakeIndex = null;
  sessionPanel.hidden = true;
  if (currentIndex < 0 || currentSession.status === 'saved') {
    await showReview();
  } else {
    showCaptureStep(currentIndex);
    setStatus(captureStatus, 'Seria wznowiona. Zapisane ujęcia pozostały na tym telefonie.');
  }
}

function formatQualityNumber(value) {
  return Number.isFinite(value) ? value.toFixed(1).replace('.', ',') : '—';
}

async function inspectFrameQuality(record) {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('Chrome nie udostępnia createImageBitmap potrzebnego do lokalnej kontroli zdjęć.');
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(record.blob);
    const sourceWidth = bitmap.width;
    const sourceHeight = bitmap.height;
    if (!sourceWidth || !sourceHeight) {
      throw new Error('Zdjęcie ma nieprawidłowe wymiary.');
    }

    const sampleWidth = 96;
    const sampleHeight = Math.max(32, Math.round(sampleWidth * sourceHeight / sourceWidth));
    const canvas = document.createElement('canvas');
    canvas.width = sampleWidth;
    canvas.height = sampleHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    if (!context) throw new Error('Nie udało się przygotować lokalnej kontroli obrazu.');
    context.drawImage(bitmap, 0, 0, sampleWidth, sampleHeight);
    const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data;
    canvas.width = 0;
    canvas.height = 0;

    const gray = new Float32Array(sampleWidth * sampleHeight);
    let sum = 0;
    let sumSquares = 0;
    let darkPixels = 0;
    let brightPixels = 0;
    for (let pixel = 0, offset = 0; pixel < gray.length; pixel += 1, offset += 4) {
      const luminance = 0.2126 * pixels[offset] + 0.7152 * pixels[offset + 1] + 0.0722 * pixels[offset + 2];
      gray[pixel] = luminance;
      sum += luminance;
      sumSquares += luminance * luminance;
      if (luminance <= 8) darkPixels += 1;
      if (luminance >= 247) brightPixels += 1;
    }

    const count = gray.length;
    const averageLuminance = sum / count;
    const contrast = Math.sqrt(Math.max(0, sumSquares / count - averageLuminance * averageLuminance));
    let laplacianSum = 0;
    let laplacianSquares = 0;
    let laplacianCount = 0;
    for (let y = 1; y < sampleHeight - 1; y += 1) {
      for (let x = 1; x < sampleWidth - 1; x += 1) {
        const index = y * sampleWidth + x;
        const laplacian = gray[index - 1] + gray[index + 1] +
          gray[index - sampleWidth] + gray[index + sampleWidth] - 4 * gray[index];
        laplacianSum += laplacian;
        laplacianSquares += laplacian * laplacian;
        laplacianCount += 1;
      }
    }
    const laplacianVariance = laplacianCount
      ? Math.max(0, laplacianSquares / laplacianCount -
          (laplacianSum / laplacianCount) ** 2)
      : 0;

    return {
      index: record.index + 1,
      width: sourceWidth,
      height: sourceHeight,
      bytes: Number(record.byteSize || record.blob.size || 0),
      averageLuminance,
      contrast,
      detailScore: Math.sqrt(laplacianVariance),
      darkPercent: darkPixels / count * 100,
      brightPercent: brightPixels / count * 100
    };
  } finally {
    bitmap?.close?.();
  }
}

async function runLocalQualityCheck() {
  if (!currentSession || qualityButton.disabled) return;
  qualityButton.disabled = true;
  qualityOutput.textContent = 'Sprawdzam lokalne pliki zdjęć…';
  try {
    const frames = await listFrames(currentSession.id);
    const byIndex = new Map(frames.map(frame => [frame.index, frame]));
    const missing = PLAN.filter(item => !byIndex.has(item.index)).map(item => item.index + 1);
    if (missing.length) {
      qualityOutput.textContent = 'Brakuje ujęć: ' + missing.join(', ') +
        '. Najpierw uzupełnij serię do 38/38.';
      return;
    }

    const reports = [];
    for (let index = 0; index < TOTAL_FRAMES; index += 1) {
      const frame = byIndex.get(index);
      try {
        reports.push(await inspectFrameQuality(frame));
        qualityOutput.textContent = 'Kontrola lokalna: ' + (index + 1) + '/' + TOTAL_FRAMES + ' zdjęć…';
      } catch (error) {
        reports.push({
          index: index + 1,
          error: error?.message || 'Nie udało się odczytać zdjęcia.',
          bytes: Number(frame?.byteSize || frame?.blob?.size || 0)
        });
      }
    }

    const decoded = reports.filter(item => !item.error);
    const failures = reports.filter(item => item.error);
    const dimensions = [...new Set(decoded.map(item => item.width + '×' + item.height))];
    const totalBytes = decoded.reduce((sum, item) => sum + item.bytes, 0);
    const detailValues = decoded.map(item => item.detailScore).sort((a, b) => a - b);
    const medianDetail = detailValues.length
      ? detailValues[Math.floor(detailValues.length / 2)]
      : 0;
    const rows = reports.map(item => item.error
      ? String(item.index).padStart(2, '0') + '. BŁĄD — ' + item.error
      : String(item.index).padStart(2, '0') + '. ' +
        item.width + '×' + item.height + ' px · ' +
        (item.bytes / 1024).toFixed(0) + ' KB · jasność ' +
        formatQualityNumber(item.averageLuminance) + ' · szczegóły ' +
        formatQualityNumber(item.detailScore) + ' · ciemne ' +
        formatQualityNumber(item.darkPercent) + '% · jasne ' +
        formatQualityNumber(item.brightPercent) + '%');

    qualityOutput.textContent = [
      'WYNIK KONTROLI LOKALNEJ',
      'Odczytane zdjęcia: ' + decoded.length + '/' + TOTAL_FRAMES,
      'Błędy odczytu: ' + failures.length,
      'Wymiary plików: ' + (dimensions.join(', ') || 'brak danych'),
      'Łączny rozmiar: ' + (totalBytes / (1024 * 1024)).toFixed(1) + ' MB',
      'Mediana wskaźnika szczegółów: ' + formatQualityNumber(medianDetail),
      '',
      'Wyniki orientacyjne — jasność i szczegóły pomagają wskazać kadry do obejrzenia, ale nie są automatycznym werdyktem ostrości.',
      '',
      ...rows
    ].join('\n');
  } catch (error) {
    qualityOutput.textContent = error?.message || 'Nie udało się sprawdzić lokalnych zdjęć.';
  } finally {
    qualityButton.disabled = false;
  }
}

qualityButton.addEventListener('click', runLocalQualityCheck);

async function showReview() {
  stopCamera();
  clearPreviewUrls();
  capturePanel.hidden = true;
  reviewPanel.hidden = false;
  reviewGrid.replaceChildren();
  if (!currentSession) return;
  const frames = await listFrames(currentSession.id);
  const byIndex = new Map(frames.map(item => [item.index, item]));
  const complete = byIndex.size === TOTAL_FRAMES;
  reviewSummary.textContent = byIndex.size + ' z ' + TOTAL_FRAMES +
    ' ujęć zapisanych. ' + (complete
      ? 'Możesz powtórzyć dowolne zdjęcie przed zapisaniem serii.'
      : 'Uzupełnij brakujące pozycje lub powtórz istniejące.');
  for (const item of PLAN) {
    const card = document.createElement('article');
    card.className = 'frame-card';
    const title = document.createElement('strong');
    title.textContent = (item.index + 1) + '. ' + item.label;
    card.append(title);
    const record = byIndex.get(item.index);
    if (record) {
      const image = document.createElement('img');
      image.alt = 'Podgląd testowego ujęcia ' + (item.index + 1);
      const url = URL.createObjectURL(record.blob);
      previewUrls.push(url);
      image.src = url;
      card.append(image);
    } else {
      const missing = document.createElement('p');
      missing.textContent = 'Brak ujęcia';
      card.append(missing);
    }
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = record ? 'Powtórz' : 'Wykonaj';
    retry.addEventListener('click', () => {
      retakeIndex = item.index;
      currentIndex = item.index;
      reviewPanel.hidden = true;
      showCaptureStep(item.index);
      startCamera();
    });
    card.append(retry);
    reviewGrid.append(card);
  }
  finishButton.disabled = !complete;
  finishButton.hidden = !complete || currentSession.status === 'saved';
  qualityButton.disabled = !complete;
  qualityOutput.textContent = complete
    ? 'Seria kompletna. Kontrola sprawdzi tylko odczyt zdjęć, wymiary i orientacyjne parametry obrazu.'
    : 'Kontrola będzie dostępna po otwarciu kompletnej serii 38 ujęć.';
  setStatus(reviewStatus,
    complete
      ? 'Komplet 38 ujęć jest zapisany lokalnie. To nadal tylko seria testowa, nie zdjęcie z trasy.'
      : 'Seria jest niekompletna. Uzupełnij brakujące ujęcia.',
    complete ? 'success' : 'info');
}

async function captureFrame() {
  if (!cameraStream || !currentSession || captureInProgress) return;
  if (!referenceOrientation || captureOrientationSource !== 'absolutny') {
    setStatus(captureGuidanceStatus, 'Nie wykonuję zdjęcia bez zapisanej kalibracji i absolutnego odczytu kompasu.', 'error');
    return;
  }
  captureInProgress = true;
  captureButton.disabled = true;
  setStatus(captureStatus, 'Zapisuję klatkę wyłącznie na tym telefonie…');
  try {
    const index = retakeIndex === null ? currentIndex : retakeIndex;
    const frame = await captureJpeg();
    await saveFrame(currentSession.id, index, frame.blob, frame.width, frame.height);
    const records = await listFrames(currentSession.id);
    currentSession.frameCount = records.length;
    currentSession.updatedAt = Date.now();

    if (retakeIndex !== null) {
      retakeIndex = null;
      captureInProgress = false;
      await updateSession(currentSession.id, { status: 'review', frameCount: records.length });
      currentSession.status = 'review';
      await showReview();
      return;
    }

    currentIndex = index + 1;
    captureInProgress = false;
    resetCaptureAlignment();
    if (currentIndex >= TOTAL_FRAMES) {
      await updateSession(currentSession.id, { status: 'review', frameCount: records.length });
      currentSession.status = 'review';
      await showReview();
      return;
    }
    showCaptureStep(currentIndex);
    setStatus(captureStatus,
      'Ujęcie zapisane lokalnie. Pozostało ' + (TOTAL_FRAMES - currentIndex) + '.',
      'success');
    scheduleCaptureGuidance();
  } catch (error) {
    captureInProgress = false;
    captureButton.disabled = false;
    resetCaptureAlignment();
    setStatus(captureStatus, error?.message || 'Nie udało się zapisać ujęcia.', 'error');
  }
}

newSessionButton.addEventListener('click', async () => {
  try {
    currentSession = await createSession();
    currentIndex = 0;
    referenceOrientation = null;
    targetWorldVector = null;
    latestCaptureOrientation = null;
    captureOrientationSource = null;
    captureGuidanceHelp.textContent = 'Znacznik prowadzi do kolejnego ujęcia. Zdjęcie wykona się automatycznie po ustabilizowaniu celu przez chwilę. Pole widzenia jest szacowane.';
    retakeIndex = null;
    sessionPanel.hidden = true;
    showCaptureStep(currentIndex);
    setStatus(captureStatus, 'Nowa seria testowa. Każda klatka zapisuje się lokalnie i nie jest wysyłana na serwer.');
  } catch (error) {
    setStatus(sessionStatus, error?.message || 'Nie udało się rozpocząć serii.', 'error');
  }
});
startCameraButton.addEventListener('click', startCamera);
captureButton.addEventListener('click', captureFrame);
reviewButton.addEventListener('click', showReview);
leaveCaptureButton.addEventListener('click', async () => {
  stopCamera();
  retakeIndex = null;
  if (currentSession) {
    const frames = await listFrames(currentSession.id);
    await updateSession(currentSession.id, {
      status: frames.length === TOTAL_FRAMES ? 'review' : 'capturing',
      frameCount: frames.length
    });
  }
  currentSession = null;
  await showSessions();
});
reviewBackButton.addEventListener('click', async () => {
  currentSession = null;
  await showSessions();
});
finishButton.addEventListener('click', async () => {
  if (!currentSession) return;
  finishButton.disabled = true;
  try {
    await updateSession(currentSession.id, {
      status: 'saved',
      frameCount: TOTAL_FRAMES,
      savedAt: Date.now()
    });
    currentSession.status = 'saved';
    finishButton.hidden = true;
    setStatus(reviewStatus, 'Zapisano kompletną serię testową na tym telefonie. Nie została wysłana ani opublikowana.', 'success');
  } catch (error) {
    finishButton.disabled = false;
    setStatus(reviewStatus, error?.message || 'Nie udało się zapisać serii.', 'error');
  }
});

window.addEventListener('pagehide', () => {
  stopOrientationDiagnostics();
  stopCamera();
  clearPreviewUrls();
});
window.addEventListener('resize', () => {
  resizeCaptureStage();
  scheduleCaptureGuidance();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopOrientationDiagnostics();
  if (document.hidden && cameraStream) {
    stopCamera();
    setStatus(captureStatus, 'Aparat zatrzymany, ponieważ karta przestała być aktywna. Możesz uruchomić go ponownie.');
  }
});

showSessions().catch(error => {
  setStatus(sessionStatus, error?.message || 'Nie udało się wczytać lokalnych serii.', 'error');
});
