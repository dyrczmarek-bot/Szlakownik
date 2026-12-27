import {
  PANORAMA_CAPTURE_PLAN,
  captureVideoFrameAsJpeg,
  createLocalPanoramaSession,
  listLocalPanoramaFrames,
  listLocalPanoramaSessions,
  normalizePanoramaContext,
  saveLocalPanoramaFrame,
  updateLocalPanoramaSession
} from './panorama-capture.mjs';

const $ = id => document.getElementById(id);
const dialog = $('trailPhotoDialog');
const chooseButton = $('trailPhotoChoose360');
const video = $('panorama360Video');
const stage = $('panorama360CameraStage');
const review = $('panorama360Review');
const startButton = $('panorama360StartCamera');
const captureButton = $('panorama360Capture');
const progress = $('panorama360Progress');
const ringLabel = $('panorama360RingLabel');
const instruction = $('panorama360Instruction');
const status = $('panorama360Status');
const frameGrid = $('panorama360FrameGrid');
const saveButton = $('panorama360Save');
const backButton = $('panorama360Back');
const cancelButton = $('panorama360Cancel');

let session = null;
let stream = null;
let currentIndex = 0;
let retakeIndex = null;
let previewUrls = [];
let cameraStarting = false;

function setStatus(message, state = 'info') {
  if (!status) return;
  status.textContent = message;
  status.dataset.state = state;
}

function stopCamera() {
  if (stream) {
    for (const track of stream.getTracks()) track.stop();
    stream = null;
  }
  if (video) {
    video.pause();
    video.srcObject = null;
  }
  if (captureButton) captureButton.disabled = true;
  if (startButton) startButton.hidden = false;
}

function clearPreviewUrls() {
  for (const url of previewUrls) URL.revokeObjectURL(url);
  previewUrls = [];
}

function showCaptureStep(index) {
  const item = PANORAMA_CAPTURE_PLAN[index];
  if (!item) return;
  stage.hidden = !stream;
  review.hidden = true;
  startButton.hidden = Boolean(stream);
  captureButton.hidden = false;
  captureButton.disabled = !stream;
  progress.textContent = 'Ujęcie ' + (index + 1) + ' z ' + PANORAMA_CAPTURE_PLAN.length;
  ringLabel.textContent = item.ringLabel + ' • ' + item.directionLabel;
  instruction.textContent = item.instruction + (item.bearing === null
    ? ''
    : ' Kierunek serii: około ' + item.bearing + '°.');
  captureButton.textContent = retakeIndex === null ? 'Zrób ujęcie' : 'Powtórz wybrane ujęcie';
}

function showCameraError(error) {
  const message = error && error.name === 'NotAllowedError'
    ? 'Nie przyznano dostępu do aparatu. Zezwól Chrome na używanie kamery i spróbuj ponownie.'
    : error && error.name === 'NotFoundError'
      ? 'Nie znaleziono tylnego aparatu w tym urządzeniu.'
      : error && error.message
        ? error.message
        : 'Nie udało się uruchomić aparatu.';
  setStatus(message, 'error');
}

async function startCamera() {
  if (cameraStarting || stream) return;
  cameraStarting = true;
  startButton.disabled = true;
  startButton.textContent = 'Uruchamianie aparatu…';
  setStatus('Proszę trzymać telefon pionowo. Przeglądarka prosi o dostęp do tylnego aparatu.');
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Aparat wymaga bezpiecznego połączenia HTTPS i obsługi kamery w przeglądarce.');
    }
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1600 },
        height: { ideal: 2133 },
        aspectRatio: { ideal: 0.75 }
      }
    });
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    stage.hidden = false;
    startButton.hidden = true;
    captureButton.disabled = false;
    setStatus('Aparat działa. Stań w jednym miejscu i obracaj się powoli zgodnie z instrukcjami.');
    showCaptureStep(retakeIndex === null ? currentIndex : retakeIndex);
  } catch (error) {
    stopCamera();
    showCameraError(error);
  } finally {
    cameraStarting = false;
    startButton.disabled = false;
    startButton.textContent = 'Uruchom aparat';
  }
}

async function getResumeCandidate() {
  const sessions = await listLocalPanoramaSessions();
  return sessions.find(item =>
    item.status === 'capturing' || item.status === 'review' || item.status === 'local_saved'
  ) || null;
}

async function openCapture() {
  const getContext = window.__szlakownikGetPanoramaCaptureContext;
  const rawContext = typeof getContext === 'function' ? getContext() : null;
  if (!rawContext) {
    setStatus('Panoramę można rozpocząć wyłącznie podczas aktywnej nawigacji pieszej z ustaloną pozycją GPS.', 'error');
    return;
  }

  stopCamera();
  clearPreviewUrls();
  review.hidden = true;
  stage.hidden = true;
  saveButton.hidden = true;
  saveButton.disabled = false;
  saveButton.textContent = 'Zapisz serię na tym telefonie';
  retakeIndex = null;

  try {
    const resume = await getResumeCandidate();
    if (resume && window.confirm('Znaleziono niedokończoną serię panoramy. Wznowić ją zamiast rozpoczynać nową?')) {
      session = resume;
      const savedFrames = await listLocalPanoramaFrames(session.id);
      const captured = new Set(savedFrames.map(frame => frame.index));
      currentIndex = PANORAMA_CAPTURE_PLAN.findIndex(item => !captured.has(item.index));
      if (currentIndex < 0) {
        await showReview();
        window.__szlakownikSetTrailPhotoStep?.('panorama360');
        setStatus('Wznowiono serię. Wszystkie ujęcia są już zapisane — sprawdź je poniżej.');
        return;
      }
    } else {
      session = await createLocalPanoramaSession(normalizePanoramaContext(rawContext));
      currentIndex = 0;
    }
    window.__szlakownikSetTrailPhotoStep?.('panorama360');
    showCaptureStep(currentIndex);
    setStatus('Seria jest zapisywana lokalnie po każdym zdjęciu. Nie jest wysyłana na serwer ani publikowana.');
  } catch (error) {
    setStatus(error && error.message ? error.message : 'Nie udało się przygotować lokalnej serii panoramy.', 'error');
  }
}

async function showReview() {
  stopCamera();
  stage.hidden = true;
  review.hidden = false;
  startButton.hidden = true;
  captureButton.hidden = true;
  clearPreviewUrls();
  frameGrid.replaceChildren();

  const frames = await listLocalPanoramaFrames(session.id);
  for (const item of PANORAMA_CAPTURE_PLAN) {
    const record = frames.find(frame => frame.index === item.index);
    const card = document.createElement('article');
    card.className = 'panorama360-frame-card';
    const title = document.createElement('strong');
    title.textContent = (item.index + 1) + '. ' + item.ringLabel;
    card.append(title);
    if (record) {
      const image = document.createElement('img');
      image.alt = 'Podgląd ujęcia ' + (item.index + 1);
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
    retry.textContent = record ? 'Powtórz ujęcie' : 'Wykonaj ujęcie';
    retry.addEventListener('click', async () => {
      retakeIndex = item.index;
      currentIndex = item.index;
      stage.hidden = true;
      review.hidden = true;
      showCaptureStep(item.index);
      await startCamera();
    });
    card.append(retry);
    frameGrid.append(card);
  }

  const complete = frames.length === PANORAMA_CAPTURE_PLAN.length;
  saveButton.hidden = !complete;
  saveButton.disabled = session.status === 'local_saved';
  saveButton.textContent = session.status === 'local_saved'
    ? 'Seria zapisana na tym telefonie'
    : 'Zapisz serię na tym telefonie';
  progress.textContent = frames.length + ' z ' + PANORAMA_CAPTURE_PLAN.length + ' ujęć zapisanych';
  ringLabel.textContent = 'Kontrola serii';
  instruction.textContent = complete
    ? 'Obejrzyj wszystkie ujęcia. Nieostre lub błędne zdjęcia możesz powtórzyć osobno.'
    : 'Brakuje ujęć. Wybierz brakującą pozycję, aby ją wykonać.';
  setStatus(complete
    ? 'Seria jest kompletna i pozostaje prywatna na tym telefonie. Nie została jeszcze sklejona w panoramę.'
    : 'Seria jest niekompletna. Brakujące ujęcia możesz dodać poniżej.');
}

async function captureCurrentFrame() {
  if (!stream || !session) return;
  captureButton.disabled = true;
  setStatus('Zapisywanie ujęcia na tym telefonie…');
  try {
    const index = retakeIndex === null ? currentIndex : retakeIndex;
    const captured = await captureVideoFrameAsJpeg(video, { maxSide: 1800, quality: 0.88 });
    await saveLocalPanoramaFrame(session.id, index, captured.blob, {
      width: captured.width,
      height: captured.height
    });

    if (retakeIndex !== null) {
      retakeIndex = null;
      await updateLocalPanoramaSession(session.id, { status: 'review' });
      session.status = 'review';
      await showReview();
      return;
    }

    currentIndex = index + 1;
    if (currentIndex >= PANORAMA_CAPTURE_PLAN.length) {
      await updateLocalPanoramaSession(session.id, { status: 'review' });
      session.status = 'review';
      await showReview();
      return;
    }
    showCaptureStep(currentIndex);
    setStatus('Ujęcie zapisane lokalnie. ' + (PANORAMA_CAPTURE_PLAN.length - currentIndex) + ' pozostało.');
  } catch (error) {
    setStatus(error && error.message ? error.message : 'Nie udało się zapisać ujęcia.', 'error');
    captureButton.disabled = false;
  }
}

chooseButton?.addEventListener('click', () => {
  openCapture();
});

startButton?.addEventListener('click', () => {
  startCamera();
});

captureButton?.addEventListener('click', () => {
  captureCurrentFrame();
});

saveButton?.addEventListener('click', async () => {
  if (!session) return;
  saveButton.disabled = true;
  try {
    await updateLocalPanoramaSession(session.id, { status: 'local_saved', savedAt: Date.now() });
    session.status = 'local_saved';
    saveButton.textContent = 'Seria zapisana na tym telefonie';
    setStatus('Zapisano 38 ujęć w lokalnej galerii roboczej. Składanie panoramy i kontrola jakości będą następnym etapem SZ-075.', 'success');
  } catch (error) {
    saveButton.disabled = false;
    setStatus(error && error.message ? error.message : 'Nie udało się oznaczyć serii jako zapisanej.', 'error');
  }
});

backButton?.addEventListener('click', () => {
  stopCamera();
  clearPreviewUrls();
  window.__szlakownikSetTrailPhotoStep?.('choice');
});

cancelButton?.addEventListener('click', async () => {
  stopCamera();
  if (session) {
    const frames = await listLocalPanoramaFrames(session.id);
    if (frames.length && !window.confirm('Przerwać serię? Zapisane ujęcia pozostaną jako niedokończony szkic na tym telefonie.')) {
      const firstMissing = PANORAMA_CAPTURE_PLAN.find(item => !frames.some(frame => frame.index === item.index));
      if (firstMissing) {
        currentIndex = firstMissing.index;
        retakeIndex = null;
        showCaptureStep(currentIndex);
        return;
      }
      await showReview();
      return;
    }
  }
  clearPreviewUrls();
  window.__szlakownikSetTrailPhotoStep?.('choice');
});

dialog?.addEventListener('close', () => {
  stopCamera();
  clearPreviewUrls();
  session = null;
  currentIndex = 0;
  retakeIndex = null;
});

window.addEventListener('pagehide', () => {
  stopCamera();
  clearPreviewUrls();
});
