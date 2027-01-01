import {
  createTargetWorldVector,
  normalizeOrientation,
  orientationMatrix,
  projectTargetToViewport,
  projectTargetDirectionToViewportEdge,
  createNadirApproachVector
} from './panorama-orientation.mjs';
import {
  detectBriefFeatures,
  matchBriefFeatures,
  estimateRelativeRotationAcrossFov,
  estimateGlobalHorizontalFov,
  assessGlobalFovCandidates,
  isSphericalPreviewReady,
  rotationAngularDifferenceDeg,
  optimizeRotationPoseGraph,
  inspectRotationPoseGraph,
  selectPoseGraphCandidatePairs,
  rankVisualOverlapCandidates,
  assessFeatureAlignmentQuality,
  getAspectPreservingDimensions,
  summarizePanoramaFrameMetadata,
  summarizePoseGraphEdgeResiduals,
  summarizeRemainingBridgeCandidates,
  pruneInconsistentPoseGraphLoopEdges,
  assessPoseGraphCandidateConsistency,
  selectSharedPoseGraphFovCandidates,
  selectBridgeHorizontalFovCandidates
} from './panorama-stitching.mjs';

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

const cameraDiagnosticPanel = document.createElement('section');
cameraDiagnosticPanel.className = 'panel';
cameraDiagnosticPanel.style.marginTop = '14px';
const cameraDiagnosticHeading = document.createElement('h2');
cameraDiagnosticHeading.textContent = 'Diagnostyka tylnego aparatu';
const cameraDiagnosticHelp = document.createElement('p');
cameraDiagnosticHelp.className = 'note';
cameraDiagnosticHelp.textContent = 'Sprawdza rozdzielczość strumienia, tryb tylnego aparatu i dostępny zoom. Gdy przeglądarka udostępnia sterowanie zoomem, ustawia 1×. Test nie wykonuje ani nie zapisuje zdjęć.';
const cameraDiagnosticButton = document.createElement('button');
cameraDiagnosticButton.type = 'button';
cameraDiagnosticButton.textContent = 'Sprawdź aparat bez robienia zdjęć';
const cameraDiagnosticOutput = document.createElement('pre');
cameraDiagnosticOutput.className = 'status';
cameraDiagnosticOutput.setAttribute('role', 'status');
cameraDiagnosticOutput.setAttribute('aria-live', 'polite');
cameraDiagnosticOutput.textContent = 'Diagnostyka nie została jeszcze uruchomiona.';

const cameraChoiceHeading = document.createElement('h3');
cameraChoiceHeading.textContent = 'Porównanie dostępnych obiektywów';
const cameraChoiceHelp = document.createElement('p');
cameraChoiceHelp.className = 'note';
cameraChoiceHelp.textContent = 'Telefon udostępnia kilka kamer. Poniżej możesz uruchomić podgląd każdej z nich osobno, bez robienia zdjęć. Porównaj ten sam nieruchomy widok. Nie zakładamy, że numer kamery oznacza konkretny obiektyw.';
const cameraChoiceButton = document.createElement('button');
cameraChoiceButton.type = 'button';
cameraChoiceButton.textContent = 'Pokaż wszystkie dostępne kamery';
const cameraChoiceList = document.createElement('div');
cameraChoiceList.style.display = 'grid';
cameraChoiceList.style.gridTemplateColumns = '1fr';
cameraChoiceList.style.gap = '8px';
const cameraChoiceOutput = document.createElement('pre');
cameraChoiceOutput.className = 'status';
cameraChoiceOutput.setAttribute('role', 'status');
cameraChoiceOutput.setAttribute('aria-live', 'polite');
cameraChoiceOutput.textContent = 'Lista kamer nie została jeszcze odczytana.';
const cameraChoiceVideo = document.createElement('video');
cameraChoiceVideo.hidden = true;
cameraChoiceVideo.muted = true;
cameraChoiceVideo.playsInline = true;
cameraChoiceVideo.autoplay = true;
cameraChoiceVideo.style.width = '100%';
cameraChoiceVideo.style.maxHeight = '48dvh';
cameraChoiceVideo.style.objectFit = 'contain';
cameraChoiceVideo.style.borderRadius = '12px';
cameraChoiceVideo.style.background = '#07170f';
const cameraChoiceStopButton = document.createElement('button');
cameraChoiceStopButton.type = 'button';
cameraChoiceStopButton.textContent = 'Zatrzymaj podgląd kamery';
cameraChoiceStopButton.hidden = true;
cameraDiagnosticPanel.append(
  cameraDiagnosticHeading,
  cameraDiagnosticHelp,
  cameraDiagnosticButton,
  cameraDiagnosticOutput,
  cameraChoiceHeading,
  cameraChoiceHelp,
  cameraChoiceButton,
  cameraChoiceList,
  cameraChoiceOutput,
  cameraChoiceVideo,
  cameraChoiceStopButton
);
// Camera preflight must be available before a new series is created.
sessionPanel.append(cameraDiagnosticPanel);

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

const stitchPanel = document.createElement('section');
stitchPanel.className = 'panel';
stitchPanel.style.marginTop = '14px';
const stitchHeading = document.createElement('h2');
stitchHeading.textContent = 'Własny algorytm panoramy 360° — etap 3';
const stitchHelp = document.createElement('p');
stitchHelp.className = 'note';
stitchHelp.textContent = 'Globalne dopasowanie 38 kadrów w jednym grafie: sąsiednie zdjęcia oraz pionowe połączenia poziomego, dolnego i górnego rzędu. Odczyty czujników są tylko słabą wskazówką; wiarygodne cechy obrazu mają większy wpływ. Raport pokazuje rzeczywiste reszty dopasowania, bez wymuszania zerowego błędu domknięcia. Oryginały pozostają bez zmian; to prototyp przed pełną korekcją paralaksy i szwów.';
const stitchButton = document.createElement('button');
stitchButton.type = 'button';
stitchButton.textContent = 'Zbuduj dopasowany podgląd 360°';
stitchButton.disabled = true;
const stitchStatus = document.createElement('pre');
stitchStatus.className = 'status';
stitchStatus.setAttribute('role', 'status');
stitchStatus.setAttribute('aria-live', 'polite');
stitchStatus.textContent = 'Podgląd będzie dostępny po otwarciu kompletnej serii 38 ujęć.';
const stitchImage = document.createElement('img');
stitchImage.alt = 'Roboczy, płaski podgląd equirektangularny panoramy 360 stopni';
stitchImage.hidden = true;
stitchImage.style.width = '100%';
stitchImage.style.height = 'auto';
stitchImage.style.marginTop = '12px';
stitchImage.style.borderRadius = '12px';
stitchImage.style.background = '#101814';
stitchPanel.append(stitchHeading, stitchHelp, stitchButton, stitchStatus, stitchImage);
qualityPanel.after(stitchPanel);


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
let cameraChoiceStream = null;
let lastDiagnosticDeviceId = null;
let currentCameraInfo = null;
let currentSession = null;
let currentIndex = 0;
let retakeIndex = null;
let previewUrls = [];
let cameraStarting = false;
let stitchPreviewUrl = null;
let latestCaptureOrientation = null;
let captureOrientationSource = null;
let referenceOrientation = null;
let targetWorldVector = null;
let nadirApproachPhase = null;
let alignedSince = null;
let alignmentTimer = 0;
let guidanceAnimationFrame = 0;
let captureInProgress = false;
let orientationListenersActive = false;
let manualCameraConfirmation = false;

function setStatus(node, message, state = 'info') {
  node.textContent = message;
  node.dataset.state = state;
}

function readCameraTrackInfo(track) {
  const settings = typeof track?.getSettings === 'function' ? track.getSettings() : {};
  const capabilities = typeof track?.getCapabilities === 'function'
    ? track.getCapabilities()
    : {};
  const zoomRange = capabilities?.zoom &&
    Number.isFinite(capabilities.zoom.min) &&
    Number.isFinite(capabilities.zoom.max)
    ? {
        min: capabilities.zoom.min,
        max: capabilities.zoom.max,
        step: Number.isFinite(capabilities.zoom.step) ? capabilities.zoom.step : null
      }
    : null;
  return {
    facingMode: typeof settings.facingMode === 'string' ? settings.facingMode : null,
    width: Number.isFinite(settings.width) ? settings.width : null,
    height: Number.isFinite(settings.height) ? settings.height : null,
    aspectRatio: Number.isFinite(settings.aspectRatio) ? settings.aspectRatio : null,
    frameRate: Number.isFinite(settings.frameRate) ? settings.frameRate : null,
    zoom: Number.isFinite(settings.zoom) ? settings.zoom : null,
    deviceId: typeof settings.deviceId === 'string' ? settings.deviceId : null,
    zoomRange
  };
}

async function prepareOneXCameraTrack(track) {
  const before = readCameraTrackInfo(track);
  const canSelectOneX = before.zoomRange &&
    before.zoomRange.min <= 1 &&
    before.zoomRange.max >= 1 &&
    typeof track?.applyConstraints === 'function';
  let zoomAction = 'unavailable';
  let zoomError = null;

  if (canSelectOneX) {
    if (Number.isFinite(before.zoom) && Math.abs(before.zoom - 1) <= 0.02) {
      zoomAction = 'already-one-x';
    } else {
      try {
        await track.applyConstraints({ advanced: [{ zoom: 1 }] });
        zoomAction = 'set-to-one-x';
      } catch (error) {
        zoomAction = 'set-failed';
        zoomError = error?.message || 'Chrome odrzucił ustawienie zoomu 1×.';
      }
    }
  }

  const after = readCameraTrackInfo(track);
  const zoomOneXVerified = Number.isFinite(after.zoom)
    ? Math.abs(after.zoom - 1) <= 0.02
    : Boolean(after.zoomRange &&
        Math.abs(after.zoomRange.min - 1) <= 0.02 &&
        Math.abs(after.zoomRange.max - 1) <= 0.02);
  return {
    ...after,
    zoomBefore: before.zoom,
    zoomAction,
    zoomError,
    zoomOneXVerified
  };
}

function formatCameraTrackInfo(info) {
  const dimensions = Number.isFinite(info.width) && Number.isFinite(info.height)
    ? info.width + '×' + info.height + ' px'
    : 'brak danych';
  const aspect = Number.isFinite(info.aspectRatio)
    ? info.aspectRatio.toFixed(3).replace('.', ',')
    : 'brak danych';
  const videoDimensions = Number.isFinite(info.videoWidth) && Number.isFinite(info.videoHeight)
    ? info.videoWidth + '×' + info.videoHeight + ' px'
    : 'brak danych';
  const videoAspect = Number.isFinite(info.videoAspectRatio)
    ? info.videoAspectRatio.toFixed(3).replace('.', ',')
    : 'brak danych';
  const zoomBefore = Number.isFinite(info.zoomBefore)
    ? info.zoomBefore.toFixed(2).replace('.', ',') + '×'
    : 'nieudostępniony';
  const zoomAfter = Number.isFinite(info.zoom)
    ? info.zoom.toFixed(2).replace('.', ',') + '×'
    : 'nieudostępniony';
  const range = info.zoomRange
    ? info.zoomRange.min + '–' + info.zoomRange.max + '×'
    : 'brak sterowania zoomem';
  const newline = String.fromCharCode(10);
  return [
    'Wybrany aparat: ' + (info.deviceLabel || 'nazwa nieudostępniona przez Chrome'),
    'Tryb kamery: ' + (info.facingMode || 'nieudostępniony'),
    'Dostępne kamery wideo: ' +
      (Number.isFinite(info.videoInputCount) ? info.videoInputCount : 'brak danych'),
    'Rozdzielczość ścieżki kamery: ' + dimensions,
    'Proporcje ścieżki kamery: ' + aspect,
    'Wymiary obrazu przekazanego do video: ' + videoDimensions,
    'Proporcje obrazu video: ' + videoAspect,
    'Zoom przed / po sprawdzeniu: ' + zoomBefore + ' / ' + zoomAfter,
    'Zakres zoomu: ' + range,
    'Próba ustawienia 1×: ' + info.zoomAction,
    info.zoomOneXVerified
      ? 'Weryfikacja 1×: potwierdzona'
      : 'Weryfikacja 1×: niepotwierdzona — przeglądarka nie udostępniła wystarczających danych.',
    info.zoomError ? 'Błąd ustawienia zoomu: ' + info.zoomError : ''
  ].filter(Boolean).join(newline);
}
async function runCameraDiagnostics() {
  if (cameraDiagnosticButton.disabled) return;
  cameraDiagnosticButton.disabled = true;
  cameraDiagnosticOutput.textContent = 'Uruchamiam strumień aparatu bez wykonywania zdjęć…';
  let stream = null;
  let diagnosticVideo = null;
  try {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Diagnostyka aparatu wymaga HTTPS i obsługi kamery przez Chrome.');
    }
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1600 },
        height: { ideal: 2133 }
      }
    });
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error('Chrome nie zwrócił ścieżki tylnego aparatu.');
    const info = await prepareOneXCameraTrack(track);
    lastDiagnosticDeviceId = info.deviceId;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const selectedDevice = devices.find(device =>
      device.kind === 'videoinput' && info.deviceId && device.deviceId === info.deviceId
    );
    diagnosticVideo = document.createElement('video');
    diagnosticVideo.muted = true;
    diagnosticVideo.playsInline = true;
    diagnosticVideo.autoplay = true;
    diagnosticVideo.style.position = 'fixed';
    diagnosticVideo.style.width = '1px';
    diagnosticVideo.style.height = '1px';
    diagnosticVideo.style.opacity = '0';
    diagnosticVideo.style.pointerEvents = 'none';
    diagnosticVideo.srcObject = stream;
    document.body.append(diagnosticVideo);
    await diagnosticVideo.play();
    if (!diagnosticVideo.videoWidth || !diagnosticVideo.videoHeight) {
      await new Promise(resolve =>
        diagnosticVideo.addEventListener('loadedmetadata', resolve, { once: true })
      );
    }
    info.videoWidth = diagnosticVideo.videoWidth || null;
    info.videoHeight = diagnosticVideo.videoHeight || null;
    info.videoAspectRatio = info.videoWidth && info.videoHeight
      ? info.videoWidth / info.videoHeight
      : null;
    info.deviceLabel = selectedDevice?.label || null;
    info.videoInputCount = devices.filter(device => device.kind === 'videoinput').length;
    cameraDiagnosticOutput.textContent = formatCameraTrackInfo(info) +
      String.fromCharCode(10, 10) +
      'Test zakończony. Nie wykonano ani nie zapisano żadnego zdjęcia.';
  } catch (error) {
    cameraDiagnosticOutput.textContent = error?.message || 'Nie udało się sprawdzić parametrów aparatu.';
  } finally {
    if (diagnosticVideo) {
      diagnosticVideo.pause();
      diagnosticVideo.srcObject = null;
      diagnosticVideo.remove();
    }
    for (const track of stream?.getTracks?.() || []) track.stop();
    cameraDiagnosticButton.disabled = false;
  }
}
cameraDiagnosticButton.addEventListener('click', runCameraDiagnostics);

function stopCameraChoicePreview() {
  if (cameraChoiceStream) {
    for (const track of cameraChoiceStream.getTracks()) track.stop();
    cameraChoiceStream = null;
  }
  cameraChoiceVideo.pause();
  cameraChoiceVideo.srcObject = null;
  cameraChoiceVideo.hidden = true;
  cameraChoiceStopButton.hidden = true;
}

async function previewSpecificCamera(device) {
  stopCameraChoicePreview();
  cameraChoiceOutput.textContent = 'Uruchamiam podgląd: ' +
    (device.label || 'kamera bez nazwy') + '…';
  cameraChoiceList.querySelectorAll('button').forEach(button => {
    button.disabled = true;
  });
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        deviceId: { exact: device.deviceId },
        width: { ideal: 1600 },
        height: { ideal: 2133 }
      }
    });
    const track = stream.getVideoTracks()[0];
    if (!track) throw new Error('Wybrana kamera nie udostępniła obrazu.');
    const info = await prepareOneXCameraTrack(track);
    cameraChoiceStream = stream;
    cameraChoiceVideo.srcObject = stream;
    cameraChoiceVideo.hidden = false;
    await cameraChoiceVideo.play();
    if (!cameraChoiceVideo.videoWidth || !cameraChoiceVideo.videoHeight) {
      await new Promise(resolve =>
        cameraChoiceVideo.addEventListener('loadedmetadata', resolve, { once: true })
      );
    }
    info.videoWidth = cameraChoiceVideo.videoWidth || null;
    info.videoHeight = cameraChoiceVideo.videoHeight || null;
    info.videoAspectRatio = info.videoWidth && info.videoHeight
      ? info.videoWidth / info.videoHeight
      : null;
    info.deviceLabel = device.label || 'nazwa nieudostępniona przez Chrome';
    info.videoInputCount = cameraChoiceList.dataset.deviceCount
      ? Number(cameraChoiceList.dataset.deviceCount)
      : null;
    cameraChoiceOutput.textContent = formatCameraTrackInfo(info) +
      String.fromCharCode(10, 10) +
      'Podgląd na żywo. Nie wykonano ani nie zapisano żadnego zdjęcia.';
    cameraChoiceStopButton.hidden = false;
  } catch (error) {
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
    }
    cameraChoiceOutput.textContent = error?.message ||
      'Nie udało się uruchomić podglądu wybranej kamery.';
    cameraChoiceVideo.hidden = true;
  } finally {
    cameraChoiceList.querySelectorAll('button').forEach(button => {
      button.disabled = false;
    });
  }
}

async function showAvailableCameras() {
  if (cameraChoiceButton.disabled) return;
  cameraChoiceButton.disabled = true;
  stopCameraChoicePreview();
  cameraChoiceList.replaceChildren();
  cameraChoiceOutput.textContent = 'Odczytuję listę urządzeń wideo…';
  try {
    if (!navigator.mediaDevices?.enumerateDevices) {
      throw new Error('Chrome nie udostępnia listy dostępnych kamer.');
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter(device => device.kind === 'videoinput');
    cameraChoiceList.dataset.deviceCount = String(cameras.length);
    if (!cameras.length) {
      cameraChoiceOutput.textContent = 'Chrome nie zwrócił żadnej kamery wideo.';
      return;
    }
    cameras.forEach((device, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      const label = device.label || 'Kamera ' + (index + 1) + ' — nazwa niedostępna';
      button.textContent = (device.deviceId === lastDiagnosticDeviceId
        ? 'Domyślnie wybrana · '
        : 'Podgląd · ') + label;
      button.style.width = '100%';
      button.addEventListener('click', () => previewSpecificCamera(device));
      cameraChoiceList.append(button);
    });
    cameraChoiceOutput.textContent = [
      'Liczba dostępnych kamer: ' + cameras.length,
      'Domyślnie wybrana przez facingMode: ' +
        (cameras.find(device => device.deviceId === lastDiagnosticDeviceId)?.label ||
          'nieustalona'),
      'Wybierz po kolei każdą kamerę i porównaj ten sam nieruchomy widok.'
    ].join(String.fromCharCode(10));
  } catch (error) {
    cameraChoiceOutput.textContent = error?.message ||
      'Nie udało się odczytać dostępnych kamer.';
  } finally {
    cameraChoiceButton.disabled = false;
  }
}

cameraChoiceButton.addEventListener('click', showAvailableCameras);
cameraChoiceStopButton.addEventListener('click', stopCameraChoicePreview);
window.addEventListener('pagehide', stopCameraChoicePreview);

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
const cameraPreflightButton = document.createElement('button');
cameraPreflightButton.type = 'button';
cameraPreflightButton.textContent = 'Potwierdzam: tylny aparat i zoom 1×';
cameraPreflightButton.style.width = '100%';
cameraPreflightButton.style.marginTop = '8px';
cameraPreflightButton.hidden = true;
const cameraPreflightStatus = document.createElement('p');
cameraPreflightStatus.className = 'note';
cameraPreflightStatus.textContent = 'Jeśli Chrome nie udostępnia odczytu zoomu, przed fotografowaniem trzeba ręcznie potwierdzić tylny aparat 1×.';
captureGuidancePanel.append(captureCalibrationButton, cameraPreflightButton, cameraPreflightStatus, captureGuidanceStatus, captureGuidanceHelp);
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
const captureDirectionHint = document.createElement('div');
Object.assign(captureDirectionHint.style, {
  position: 'absolute', left: '50%', top: '50%',
  transform: 'translate(-50%, -50%)', zIndex: '6',
  width: '104px', minHeight: '80px', boxSizing: 'border-box',
  padding: '6px', border: '2px solid #ffdc52', borderRadius: '12px',
  background: '#07170ff2', color: '#fff',
  boxShadow: '0 0 0 3px #07170f99, 0 0 18px #ffdc52',
  display: 'none', flexDirection: 'column', alignItems: 'center',
  justifyContent: 'center', gap: '0', textAlign: 'center',
  fontWeight: '900', pointerEvents: 'none'
});
const captureDirectionArrow = document.createElement('span');
captureDirectionArrow.style.fontSize = '32px';
captureDirectionArrow.style.lineHeight = '1';
const captureDirectionText = document.createElement('span');
Object.assign(captureDirectionText.style, {
  marginTop: '3px', fontSize: '10px', lineHeight: '1.15',
  whiteSpace: 'normal', overflowWrap: 'anywhere'
});
captureDirectionHint.append(captureDirectionArrow, captureDirectionText);
cameraStage.append(centreReticle, captureTargetMarker, captureTargetLabel, captureDirectionHint);
startCameraButton.textContent = 'Uruchom tylny aparat i czujniki';
captureButton.hidden = true;
cameraPreflightButton.addEventListener('click', () => {
  if (!cameraStream || !currentCameraInfo) {
    setStatus(cameraPreflightStatus, 'Najpierw uruchom aparat.', 'error');
    return;
  }
  manualCameraConfirmation = true;
  currentCameraInfo = {
    ...currentCameraInfo,
    manualOneXConfirmed: true,
    zoomConfirmationMethod: 'manual-user-confirmation'
  };
  cameraPreflightButton.disabled = true;
  cameraPreflightButton.textContent = 'Aparat 1× potwierdzony ręcznie';
  cameraPreflightStatus.textContent = 'Potwierdzono ręcznie: tylny aparat, zoom 1×. Każde zdjęcie zapisze tę informację.';
  setStatus(captureStatus, 'Kontrola aparatu zaliczona. Możesz wykonać całą sekwencję 38 ujęć.', 'success');
  scheduleCaptureGuidance();
});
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

async function saveFrame(
  sessionId,
  index,
  blob,
  width,
  height,
  orientation = null,
  cameraInfo = null
) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['sessions', 'frames'], 'readwrite');
    const sessions = tx.objectStore('sessions');
    const frames = tx.objectStore('frames');
    frames.put({
      sessionId, index, blob, width, height,
      orientation,
      cameraInfo,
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
  currentCameraInfo = null;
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
  captureDirectionHint.style.display = 'none';
  nadirApproachPhase = null;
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
  stitchPreviewUrl = null;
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

function captureTargetForCurrentPhase(item) {
  if (item.ring === 'nadir' && nadirApproachPhase === 'return-to-start') {
    return createNadirApproachVector(referenceOrientation);
  }
  return captureTargetForFrame(item);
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
      targetWorldVector || captureTargetForCurrentPhase(item),
      latestCaptureOrientation,
      bounds.width,
      bounds.height,
      68
    );
  } catch (error) {
    captureTargetMarker.style.display = 'none';
    captureTargetLabel.style.display = 'none';
    captureDirectionHint.style.display = 'none';
    setStatus(captureGuidanceStatus, error?.message || 'Nie udało się obliczyć położenia celu.', 'error');
    resetCaptureAlignment();
    return;
  }

  const edge = 26;
  const inBounds = projection.x >= edge && projection.x <= bounds.width - edge &&
    projection.y >= edge && projection.y <= bounds.height - edge;

  // The nadir is antipodal to the zenith, so its azimuth is undefined there.
  // First lead the user back to the calibrated starting heading (same meridian),
  // then switch to the true vertical-down target.
  if (item.ring === 'nadir' && nadirApproachPhase === 'return-to-start' &&
      projection.inFront && inBounds && projection.angularErrorDeg <= 7) {
    nadirApproachPhase = 'point-down';
    targetWorldVector = [0, 0, -1];
    resetCaptureAlignment();
    setStatus(
      captureGuidanceStatus,
      'Kierunek początkowy odnaleziony. Teraz opuść telefon pionowo w dół do nadiru.',
      'success'
    );
    captureGuidanceHelp.textContent =
      'Wróciłeś do początkowego kierunku. Teraz skieruj aparat pionowo w dół — bez obracania się za plecy.';
    scheduleCaptureGuidance();
    return;
  }

  // Never hide an off-screen target without showing where to look for it.
  // This is especially important when the capture plan switches to another row.
  if (!projection.inFront || !inBounds) {
    captureTargetMarker.style.display = 'none';
    captureTargetLabel.style.display = 'none';
    const direction = projectTargetDirectionToViewportEdge(
      projection.cameraVector,
      bounds.width,
      bounds.height,
      68
    );
    captureDirectionHint.style.left = direction.x + 'px';
    captureDirectionHint.style.top = direction.y + 'px';
    captureDirectionArrow.textContent = direction.arrow;
    captureDirectionText.textContent = direction.label;
    captureDirectionHint.style.display = 'flex';
    resetCaptureAlignment();
    setStatus(
      captureGuidanceStatus,
      'Punkt jest poza ekranem. Szukaj go w kierunku żółtej strzałki: ' + direction.label + '.'
    );
    return;
  }

  captureDirectionHint.style.display = 'none';
  captureTargetMarker.style.left = projection.x + 'px';
  captureTargetMarker.style.top = projection.y + 'px';
  captureTargetMarker.style.display = 'block';
  captureTargetLabel.style.left = projection.x + 'px';
  captureTargetLabel.style.top = Math.min(bounds.height - 24, projection.y + 34) + 'px';
  captureTargetLabel.style.display = 'block';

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
  setStatus(captureGuidanceStatus, 'Nakieruj żółty znacznik na biały celownik pośrodku obrazu.');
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
    nadirApproachPhase = item?.ring === 'nadir' ? 'return-to-start' : null;
    targetWorldVector = item ? captureTargetForCurrentPhase(item) : null;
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
  const previousItem = PLAN[index - 1];
  captureGuidanceHelp.textContent = item.ring === 'nadir'
    ? 'Po zenicie podążaj za strzałką z powrotem do kierunku początkowego. Gdy go odnajdziesz, aplikacja poprowadzi telefon pionowo w dół do nadiru.'
    : previousItem && previousItem.ring !== item.ring
      ? 'Nowy pas: ' + item.label.toLowerCase() + '. Cel może być poza ekranem — szukaj żółtej strzałki przy krawędzi podglądu.'
      : 'Żółty znacznik prowadzi do kolejnego ujęcia. Jeśli punkt jest poza ekranem, strzałka przy krawędzi pokaże kierunek. Zdjęcie wykona się automatycznie po ustabilizowaniu celu.';
  captureDirectionHint.style.display = 'none';
  nadirApproachPhase = item.ring === 'nadir' ? 'return-to-start' : null;
  captureButton.textContent = retakeIndex === null ? 'Migawka automatyczna' : 'Powtórz wybrane ujęcie';
  captureButton.disabled = true;
  captureButton.hidden = true;
  resetCaptureAlignment();
  targetWorldVector = referenceOrientation ? captureTargetForCurrentPhase(item) : null;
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
    const cameraTrack = cameraStream.getVideoTracks()[0];
    if (!cameraTrack) throw new Error('Chrome nie zwrócił ścieżki tylnego aparatu.');
    currentCameraInfo = await prepareOneXCameraTrack(cameraTrack);
    manualCameraConfirmation = false;
    if (currentCameraInfo.facingMode && currentCameraInfo.facingMode !== 'environment') {
      throw new Error('Wybrany strumień nie potwierdza tylnego aparatu. Wybierz tylną kamerę i uruchom ponownie.');
    }
    video.srcObject = cameraStream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    currentCameraInfo = {
      ...currentCameraInfo,
      videoWidth: video.videoWidth || null,
      videoHeight: video.videoHeight || null,
      videoAspectRatio: video.videoWidth && video.videoHeight
        ? video.videoWidth / video.videoHeight
        : null
    };
    if (currentSession && Number(currentSession.frameCount || 0) === 0) {
      await updateSession(currentSession.id, { cameraInfo: currentCameraInfo });
      currentSession.cameraInfo = currentCameraInfo;
    }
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
    cameraPreflightButton.hidden = Boolean(currentCameraInfo.zoomOneXVerified);
    cameraPreflightButton.disabled = Boolean(currentCameraInfo.zoomOneXVerified);
    cameraPreflightStatus.textContent = currentCameraInfo.zoomOneXVerified
      ? 'Zoom 1× potwierdzony przez Chrome.'
      : 'Chrome nie udostępnił pewnego odczytu zoomu. Ustaw fizycznie 1× w aparacie i potwierdź przyciskiem poniżej. Bez tego zdjęcia nie będą wykonywane.';
    setStatus(
      captureStatus,
      'Aparat działa. ' + (currentCameraInfo.zoomOneXVerified
        ? 'Zoom 1× potwierdzony. '
        : 'Wymagane ręczne potwierdzenie tylnego aparatu 1×. ') +
        'Strumień ' + (currentCameraInfo.videoWidth || '?') + '×' +
        (currentCameraInfo.videoHeight || '?') + ' px. Sekwencja obejmuje wszystkie 38 ujęć.'
    );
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

const STITCH_HORIZONTAL_FOV_DEG = 68;
const STITCH_PREVIEW_WIDTH = 1024;
const STITCH_PREVIEW_HEIGHT = 512;

function cross3(left, right) {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0]
  ];
}

function normalize3(vector) {
  const magnitude = Math.hypot(...vector);
  if (!Number.isFinite(magnitude) || magnitude < 1e-8) return [0, 0, 1];
  return vector.map(value => value / magnitude);
}

function poseFromStoredOrientation(orientation) {
  const matrix = orientationMatrix(orientation);
  return {
    right: [matrix[0][0], matrix[1][0], matrix[2][0]],
    up: [matrix[0][1], matrix[1][1], matrix[2][1]],
    forward: [-matrix[0][2], -matrix[1][2], -matrix[2][2]]
  };
}

function buildNominalCameraPose(item, referenceOrientation, baseRight, storedOrientation = null) {
  if (storedOrientation) return poseFromStoredOrientation(storedOrientation);
  if (item.ring === 'zenith' || item.ring === 'nadir') {
    const forward = item.ring === 'zenith' ? [0, 0, 1] : [0, 0, -1];
    return { forward, right: baseRight, up: normalize3(cross3(baseRight, forward)) };
  }

  const elevation = item.ring === 'upper' ? 45 : item.ring === 'lower' ? -45 : 0;
  const forward = referenceOrientation
    ? createTargetWorldVector(referenceOrientation, item.bearing, elevation)
    : (() => {
        const yaw = item.bearing * Math.PI / 180;
        const pitch = elevation * Math.PI / 180;
        return [Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)];
      })();
  const right = normalize3(cross3(forward, [0, 0, 1]));
  const up = normalize3(cross3(right, forward));
  return { forward, right, up };
}

let STITCH_FEATURE_WIDTH = 320;
let STITCH_FEATURE_HEIGHT = 240;
let STITCH_SOURCE_ASPECT_RATIO = 4 / 3;

function transposeMatrix3(matrix) {
  return [
    [matrix[0][0], matrix[1][0], matrix[2][0]],
    [matrix[0][1], matrix[1][1], matrix[2][1]],
    [matrix[0][2], matrix[1][2], matrix[2][2]]
  ];
}

function multiplyMatrix3(left, right) {
  const result = Array.from({ length: 3 }, () => [0, 0, 0]);
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      for (let inner = 0; inner < 3; inner += 1) {
        result[row][column] += left[row][inner] * right[inner][column];
      }
    }
  }
  return result;
}

function poseToMatrix(pose) {
  return [
    [pose.right[0], pose.up[0], pose.forward[0]],
    [pose.right[1], pose.up[1], pose.forward[1]],
    [pose.right[2], pose.up[2], pose.forward[2]]
  ];
}

function poseFromMatrix(matrix) {
  return {
    right: normalize3([matrix[0][0], matrix[1][0], matrix[2][0]]),
    up: normalize3([matrix[0][1], matrix[1][1], matrix[2][1]]),
    forward: normalize3([matrix[0][2], matrix[1][2], matrix[2][2]])
  };
}

function applyRelativeCameraRotation(previousPose, relativeRotation) {
  // The matched rays map from camera A to camera B. Camera-to-world poses
  // therefore advance by the transpose of that relative rotation.
  return poseFromMatrix(multiplyMatrix3(
    poseToMatrix(previousPose),
    transposeMatrix3(relativeRotation)
  ));
}

async function extractFeatureSets(records, byIndex) {
  const referenceFrame = records.find(record =>
    Number.isFinite(record?.width) && record.width > 0 &&
    Number.isFinite(record?.height) && record.height > 0
  );
  if (!referenceFrame) {
    throw new Error('Nie można ustalić proporcji zdjęć do dopasowania panoramy.');
  }

  STITCH_SOURCE_ASPECT_RATIO = referenceFrame.width / referenceFrame.height;
  const inconsistentFrames = records.filter(record => {
    if (!Number.isFinite(record?.width) || !Number.isFinite(record?.height) ||
        record.width <= 0 || record.height <= 0) return true;
    const aspectRatio = record.width / record.height;
    return Math.abs(Math.log(aspectRatio / STITCH_SOURCE_ASPECT_RATIO)) > 0.015;
  });
  if (inconsistentFrames.length) {
    throw new Error(
      'Zdjęcia mają różne proporcje obrazu (' +
      inconsistentFrames.length + ' niezgodnych ujęć). Nie będę ich rozciągać; ' +
      'sprawdź, czy wszystkie zdjęcia wykonano w tej samej orientacji.'
    );
  }

  const featureDimensions = getAspectPreservingDimensions(
    referenceFrame.width,
    referenceFrame.height,
    320
  );
  STITCH_FEATURE_WIDTH = featureDimensions.width;
  STITCH_FEATURE_HEIGHT = featureDimensions.height;

  const canvas = document.createElement('canvas');
  canvas.width = STITCH_FEATURE_WIDTH;
  canvas.height = STITCH_FEATURE_HEIGHT;
  const context = canvas.getContext('2d', {
    willReadFrequently: true,
    alpha: false
  });
  if (!context) throw new Error('Nie udało się przygotować obrazu do wykrywania punktów.');

  const featureSets = new Map();
  for (let index = 0; index < PLAN.length; index += 1) {
    const item = PLAN[index];
    const record = byIndex.get(item.index);
    let bitmap;
    try {
      bitmap = await createImageBitmap(record.blob);
      context.clearRect(0, 0, STITCH_FEATURE_WIDTH, STITCH_FEATURE_HEIGHT);
      context.drawImage(bitmap, 0, 0, STITCH_FEATURE_WIDTH, STITCH_FEATURE_HEIGHT);
      const pixels = context.getImageData(0, 0, STITCH_FEATURE_WIDTH, STITCH_FEATURE_HEIGHT);
      const features = detectBriefFeatures(pixels, STITCH_FEATURE_WIDTH, STITCH_FEATURE_HEIGHT, {
        maxFeatures: 520,
        threshold: 12
      });
      featureSets.set(item.index, { features });
      stitchStatus.textContent = 'Wykrywanie wspólnych cech: ' + (index + 1) + '/' +
        TOTAL_FRAMES + ' zdjęć · znaleziono ' + features.length + ' punktów.';
    } finally {
      bitmap?.close?.();
    }
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  canvas.width = 0;
  canvas.height = 0;
  return featureSets;
}

function buildFeatureAlignment(firstIndex, secondIndex, featureSets, regions, kind, matchOptions = {}) {
  const first = featureSets.get(firstIndex);
  const second = featureSets.get(secondIndex);
  const matches = first && second
    ? matchBriefFeatures(first.features, second.features, {
        width: STITCH_FEATURE_WIDTH,
        height: STITCH_FEATURE_HEIGHT,
        firstRegion: regions?.firstRegion,
        secondRegion: regions?.secondRegion,
        ratio: Number.isFinite(matchOptions.ratio) ? matchOptions.ratio : 0.84,
        maxDistance: Number.isFinite(matchOptions.maxDistance) ? matchOptions.maxDistance : 88
      })
    : [];
  const countInRegion = (features, region) => features.filter(feature =>
    !region || (
      feature.x >= (region.minXRatio ?? 0) * STITCH_FEATURE_WIDTH &&
      feature.x <= (region.maxXRatio ?? 1) * STITCH_FEATURE_WIDTH &&
      feature.y >= (region.minYRatio ?? 0) * STITCH_FEATURE_HEIGHT &&
      feature.y <= (region.maxYRatio ?? 1) * STITCH_FEATURE_HEIGHT
    )).length;
  const firstFeatureCount = countInRegion(first?.features || [], regions?.firstRegion);
  const secondFeatureCount = countInRegion(second?.features || [], regions?.secondRegion);
  const horizontalFovCandidates = Array.isArray(matchOptions.horizontalFovCandidates)
    ? matchOptions.horizontalFovCandidates
    : [36, 40, 44, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 88, 92];
  const preferredHorizontalFovDeg = Number.isFinite(matchOptions.preferredHorizontalFovDeg)
    ? matchOptions.preferredHorizontalFovDeg
    : STITCH_HORIZONTAL_FOV_DEG;
  const thresholdDeg = Number.isFinite(matchOptions.thresholdDeg) ? matchOptions.thresholdDeg : 2.5;
  const minimumInliers = Number.isFinite(matchOptions.minimumInliers) ? matchOptions.minimumInliers : 7;
  const estimate = estimateRelativeRotationAcrossFov(matches, {
    width: STITCH_FEATURE_WIDTH,
    height: STITCH_FEATURE_HEIGHT,
    preferredHorizontalFovDeg,
    horizontalFovCandidates,
    thresholdDeg,
    minimumInliers,
    iterations: Number.isFinite(matchOptions.iterations) ? matchOptions.iterations : 280
  });
  return {
    kind,
    fromIndex: firstIndex,
    toIndex: secondIndex,
    firstFeatureCount,
    secondFeatureCount,
    thresholdDeg,
    minimumInliers,
    matchCount: matches.length,
    inlierCount: estimate?.inlierCount || 0,
    rmseDeg: estimate?.rmseDeg ?? null,
    confidence: estimate?.confidence || 0,
    spatialCellsA: estimate?.spatialCellsA || 0,
    spatialCellsB: estimate?.spatialCellsB || 0,
    spatialCoverage: estimate?.spatialCoverage || 0,
    rotation: estimate?.rotation || null,
    horizontalFovDeg: estimate?.horizontalFovDeg ?? null,
    testedFovDegs: estimate?.testedFovDegs || horizontalFovCandidates,
    fovCandidateDiagnostics: estimate?.candidateDiagnostics || []
  };
}

function attachSensorRotationDiagnostic(alignment, firstIndex, secondIndex, byIndex) {
  const firstOrientation = byIndex.get(firstIndex)?.orientation;
  const secondOrientation = byIndex.get(secondIndex)?.orientation;
  if (!firstOrientation || !secondOrientation) {
    alignment.sensorRotationErrorDeg = null;
    return alignment;
  }
  try {
    const firstPose = poseToMatrix(poseFromStoredOrientation(firstOrientation));
    const secondPose = poseToMatrix(poseFromStoredOrientation(secondOrientation));
    // For camera-to-world poses C_A and C_B, the expected A-to-B ray
    // rotation is transpose(C_B) * C_A.
    const sensorRelativeRotation = multiplyMatrix3(
      transposeMatrix3(secondPose),
      firstPose
    );
    alignment.sensorRotationErrorDeg = alignment.rotation
      ? rotationAngularDifferenceDeg(sensorRelativeRotation, alignment.rotation)
      : null;
  } catch {
    alignment.sensorRotationErrorDeg = null;
  }
  return alignment;
}

function summarizeFeatureAlignments(alignments, graph, options = {}) {
  const used = alignments.filter(item => item.rotation && !item.graphRejectedReason);
  const inliers = used.reduce((sum, item) => sum + item.inlierCount, 0);
  const rmseValues = used.map(item => item.rmseDeg).filter(Number.isFinite);
  const edgeByKind = new Map(graph.edgeResiduals.map(item => [item.kind, item]));
  const fovCalibration = options.fovCalibration || estimateGlobalHorizontalFov(used, {
    fallbackFovDeg: STITCH_HORIZONTAL_FOV_DEG,
    minimumInliers: 8,
    maximumRmseDeg: 2.5,
    minimumHorizontalFovDeg: options.minimumHorizontalFovDeg
  });
  return {
    attemptedPairs: alignments.length,
    usedPairs: used.length,
    totalMatches: alignments.reduce((sum, item) => sum + item.matchCount, 0),
    totalInliers: inliers,
    averageRmseDeg: rmseValues.length
      ? rmseValues.reduce((sum, value) => sum + value, 0) / rmseValues.length
      : null,
    spatialCoverage: {
      average: used.length
        ? used.reduce((sum, item) => sum + (Number.isFinite(item.spatialCoverage) ? item.spatialCoverage : 0), 0) / used.length
        : null,
      concentratedPairs: used.filter(item => Number.isFinite(item.spatialCoverage) &&
        item.spatialCoverage < 0.24).map(item => ({
          kind: item.kind,
          inlierCount: item.inlierCount,
          cellsA: item.spatialCellsA,
          cellsB: item.spatialCellsB,
          coverage: item.spatialCoverage
        }))
    },
    sensorConsistency: (() => {
      const deltas = used.map(item => item.sensorRotationErrorDeg)
        .filter(Number.isFinite).sort((a, b) => a - b);
      return {
        availablePairs: alignments.filter(item => Number.isFinite(item.sensorRotationErrorDeg)).length,
        medianVisualSensorDeltaDeg: deltas.length
          ? deltas[Math.floor(deltas.length / 2)]
          : null,
        withinFiveDegrees: deltas.filter(value => value <= 5).length,
        withinTenDegrees: deltas.filter(value => value <= 10).length,
        maximumDeltaDeg: deltas.length ? deltas[deltas.length - 1] : null
      };
    })(),
    failures: alignments
      .filter(item => !item.rotation && !used.some(success =>
        success.fromIndex === item.fromIndex && success.toIndex === item.toIndex
      ))
      .map(item => ({
        kind: item.kind,
        firstFeatureCount: item.firstFeatureCount,
        secondFeatureCount: item.secondFeatureCount,
        matchCount: item.matchCount
      })),
    graphRejectedEdges: alignments
      .filter(item => item.graphRejectedReason)
      .map(item => ({
        kind: item.kind,
        fromFrame: item.fromIndex + 1,
        toFrame: item.toIndex + 1,
        residualDeg: item.graphRejectedResidualDeg,
        initialResidualDeg: item.graphRejectedInitialResidualDeg,
        reason: item.graphRejectedReason
      })),
    lowConfidence: used
      .filter(item => item.confidence < 0.55 || item.rmseDeg > 1.5)
      .map(item => ({
        kind: item.kind,
        inlierCount: item.inlierCount,
        rmseDeg: item.rmseDeg,
        confidence: item.confidence,
        horizontalFovDeg: item.horizontalFovDeg
      })),
    horizontalFovDeg: fovCalibration.horizontalFovDeg,
    fovCalibration,
    fovUsage: Array.from(used.reduce((counts, item) => {
      if (Number.isFinite(item.horizontalFovDeg)) {
        counts.set(item.horizontalFovDeg, (counts.get(item.horizontalFovDeg) || 0) + 1);
      }
      return counts;
    }, new Map()), ([degrees, count]) => ({ degrees, count }))
      .sort((left, right) => left.degrees - right.degrees),
    closures: alignments
      .filter(item => item.kind.includes('domknięcie 360°'))
      .map(item => {
        const residual = edgeByKind.get(item.kind);
        return {
          row: item.kind.split(' · ')[0],
          initialResidualDeg: residual?.initialResidualDeg ?? null,
          finalResidualDeg: residual?.residualDeg ?? null
        };
      }),
    graph: graph.diagnostics,
    componentFrameNumbers: (graph.diagnostics.components || []).map(component =>
      component.map(index => index + 1)
    ),
    edgeResidualDiagnostics: summarizePoseGraphEdgeResiduals(graph.edgeResiduals, 8),
    frameMetadata: summarizePanoramaFrameMetadata(options.frameRecords || [])
  };
}

async function refineCameraPoses(records, byIndex, referenceOrientation, baseRight) {
  const featureSets = await extractFeatureSets(records, byIndex);
  const initialPoses = new Map();
  const alignments = [];
  const graphEdges = [];
  const totalPairs = 126;

  const nominalPose = index => {
    const item = PLAN.find(candidate => candidate.index === index);
    const record = byIndex.get(index);
    return buildNominalCameraPose(
      item,
      referenceOrientation,
      baseRight,
      record?.orientation || null
    );
  };

  for (const item of PLAN) {
    initialPoses.set(item.index, poseToMatrix(nominalPose(item.index)));
  }

  // The capture-plan poses are only approximate initial guesses. They must not
  // pull the visual solution toward nominal bearings when the capture did not
  // persist a complete set of sensor orientations. In that case the visual
  // edges alone define the relative camera poses (with node 0 as the gauge).
  const hasCompleteStoredOrientations = records.length === PLAN.length &&
    PLAN.every(item => {
      const orientation = byIndex.get(item.index)?.orientation;
      return orientation &&
        ['alpha', 'beta', 'gamma'].every(key => Number.isFinite(orientation[key]));
    });
  const graphPriorWeight = hasCompleteStoredOrientations ? 0.035 : 0;
  const graphPriorMode = hasCompleteStoredOrientations
    ? 'orientacje zapisane przy wszystkich zdjęciach'
    : 'dopasowanie wizualne — brak kompletnych danych orientacji';

  const referenceFrame = records.find(frame =>
    Number.isFinite(frame.width) && frame.width > 0 &&
    Number.isFinite(frame.height) && frame.height > 0
  );
  // This 38-frame plan uses rings at 0°, +45° and -45°.
  // Keep the measured FOV, but mark it unsupported when it cannot span that geometry.
  const minimumVerticalFovDeg = 45;
  const minimumHorizontalFovDeg = referenceFrame
    ? 2 * Math.atan(
        Math.tan(minimumVerticalFovDeg * Math.PI / 360) *
        referenceFrame.width / referenceFrame.height
      ) * 180 / Math.PI
    : 58;

  const adjacentRegions = {
    firstRegion: { minXRatio: 0.39, maxXRatio: 0.99, minYRatio: 0.03, maxYRatio: 0.97 },
    secondRegion: { minXRatio: 0.01, maxXRatio: 0.61, minYRatio: 0.03, maxYRatio: 0.97 }
  };
  const lowerRegions = {
    firstRegion: { minXRatio: 0.02, maxXRatio: 0.98, minYRatio: 0.76, maxYRatio: 0.99 },
    secondRegion: { minXRatio: 0.02, maxXRatio: 0.98, minYRatio: 0.01, maxYRatio: 0.24 }
  };
  const upperRegions = {
    firstRegion: { minXRatio: 0.02, maxXRatio: 0.98, minYRatio: 0.01, maxYRatio: 0.24 },
    secondRegion: { minXRatio: 0.02, maxXRatio: 0.98, minYRatio: 0.76, maxYRatio: 0.99 }
  };
  const zenithRegions = {
    firstRegion: { minXRatio: 0.02, maxXRatio: 0.98, minYRatio: 0.01, maxYRatio: 0.24 },
    secondRegion: { minXRatio: 0.02, maxXRatio: 0.98, minYRatio: 0.76, maxYRatio: 0.99 }
  };
  const nadirRegions = {
    firstRegion: { minXRatio: 0.02, maxXRatio: 0.98, minYRatio: 0.76, maxYRatio: 0.99 },
    secondRegion: { minXRatio: 0.02, maxXRatio: 0.98, minYRatio: 0.01, maxYRatio: 0.24 }
  };

  // Collect the standard 62 neighboring/row-overlap pairs before building the graph.
  const pairSpecs = [];
  const queuePair = (fromIndex, toIndex, regions, kind) => {
    pairSpecs.push({ fromIndex, toIndex, regions, kind });
  };
  const rowItems = [
    { key: 'horizon', start: 0 },
    { key: 'lower', start: 12 },
    { key: 'upper', start: 24 }
  ];
  for (const row of rowItems) {
    for (let step = 0; step < 11; step += 1) {
      queuePair(
        row.start + step,
        row.start + step + 1,
        adjacentRegions,
        row.key + ' · ' + (step + 1) + '→' + (step + 2)
      );
    }
    queuePair(
      row.start + 11,
      row.start,
      adjacentRegions,
      row.key + ' · domknięcie 360°'
    );
  }
  for (let step = 0; step < 12; step += 1) {
    queuePair(
      step,
      12 + step,
      lowerRegions,
      'poziomy → dolny · ' + (step + 1)
    );
    queuePair(
      step,
      24 + step,
      upperRegions,
      'poziomy → górny · ' + (step + 1)
    );
  }
  queuePair(24, 36, zenithRegions, 'górny → zenit');
  queuePair(12, 37, nadirRegions, 'dolny → nadir');

  // First estimate one shared camera FOV using the full candidate range.
  // A genuinely narrow measured FOV is retained; no wider value is forced.
  const calibrationAlignments = [];
  for (let index = 0; index < pairSpecs.length; index += 1) {
    const spec = pairSpecs[index];
    stitchStatus.textContent = 'Kalibracja wspólnego pola widzenia: ' +
      (index + 1) + '/' + pairSpecs.length + ' par…';
    calibrationAlignments.push(attachSensorRotationDiagnostic(
      buildFeatureAlignment(
        spec.fromIndex,
        spec.toIndex,
        featureSets,
        spec.regions,
        spec.kind
      ),
      spec.fromIndex,
      spec.toIndex,
      byIndex
    ));
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  const fovCalibration = estimateGlobalHorizontalFov(calibrationAlignments, {
    fallbackFovDeg: STITCH_HORIZONTAL_FOV_DEG,
    minimumInliers: 8,
    maximumRmseDeg: 2.5,
    minimumHorizontalFovDeg
  });
  const fovCandidateStats = new Map();
  for (const alignment of calibrationAlignments) {
    for (const candidate of alignment.fovCandidateDiagnostics || []) {
      const current = fovCandidateStats.get(candidate.horizontalFovDeg) || {
        horizontalFovDeg: candidate.horizontalFovDeg,
        testedPairs: 0,
        acceptedPairs: 0,
        totalInliers: 0,
        totalSupportScore: 0,
        coverageSamples: 0,
        totalSpatialCoverage: 0,
        rmseSamples: 0,
        totalRmseDeg: 0
      };
      current.testedPairs += 1;
      if (candidate.accepted) {
        current.acceptedPairs += 1;
        current.totalInliers += candidate.inlierCount;
        current.totalSupportScore += candidate.supportScore;
        if (Number.isFinite(candidate.spatialCoverage)) {
          current.coverageSamples += 1;
          current.totalSpatialCoverage += candidate.spatialCoverage;
        }
        if (Number.isFinite(candidate.rmseDeg)) {
          current.rmseSamples += 1;
          current.totalRmseDeg += candidate.rmseDeg;
        }
      }
      fovCandidateStats.set(candidate.horizontalFovDeg, current);
    }
  }
  fovCalibration.candidateDiagnostics = Array.from(fovCandidateStats.values())
    .map(item => ({
      horizontalFovDeg: item.horizontalFovDeg,
      testedPairs: item.testedPairs,
      acceptedPairs: item.acceptedPairs,
      averageInliers: item.acceptedPairs ? item.totalInliers / item.acceptedPairs : 0,
      averageSupportScore: item.acceptedPairs
        ? item.totalSupportScore / item.acceptedPairs
        : 0,
      averageSpatialCoverage: item.coverageSamples
        ? item.totalSpatialCoverage / item.coverageSamples
        : null,
      averageRmseDeg: item.rmseSamples
        ? item.totalRmseDeg / item.rmseSamples
        : null
    }))
    .sort((left, right) => left.horizontalFovDeg - right.horizontalFovDeg);
  const fovCandidateSelection = assessGlobalFovCandidates(
    fovCalibration.candidateDiagnostics,
    { preferredFovDeg: STITCH_HORIZONTAL_FOV_DEG, minimumRelativeGap: 0.05, minimumAcceptedPairs: 8 }
  );
  fovCalibration.candidateSelection = fovCandidateSelection;
  if (fovCandidateSelection.selectedFovDeg !== null) {
    // All 62 calibration pairs contribute to one global decision. Do not use
    // the median of independently selected pairwise winners.
    fovCalibration.horizontalFovDeg = fovCandidateSelection.selectedFovDeg;
    fovCalibration.estimatedFovDeg = fovCandidateSelection.selectedFovDeg;
    fovCalibration.usedFallback = false;
    fovCalibration.layoutSupported =
      fovCandidateSelection.selectedFovDeg >= minimumHorizontalFovDeg;
    fovCalibration.fallbackReason = fovCalibration.layoutSupported
      ? null
      : 'too-narrow-for-vertical-row-spacing';
  } else {
    // The pairwise score curve is too flat to identify a physical lens FOV.
    // Use 68° only as a provisional diagnostic prior, never as a calibration.
    fovCalibration.horizontalFovDeg = STITCH_HORIZONTAL_FOV_DEG;
    fovCalibration.estimatedFovDeg = null;
    fovCalibration.usedFallback = true;
    fovCalibration.layoutSupported = false;
    fovCalibration.fallbackReason = fovCandidateSelection.reason;
  }
  const sharedHorizontalFovDeg = fovCalibration.horizontalFovDeg;
  // Calibration can compare many FOV values, but every accepted graph edge
  // must use the same shared camera intrinsics. Never mix pairwise FOV winners.
  const poseGraphFovCandidates = selectSharedPoseGraphFovCandidates(sharedHorizontalFovDeg);
  // Only disconnected-component recovery may compare alternate FOV hypotheses.
  // Any recovered edge still has to pass the independent global graph residual gate.
  const bridgeHorizontalFovCandidates = selectBridgeHorizontalFovCandidates(
    fovCalibration.candidateDiagnostics,
    sharedHorizontalFovDeg,
    { maximumCandidates: 5, minimumAcceptedPairs: 8, minimumScoreRatio: 0.72 }
  );

  const addAlignment = async spec => {
    stitchStatus.textContent = 'Dopasowywanie połączeń globalnych: ' +
      (alignments.length + 1) + '/' + totalPairs + ' par…';
    const strategies = [
      {
        key: 'standard-2.5',
        label: 'standardowy',
        ratio: 0.84,
        maxDistance: 88,
        thresholdDeg: 2.5,
        minimumInliers: 7,
        minimumInlierRatio: 0.16,
        iterations: 280
      },
      {
        key: 'handheld-4.5',
        label: 'ręczny 4,5°',
        ratio: 0.90,
        maxDistance: 104,
        thresholdDeg: 4.5,
        minimumInliers: 8,
        minimumInlierRatio: 0.15,
        iterations: 520
      },
      {
        key: 'handheld-6.0',
        label: 'ręczny 6°',
        ratio: 1.00,
        maxDistance: 128,
        thresholdDeg: 6,
        minimumInliers: 10,
        minimumInlierRatio: 0.12,
        minimumSpatialCellsPerFrame: 4,
        minimumSpatialCoverage: 0.25,
        maximumRmseMultiplier: 0.85,
        iterations: 700
      }
    ];
    const attempts = [];
    let selected = null;
    let bestAttempt = null;
    let bestQuality = null;

    for (const strategy of strategies) {
      const attempt = attachSensorRotationDiagnostic(
        buildFeatureAlignment(
          spec.fromIndex,
          spec.toIndex,
          featureSets,
          spec.regions,
          spec.kind,
          {
            ratio: strategy.ratio,
            maxDistance: strategy.maxDistance,
            thresholdDeg: strategy.thresholdDeg,
            minimumInliers: strategy.minimumInliers,
            iterations: strategy.iterations,
            preferredHorizontalFovDeg: sharedHorizontalFovDeg,
            horizontalFovCandidates: poseGraphFovCandidates
          }
        ),
        spec.fromIndex,
        spec.toIndex,
        byIndex
      );
      const quality = assessFeatureAlignmentQuality(attempt, strategy);
      attempt.matchingStrategy = strategy.key;
      attempt.alignmentQuality = quality;
      attempts.push({
        strategy: strategy.key,
        label: strategy.label,
        thresholdDeg: strategy.thresholdDeg,
        matchCount: attempt.matchCount,
        inlierCount: attempt.inlierCount,
        spatialCellsA: attempt.spatialCellsA,
        spatialCellsB: attempt.spatialCellsB,
        spatialCoverage: attempt.spatialCoverage,
        rmseDeg: attempt.rmseDeg,
        accepted: quality.accepted,
        rejectionReason: quality.rejectionReason
      });

      if (!bestAttempt ||
          (quality.accepted && !bestQuality?.accepted) ||
          (quality.accepted === Boolean(bestQuality?.accepted) &&
            (attempt.inlierCount > bestAttempt.inlierCount ||
              (attempt.inlierCount === bestAttempt.inlierCount &&
                attempt.spatialCoverage > bestAttempt.spatialCoverage)))) {
        bestAttempt = attempt;
        bestQuality = quality;
      }
      if (quality.accepted) {
        selected = attempt;
        break;
      }
    }

    const alignment = selected || bestAttempt;
    alignment.recoveryAttempts = attempts;
    if (!bestQuality?.accepted) {
      alignment.rotation = null;
      alignment.bridgeRejectionReason = bestQuality?.rejectionReason || 'brak wiarygodnej geometrii';
    }
    alignments.push(alignment);

    if (alignment.rotation) {
      const support = Math.sqrt(Math.min(1, alignment.inlierCount / 18));
      const confidence = 0.35 + 0.65 * alignment.confidence;
      const residualWeight = 1 / (1 + Math.pow(alignment.rmseDeg / 1.5, 2));
      const weight = Math.max(0.08, Math.min(1, support * confidence * residualWeight));
      const proposedEdge = {
        fromIndex: spec.fromIndex,
        toIndex: spec.toIndex,
        rotation: alignment.rotation,
        weight,
        kind: spec.kind
      };

      // Initial capture-plan edges can also create false loop closures.
      // Check only edges whose endpoints are already connected: an ordinary
      // bridge between separate components has no independent loop evidence.
      const currentConnectivity = inspectRotationPoseGraph(
        Array.from(initialPoses.keys()),
        graphEdges
      );
      const closesCycle = currentConnectivity.componentByNode.get(spec.fromIndex) ===
        currentConnectivity.componentByNode.get(spec.toIndex);
      if (closesCycle) {
        const provisionalGraph = optimizeRotationPoseGraph(
          initialPoses,
          [...graphEdges, proposedEdge],
          {
            fixedNodeIds: [0],
            priorWeight: graphPriorWeight,
        initializeFromEdges: graphPriorWeight === 0,
            huberDeltaDeg: 2.5,
            iterations: 48,
            damping: 0.72,
            maxUpdateDeg: 4,
            convergenceDeg: 0.015
          }
        );
        const candidateResidual = provisionalGraph.edgeResiduals.find(item =>
          (item.fromIndex === spec.fromIndex && item.toIndex === spec.toIndex) ||
          (item.fromIndex === spec.toIndex && item.toIndex === spec.fromIndex)
        );
        const consistency = assessPoseGraphCandidateConsistency(
          candidateResidual?.residualDeg,
          { maximumResidualDeg: 20 }
        );
        alignment.initialLoopCheck = {
          accepted: consistency.accepted,
          residualDeg: consistency.residualDeg,
          maximumResidualDeg: consistency.maximumResidualDeg
        };
        if (!consistency.accepted) {
          alignment.graphRejectedReason = consistency.rejectionReason;
          alignment.graphRejectedResidualDeg = consistency.residualDeg;
          alignment.graphRejectedInitialResidualDeg =
            Number.isFinite(candidateResidual?.initialResidualDeg)
              ? candidateResidual.initialResidualDeg
              : null;
        } else {
          graphEdges.push(proposedEdge);
        }
      } else {
        graphEdges.push(proposedEdge);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 0));
  };

  // Re-estimate every initial edge with exactly the same camera intrinsics.
  for (const spec of pairSpecs) {
    await addAlignment(spec);
  }

  // Search for alternative image overlaps to bridge disconnected components,
  // then add independent loop constraints so the graph can verify itself.
  const fullFrameRegions = {
    firstRegion: { minXRatio: 0, maxXRatio: 1, minYRatio: 0, maxYRatio: 1 },
    secondRegion: { minXRatio: 0, maxXRatio: 1, minYRatio: 0, maxYRatio: 1 }
  };
  const maxAdditionalAttempts = 64;
  let candidatePoses = initialPoses;
  // Build visual overlap evidence once for all still-unattempted image pairs.
  // Subsequent bridge passes reuse these scores while component membership
  // is recalculated from the evolving visual pose graph.
  const seedBridgeCandidates = selectPoseGraphCandidatePairs(
    initialPoses,
    graphEdges,
    alignments,
    { maxCenterAngleDeg: 180, limit: 2000 }
  );
  const visualBridgeEvidence = new Map(
    rankVisualOverlapCandidates(seedBridgeCandidates.candidates, featureSets, {
      width: STITCH_FEATURE_WIDTH,
      height: STITCH_FEATURE_HEIGHT,
      maximumPerCell: 10,
      ratio: 0.9,
      maxDistance: 96
    }).map(item => [
      item.fromIndex < item.toIndex
        ? item.fromIndex + ':' + item.toIndex
        : item.toIndex + ':' + item.fromIndex,
      {
        visualMatchCount: item.visualMatchCount,
        visualSpatialCoverage: item.visualSpatialCoverage,
        visualScore: item.visualScore
      }
    ])
  );
  const visualBridgeCandidateCount = Array.from(visualBridgeEvidence.values())
    .filter(item => item.visualMatchCount >= 4).length;
  const visualBridgeMaximumMatches = Array.from(visualBridgeEvidence.values())
    .reduce((maximum, item) => Math.max(maximum, item.visualMatchCount), 0);
  let additionalAttempts = 0;
  let additionalConnections = 0;
  let additionalLoopEdges = 0;
  let additionalCrossComponentAttempts = 0;
  let additionalFailedAlignments = 0;
  let additionalGlobalConsistencyRejections = 0;
  let additionalAcceptedEdges = 0;
  let additionalCandidatePoolMax = 0;
  let additionalMatcherPasses = 0;
  const additionalCandidateDiagnostics = [];
  for (; additionalAttempts < maxAdditionalAttempts; additionalAttempts += 1) {
    const candidateSet = selectPoseGraphCandidatePairs(
      candidatePoses,
      graphEdges,
      alignments,
      { maxCenterAngleDeg: 180, limit: 2000 }
    );
    const rankedCandidates = rankVisualOverlapCandidates(
      candidateSet.candidates,
      featureSets,
      {
        width: STITCH_FEATURE_WIDTH,
        height: STITCH_FEATURE_HEIGHT,
        scoreByPair: visualBridgeEvidence
      }
    );
    // A sensor angle no longer decides whether two frames are worth testing.
    // First require modest image-content evidence, then let the strict geometric
    // validator decide whether the pair is safe to add to the graph.
    let candidate = rankedCandidates.find(item =>
      item.crossesComponents && item.visualMatchCount >= 4
    );
    if (!candidate && candidateSet.componentCount === 1 && candidateSet.cycleRank < 8) {
      candidate = rankedCandidates.find(item =>
        !item.crossesComponents && item.visualMatchCount >= 4
      );
    }
    if (!candidate) break;

    const beforeComponents = candidateSet.componentCount;
    const crossesComponents = Boolean(candidate.crossesComponents);
    const crossCandidateCount = rankedCandidates.filter(item =>
      item.crossesComponents && item.visualMatchCount >= 4
    ).length;
    additionalCandidatePoolMax = Math.max(additionalCandidatePoolMax, crossCandidateCount);
    if (crossesComponents) additionalCrossComponentAttempts += 1;
    const bridgeKind = 'graf dodatkowy · ' + (candidate.fromIndex + 1) +
      '↔' + (candidate.toIndex + 1) + ' · ' + candidate.angleDeg.toFixed(1) + '°';
    stitchStatus.textContent = 'Wyszukiwanie dodatkowych połączeń: ' +
      (additionalAttempts + 1) + '/' + maxAdditionalAttempts +
      ' · ' + beforeComponents + ' grup · ' + crossCandidateCount +
      ' kandydatów z cechami obrazu · ' + candidate.visualMatchCount +
      ' w tej parze · ' + candidateSet.cycleRank + ' cykli kontrolnych…';

    const bridgeStrategies = [
      {
        key: 'mutual-0.90-104',
        label: 'standardowy 2,5°',
        ratio: 0.90,
        maxDistance: 104,
        thresholdDeg: 2.5,
        minimumInliers: 7,
        minimumInlierRatio: 0.16,
        iterations: 700
      },
      {
        key: 'mutual-1.00-128',
        label: 'rozszerzony 4,5°',
        ratio: 1.00,
        maxDistance: 128,
        thresholdDeg: 4.5,
        minimumInliers: 8,
        minimumInlierRatio: 0.15,
        iterations: 850
      },
      {
        key: 'handheld-1.00-136',
        label: 'ręczny 6°',
        ratio: 1.00,
        maxDistance: 136,
        thresholdDeg: 6,
        minimumInliers: 10,
        minimumInlierRatio: 0.12,
        minimumSpatialCellsPerFrame: 4,
        minimumSpatialCoverage: 0.25,
        maximumRmseMultiplier: 0.85,
        iterations: 950
      },
      {
        // Sparse recovery is deliberately last and remains guarded by both
        // spatial distribution and the independent global pose-graph gate.
        key: 'sparse-bridge-3.0-136',
        label: 'rzadkie dopasowanie 3°',
        ratio: 1.00,
        maxDistance: 136,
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
        sparseConsensusMinimumInlierRatio: 0.10,
        iterations: 1200
      }
    ];
    const bridgePasses = [];
    let alignment = null;
    for (const strategy of bridgeStrategies) {
      additionalMatcherPasses += 1;
      const attempt = attachSensorRotationDiagnostic(
        buildFeatureAlignment(
          candidate.fromIndex,
          candidate.toIndex,
          featureSets,
          fullFrameRegions,
          bridgeKind,
          {
            ratio: strategy.ratio,
            maxDistance: strategy.maxDistance,
            thresholdDeg: strategy.thresholdDeg,
            minimumInliers: strategy.minimumInliers,
            iterations: strategy.iterations,
            preferredHorizontalFovDeg: sharedHorizontalFovDeg,
            horizontalFovCandidates: bridgeHorizontalFovCandidates
          }
        ),
        candidate.fromIndex,
        candidate.toIndex,
        byIndex
      );
      const quality = assessFeatureAlignmentQuality(attempt, strategy);
      if (quality.multiFovSparseConsensus?.accepted &&
          quality.multiFovSparseConsensus.consensusEstimate) {
        Object.assign(attempt, quality.multiFovSparseConsensus.consensusEstimate);
      }
      const hasRotation = Boolean(attempt.rotation);
      const spatiallySupported = quality.accepted;
      attempt.alignmentQuality = quality;
      attempt.matchingStrategy = strategy.key;
      bridgePasses.push({
        strategy: strategy.key,
        label: strategy.label,
        thresholdDeg: strategy.thresholdDeg,
        matchCount: attempt.matchCount,
        inlierCount: attempt.inlierCount,
        inlierRatio: quality.inlierRatio,
        spatialCellsA: attempt.spatialCellsA,
        spatialCellsB: attempt.spatialCellsB,
        spatialCoverage: attempt.spatialCoverage,
        rmseDeg: attempt.rmseDeg,
        maximumRmseDeg: quality.maximumRmseDeg,
        rotationFound: hasRotation,
        accepted: spatiallySupported,
        rejectionReason: quality.rejectionReason,
        multiFovSparseConsensus: quality.multiFovSparseConsensus,
        testedFovDegs: attempt.testedFovDegs || [],
        fovCandidateSummary: quality.multiFovSparseConsensus?.candidateDiagnostics ||
          (attempt.fovCandidateDiagnostics || []).map(item => ({
            horizontalFovDeg: item.horizontalFovDeg,
            rotationFound: item.accepted,
            inlierCount: item.inlierCount || 0,
            rmseDeg: item.rmseDeg ?? null,
            spatialCellsA: item.spatialCellsA || 0,
            spatialCellsB: item.spatialCellsB || 0,
            spatialCoverage: item.spatialCoverage ?? null,
            rotationDifferenceDeg: null,
            eligible: false,
            supporting: false
          }))
      });
      if (hasRotation && !spatiallySupported) {
        attempt.rotation = null;
        attempt.bridgeRejectionReason = 'insufficient-spatial-support';
      }
      if (!alignment ||
          (Boolean(attempt.rotation) && !alignment.rotation) ||
          (Boolean(attempt.rotation) === Boolean(alignment.rotation) &&
            (attempt.inlierCount > alignment.inlierCount ||
              (attempt.inlierCount === alignment.inlierCount &&
                attempt.matchCount > alignment.matchCount)))) {
        alignment = attempt;
      }
      if (spatiallySupported) break;
    }
    alignment.bridgeMatchStrategy = bridgePasses.find(item => item.accepted)?.strategy ||
      bridgePasses[bridgePasses.length - 1]?.strategy || 'none';
    alignment.bridgePasses = bridgePasses;
    alignments.push(alignment);
    const attemptDiagnostic = {
      fromIndex: candidate.fromIndex,
      toIndex: candidate.toIndex,
      centerAngleDeg: candidate.angleDeg,
      visualMatchCount: candidate.visualMatchCount,
      visualSpatialCoverage: candidate.visualSpatialCoverage,
      visualScore: candidate.visualScore,
      crossesComponents,
      componentPairKey: candidate.componentPairKey || null,
      componentsBefore: beforeComponents,
      matchCount: alignment.matchCount,
      inlierCount: alignment.inlierCount,
      rmseDeg: alignment.rmseDeg,
      spatialCoverage: alignment.spatialCoverage,
      matcherStrategy: alignment.bridgeMatchStrategy,
      matcherPasses: alignment.bridgePasses,
      testedFovDegs: alignment.testedFovDegs || [],
      selectedFovDeg: alignment.horizontalFovDeg ?? null,
      accepted: false,
      componentsAfter: beforeComponents
    };
    if (!alignment.rotation) additionalFailedAlignments += 1;
    if (alignment.rotation) {
      const support = Math.sqrt(Math.min(1, alignment.inlierCount / 18));
      const confidence = 0.35 + 0.65 * alignment.confidence;
      const residualWeight = 1 / (1 + Math.pow(alignment.rmseDeg / 1.5, 2));
      const weight = Math.max(0.08, Math.min(1, support * confidence * residualWeight));
      graphEdges.push({
        fromIndex: candidate.fromIndex,
        toIndex: candidate.toIndex,
        rotation: alignment.rotation,
        weight,
        kind: bridgeKind
      });
      // Treat the new edge transactionally: accept it only if its residual
      // remains compatible with the globally optimized capture-plan geometry.
      // A locally convincing false match must not become the only bridge between
      // groups and then prevent the search from trying better image pairs.
      const provisionalGraph = optimizeRotationPoseGraph(candidatePoses, graphEdges, {
        fixedNodeIds: [0],
        priorWeight: graphPriorWeight,
        initializeFromEdges: graphPriorWeight === 0,
        huberDeltaDeg: 2.5,
        iterations: 48,
        damping: 0.72,
        maxUpdateDeg: 4,
        convergenceDeg: 0.015
      });
      const candidateResidual = provisionalGraph.edgeResiduals.find(item =>
        (item.fromIndex === candidate.fromIndex && item.toIndex === candidate.toIndex) ||
        (item.fromIndex === candidate.toIndex && item.toIndex === candidate.fromIndex)
      );
      const consistency = assessPoseGraphCandidateConsistency(
        candidateResidual?.residualDeg,
        { maximumResidualDeg: 20, crossesComponents }
      );
      // A bridge has no independent cycle yet; its local feature geometry is
      // validated above, and global consistency is checked when later edges
      // close a cycle. Never compare a bridge against nominal disconnected poses.
      attemptDiagnostic.graphConsistencyChecked = consistency.checked !== false;
      attemptDiagnostic.graphConsistencyMode = crossesComponents
        ? 'bridge-without-independent-cycle'
        : 'independent-loop-residual';
      attemptDiagnostic.graphResidualAfterOptimization = consistency.residualDeg;
      attemptDiagnostic.graphMaximumAllowedResidualDeg = consistency.maximumResidualDeg;
      attemptDiagnostic.graphRejectionReason = consistency.rejectionReason;

      if (!consistency.accepted) {
        graphEdges.pop();
        alignment.graphRejectedReason = consistency.rejectionReason;
        alignment.graphRejectedResidualDeg = consistency.residualDeg;
        alignment.graphRejectedInitialResidualDeg = Number.isFinite(candidateResidual?.initialResidualDeg)
          ? candidateResidual.initialResidualDeg
          : null;
        additionalGlobalConsistencyRejections += 1;
      } else {
        additionalAcceptedEdges += 1;
        candidatePoses = provisionalGraph.poses;
        const afterConnectivity = selectPoseGraphCandidatePairs(
          candidatePoses,
          graphEdges,
          alignments,
          { maxCenterAngleDeg: 108, limit: 1 }
        );
        attemptDiagnostic.accepted = true;
        attemptDiagnostic.componentsAfter = afterConnectivity.componentCount;
        if (afterConnectivity.componentCount < beforeComponents) additionalConnections += 1;
        else additionalLoopEdges += 1;
      }
    }
    additionalCandidateDiagnostics.push(attemptDiagnostic);
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  // Re-evaluate the pending cross-component pool after the final bridge attempt.
  // This reveals whether the 64-attempt budget ended while plausible candidates remained.
  const remainingBridgeCandidateSet = selectPoseGraphCandidatePairs(
    candidatePoses,
    graphEdges,
    alignments,
    { maxCenterAngleDeg: 180, limit: 2000 }
  );
  const remainingBridgeRanking = rankVisualOverlapCandidates(
    remainingBridgeCandidateSet.candidates,
    featureSets,
    {
      width: STITCH_FEATURE_WIDTH,
      height: STITCH_FEATURE_HEIGHT,
      scoreByPair: visualBridgeEvidence
    }
  );
  const remainingBridgeSummary = summarizeRemainingBridgeCandidates(
    remainingBridgeRanking,
    { minimumVisualMatchCount: 4, limit: 12 }
  );

  const initialGraph = optimizeRotationPoseGraph(candidatePoses, graphEdges, {
    fixedNodeIds: [0],
    priorWeight: graphPriorWeight,
        initializeFromEdges: graphPriorWeight === 0,
    huberDeltaDeg: 2.5,
    iterations: 48,
    damping: 0.72,
    maxUpdateDeg: 4,
    convergenceDeg: 0.015
  });
  const graphPruning = pruneInconsistentPoseGraphLoopEdges(
    Array.from(initialPoses.keys()),
    graphEdges,
    initialGraph,
    // A 40° cycle contradiction was observed in the saved 38-frame test.
    // Prune a clearly incompatible redundant edge above 25°, but the pruning
    // helper still preserves every connected-component partition: true bridges
    // are never removed, regardless of their residual.
    { residualThresholdDeg: 12, severeResidualDeg: 25, maximumWeakEdgeWeight: 0.25 }
  );
  for (const rejected of graphPruning.removedEdges) {
    const alignment = alignments.find(item =>
      (item.fromIndex === rejected.fromIndex && item.toIndex === rejected.toIndex) ||
      (item.fromIndex === rejected.toIndex && item.toIndex === rejected.fromIndex)
    );
    if (alignment) {
      alignment.graphRejectedReason = rejected.reason;
      alignment.graphRejectedResidualDeg = rejected.residualDeg;
      alignment.graphRejectedInitialResidualDeg = rejected.initialResidualDeg;
    }
  }
  const graph = graphPruning.removedEdges.length
    ? optimizeRotationPoseGraph(candidatePoses, graphPruning.edges, {
        fixedNodeIds: [0],
        priorWeight: graphPriorWeight,
        initializeFromEdges: graphPriorWeight === 0,
        huberDeltaDeg: 2.5,
        iterations: 48,
        damping: 0.72,
        maxUpdateDeg: 4,
        convergenceDeg: 0.015
      })
    : initialGraph;
  const poses = new Map(
    Array.from(graph.poses, ([index, matrix]) => [index, poseFromMatrix(matrix)])
  );

  const summary = summarizeFeatureAlignments(alignments, graph, {
    minimumHorizontalFovDeg,
    fovCalibration,
    frameRecords: records
  });
  summary.manualRecoveryPairs = alignments.filter(item =>
    item.rotation && !item.graphRejectedReason && item.matchingStrategy && item.matchingStrategy !== 'standard-2.5'
  ).length;
  summary.initialLoopCycleChecks = alignments.filter(item => item.initialLoopCheck).length;
  summary.initialLoopCycleRejections = alignments.filter(item =>
    item.initialLoopCheck && !item.initialLoopCheck.accepted
  ).length;
  summary.graphPruningBeforeComponents = graphPruning.beforeComponentCount;
  summary.graphPruningAfterComponents = graphPruning.afterComponentCount;
  summary.graphPruningBeforeCycleRank = graphPruning.beforeCycleRank;
  summary.graphPruningAfterCycleRank = graphPruning.afterCycleRank;
  summary.qualityRejectedPairs = alignments.filter(item =>
    item.alignmentQuality && !item.alignmentQuality.accepted
  ).length;
  summary.graphPriorWeight = graphPriorWeight;
  summary.graphPriorMode = graphPriorMode;
  return {
    poses,
    summary: {
      ...summary,
      featureWidth: STITCH_FEATURE_WIDTH,
      featureHeight: STITCH_FEATURE_HEIGHT,
      sourceAspectRatio: STITCH_SOURCE_ASPECT_RATIO,
      additionalAttempts,
      additionalConnections,
      additionalLoopEdges,
      additionalCrossComponentAttempts,
      additionalFailedAlignments,
      additionalGlobalConsistencyRejections,
      additionalAcceptedEdges,
      additionalCandidatePoolMax,
      additionalMatcherPasses,
      bridgeHorizontalFovCandidates,
      visualBridgeCandidateCount,
      visualBridgeMaximumMatches,
      additionalSearchLimit: maxAdditionalAttempts,
      additionalSearchAttemptsUsed: additionalAttempts,
      additionalSearchLimitReached: additionalAttempts >= maxAdditionalAttempts,
      remainingBridgeCandidateCount: remainingBridgeSummary.candidateCount,
      remainingBridgeCandidates: remainingBridgeSummary.candidates,
      remainingBridgeComponentCount: remainingBridgeCandidateSet.componentCount,
      remainingBridgeCycleRank: remainingBridgeCandidateSet.cycleRank,
      additionalCandidateDiagnostics
    }
  };
}
function smoothFeatherWeight(normalizedEdgeDistance) {
  const value = Math.max(0, Math.min(1, normalizedEdgeDistance / 0.18));
  return value * value * (3 - 2 * value);
}

function sampleBilinear(data, width, height, x, y, result) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const i00 = (y0 * width + x0) * 4;
  const i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4;
  const i11 = (y1 * width + x1) * 4;
  for (let channel = 0; channel < 3; channel += 1) {
    const top = data[i00 + channel] * (1 - fx) + data[i10 + channel] * fx;
    const bottom = data[i01 + channel] * (1 - fx) + data[i11 + channel] * fx;
    result[channel] = top * (1 - fy) + bottom * fy;
  }
}

async function createLocalSphericalPreview(records, session) {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('Chrome nie udostępnia lokalnego dekodowania obrazów.');
  }
  const byIndex = new Map(records.map(frame => [frame.index, frame]));
  const firstStoredOrientation = records.find(frame => frame.orientation)?.orientation || null;
  const referenceOrientation = session?.referenceOrientation || firstStoredOrientation || null;
  const baseForward = referenceOrientation
    ? createTargetWorldVector(referenceOrientation, 0, 0)
    : [0, 1, 0];
  const baseRight = normalize3([baseForward[1], -baseForward[0], 0]);
  const missing = PLAN.filter(item => !byIndex.has(item.index));
  if (missing.length) {
    throw new Error('Brakuje ujęć: ' + missing.map(item => item.index + 1).join(', ') + '.');
  }

  stitchStatus.textContent = 'Przygotowuję lokalne dopasowanie 38 kadrów…';
  const alignment = await refineCameraPoses(records, byIndex, referenceOrientation, baseRight);

  const outputWidth = STITCH_PREVIEW_WIDTH;
  const outputHeight = STITCH_PREVIEW_HEIGHT;
  const pixelCount = outputWidth * outputHeight;
  const graphComponents = alignment.summary.graph.components || [];
  const largestConnectedComponent = new Set(
    [...graphComponents].sort((left, right) => right.length - left.length)[0] || []
  );
  const largestComponentCoverage = new Uint8Array(pixelCount);
  const sumRed = new Float32Array(pixelCount);
  const sumGreen = new Float32Array(pixelCount);
  const sumBlue = new Float32Array(pixelCount);
  const sumWeight = new Float32Array(pixelCount);
  const rayX = new Float32Array(pixelCount);
  const rayY = new Float32Array(pixelCount);
  const rayZ = new Float32Array(pixelCount);

  for (let y = 0; y < outputHeight; y += 1) {
    const latitude = Math.PI / 2 - Math.PI * (y + 0.5) / outputHeight;
    const cosLatitude = Math.cos(latitude);
    const sinLatitude = Math.sin(latitude);
    for (let x = 0; x < outputWidth; x += 1) {
      const longitude = -Math.PI + 2 * Math.PI * (x + 0.5) / outputWidth;
      const offset = y * outputWidth + x;
      rayX[offset] = baseRight[0] * cosLatitude * Math.sin(longitude) +
        baseForward[0] * cosLatitude * Math.cos(longitude);
      rayY[offset] = baseRight[1] * cosLatitude * Math.sin(longitude) +
        baseForward[1] * cosLatitude * Math.cos(longitude);
      rayZ[offset] = sinLatitude;
    }
  }

  const horizontalFov = alignment.summary.horizontalFovDeg * Math.PI / 180;
  const sampledColor = [0, 0, 0];
  let loaded = 0;
  for (const item of PLAN) {
    // A disconnected component has no reliable transform into the panorama.
    // Exclude it from colour blending instead of projecting its nominal pose
    // and creating ghost images. It remains saved and visible in diagnostics.
    if (!largestConnectedComponent.has(item.index)) {
      loaded += 1;
      stitchStatus.textContent = 'Składanie największej spójnej grupy: ' +
        loaded + '/' + TOTAL_FRAMES + ' zdjęć…';
      await new Promise(resolve => setTimeout(resolve, 0));
      continue;
    }
    const record = byIndex.get(item.index);
    let bitmap;
    try {
      bitmap = await createImageBitmap(record.blob);
      const width = bitmap.width;
      const height = bitmap.height;
      if (!width || !height) {
        throw new Error('Ujęcie ' + (item.index + 1) + ' ma nieprawidłowe wymiary.');
      }

      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = width;
      sourceCanvas.height = height;
      const sourceContext = sourceCanvas.getContext('2d', {
        willReadFrequently: true,
        alpha: false
      });
      if (!sourceContext) throw new Error('Nie udało się odczytać ujęcia ' + (item.index + 1) + '.');
      sourceContext.drawImage(bitmap, 0, 0, width, height);
      const pixels = sourceContext.getImageData(0, 0, width, height).data;
      sourceCanvas.width = 0;
      sourceCanvas.height = 0;

      const pose = alignment.poses.get(item.index) || buildNominalCameraPose(item, referenceOrientation, baseRight, record.orientation || null);
      const focalLength = (width / 2) / Math.tan(horizontalFov / 2);
      const verticalFov = 2 * Math.atan(Math.tan(horizontalFov / 2) * height / width);
      const verticalFocalLength = (height / 2) / Math.tan(verticalFov / 2);
      const centerX = (width - 1) / 2;
      const centerY = (height - 1) / 2;

      for (let offset = 0; offset < pixelCount; offset += 1) {
        const depth = rayX[offset] * pose.forward[0] +
          rayY[offset] * pose.forward[1] + rayZ[offset] * pose.forward[2];
        if (depth <= 0.001) continue;

        const cameraX = (rayX[offset] * pose.right[0] +
          rayY[offset] * pose.right[1] + rayZ[offset] * pose.right[2]) / depth;
        const cameraY = (rayX[offset] * pose.up[0] +
          rayY[offset] * pose.up[1] + rayZ[offset] * pose.up[2]) / depth;
        const sourceX = centerX + cameraX * focalLength;
        const sourceY = centerY - cameraY * verticalFocalLength;
        if (sourceX < 0 || sourceY < 0 || sourceX > width - 1 || sourceY > height - 1) continue;

        const edgeX = Math.min(sourceX, width - 1 - sourceX) / (width / 2);
        const edgeY = Math.min(sourceY, height - 1 - sourceY) / (height / 2);
        const feather = smoothFeatherWeight(Math.min(edgeX, edgeY));
        const centreWeight = Math.pow(
          1 / (1 + cameraX * cameraX + cameraY * cameraY),
          3
        );
        const weight = feather * centreWeight;
        if (weight <= 0.0005) continue;
        sampleBilinear(pixels, width, height, sourceX, sourceY, sampledColor);
        sumRed[offset] += sampledColor[0] * weight;
        sumGreen[offset] += sampledColor[1] * weight;
        sumBlue[offset] += sampledColor[2] * weight;
        sumWeight[offset] += weight;
        if (largestConnectedComponent.has(item.index)) {
          largestComponentCoverage[offset] = 1;
        }
      }
    } finally {
      bitmap?.close?.();
    }

    loaded += 1;
    stitchStatus.textContent = 'Składanie wstępnego podglądu: ' + loaded + '/' + TOTAL_FRAMES + ' zdjęć…';
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = outputWidth;
  outputCanvas.height = outputHeight;
  const outputContext = outputCanvas.getContext('2d', { alpha: true });
  if (!outputContext) throw new Error('Nie udało się utworzyć obrazu panoramy.');
  const output = outputContext.createImageData(outputWidth, outputHeight);
  let coveredPixels = 0;
  let largestComponentCoveredPixels = 0;
  for (let offset = 0; offset < pixelCount; offset += 1) {
    if (largestComponentCoverage[offset]) largestComponentCoveredPixels += 1;
    const weight = sumWeight[offset];
    const target = offset * 4;
    if (weight <= 0) {
      output.data[target + 3] = 0;
      continue;
    }
    output.data[target] = Math.round(sumRed[offset] / weight);
    output.data[target + 1] = Math.round(sumGreen[offset] / weight);
    output.data[target + 2] = Math.round(sumBlue[offset] / weight);
    output.data[target + 3] = 255;
    coveredPixels += 1;
  }
  outputContext.putImageData(output, 0, 0);

  const blob = await new Promise((resolve, reject) => {
    outputCanvas.toBlob(result => result
      ? resolve(result)
      : reject(new Error('Nie udało się przygotować obrazu podglądu.')),
    'image/png');
  });
  outputCanvas.width = 0;
  outputCanvas.height = 0;
  return {
    blob,
    coveredPercent: coveredPixels / pixelCount * 100,
    largestComponentCoveredPercent: largestComponentCoveredPixels / pixelCount * 100,
    largestComponentFrameCount: largestConnectedComponent.size,
    excludedFrameNumbers: PLAN
      .filter(item => !largestConnectedComponent.has(item.index))
      .map(item => item.index + 1),
    width: outputWidth,
    height: outputHeight,
    alignmentSummary: alignment.summary
  };
}

async function buildLocalSphericalPreview() {
  if (!currentSession || stitchButton.disabled) return;
  stitchButton.disabled = true;
  stitchImage.hidden = true;
  stitchStatus.textContent = 'Przygotowuję zdjęcia do lokalnego składania…';
  try {
    const records = await listFrames(currentSession.id);
    if (records.length !== TOTAL_FRAMES) {
      throw new Error('Podgląd wymaga kompletu 38/38 zdjęć. Aktualnie: ' + records.length + '/38.');
    }
    const result = await createLocalSphericalPreview(records, currentSession);
    if (stitchPreviewUrl) {
      URL.revokeObjectURL(stitchPreviewUrl);
      previewUrls = previewUrls.filter(url => url !== stitchPreviewUrl);
    }
    stitchPreviewUrl = URL.createObjectURL(result.blob);
    previewUrls.push(stitchPreviewUrl);
    stitchImage.src = stitchPreviewUrl;
    stitchImage.hidden = false;
    const alignment = result.alignmentSummary;
    const closureText = alignment.closures
      .map(item => item.row + ': ' + (Number.isFinite(item.finalResidualDeg)
        ? 'reszta ' + item.finalResidualDeg.toFixed(2).replace('.', ',') + '° (przed ' +
          item.initialResidualDeg.toFixed(1).replace('.', ',') + '°)'
        : 'brak dopasowania'))
      .join(' · ');
    const meanRmse = Number.isFinite(alignment.averageRmseDeg)
      ? alignment.averageRmseDeg.toFixed(2).replace('.', ',') + '°'
      : 'brak danych';
    const fovUsageText = alignment.fovUsage.length
      ? alignment.fovUsage.map(item => item.degrees + '°×' + item.count).join(', ')
      : 'brak wiarygodnych oszacowań';
    const failureText = alignment.failures.length
      ? alignment.failures.map(item =>
          item.kind + ' (cechy ' + item.firstFeatureCount + '/' + item.secondFeatureCount +
          ', dopasowania ' + item.matchCount + ')'
        ).join(' · ')
      : 'brak';
    const lowConfidenceText = alignment.lowConfidence.length
      ? alignment.lowConfidence.map(item =>
          item.kind + ' (' + item.inlierCount + ' pkt, ' +
          item.rmseDeg.toFixed(2).replace('.', ',') + '°)'
        ).join(' · ')
      : 'brak';
    const graph = alignment.graph;
    const bridgeDiagnosticsText = (alignment.additionalCandidateDiagnostics || [])
      .slice(0, 10)
      .map(item =>
        (item.fromIndex + 1) + '↔' + (item.toIndex + 1) + ' ' +
        item.centerAngleDeg.toFixed(1) + '°' +
        (item.crossesComponents ? ' między grupami' : ' kontrolne') +
        (item.graphRejectionReason
          ? ' · ODRZUCONO GLOBALNIE (reszta ' +
            (Number.isFinite(item.graphResidualAfterOptimization)
              ? item.graphResidualAfterOptimization.toFixed(2).replace('.', ',') + '°'
              : 'brak') + ' / limit ' +
            item.graphMaximumAllowedResidualDeg.toFixed(1).replace('.', ',') + '°)'
          : item.accepted
            ? ' · ' + item.inlierCount + ' inlierów · grupy ' +
              item.componentsBefore + '→' + item.componentsAfter +
              (item.graphConsistencyChecked === false
                ? ' · most przyjęty na podstawie dopasowania obrazu; cykl niezależny jeszcze niedostępny'
                : ' · niezależna kontrola cyklu zaliczona')
            : ' · ' + (item.matcherPasses || []).map(pass =>
              pass.label + ' (' + pass.thresholdDeg.toFixed(1).replace('.', ',') + '°): ' +
            pass.matchCount + ' dopasowań, ' +
            pass.inlierCount + ' inlierów, pola ' + pass.spatialCellsA + '/' +
            pass.spatialCellsB + ', rozkład ' +
            (Number.isFinite(pass.spatialCoverage)
              ? (pass.spatialCoverage * 100).toFixed(0) + '%'
              : 'brak') +
            ', RMSE ' + (Number.isFinite(pass.rmseDeg)
              ? pass.rmseDeg.toFixed(2).replace('.', ',') + '°'
              : 'brak') + '/' + (Number.isFinite(pass.maximumRmseDeg)
              ? pass.maximumRmseDeg.toFixed(2).replace('.', ',') + '°'
              : 'brak') +
            ', FOV: ' + (pass.fovCandidateSummary || []).map(item =>
              item.horizontalFovDeg.toFixed(0) + '°:' + item.inlierCount +
              '/' + item.spatialCellsA + 'x' + item.spatialCellsB +
              '/' + (Number.isFinite(item.spatialCoverage)
                ? Math.round(item.spatialCoverage * 100) + '%'
                : '—') +
              '/' + (Number.isFinite(item.rmseDeg)
                ? item.rmseDeg.toFixed(2).replace('.', ',') + '°'
                : '—') +
              (Number.isFinite(item.rotationDifferenceDeg)
                ? '/Δ' + item.rotationDifferenceDeg.toFixed(1).replace('.', ',') + '°'
                : '') +
              (item.supporting ? '✓' : '')
            ).join(' · ') +
            (pass.multiFovSparseConsensus?.supportingFovCount
              ? ', wspólny obrót ' + pass.multiFovSparseConsensus.supportingFovCount +
                ' FOV (' + (pass.multiFovSparseConsensus.supportingFovs || []).join('/') + '°)' +
                ', medoid ' + pass.multiFovSparseConsensus.consensusFovDeg + '°' +
                ', rozrzut ' +
                pass.multiFovSparseConsensus.rotationSpreadDeg.toFixed(2).replace('.', ',') + '°'
              : ', brak zgodnego klastra FOV') +
              (pass.accepted
                ? ' · PRZYJĘTO LOKALNIE'
                : ' · ODRZUCONO (' +
                  (pass.rejectionReason || 'brak wiarygodnej geometrii') + ')')
            ).join(', '))
      )
      .join('; ') || 'brak dodatkowych prób';
    const componentMembersText = (alignment.componentFrameNumbers || [])
      .map((component, index) => 'G' + (index + 1) + '[' + component.join(',') + ']')
      .join(' · ') || 'brak danych';
    const graphRejectedText = (alignment.graphRejectedEdges || []).length
      ? alignment.graphRejectedEdges.map(item =>
          item.fromFrame + '↔' + item.toFrame + ' (' +
          (Number.isFinite(item.residualDeg)
            ? item.residualDeg.toFixed(2).replace('.', ',') + '°'
            : 'brak reszty') + '; ' + item.reason + ')'
        ).join(' · ')
      : 'brak';
    const initialLoopCheckText =
      (alignment.initialLoopCycleChecks || 0) + ' sprawdzonych, ' +
      (alignment.initialLoopCycleRejections || 0) + ' odrzuconych';
    const edgeResidualText = alignment.edgeResidualDiagnostics?.worstEdges?.length
      ? alignment.edgeResidualDiagnostics.worstEdges.map(item =>
          item.fromFrame + '↔' + item.toFrame + ' ' +
          item.residualDeg.toFixed(2).replace('.', ',') + '° (przed ' +
          (Number.isFinite(item.initialResidualDeg)
            ? item.initialResidualDeg.toFixed(2).replace('.', ',') + '°'
            : 'brak') + ')'
        ).join(' · ')
      : 'brak danych';
    const frameMetadata = alignment.frameMetadata || {};
    const missingOrientation = frameMetadata.missingOrientationFrameNumbers || [];
    const missingCameraInfo = frameMetadata.missingCameraInfoFrameNumbers || [];
    const frameMetadataText =
      'orientacja ' + (frameMetadata.orientationFrameCount || 0) + '/' +
      (frameMetadata.frameCount || 0) +
      (missingOrientation.length
        ? ' (brak kadrów ' + missingOrientation.slice(0, 12).join(',') +
          (missingOrientation.length > 12 ? ',…' : '') + ')'
        : '') +
      '; metadane aparatu ' + (frameMetadata.cameraInfoFrameCount || 0) +
      '/' + (frameMetadata.frameCount || 0) +
      (missingCameraInfo.length
        ? ' (brak kadrów ' + missingCameraInfo.slice(0, 12).join(',') +
          (missingCameraInfo.length > 12 ? ',…' : '') + ')'
        : '') +
      '; zoom 1× potwierdzony ' + (frameMetadata.verifiedOneXCount || 0) +
      '/' + (frameMetadata.frameCount || 0) +
      '; aparat tylny ' + (frameMetadata.rearCameraFrameCount || 0) +
      '/' + (frameMetadata.frameCount || 0) +
      '; wymiary ' + ((frameMetadata.imageDimensions || []).join(', ') || 'brak danych');
    const bridgeBudgetText =
      (alignment.additionalSearchAttemptsUsed || 0) + '/' +
      (alignment.additionalSearchLimit || 0) + ' prób' +
      (alignment.additionalSearchLimitReached ? ' · limit osiągnięty' : ' · limit nieosiągnięty') +
      '; pozostałe wiarygodne wizualnie kandydatury ' +
      (alignment.remainingBridgeCandidateCount || 0) +
      '; składowe po wyszukiwaniu ' +
      (alignment.remainingBridgeComponentCount || 0) +
      '; cykle ' + (alignment.remainingBridgeCycleRank || 0);
    const remainingBridgeText = (alignment.remainingBridgeCandidates || []).length
      ? alignment.remainingBridgeCandidates.map(item =>
          (item.fromIndex + 1) + '↔' + (item.toIndex + 1) +
          ' (' + item.visualMatchCount + ' cech, ' +
          (Number.isFinite(item.angleDeg) ? item.angleDeg.toFixed(1) : '?') + '°)'
        ).join(' · ')
      : 'brak';
    const selection = alignment.fovCalibration.candidateSelection;
    const fovDecisionText = alignment.fovCalibration.usedFallback
      ? selection?.reason === 'competing-fov-hypotheses-too-close'
        ? ' (FOV niejednoznaczny: najlepsze kandydatury ' +
          selection.bestCandidate.horizontalFovDeg.toFixed(1) + '° i ' +
          selection.runnerUp.horizontalFovDeg.toFixed(1) + '° różnią się wynikiem tylko o ' +
          (selection.relativeGap * 100).toFixed(1).replace('.', ',') +
          '%; 68° zastosowano wyłącznie jako ustawienie robocze, nie pomiar)'
        : ' (użyto wartości roboczej 68° — za mało wiarygodnych danych do kalibracji FOV)'
      : alignment.fovCalibration.layoutSupported === false
        ? ' (pomiar poniżej minimum ' +
          alignment.fovCalibration.minimumHorizontalFovDeg.toFixed(1).replace('.', ',') +
          '° dla nakładania rzędów; zachowano rzeczywisty pomiar bez sztucznego poszerzania)'
        : ' (' + alignment.fovCalibration.sampleCount + ' wiarygodnych par)';
    const graphAverage = Number.isFinite(graph.weightedResidualAfterDeg)
      ? graph.weightedResidualAfterDeg.toFixed(2).replace('.', ',') + '°'
      : 'brak danych';
    const graphBefore = Number.isFinite(graph.weightedResidualBeforeDeg)
      ? graph.weightedResidualBeforeDeg.toFixed(2).replace('.', ',') + '°'
      : 'brak danych';
    const graphAndCoverageReady = isSphericalPreviewReady(graph, result.coveredPercent, 98, alignment.fovCalibration);
    const previewLabel = graphAndCoverageReady
      ? 'Podgląd roboczy 360° — geometria ciągła'
      : 'PODGLĄD DIAGNOSTYCZNY — PANORAMA NIEKOMPLETNA';
    stitchStatus.textContent = previewLabel + ': ' + result.width + '×' + result.height +
      ' px. Pokrycie geometryczne wszystkich ujęć: ' +
      result.coveredPercent.toFixed(1).replace('.', ',') + '%. Największa spójna grupa obrazowa: ' +
      result.largestComponentFrameCount + '/38 kadrów, pokrycie tej grupy: ' +
      result.largestComponentCoveredPercent.toFixed(1).replace('.', ',') +
      '%. Dopasowane pary: ' + alignment.usedPairs + '/' + alignment.attemptedPairs +
      ', zgodne punkty: ' + alignment.totalInliers +
      ', średni błąd dopasowania: ' + meanRmse +
      '. Wspólne FOV użyte do projekcji: ' + alignment.horizontalFovDeg.toFixed(1).replace('.', ',') +
      '°' + fovDecisionText +
      '. Kandydaci kalibracji FOV (kąt: zaakceptowane pary/testowane pary; średnie inliery): ' +
      (alignment.fovCalibration.candidateDiagnostics || []).map(item =>
        item.horizontalFovDeg.toFixed(1) + '°: ' + item.acceptedPairs + '/' +
        item.testedPairs + ', inliery ' + item.averageInliers.toFixed(1) +
        ', rozkład ' + (Number.isFinite(item.averageSpatialCoverage)
          ? (item.averageSpatialCoverage * 100).toFixed(0) + '%'
          : 'brak') +
        ', RMSE ' + (Number.isFinite(item.averageRmseDeg)
          ? item.averageRmseDeg.toFixed(2) + '°'
          : 'brak')
      ).join('; ') + '. Globalna ocena FOV: ' +
      (selection?.bestCandidate
        ? 'najlepszy ' + selection.bestCandidate.horizontalFovDeg.toFixed(1) +
          '°, drugi ' + (selection.runnerUp
            ? selection.runnerUp.horizontalFovDeg.toFixed(1) + '°'
            : 'brak') + ', różnica ' +
          (selection.relativeGap * 100).toFixed(1).replace('.', ',') + '%'
        : 'brak wystarczających kandydatów') + '.' +
      ' Proporcje obrazu w dopasowaniu: ' + alignment.featureWidth + '×' +
      alignment.featureHeight + ' px (oryginał ' +
      alignment.sourceAspectRatio.toFixed(3).replace('.', ',') +
      ':1, bez rozciągania). Użyte poziome FOV (stopnie × pary): ' + fovUsageText +
      '. Rozkład przestrzenny dopasowań: średnio ' +
      (Number.isFinite(alignment.spatialCoverage.average)
        ? (alignment.spatialCoverage.average * 100).toFixed(0) + '%'
        : 'brak danych') + '; skupione pary: ' +
      alignment.spatialCoverage.concentratedPairs.length +
      '. Zgodność czujniki ↔ obraz: ' +
      alignment.sensorConsistency.availablePairs + ' par z odczytem; mediana różnicy ' +
      (Number.isFinite(alignment.sensorConsistency.medianVisualSensorDeltaDeg)
        ? alignment.sensorConsistency.medianVisualSensorDeltaDeg.toFixed(1) + '°'
        : 'brak danych') + '; poniżej 5°: ' +
      alignment.sensorConsistency.withinFiveDegrees + '; poniżej 10°: ' +
      alignment.sensorConsistency.withinTenDegrees +
      '. Domknięcie rzędów (rzeczywista reszta po optymalizacji): ' + closureText +
      '. Pozycje kamer: ' + alignment.graphPriorMode +
      '; waga priorytetu ' + alignment.graphPriorWeight +
      '. Do podglądu użyto największej spójnej grupy ' +
      result.largestComponentFrameCount + '/' + TOTAL_FRAMES +
      ' zdjęć; pominięte rozłączne kadry: ' +
      ((result.excludedFrameNumbers || []).join(', ') || 'brak') +
      '. Graf globalny: ' + graph.nodeCount + ' kadrów, ' + graph.edgeCount +
      ' wiarygodnych połączeń, ' + graph.connectedComponents + ' składowe (' +
      graph.componentSizes.join('/') + ' kadrów), ' + graph.cycleRank +
      ' cykli kontrolnych; dodatkowe próby ' + alignment.additionalAttempts +
      ', nowe mosty ' + alignment.additionalConnections + ', próby między grupami ' +
      alignment.additionalCrossComponentAttempts + ', dodatkowe dopasowania odrzucone ' +
      alignment.additionalFailedAlignments + ', odrzucone przez globalną kontrolę spójności ' +
      alignment.additionalGlobalConsistencyRejections + ', zaakceptowane dodatkowe krawędzie ' +
      alignment.additionalAcceptedEdges + ', przebiegi matcherów ' +
      alignment.additionalMatcherPasses + ', hipotezy FOV sprawdzane przy mostach ' +
      (alignment.bridgeHorizontalFovCandidates || []).map(value => value.toFixed(1) + '°').join('/') +
      ', pary z sygnałem wizualnym ≥4: ' +
      alignment.visualBridgeCandidateCount + ', maks. wspólne cechy w parze: ' +
      alignment.visualBridgeMaximumMatches + ', połączenia odzyskane tolerancją ręczną ' +
      alignment.manualRecoveryPairs + ', odrzucone przez kontrolę jakości ' +
      alignment.qualityRejectedPairs + ', maks. kandydatów między grupami ' +
      alignment.additionalCandidatePoolMax + ', połączenia kontrolne ' +
      alignment.additionalLoopEdges + ', ' + graph.iterations +
      ' iteracji. Pierwsze próby mostów: ' + bridgeDiagnosticsText +
      '. Średnia reszta ważona ' + graphBefore +
      ' → ' + graphAverage + ', maksymalna reszta ' +
      (Number.isFinite(graph.maxResidualAfterDeg)
        ? graph.maxResidualAfterDeg.toFixed(2).replace('.', ',') + '°'
        : 'brak danych') +
      '. Pary bez dopasowania: ' + failureText +
      '. Słabe dopasowania: ' + lowConfidenceText +
      '. Skład rozłącznych grup: ' + componentMembersText +
      '. Największe reszty zaakceptowanych krawędzi (po optymalizacji): ' +
      edgeResidualText +
      '. Odrzucone niespójne połączenia pętli (bez rozrywania grup): ' +
      graphRejectedText +
      '. Kontrole pętli z planu: ' + initialLoopCheckText +
      '. Metadane zapisane przy zdjęciach: ' + frameMetadataText +
      '. Budżet wyszukiwania mostów: ' + bridgeBudgetText +
      '. Pozostali kandydaci między grupami: ' + remainingBridgeText +
      '. Pozycje czujników są słabymi wskazówkami; oryginały pozostawiono bez zmian.';

  } catch (error) {
    stitchStatus.textContent = error?.message || 'Nie udało się zbudować podglądu sferycznego.';
  } finally {
    stitchButton.disabled = false;
  }
}

stitchButton.addEventListener('click', buildLocalSphericalPreview);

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
  stitchButton.disabled = !complete;
  stitchStatus.textContent = complete
    ? 'Gotowe do lokalnego utworzenia pierwszego podglądu sferycznego.'
    : 'Podgląd będzie dostępny po otwarciu kompletnej serii 38 ujęć.';
  stitchImage.hidden = true;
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
  setStatus(captureStatus, 'Sprawdzam zgodność parametrów aparatu przed zapisem…');
  try {
    const existingFrames = await listFrames(currentSession.id);
    if (existingFrames.length && existingFrames.some(item => !item.cameraInfo)) {
      throw new Error(
        'Nie wykonuję ponownego zdjęcia do tej starej serii. Dotychczasowe ujęcia nie mają zapisanego zoomu aparatu, więc nowe zdjęcie mogłoby mieć inne pole widzenia. Zachowujemy wszystkie 38 oryginałów; nowy test wykonamy jako osobną serię po potwierdzeniu 1×.'
      );
    }
    if (!currentCameraInfo) {
      throw new Error('Brakuje odczytu parametrów aparatu. Uruchom aparat ponownie przed wykonaniem zdjęcia.');
    }
    if (!currentCameraInfo.zoomOneXVerified && !manualCameraConfirmation) {
      throw new Error('Brak potwierdzenia zoomu 1×. Ustaw tylny aparat na 1× i użyj przycisku potwierdzenia.');
    }
    if (currentCameraInfo.facingMode && currentCameraInfo.facingMode !== 'environment') {
      throw new Error('Nie potwierdzono tylnego aparatu. Zatrzymuję zapis, aby nie mieszać obiektywów.');
    }
    if (Number.isFinite(currentCameraInfo.zoom) && currentCameraInfo.zoom > 1.02) {
      throw new Error(
        'Zoom aparatu nadal wynosi ' + currentCameraInfo.zoom.toFixed(2).replace('.', ',') +
        '×. Nie wykonuję zdjęcia — do tej serii potrzebny jest aparat ustawiony na 1×.'
      );
    }
    setStatus(captureStatus, 'Zapisuję klatkę wyłącznie na tym telefonie…');
    const index = retakeIndex === null ? currentIndex : retakeIndex;
    const frame = await captureJpeg();
    const capturedOrientation = {
      ...normalizeOrientation(latestCaptureOrientation),
      source: captureOrientationSource,
      absolute: true,
      capturedAt: Date.now()
    };
    await saveFrame(
      currentSession.id,
      index,
      frame.blob,
      frame.width,
      frame.height,
      capturedOrientation,
      {
        ...currentCameraInfo,
        manualOneXConfirmed: manualCameraConfirmation,
        captureWidth: frame.width,
        captureHeight: frame.height
      }
    );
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
