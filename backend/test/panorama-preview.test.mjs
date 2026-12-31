import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const serverUrl = new URL('../src/server.mjs', import.meta.url);
const moduleUrl = new URL('../public/panorama-preview.mjs', import.meta.url);

test('camera preview routes require server-side HTTP Basic authentication', async () => {
  const server = await readFile(serverUrl, 'utf8');
  assert.match(server, /req\.method === 'GET' && path === '\/panorama-preview'/);
  assert.match(server, /req\.method === 'GET' && path === '\/panorama-preview\.mjs'/);
  assert.match(server, /authorizedPanoramaPreview\(req\)/);
  assert.match(server, /www-authenticate': 'Basic realm=/);
  assert.match(server, /szlakownik-preview:' \+ PHOTO_GALLERY_OPERATOR_TOKEN/);
  assert.match(server, /timingSafeEqual\(actualBytes, expectedBytes\)/);
  assert.match(server, /script-src 'self' 'unsafe-inline'/);
  assert.match(server, /camera=\(self\), microphone=\(\), geolocation=\(\)/);
  assert.match(server, /x-robots-tag': 'noindex, nofollow, noarchive'/);
  assert.match(server, /cache-control': 'no-store'/);
  assert.match(server, /new URL\('\.\.\/public\/panorama-preview\.mjs'/);
});

test('feature matching module is served only through the protected private preview route', async () => {
  const server = await readFile(serverUrl, 'utf8');
  assert.ok(server.includes("PANORAMA_STITCHING_SCRIPT = await readFile"));
  assert.ok(server.includes("new URL('../public/panorama-stitching.mjs', import.meta.url)"));
  assert.ok(server.includes("path === '/panorama-stitching.mjs'"));
  assert.ok(server.includes("if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);"));
});

test('preview optimizes all camera rows in one pose graph and reports measured residuals', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /optimizeRotationPoseGraph/);
  assert.match(source, /selectPoseGraphCandidatePairs/);
  assert.match(source, /Wyszukiwanie dodatkowych połączeń/);
  assert.match(source, /cykli kontrolnych/);
  assert.match(source, /graf dodatkowy/);
  assert.match(source, /poziomy → dolny/);
  assert.match(source, /poziomy → górny/);
  assert.match(source, /connectedComponents/);
  assert.match(source, /initialResidualDeg/);
  assert.match(source, /finalResidualDeg/);
  assert.match(source, /rzeczywista reszta po optymalizacji/);
  assert.doesNotMatch(source, /distributeLoopClosureCorrection/);
});

test('preview reports spatial distribution and visual-versus-sensor rotation consistency', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /spatialCellsA/);
  assert.match(source, /spatialCellsB/);
  assert.match(source, /concentratedPairs/);
  assert.match(source, /attachSensorRotationDiagnostic/);
  assert.match(source, /medianVisualSensorDeltaDeg/);
  assert.match(source, /camera-to-world poses C_A and C_B/);
  assert.match(source, /Rozkład przestrzenny dopasowań/);
  assert.match(source, /Zgodność czujniki ↔ obraz/);
});

test('preview exposes per-pair feature counts, failed pairs and low-confidence estimates', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /firstFeatureCount/);
  assert.match(source, /secondFeatureCount/);
  assert.match(source, /failures:/);
  assert.match(source, /lowConfidence:/);
  assert.match(source, /Pary bez dopasowania/);
  assert.match(source, /Słabe dopasowania/);
});

test('preview uses feature matches and robust relative camera rotation for local alignment', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.ok(source.includes("from './panorama-stitching.mjs'"));
  assert.match(source, /detectBriefFeatures/);
  assert.match(source, /matchBriefFeatures/);
  assert.match(source, /estimateRelativeRotationAcrossFov/);
  assert.match(source, /horizontalFovCandidates/);
  assert.match(source, /fovUsage/);
  assert.match(source, /Użyte poziome FOV/);
  assert.match(source, /Dopasowywanie połączeń globalnych/);
  assert.match(source, /estimateRelativeRotation/);
  assert.match(source, /async function refineCameraPoses/);
  assert.match(source, /applyRelativeCameraRotation/);
  assert.match(source, /Dopasowane pary/);
  assert.match(source, /centreWeight/);
  assert.match(source, /Oryginały pozostają bez zmian/);
});

test('preview page loads its same-origin module and explains test-only local storage', async () => {
  const server = await readFile(serverUrl, 'utf8');
  const marker = 'const PANORAMA_PREVIEW_HTML = ';
  const start = server.indexOf(marker);
  assert.notEqual(start, -1);
  const contentStart = start + marker.length;
  const end = server.indexOf(';\nconst OPERATOR_CHECK_HTML', contentStart);
  assert.notEqual(end, -1);
  const literal = server.slice(contentStart, end);
  const html = JSON.parse(literal);
  assert.match(html, /src="\/panorama-preview\.mjs"/);
  assert.match(html, /natywnym oknie logowania przeglądarki/);
  assert.match(html, /nie są przesyłane do serwera ani Supabase/);
  assert.match(html, /nie są zdjęciami z trasy/);
  assert.match(html, /noindex,nofollow,noarchive/);
});

test('camera preview module is valid and keeps test frames separate from the photo gallery', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  const withoutImport = source.replace(/^import[\s\S]*?;\s*/gm, '');
  assert.doesNotThrow(() => new vm.Script(withoutImport, { filename: 'panorama-preview.mjs' }));
  assert.match(source, /szlakownik_panorama_camera_test_v1/);
  assert.match(source, /facingMode: \{ ideal: 'environment' \}/);
  assert.match(source, /getUserMedia/);
  assert.match(source, /TOTAL_FRAMES = 38/);
  assert.match(source, /image\/jpeg/);
  assert.match(source, /indexedDB\.open/);
  assert.match(source, /URL\.revokeObjectURL/);
  assert.match(source, /window\.confirm/);
  assert.doesNotMatch(source, /localStorage|sessionStorage/);
  assert.doesNotMatch(source, /supabase|photoGalleryClient|uploadAsset|completeUpload|publishPhoto/i);
  assert.doesNotMatch(source, /fetch\([^\n]*(?:upload|publish|reprocess)/i);
  assert.doesNotMatch(source, /navigator\.geolocation/);
});


test('camera capture continues from the completed upward calibration into the lower ring before the upper ring', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  const ringPlan = source.match(/const RINGS = \[([\s\S]*?)\n\];/);
  assert.ok(ringPlan, 'camera ring plan must exist');
  assert.ok(ringPlan[1].indexOf("key: 'lower'") < ringPlan[1].indexOf("key: 'upper'"),
    'the next ring after the horizon must be the lower ring');
  assert.match(ringPlan[1], /key: 'lower',[\s\S]*?tilt: -45/);
  assert.match(ringPlan[1], /key: 'upper',[\s\S]*?tilt: 45/);
  assert.match(source, /item\.ring === 'upper' \? 45 : item\.ring === 'lower' \? -45 : 0/);
});

test('the feature-aligned spherical panorama renderer uses all 38 local frames', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /Własny algorytm panoramy 360° — etap 3/);
  assert.match(source, /Zbuduj dopasowany podgląd 360°/);
  assert.match(source, /STITCH_PREVIEW_WIDTH = 1024/);
  assert.match(source, /STITCH_PREVIEW_HEIGHT = 512/);
  assert.match(source, /async function createLocalSphericalPreview\(records, session\)/);
  assert.match(source, /async function refineCameraPoses/);
  assert.match(source, /matchBriefFeatures/);
  assert.match(source, /estimateRelativeRotation/);
  assert.match(source, /Dopasowywanie połączeń globalnych/);
  assert.match(source, /smoothFeatherWeight/);
  assert.match(source, /sampleBilinear/);
  assert.match(source, /outputContext\.putImageData/);
  assert.match(source, /coveredPercent/);
  assert.match(source, /minimumVerticalFovDeg = 45/);
  assert.match(source, /minimumHorizontalFovDeg/);
  assert.match(source, /PODGLĄD DIAGNOSTYCZNY — PANORAMA NIEKOMPLETNA/);
  assert.match(source, /isSphericalPreviewReady\(graph, result\.coveredPercent, 98, alignment\.fovCalibration\)/);
  assert.match(source, /stitchButton\.disabled = !complete/);
  assert.match(source, /createObjectURL\(result\.blob\)/);
});

test('new camera frames retain their orientation reading locally for later panorama refinement', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /async function saveFrame\(\s*sessionId,\s*index,\s*blob,\s*width,\s*height,\s*orientation = null,\s*cameraInfo = null\s*\)/);
  assert.match(source, /orientation,/);
  assert.match(source, /const capturedOrientation = normalizeOrientation\(latestCaptureOrientation\)/);
  assert.match(source, /orientationMatrix/);
  assert.match(source, /poseFromStoredOrientation/);
  assert.match(source, /record\.orientation \|\| null/);
  assert.doesNotMatch(source, /fetch\s*\(/);
});
test('completed panorama series has a local read-only image quality check', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /Kontrola jakości 38 zdjęć/);
  assert.match(source, /Sprawdź jakość zdjęć/);
  assert.match(source, /function inspectFrameQuality\(record\)/);
  assert.match(source, /createImageBitmap\(record\.blob\)/);
  assert.match(source, /averageLuminance/);
  assert.match(source, /detailScore/);
  assert.match(source, /darkPercent/);
  assert.match(source, /brightPercent/);
  assert.match(source, /qualityButton\.disabled = !complete/);
  assert.match(source, /38 zdjęć/);

  const start = source.indexOf('async function inspectFrameQuality(record)');
  const end = source.indexOf('async function showReview()', start);
  assert.ok(start >= 0 && end > start, 'quality-check functions must be present');
  const qualityCode = source.slice(start, end);
  assert.doesNotMatch(qualityCode, /saveFrame|updateSession|fetch\s*\(|indexedDB\.open|\.put\s*\(/);
});
test('camera capture uses the shared absolute-orientation guide and automatic stable-target shutter', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /from '\.\/panorama-orientation\.mjs'/);
  assert.match(source, /createTargetWorldVector/);
  assert.match(source, /projectTargetToViewport/);
  assert.match(source, /deviceorientationabsolute/);
  assert.match(source, /deviceorientation/);
  assert.match(source, /Ustaw kierunek początkowy/);
  assert.match(source, /referenceOrientation/);
  assert.match(source, /captureTargetForFrame/);
  assert.match(source, /performance\.now\(\) - alignedSince >= 900/);
  assert.match(source, /void captureFrame\(\)/);
  assert.match(source, /ZDJĘCIE…/);
  assert.match(source, /captureInProgress/);
  assert.match(source, /TOTAL_FRAMES = 38/);
  assert.match(source, /return \[0, 0, 1\]/);
  assert.match(source, /return \[0, 0, -1\]/);
});

test('camera preview module does not carry an operator token or call the API', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.doesNotMatch(source, /fetch\s*\(/);
  assert.doesNotMatch(source, /Authorization|operatorToken|localStorage|sessionStorage/);
});

test('frame count is updated in the same local transaction as each saved frame', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /getAllKeys\(sessionId\)/);
  assert.match(source, /frameCount: countRequest\.result\.length/);
});


test('guided panorama groundwork exposes read-only device orientation diagnostics without capturing or uploading', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /deviceorientationabsolute/);
  assert.match(source, /deviceorientation/);
  assert.match(source, /DeviceOrientationEvent\.requestPermission/);
  assert.match(source, /Ustaw punkt odniesienia/);
  assert.match(source, /wrappedAngleDelta/);
  assert.match(source, /Nie robi zdjęć, nie zapisuje lokalizacji i niczego nie wysyła/);
  assert.match(source, /brakuje kierunku alpha/i);
  assert.doesNotMatch(source, /fetch\s*\(/);
});


test('guided target page and its modules are operator-protected and same-origin', async () => {
  const server = await readFile(serverUrl, 'utf8');
  assert.match(server, /PANORAMA_GUIDE_HTML = await readFile/);
  assert.match(server, /PANORAMA_GUIDE_SCRIPT = await readFile/);
  assert.match(server, /PANORAMA_ORIENTATION_SCRIPT = await readFile/);
  assert.match(server, /path === '\/panorama-guide'/);
  assert.match(server, /path === '\/panorama-guide\.mjs'/);
  assert.match(server, /path === '\/panorama-orientation\.mjs'/);
  assert.match(server, /if \(!authorizedPanoramaPreview\(req\)\) return panoramaPreviewUnauthorized\(res\)/);
  const html = await readFile(new URL('../public/panorama-guide.html', import.meta.url), 'utf8');
  assert.match(html, /src="\/panorama-guide\.mjs"/);
  assert.match(html, /nie wykonuje zdjęć, nie zapisuje ich/i);
  assert.match(html, /Ustaw kierunek początkowy/);
  assert.match(html, /Następny punkt \+30°/);
  assert.match(html, /12 ujęć co 30°/);
  assert.match(html, /Następny poziomy rząd \+10°/);
});

test('guided target browser module starts camera and sensors but does not capture or upload photos', async () => {
  const source = await readFile(new URL('../public/panorama-guide.mjs', import.meta.url), 'utf8');
  assert.match(source, /getUserMedia/);
  assert.match(source, /deviceorientationabsolute/);
  assert.match(source, /deviceorientation/);
  assert.match(source, /createTargetWorldVector/);
  assert.match(source, /projectTargetToViewport/);
  assert.match(source, /ustabilizowany/);
  assert.match(source, /POINTS_PER_ROW = 12/);
  assert.match(source, /targetYawOffset = targetIndex \* 30/);
  assert.match(source, /rowElevationDeg \+= 10/);
  assert.match(source, /Nie zmieniaj wysokości ani pochylenia rzędu/);
  assert.match(source, /requestPermission\.call\(window\.DeviceOrientationEvent, true\)/);
  assert.doesNotMatch(source, /canvas|toBlob|captureVideoFrameAsJpeg|saveLocalPanoramaFrame|uploadAsset|completeUpload|fetch\s*\(/i);
  const withoutImport = source.replace(/^import[\s\S]*?;\s*/, '');
  assert.doesNotThrow(() => new vm.Script(withoutImport, { filename: 'panorama-guide.mjs' }));
});


test('pose graph refinement returns bridge-search counters with its alignment summary', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  const start = source.indexOf('async function refineCameraPoses(');
  const end = source.indexOf('\nfunction smoothFeatherWeight', start);
  assert.ok(start >= 0 && end > start, 'pose refinement function must be present');
  const refinement = source.slice(start, end);
  assert.ok(refinement.includes('const summary = summarizeFeatureAlignments(alignments, graph, {') &&
    refinement.includes('minimumHorizontalFovDeg'),
    'pose refinement should pass the geometry-based FOV floor into the summary');
  assert.match(refinement, /summary:\s*\{\s*\.\.\.summary,\s*featureWidth:\s*STITCH_FEATURE_WIDTH,\s*featureHeight:\s*STITCH_FEATURE_HEIGHT,\s*sourceAspectRatio:\s*STITCH_SOURCE_ASPECT_RATIO,\s*additionalAttempts,\s*additionalConnections,\s*additionalLoopEdges/s);
  assert.doesNotMatch(refinement, /summary: summarizeFeatureAlignments\(alignments, graph\)/);
  assert.match(source, /getAspectPreservingDimensions\(/);
  assert.match(source, /Nie będę ich rozciągać/);
  assert.match(source, /alignment\.additionalAttempts/);
  assert.match(source, /alignment\.additionalConnections/);
  assert.match(source, /alignment\.additionalLoopEdges/);
  assert.doesNotMatch(source, /' \+ additionalAttempts \+/);
});


test('38-frame preview distinguishes projected coverage from the largest connected image group', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /largestConnectedComponent/);
  assert.match(source, /largestComponentCoveredPercent/);
  assert.match(source, /Największa spójna grupa obrazowa/);
  assert.match(source, /Pokrycie geometryczne wszystkich ujęć/);
});

test('38-frame bridge search retries failed pairs with high-recall mutual matching and spatial checks', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /mutual-1\.00-128/);
  assert.match(source, /additionalMatcherPasses/);
  const stitching = await readFile(new URL('../public/panorama-stitching.mjs', import.meta.url), 'utf8');
  assert.match(source, /assessFeatureAlignmentQuality,/);
  assert.match(stitching, /export function assessFeatureAlignmentQuality/);
  assert.match(stitching, /spatialCellsA < minimumSpatialCellsPerFrame/);
  assert.match(stitching, /spatialCellsB < minimumSpatialCellsPerFrame/);
  assert.match(stitching, /spatialCoverage < minimumSpatialCoverage/);
  assert.match(source, /assessFeatureAlignmentQuality\(attempt, strategy\)/);
  assert.match(source, /thresholdDeg: 4\.5/);
  assert.match(source, /thresholdDeg: 6/);
  assert.match(source, /key: 'handheld-6\.0',[\s\S]{0,400}maximumRmseMultiplier: 0\.85/);
  assert.match(source, /key: 'handheld-1\.00-136',[\s\S]{0,400}maximumRmseMultiplier: 0\.85/);
  assert.match(source, /key: 'sparse-bridge-3\.0-136',[\s\S]{0,500}minimumInliers: 5/);
  assert.match(source, /allowMultiFovSparseConsensus: true/);
  assert.match(source, /sparseConsensusMinimumFovCount: 2/);
  assert.match(source, /sparseConsensusMaximumRotationSpreadDeg: 2\.5/);
  assert.match(source, /sparseConsensusMinimumSpatialCoverage: 0\.35/);
  assert.match(source, /sparseConsensusMaximumFovRmseDeg: 1\.80/);
  assert.match(source, /multiFovSparseConsensus/);

  assert.match(source, /minimumInlierRatio: 0\.25/);
  assert.match(source, /minimumSpatialCellsPerFrame: 2/);
  assert.match(source, /minimumSpatialCoverage: 0\.17/);
  assert.match(source, /maximumRmseMultiplier: 0\.60/);
  assert.match(source, /fovCandidateSummary/);

  assert.match(source, /maximumRmseDeg: quality\.maximumRmseDeg/);
  assert.match(source, /pass\.maximumRmseDeg/);
  assert.match(source, /minimumInliers: strategy\.minimumInliers/);
  assert.match(source, /minimumInlierRatio/);
  assert.match(source, /rankVisualOverlapCandidates/);
  assert.match(source, /maxCenterAngleDeg: 180/);
  assert.match(source, /visualMatchCount >= 4/);
  assert.match(source, /visualBridgeCandidateCount/);
  assert.match(source, /visualBridgeMaximumMatches/);
});

test('38-frame preview uses a labelled provisional FOV when global candidate evidence is ambiguous', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /assessGlobalFovCandidates/);
  assert.match(source, /minimumRelativeGap:\s*0\.05/);
  assert.match(source, /competing-fov-hypotheses-too-close/);
  assert.match(source, /FOV niejednoznaczny/);
  assert.match(source, /ustawienie robocze/);
  assert.match(source, /estimatedFovDeg = null/);
  assert.match(source, /usedFallback = true/);
  assert.match(source, /layoutSupported = false/);
});

test('38-frame preview reports per-FOV calibration evidence and why bridge attempts fail', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /fovCandidateDiagnostics: estimate\?\.candidateDiagnostics/);
  assert.match(source, /fovCandidateStats/);
  assert.match(source, /Kandydaci kalibracji FOV/);
  assert.match(source, /additionalCrossComponentAttempts/);
  assert.match(source, /additionalFailedAlignments/);
  assert.match(source, /additionalAcceptedEdges/);
  assert.match(source, /componentsBefore/);
  assert.match(source, /componentsAfter/);
  assert.match(source, /bridgeDiagnosticsText/);
  assert.match(source, /pass\.inlierCount \+ ' inlierów, pola '/);
  assert.match(source, /pass\.spatialCoverage/);
  assert.match(source, /pass\.rejectionReason/);
  assert.match(source, /Pierwsze próby mostów/);
});

test('38-frame preview enables edge-seeded initialization for every visual-only pose-graph solve', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.equal((source.match(/initializeFromEdges: graphPriorWeight === 0/g) || []).length, 4,
    'initial cycle checks, bridge checks and final optimization must use visual spanning-tree seeds');
});

test('38-frame preview enables cycle pruning for the observed 40-degree graph contradiction', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /residualThresholdDeg:\s*12,\s*severeResidualDeg:\s*25/);
  assert.match(source, /graphPruning\.removedEdges\.length/);
  assert.match(source, /ODRZUCONO GLOBALNIE/);
});

test('38-frame preview uses visual-only pose solving without complete stored orientations and excludes disconnected frames from blending', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /hasCompleteStoredOrientations/);
  assert.match(source, /const graphPriorWeight = hasCompleteStoredOrientations \? 0\.035 : 0/);
  assert.match(source, /optimizeRotationPoseGraph\(candidatePoses, graphEdges/);
  assert.match(source, /optimizeRotationPoseGraph\(candidatePoses, graphPruning\.edges/);
  const renderLoop = source.indexOf('for (const item of PLAN)', source.indexOf('async function createLocalSphericalPreview'));
  const exclusion = source.indexOf('if (!largestConnectedComponent.has(item.index))', renderLoop);
  const imageDecode = source.indexOf('createImageBitmap(record.blob)', renderLoop);
  assert.ok(renderLoop >= 0 && exclusion > renderLoop && imageDecode > exclusion,
    'disconnected frames must be skipped before decoding and blending their images');
  assert.match(source, /excludedFrameNumbers/);
  assert.match(source, /alignment\.graphPriorMode/);
});

test('38-frame preview keeps one shared FOV across every pose-graph edge', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  const calibration = source.indexOf('const calibrationAlignments = []');
  const sharedFov = source.indexOf('const sharedHorizontalFovDeg = fovCalibration.horizontalFovDeg');
  const graphAlignment = source.indexOf('const addAlignment = async spec');
  assert.ok(calibration >= 0 && sharedFov > calibration && graphAlignment > sharedFov,
    'global FOV must be measured before pose-graph alignments are created');
  assert.match(source, /const preferredHorizontalFovDeg = Number\.isFinite\(matchOptions\.preferredHorizontalFovDeg\)/);
  assert.match(source, /selectSharedPoseGraphFovCandidates\(sharedHorizontalFovDeg\)/);
  assert.match(source, /const bridgeHorizontalFovCandidates = selectBridgeHorizontalFovCandidates/);
  assert.equal((source.match(/horizontalFovCandidates:\s*poseGraphFovCandidates/g) || []).length, 1,
    'standard pose-graph edges must use exactly one shared FOV');
  assert.equal((source.match(/horizontalFovCandidates:\s*bridgeHorizontalFovCandidates/g) || []).length, 1,
    'only cross-component bridge recovery may compare alternate FOV hypotheses');
  assert.match(source, /assessPoseGraphCandidateConsistency\([\s\S]{0,80}maximumResidualDeg:\s*20/);
  assert.match(source, /inspectRotationPoseGraph\(\s*Array\.from\(initialPoses\.keys\(\)\),\s*graphEdges/);
  assert.match(source, /const closesCycle = currentConnectivity\.componentByNode\.get\(spec\.fromIndex\)/);
  assert.match(source, /if \(closesCycle\) \{[\s\S]*?maximumResidualDeg:\s*20/);
  assert.match(source, /initialLoopCycleChecks/);
  assert.match(source, /Kontrole pętli z planu/);
  assert.match(source, /maximumResidualDeg: 20, crossesComponents/);
  assert.match(source, /graphConsistencyChecked/);
  assert.match(source, /bridge-without-independent-cycle/);
  assert.match(source, /estimateGlobalHorizontalFov\(calibrationAlignments/);
  assert.match(source, /isSphericalPreviewReady\(graph, result\.coveredPercent, 98, alignment\.fovCalibration\)/);
  assert.doesNotMatch(source, /filterCompatibleHorizontalFovCandidates/,
    'narrow measured FOV hypotheses must not be silently filtered or replaced');
});


test('camera capture checks and applies 1x zoom when the browser exposes a zoom range', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /async function prepareOneXCameraTrack\(track\)/);
  assert.match(source, /track\.applyConstraints\(\{ advanced: \[\{ zoom: 1 \}\] \}\)/);
  assert.match(source, /zoomOneXVerified/);
  assert.match(source, /currentCameraInfo = await prepareOneXCameraTrack\(cameraTrack\)/);
  assert.match(source, /videoWidth: video\.videoWidth/);
  assert.match(source, /videoHeight: video\.videoHeight/);
});

test('review screen can inspect rear-camera zoom without taking or saving a photo', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /Sprawdź aparat bez robienia zdjęć/);
  assert.match(source, /async function runCameraDiagnostics\(\)/);
  assert.match(source, /Test zakończony\. Nie wykonano ani nie zapisano żadnego zdjęcia\./);
});

test('camera capture blocks a track that remains digitally zoomed above 1x', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /currentCameraInfo\.zoom > 1\.02/);
  assert.match(source, /Zoom aparatu nadal wynosi/);
  assert.match(source, /do tej serii potrzebny jest aparat ustawiony na 1×/);
});

test('legacy frames without recorded camera settings cannot be mixed with a new camera capture', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /existingFrames\.some\(item => !item\.cameraInfo\)/);
  assert.match(source, /nowe zdjęcie mogłoby mieć inne pole widzenia/);
  assert.match(source, /cameraInfo,\n      byteSize: blob\.size/);
});


test('camera diagnostics reports selected device label and real video element dimensions', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /navigator\.mediaDevices\.enumerateDevices\(\)/);
  assert.match(source, /selectedDevice\?\.label/);
  assert.match(source, /diagnosticVideo\.videoWidth/);
  assert.match(source, /diagnosticVideo\.videoHeight/);
  assert.match(source, /Wymiary obrazu przekazanego do video/);
  assert.match(source, /Wybrany aparat:/);
});

test('camera diagnostic text uses actual line breaks instead of literal backslash-n text', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /\.filter\(Boolean\)\.join\(newline\)/);
  assert.match(source, /String\.fromCharCode\(10, 10\)/);
});


test('camera comparison lists every video input and opens each by exact deviceId without capturing photos', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /Pokaż wszystkie dostępne kamery/);
  assert.match(source, /devices\.filter\(device => device\.kind === 'videoinput'\)/);
  assert.match(source, /deviceId:\s*\{ exact: device\.deviceId \}/);
  assert.match(source, /async function previewSpecificCamera\(device\)/);
  assert.match(source, /Podgląd na żywo\. Nie wykonano ani nie zapisano żadnego zdjęcia\./);
  assert.match(source, /Zatrzymaj podgląd kamery/);
});

test('camera comparison always stops the previous stream before opening another lens', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /function stopCameraChoicePreview\(\)/);
  assert.match(source, /for \(const track of cameraChoiceStream\.getTracks\(\)\) track\.stop\(\)/);
  assert.match(source, /previewSpecificCamera\(device\)\s*\{[\s\S]*?stopCameraChoicePreview\(\)/);
  assert.match(source, /window\.addEventListener\('pagehide', stopCameraChoicePreview\)/);
});

  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /hasCompleteStoredOrientations/);
  assert.match(source, /const graphPriorWeight = hasCompleteStoredOrientations \? 0\.035 : 0/);
  assert.match(source, /optimizeRotationPoseGraph\(candidatePoses, graphEdges/);
  assert.match(source, /optimizeRotationPoseGraph\(candidatePoses, graphPruning\.edges/);
  const renderLoop = source.indexOf('for (const item of PLAN)', source.indexOf('async function createLocalSphericalPreview'));
  const exclusion = source.indexOf('if (!largestConnectedComponent.has(item.index))', renderLoop);
  const imageDecode = source.indexOf('createImageBitmap(record.blob)', renderLoop);
  assert.ok(renderLoop >= 0 && exclusion > renderLoop && imageDecode > exclusion,
    'disconnected frames must be skipped before decoding and blending their images');
  assert.match(source, /excludedFrameNumbers/);
  assert.match(source, /alignment\.graphPriorMode/);
});

test('38-frame preview keeps one shared FOV across every pose-graph edge', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  const calibration = source.indexOf('const calibrationAlignments = []');
  const sharedFov = source.indexOf('const sharedHorizontalFovDeg = fovCalibration.horizontalFovDeg');
  const graphAlignment = source.indexOf('const addAlignment = async spec');
  assert.ok(calibration >= 0 && sharedFov > calibration && graphAlignment > sharedFov,
    'global FOV must be measured before pose-graph alignments are created');
  assert.match(source, /const preferredHorizontalFovDeg = Number\.isFinite\(matchOptions\.preferredHorizontalFovDeg\)/);
  assert.match(source, /selectSharedPoseGraphFovCandidates\(sharedHorizontalFovDeg\)/);
  assert.match(source, /const bridgeHorizontalFovCandidates = selectBridgeHorizontalFovCandidates/);
  assert.equal((source.match(/horizontalFovCandidates:\s*poseGraphFovCandidates/g) || []).length, 1,
    'standard pose-graph edges must use exactly one shared FOV');
  assert.equal((source.match(/horizontalFovCandidates:\s*bridgeHorizontalFovCandidates/g) || []).length, 1,
    'only cross-component bridge recovery may compare alternate FOV hypotheses');
  assert.match(source, /assessPoseGraphCandidateConsistency\([\s\S]{0,80}maximumResidualDeg:\s*20/);
  assert.match(source, /inspectRotationPoseGraph\(\s*Array\.from\(initialPoses\.keys\(\)\),\s*graphEdges/);
  assert.match(source, /const closesCycle = currentConnectivity\.componentByNode\.get\(spec\.fromIndex\)/);
  assert.match(source, /if \(closesCycle\) \{[\s\S]*?maximumResidualDeg:\s*20/);
  assert.match(source, /initialLoopCycleChecks/);
  assert.match(source, /Kontrole pętli z planu/);
  assert.match(source, /maximumResidualDeg: 20, crossesComponents/);
  assert.match(source, /graphConsistencyChecked/);
  assert.match(source, /bridge-without-independent-cycle/);
  assert.match(source, /estimateGlobalHorizontalFov\(calibrationAlignments/);
  assert.match(source, /isSphericalPreviewReady\(graph, result\.coveredPercent, 98, alignment\.fovCalibration\)/);
  assert.doesNotMatch(source, /filterCompatibleHorizontalFovCandidates/,
    'narrow measured FOV hypotheses must not be silently filtered or replaced');
});


test('camera capture checks and applies 1x zoom when the browser exposes a zoom range', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /async function prepareOneXCameraTrack\(track\)/);
  assert.match(source, /track\.applyConstraints\(\{ advanced: \[\{ zoom: 1 \}\] \}\)/);
  assert.match(source, /zoomOneXVerified/);
  assert.match(source, /currentCameraInfo = await prepareOneXCameraTrack\(cameraTrack\)/);
  assert.match(source, /videoWidth: video\.videoWidth/);
  assert.match(source, /videoHeight: video\.videoHeight/);
});

test('review screen can inspect rear-camera zoom without taking or saving a photo', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /Sprawdź aparat bez robienia zdjęć/);
  assert.match(source, /async function runCameraDiagnostics\(\)/);
  assert.match(source, /Test zakończony\. Nie wykonano ani nie zapisano żadnego zdjęcia\./);
});

test('camera capture blocks a track that remains digitally zoomed above 1x', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /currentCameraInfo\.zoom > 1\.02/);
  assert.match(source, /Zoom aparatu nadal wynosi/);
  assert.match(source, /do tej serii potrzebny jest aparat ustawiony na 1×/);
});

test('legacy frames without recorded camera settings cannot be mixed with a new camera capture', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /existingFrames\.some\(item => !item\.cameraInfo\)/);
  assert.match(source, /nowe zdjęcie mogłoby mieć inne pole widzenia/);
  assert.match(source, /cameraInfo,\n      byteSize: blob\.size/);
});


test('camera diagnostics reports selected device label and real video element dimensions', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /navigator\.mediaDevices\.enumerateDevices\(\)/);
  assert.match(source, /selectedDevice\?\.label/);
  assert.match(source, /diagnosticVideo\.videoWidth/);
  assert.match(source, /diagnosticVideo\.videoHeight/);
  assert.match(source, /Wymiary obrazu przekazanego do video/);
  assert.match(source, /Wybrany aparat:/);
});

test('camera diagnostic text uses actual line breaks instead of literal backslash-n text', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /\.filter\(Boolean\)\.join\(newline\)/);
  assert.match(source, /String\.fromCharCode\(10, 10\)/);
});


test('camera comparison lists every video input and opens each by exact deviceId without capturing photos', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /Pokaż wszystkie dostępne kamery/);
  assert.match(source, /devices\.filter\(device => device\.kind === 'videoinput'\)/);
  assert.match(source, /deviceId:\s*\{ exact: device\.deviceId \}/);
  assert.match(source, /async function previewSpecificCamera\(device\)/);
  assert.match(source, /Podgląd na żywo\. Nie wykonano ani nie zapisano żadnego zdjęcia\./);
  assert.match(source, /Zatrzymaj podgląd kamery/);
});

test('camera comparison always stops the previous stream before opening another lens', async () => {
  const source = await readFile(moduleUrl, 'utf8');
  assert.match(source, /function stopCameraChoicePreview\(\)/);
  assert.match(source, /for \(const track of cameraChoiceStream\.getTracks\(\)\) track\.stop\(\)/);
  assert.match(source, /previewSpecificCamera\(device\)\s*\{[\s\S]*?stopCameraChoicePreview\(\)/);
  assert.match(source, /window\.addEventListener\('pagehide', stopCameraChoicePreview\)/);
});
