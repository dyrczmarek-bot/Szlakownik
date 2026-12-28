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
const nextRowButton = $('nextRowButton');
const progressNode = $('progressText');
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
const POINTS_PER_ROW = 12;
let targetYawOffset = 30;
let targetIndex = 0;
let rowNumber = 1;
let rowElevationDeg = 0;
let rowComplete = false;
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

function updateProgress() {
  progressNode.textContent = `Rząd poziomy ${rowNumber} · punkt ${targetIndex}/${POINTS_PER_ROW} · elewacja ${rowElevationDeg.toFixed(0)}°`;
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
  nextRowButton.disabled = true;
  nextRowButton.hidden = true;
  targetIndex = 0;
  rowNumber = 1;
  rowElevationDeg = 0;
  rowComplete = false;
  updateProgress();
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
    calibrateButton.disabled = orientationSource !== 'absolutny';
    sourceMetric.textContent = orientationSource;
    if (orientationSource === 'absolutny') {
      setStatus('Czujniki absolutne działają. Przytrzymaj telefon pionowo i kliknij „Ustaw kierunek początkowy”.');
    } else {
      setStatus('Do poziomego rzędu potrzebny jest odczyt absolutny kompasu. Ten telefon/przeglądarka udostępnia teraz tylko odczyt względny.', 'error');
    }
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
    nextTargetButton.disabled = true;
    nextRowButton.disabled = true;
    nextRowButton.hidden = true;
    rowComplete = false;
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
      if (targetIndex === POINTS_PER_ROW) {
        rowComplete = true;
        nextTargetButton.disabled = true;
        nextRowButton.hidden = false;
        nextRowButton.disabled = false;
        setStatus(`Rząd poziomy ukończony: ${POINTS_PER_ROW}/${POINTS_PER_ROW}. Wszystkie punkty pozostały na tej samej wysokości. Możesz rozpocząć osobny rząd +10° lub zatrzymać test.`, 'success');
      } else {
        nextTargetButton.disabled = false;
        setStatus(`Punkt ${targetIndex}/${POINTS_PER_ROW} osiągnięty i ustabilizowany. Możesz przejść do następnego punktu w tym samym poziomym rzędzie.`, 'success');
      }
    } else {
      nextTargetButton.disabled = true;
      setStatus('Prawie idealnie. Utrzymaj telefon spokojnie przez chwilę.');
    }
  } else {
    nextTargetButton.disabled = true;
    nextRowButton.disabled = true;
    nextRowButton.hidden = true;
    rowComplete = false;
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
      permission = await requestPermission.call(window.DeviceOrientationEvent, true);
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
    calibrateButton.disabled = !latestOrientation || orientationSource !== 'absolutny';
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
  if (orientationSource !== 'absolutny') {
    setStatus('Nie można ustawić poziomego rzędu bez absolutnego kierunku kompasu. Użyj urządzenia/przeglądarki z odczytem absolutnym.', 'error');
    return;
  }
  referenceOrientation = { ...latestOrientation };
  marker.hidden = false;
  targetLabel.hidden = false;
  rowNumber = 1;
  rowElevationDeg = 0;
  targetIndex = 1;
  targetYawOffset = 30;
  rowComplete = false;
  targetWorldVector = createTargetWorldVector(referenceOrientation, targetYawOffset, rowElevationDeg);
  alignedSince = null;
  nextTargetButton.disabled = true;
  nextRowButton.disabled = true;
  nextRowButton.hidden = true;
  updateProgress();
  qualityMetric.textContent = 'naprowadzanie';
  setStatus('Punkt 1/12: pierwszy rząd jest poziomy. Nakieruj znacznik na środek; nie podnoś telefonu między punktami.');
  scheduleRender();
}

function nextTarget() {
  if (!referenceOrientation || rowComplete || targetIndex >= POINTS_PER_ROW) return;
  targetIndex += 1;
  targetYawOffset = targetIndex * 30;
  targetWorldVector = createTargetWorldVector(referenceOrientation, targetYawOffset, rowElevationDeg);
  alignedSince = null;
  nextTargetButton.disabled = true;
  nextRowButton.disabled = true;
  nextRowButton.hidden = true;
  qualityMetric.textContent = 'nowy punkt';
  updateProgress();
  setStatus(`Punkt ${targetIndex}/${POINTS_PER_ROW}: obróć telefon tylko w poziomie o kolejne 30°. Nie zmieniaj wysokości ani pochylenia rzędu.`);
  scheduleRender();
}

function nextRow() {
  if (!referenceOrientation || !rowComplete) return;
  if (rowElevationDeg >= 60) {
    nextRowButton.disabled = true;
    setStatus('Zakończono testowe poziome rzędy do +60°. Zatrzymaj test; zakres pionowy wymaga osobnego planu kalibracji.');
    return;
  }
  rowNumber += 1;
  rowElevationDeg += 10;
  targetIndex = 1;
  targetYawOffset = 30;
  rowComplete = false;
  targetWorldVector = createTargetWorldVector(referenceOrientation, targetYawOffset, rowElevationDeg);
  alignedSince = null;
  nextTargetButton.disabled = true;
  nextRowButton.disabled = true;
  nextRowButton.hidden = true;
  qualityMetric.textContent = 'nowy rząd';
  updateProgress();
  setStatus(`Rozpoczęto osobny rząd poziomy ${rowNumber}, na stałej elewacji +${rowElevationDeg}°. W tym rzędzie wszystkie 12 punktów pozostają na tej samej wysokości kątowej.`);
  scheduleRender();
}

startButton.addEventListener('click', startTest);
calibrateButton.addEventListener('click', calibrate);
nextTargetButton.addEventListener('click', nextTarget);
nextRowButton.addEventListener('click', nextRow);
stopButton.addEventListener('click', () => stopTest());
window.addEventListener('pagehide', () => stopTest());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && stream) stopTest('Test zatrzymany, ponieważ karta przestała być aktywna.');
});
window.addEventListener('resize', () => { resizeCameraStage(); scheduleRender(); });

