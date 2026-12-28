const DB_NAME = 'szlakownik_panorama_camera_test_v1';
const DB_VERSION = 1;
const TOTAL_FRAMES = 38;
const RINGS = [
  { key: 'horizon', label: 'Rząd poziomy', tilt: 0, instruction: 'Trzymaj telefon pionowo, obiektywem na wysokości oczu. Obracaj całe ciało w miejscu.' },
  { key: 'upper', label: 'Górny rząd', tilt: 45, instruction: 'Skieruj obiektyw około 45° w górę. Pozostań w tym samym miejscu.' },
  { key: 'lower', label: 'Dolny rząd', tilt: -45, instruction: 'Skieruj obiektyw około 45° w dół. Nie przesuwaj stóp.' }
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

function setStatus(node, message, state = 'info') {
  node.textContent = message;
  node.dataset.state = state;
}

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
    frameCount: 0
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

function stopCamera() {
  if (cameraStream) {
    for (const track of cameraStream.getTracks()) track.stop();
    cameraStream = null;
  }
  video.pause();
  video.srcObject = null;
  cameraStage.hidden = true;
  captureButton.disabled = true;
  startCameraButton.hidden = false;
}

function clearPreviewUrls() {
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls = [];
}

function showCaptureStep(index) {
  const item = PLAN[index];
  if (!item) return;
  capturePanel.hidden = false;
  reviewPanel.hidden = true;
  captureProgress.textContent = 'Ujęcie ' + (index + 1) + ' z ' + TOTAL_FRAMES;
  captureRing.textContent = item.label + (item.bearing === null ? '' : ' • kierunek około ' + item.bearing + '°');
  captureInstruction.textContent = item.instruction + (item.bearing === null
    ? ''
    : ' Obróć się o około 30° od poprzedniego zdjęcia.');
  captureButton.textContent = retakeIndex === null ? 'Zrób ujęcie' : 'Powtórz wybrane ujęcie';
  captureButton.disabled = !cameraStream;
  reviewButton.hidden = false;
}

async function startCamera() {
  if (cameraStarting || cameraStream) return;
  cameraStarting = true;
  startCameraButton.disabled = true;
  startCameraButton.textContent = 'Uruchamianie aparatu…';
  setStatus(captureStatus, 'Proszę trzymać telefon pionowo. Uruchamiam tylny aparat.');
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Aparat wymaga HTTPS i obsługi kamery przez Chrome.');
    }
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
    cameraStage.hidden = false;
    startCameraButton.hidden = true;
    captureButton.disabled = false;
    setStatus(captureStatus, 'Aparat działa. Stań w jednym miejscu i obracaj się powoli.');
    showCaptureStep(retakeIndex === null ? currentIndex : retakeIndex);
  } catch (error) {
    stopCamera();
    const message = error?.name === 'NotAllowedError'
      ? 'Chrome nie ma zgody na aparat. Zezwól na dostęp do kamery i spróbuj ponownie.'
      : error?.name === 'NotFoundError'
        ? 'Nie znaleziono tylnego aparatu w urządzeniu.'
        : error?.message || 'Nie udało się uruchomić aparatu.';
    setStatus(captureStatus, message, 'error');
  } finally {
    cameraStarting = false;
    startCameraButton.disabled = false;
    startCameraButton.textContent = 'Uruchom tylny aparat';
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
  retakeIndex = null;
  sessionPanel.hidden = true;
  if (currentIndex < 0 || currentSession.status === 'saved') {
    await showReview();
  } else {
    showCaptureStep(currentIndex);
    setStatus(captureStatus, 'Seria wznowiona. Zapisane ujęcia pozostały na tym telefonie.');
  }
}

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
  setStatus(reviewStatus,
    complete
      ? 'Komplet 38 ujęć jest zapisany lokalnie. To nadal tylko seria testowa, nie zdjęcie z trasy.'
      : 'Seria jest niekompletna. Uzupełnij brakujące ujęcia.',
    complete ? 'success' : 'info');
}

async function captureFrame() {
  if (!cameraStream || !currentSession) return;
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
      await updateSession(currentSession.id, { status: 'review', frameCount: records.length });
      currentSession.status = 'review';
      await showReview();
      return;
    }

    currentIndex = index + 1;
    if (currentIndex >= TOTAL_FRAMES) {
      await updateSession(currentSession.id, { status: 'review', frameCount: records.length });
      currentSession.status = 'review';
      await showReview();
      return;
    }
    showCaptureStep(currentIndex);
    captureButton.disabled = false;
    setStatus(captureStatus,
      'Ujęcie zapisane lokalnie. Pozostało ' + (TOTAL_FRAMES - currentIndex) + '.',
      'success');
  } catch (error) {
    captureButton.disabled = false;
    setStatus(captureStatus, error?.message || 'Nie udało się zapisać ujęcia.', 'error');
  }
}

newSessionButton.addEventListener('click', async () => {
  try {
    currentSession = await createSession();
    currentIndex = 0;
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
