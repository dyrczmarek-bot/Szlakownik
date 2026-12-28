import {
  createTargetWorldVector,
  normalizeOrientation,
  projectTargetToViewport
} from './panorama-orientation.mjs';

const $ = id => document.getElementById(id);
const video = $('cameraVideo');
const stage = $('cameraStage');
const marker = $('targetMarker');
const targetLabel = $('targetLabel');
const startButton = $('startButton');
const calibrateButton = $('calibrateButton');
const nextTargetButton = $('nextTargetButton');
const stopButton = $('stopButton');
const statusNode = $('guideStatus');
const errorMetric = $('errorMetric');
const sourceMetric = $('sourceMetric');
const qualityMetric = $('qualityMetric');

let stream = null;
let latestOrientation = null;
let orientationSource = null;
let referenceOrientation = null;
let targetWorldVector = null;
let targetYawOffset = 18;
let cameraStarting = false;
let alignedSince = null;
let animationRequest = 0;

function resizeCameraStage() {
  if (!video.videoWidth || !video.videoHeight) return;
  const ratio = video.videoWidth / video.videoHeight;
  const maximumHeight = Math.floor(window.innerHeight * 0.58);
  const maximumWidth = Math.floor(maximumHeight * ratio);
  stage.style.aspectRatio = video.videoWidth + ' / ' + video.videoHeight;
  stage.style.width = 'min(100%, ' + maximumWidth + 'px)';
}

function setStatus(message, state = 'info') {
  statusNode.textContent = message;
  statusNode.dataset.state = state;
}

function stopTest(message = 'Test zatrzymany. Aparat i czujniki zostały wyłączone.') {
  if (animationRequest) cancelAnimationFrame(animationRequest);
  animationRequest = 0;
  window.removeEventListener('deviceorientationabsolute', onAbsoluteOrientation, true);
  window.removeEventListener('deviceorientation', onRelativeOrientation, true);
  if (stream) {
    for (const track of stream.getTracks()) track.stop();
    stream = null;
  }
  video.pause();
  video.srcObject = null;
  stage.hidden = true;
  marker.hidden = true;
  targetLabel.hidden = true;
  latestOrientation = null;
  orientationSource = null;
  referenceOrientation = null;
  targetWorldVector = null;
  alignedSince = null;
  startButton.disabled = false;
  calibrateButton.disabled = true;
  nextTargetButton.disabled = true;
  stopButton.disabled = true;
  errorMetric.textContent = '—';
  sourceMetric.textContent = '—';
  qualityMetric.textContent = '—';
  setStatus(message);
}

function readOrientation(event, source) {
  let orientation;
  try {
    orientation = normalizeOrientation(event);
  } catch {
    return;
  }
  if (source === 'absolutny') {
    orientationSource = 'absolutny';
    latestOrientation = orientation;
  } else if (orientationSource !== 'absolutny') {
    orientationSource = 'względny';
    latestOrientation = orientation;
  }
  if (latestOrientation && !targetWorldVector) {
    calibrateButton.disabled = false;
    sourceMetric.textContent = orientationSource;
    setStatus('Czujniki działają. Przytrzymaj telefon pionowo i kliknij „Ustaw kierunek początkowy”.');
  }
  scheduleRender();
}

function onAbsoluteOrientation(event) {
  readOrientation(event, 'absolutny');
}

function onRelativeOrientation(event) {
  readOrientation(event, event.absolute === true ? 'absolutny' : 'względny');
}

function scheduleRender() {
  if (animationRequest) return;
  animationRequest = requestAnimationFrame(() => {
    animationRequest = 0;
    renderTarget();
  });
}

function renderTarget() {
  if (!latestOrientation || !targetWorldVector || stage.hidden) return;
  const bounds = stage.getBoundingClientRect();
  if (bounds.width <= 0 || bounds.height <= 0) return;
  let projection;
  try {
    projection = projectTargetToViewport(
      targetWorldVector,
      latestOrientation,
      bounds.width,
      bounds.height,
      68
    );
  } catch (error) {
    setStatus(error?.message || 'Nie udało się obliczyć położenia celu.', 'error');
    return;
  }

  marker.hidden = !projection.inFront;
  targetLabel.hidden = !projection.inFront;
  if (!projection.inFront) {
    errorMetric.textContent = projection.angularErrorDeg.toFixed(1) + '°';
    sourceMetric.textContent = orientationSource || '—';
    qualityMetric.textContent = 'za aparatem';
    alignedSince = null;
    marker.classList.remove('aligned');
    setStatus('Cel znajduje się za kierunkiem aparatu. Obracaj telefon powoli, aż znacznik pojawi się w kadrze.');
    return;
  }
  const edge = 22;
  const x = Math.max(edge, Math.min(bounds.width - edge, projection.x));
  const y = Math.max(edge, Math.min(bounds.height - edge, projection.y));
  marker.style.left = x + 'px';
  marker.style.top = y + 'px';

  const error = projection.angularErrorDeg;
  errorMetric.textContent = error.toFixed(1) + '°';
  sourceMetric.textContent = orientationSource || '—';
  const inBounds = projection.inFront &&
    projection.x >= edge && projection.x <= bounds.width - edge &&
    projection.y >= edge && projection.y <= bounds.height - edge;

  if (error <= 4 && inBounds) {
    marker.hidden = false;
    marker.classList.add('aligned');
    qualityMetric.textContent = 'blisko celu';
    if (alignedSince === null) alignedSince = performance.now();
    const stableFor = performance.now() - alignedSince;
    if (stableFor >= 900) {
      qualityMetric.textContent = 'ustabilizowany';
      setStatus('Cel osiągnięty — znacznik jest blisko środka i utrzymuje się stabilnie. To tylko test naprowadzania; nie wykonujemy zdjęcia.', 'success');
    } else {
      setStatus('Prawie idealnie. Utrzymaj telefon spokojnie przez chwilę.');
    }
  } else {
    marker.hidden = false;
    marker.classList.remove('aligned');
    alignedSince = null;
    qualityMetric.textContent = 'naprowadzanie';
    if (projection.x < edge) {
      setStatus('Przesuń telefon w lewo — cel jest przy lewej krawędzi.');
    } else if (projection.x > bounds.width - edge) {
      setStatus('Przesuń telefon w prawo — cel jest przy prawej krawędzi.');
    } else if (projection.y < edge) {
      setStatus('Skieruj telefon trochę wyżej — cel jest przy górnej krawędzi.');
    } else if (projection.y > bounds.height - edge) {
      setStatus('Skieruj telefon trochę niżej — cel jest przy dolnej krawędzi.');
    } else {
      setStatus('Nakieruj żółty znacznik na biały celownik pośrodku obrazu.');
    }
  }
}

async function startTest() {
  if (cameraStarting || stream) return;
  cameraStarting = true;
  startButton.disabled = true;
  setStatus('Uruchamiam kamerę i czujniki telefonu…');
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Aparat wymaga HTTPS i obsługi kamery w Chrome.');
    }
    if (typeof window.DeviceOrientationEvent === 'undefined') {
      throw new Error('Ta przeglądarka nie udostępnia czujników orientacji.');
    }

    let permission = 'granted';
    const requestPermission = window.DeviceOrientationEvent.requestPermission;
    if (typeof requestPermission === 'function') {
      permission = await requestPermission.call(window.DeviceOrientationEvent);
    }
    if (permission !== 'granted') throw new Error('Nie przyznano zgody na czujniki ruchu.');

    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1600 },
        height: { ideal: 2133 }
      }
    });
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    resizeCameraStage();
    stage.hidden = false;
    window.addEventListener('deviceorientationabsolute', onAbsoluteOrientation, true);
    window.addEventListener('deviceorientation', onRelativeOrientation, true);
    calibrateButton.disabled = !latestOrientation;
    nextTargetButton.disabled = true;
    stopButton.disabled = false;
    setStatus('Aparat działa. Czekam na dane z czujników. Trzymaj telefon pionowo.');
    if (screen.orientation?.angle && screen.orientation.angle !== 0) {
      setStatus('Obróć ekran do ustawienia pionowego, aby test naprowadzania był miarodajny.', 'error');
    }
    scheduleRender();
  } catch (error) {
    stopTest(error?.message || 'Nie udało się uruchomić aparatu i czujników.');
  } finally {
    cameraStarting = false;
    startButton.disabled = Boolean(stream);
  }
}

function calibrate() {
  if (!latestOrientation) {
    setStatus('Najpierw poczekaj na dane z czujników telefonu.', 'error');
    return;
  }
  referenceOrientation = { ...latestOrientation };
  marker.hidden = false;
  targetLabel.hidden = false;
  targetYawOffset = 18;
  targetWorldVector = createTargetWorldVector(referenceOrientation, targetYawOffset, 0);
  alignedSince = null;
  nextTargetButton.disabled = false;
  setStatus('Ustawiono kierunek początkowy. Żółty cel jest około 18° na prawo od kierunku bazowego.');
  scheduleRender();
}

function nextTarget() {
  if (!referenceOrientation) return;
  targetYawOffset += 30;
  if (targetYawOffset > 150) targetYawOffset = -150;
  targetWorldVector = createTargetWorldVector(referenceOrientation, targetYawOffset, 0);
  alignedSince = null;
  qualityMetric.textContent = 'nowy punkt';
  setStatus('Następny punkt ustawiony. Nakieruj znacznik na środek celownika.');
  scheduleRender();
}

startButton.addEventListener('click', startTest);
calibrateButton.addEventListener('click', calibrate);
nextTargetButton.addEventListener('click', nextTarget);
stopButton.addEventListener('click', () => stopTest());
window.addEventListener('pagehide', () => stopTest());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && stream) stopTest('Test zatrzymany, ponieważ karta przestała być aktywna.');
});
window.addEventListener('resize', () => { resizeCameraStage(); scheduleRender(); });

