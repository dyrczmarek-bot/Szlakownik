import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
const page = await readFile(new URL('../public/trails-preview.html', import.meta.url), 'utf8');
const moduleSource = await readFile(new URL('../public/trails-preview.mjs', import.meta.url), 'utf8');
const pathfinderBrowserSource = await readFile(new URL('../public/trails-preview-pathfinder.mjs', import.meta.url), 'utf8');
const pathfinderBackendSource = await readFile(new URL('../src/osm-trail-pathfinder.mjs', import.meta.url), 'utf8');
const dataSources = await readFile(new URL('../../docs/trails-data-sources.md', import.meta.url), 'utf8');
const retryAfterSource = await readFile(new URL('../src/retry-after.mjs', import.meta.url), 'utf8');
const trailNetworkSource = await readFile(new URL('../src/osm-trail-network.mjs', import.meta.url), 'utf8');

test('private trail preview is served only after operator preview authorization', () => {
  assert.match(server, /const TRAILS_PREVIEW_HTML = await readFile/);
  assert.match(server, /const TRAILS_PREVIEW_SCRIPT = await readFile/);
  assert.match(server, /path === '\/trails-preview'[\s\S]*?authorizedPanoramaPreview\(req\)/);
  assert.match(server, /path === '\/trails-preview\.mjs'[\s\S]*?authorizedPanoramaPreview\(req\)/);
  assert.match(server, /function trailsPreviewHtml\(res, status, body\)/);
  assert.match(server, /referrer-policy': 'strict-origin-when-cross-origin'/);
  assert.match(server, /https:\/\/tile\.openstreetmap\.org/);
});

test('preview page presents the OSM hiking layer as optional and explains its limits', () => {
  assert.match(page, /Szlakownik — test mapy szlaków Polski/);
  assert.match(page, /meta name="referrer" content="strict-origin-when-cross-origin"/);
  assert.doesNotMatch(page, /meta name="referrer" content="no-referrer"/);
  assert.match(page, /Pokaż całą Polskę/);
  assert.match(page, /nie kompletny ani urzędowy rejestr szlaków PTTK/);
  assert.match(page, /© OpenStreetMap contributors/);
  assert.match(page, /openstreetmap\.org\/fixthemap/);
  assert.match(page, /PTTK — wybór regionu/);
});

test('preview map uses OSM base tiles with clear attribution and no restricted Waymarked Trails overlay', () => {
  assert.match(moduleSource, /https:\/\/tile\.openstreetmap\.org\/\{z\}\/\{x\}\/\{y\}\.png/);
  assert.match(moduleSource, /OpenStreetMap contributors/);
  assert.doesNotMatch(moduleSource, /tile\.waymarkedtrails\.org/);
  assert.doesNotMatch(moduleSource, /hikingRoutesLayer|toggleHikingOverlay/);
  assert.match(moduleSource, /setView\(POLAND_CENTER, POLAND_ZOOM\)/);
  assert.match(moduleSource, /fetch\('\/trails-preview-data\?/);
  assert.doesNotMatch(moduleSource, /localStorage|sessionStorage|indexedDB/);
});

test('trail source audit records source status, reuse rules, and the separation between official and community data', () => {
  assert.match(dataSources, /PTTK — źródło do potwierdzania/);
  assert.match(dataSources, /OpenStreetMap — ogólnopolska warstwa otwarta/);
  assert.match(dataSources, /Waymarked Trails — źródło nieużywane w aplikacji/);
  assert.match(dataSources, /open-source i niekomercyjna/);
  assert.match(dataSources, /Bank Danych o Lasach — wektorowe źródło ścieżek konnych/);
  assert.match(dataSources, /sam tag nie jest dowodem zarządzania przez PTTK/);
  assert.match(dataSources, /Nie kierować zwykłych użytkowników aplikacji do publicznego Overpass/);
});

test('trail preview browser module has valid JavaScript syntax', () => {
  assert.doesNotThrow(() => new vm.Script(moduleSource.split(String.fromCharCode(10)).filter(line => !line.startsWith('import ')).join(String.fromCharCode(10)), { filename: 'trails-preview.mjs' }));
});


test('BDL vector query route is operator-protected, spatially bounded, and non-persistent', () => {
  assert.match(server, /path === '\/trails-preview-data'[\s\S]*?authorizedPanoramaPreview\(req\)/);
  assert.match(server, /bounds\.west < 14[\s\S]*?bounds\.east > 24\.5/);
  assert.match(server, /width > 1\.2 \|\| height > 1\.2/);
  assert.match(server, /resultRecordCount: '1500'/);
  assert.match(server, /returnGeometry: 'true'/);
  assert.match(server, /outSR: '4326'/);
  assert.match(server, /https:\/\/mapserver\.bdl\.lasy\.gov\.pl\/arcgis\/rest\/services\/WFS_BDL_mapa_turystyczna\/MapServer\/61\/query/);
  assert.match(server, /bdlTrailQueryTimestamps/);
  assert.match(server, /cache-control': 'no-store'/);
  assert.match(server, /acquiredAt: new Date\(\)\.toISOString\(\)/);
});

test('BDL vector pilot is manual, limited to current map extent, and does not persist returned geometries', () => {
  assert.match(page, /loadBdlTrails/);
  assert.match(page, /Pobierz ścieżki konne BDL z widocznego obszaru/);
  assert.match(page, /Wyczyść linie BDL/);
  assert.match(moduleSource, /map\.getBounds\(\)/);
  assert.match(moduleSource, /map\.getZoom\(\) < 9/);
  assert.match(moduleSource, /fetch\('\/trails-preview-data\?/);
  assert.match(moduleSource, /bdlTrailsLayer\.addData/);
  assert.match(moduleSource, /clearBdlTrails/);
  assert.doesNotMatch(moduleSource, /localStorage|sessionStorage|indexedDB/);
});

test('BDL layer attribution and source caveats remain visible to the user', () => {
  assert.match(page, /Źródło geometrii wektorowej BDL: Bank Danych o Lasach, usługa „Szlaki turystyczne”/);
  assert.match(page, /Metadane warstwy BDL/);
  assert.match(page, /Nie wolno traktować jej rekordów jako pieszych szlaków PTTK/);
  assert.match(moduleSource, /Rekord BDL — ścieżka konna/);
  assert.match(moduleSource, /To nie jest pieszy szlak PTTK ani potwierdzenie aktualnego oznakowania w terenie/);
});


test('BDL trail preview explicitly identifies the exposed WMS route group as equestrian, not pedestrian', () => {
  assert.match(page, /„ścieżka konna”/);
  assert.match(page, /Nie jest to ogólnopolska baza szlaków pieszych/);
  assert.match(dataSources, /wyłącznie przez podwarstwę „ścieżka konna”/);
  assert.match(dataSources, /Nie jest ono źródłem ogólnopolskiej sieci szlaków pieszych/);
});


test('OSM route query is operator-protected, spatially bounded, and manually rate-limited', () => {
  assert.match(server, /path === '\/trails-preview-osm-data'[\s\S]*?authorizedPanoramaPreview\(req\)/);
  assert.match(server, /bounds\.west < 14[\s\S]*?bounds\.east > 24\.5/);
  assert.match(server, /width > 0\.4 \|\| height > 0\.4/);
  assert.match(server, /osmTrailQueryTimestamps/);
  assert.match(server, /const clientWaitMs = 15_000 - \(now - previousRequestAt\)/);
  assert.match(server, /if \(clientWaitMs > 0\)/);
  assert.match(server, /osmTrailProviderCooldownUntil > now/);
  assert.match(server, /route.*hiking\|foot/);
  assert.match(server, /out body;>;out body geom qt/);
  assert.match(server, /https:\/\/overpass\.private\.coffee\/api\/interpreter/);
  assert.match(server, /Buffer\.byteLength\(raw, 'utf8'\) > 12 \* 1024 \* 1024/);
  assert.match(server, /license: 'ODbL 1\.0'/);
  assert.match(server, /parseRetryAfterMs\(upstream\.headers\.get\('retry-after'\)\)/);
  assert.match(server, /osmTrailProviderCooldownUntil/);
  assert.match(server, /'retry-after': String\(retryAfterSeconds\)/);
});

test('OSM route data is rendered as vector relations with source metadata and ODbL attribution', () => {
  assert.match(page, /Wektorowe szlaki piesze OSM — pilotaż/);
  assert.match(page, /Pobierz piesze szlaki OSM z widocznego obszaru/);
  assert.match(page, /OpenStreetMap contributors, licencja/);
  assert.match(page, /openstreetmap\.org\/copyright/);
  assert.match(moduleSource, /loadOsmTrailsForCurrentView/);
  assert.match(moduleSource, /renderOsmRoutePreview/);
  assert.match(moduleSource, /renderOsmSwitchPoints/);
  assert.match(moduleSource, /osmTrailsLayer\.addData/);
  assert.match(moduleSource, /relation\/\' \+ Number\(properties\.osmId\)/);
  assert.match(moduleSource, /Operator \(tag OSM\)/);
  assert.match(moduleSource, /Nie jest samodzielnym potwierdzeniem zarządzania przez PTTK/);
  assert.doesNotMatch(moduleSource, /localStorage|sessionStorage|indexedDB/);
});

test('OSM relation query includes hiking, foot and walking routes but not equestrian routes', () => {
  assert.match(server, /route\"\]\[\"route\"~\"\^\(hiking\|foot\|walking\)\$\"/);
  assert.match(server, /buildOsmTrailNetwork\(payload\.elements, acquiredAt\)/);
  assert.match(server, /switchPointCount: trailNetwork\.switchPointCount/);
  assert.match(server, /network: trailNetwork\.network/);
  assert.match(trailNetworkSource, /PEDESTRIAN_ROUTE_TYPES = new Set\(\['hiking', 'foot', 'walking'\]\)/);
  assert.match(trailNetworkSource, /nodeIds/);
  assert.match(trailNetworkSource, /switchPoints/);
  assert.match(page, /osmRouteSearch/);
  assert.match(page, /osmColourFilter/);
  assert.match(page, /osmNetworkStatus/);
});


test('Retry-After helper handles seconds, HTTP dates and fallback', async () => {
  const helper = await import('../src/retry-after.mjs');
  assert.equal(helper.parseRetryAfterMs('30', 0), 30_000);
  assert.equal(helper.parseRetryAfterMs('Thu, 01 Jan 1970 00:01:00 GMT', 0), 60_000);
  assert.equal(helper.parseRetryAfterMs('Thu, 01 Jan 1970 00:00:10 GMT', 20_000), 0);
  assert.equal(helper.parseRetryAfterMs(null, 0), 60_000);
  assert.equal(helper.parseRetryAfterMs('not-a-date', 0), 60_000);
});


test('graph pathfinder is served only to the authorized operator preview', () => {
  assert.match(server, /const TRAILS_PREVIEW_PATHFINDER_SCRIPT = await readFile/);
  assert.match(server, /path === '\/trails-preview-pathfinder\.mjs'[\s\S]*?authorizedPanoramaPreview\(req\)/);
  assert.match(server, /const TRAILS_PREVIEW_PATHFINDER_SCRIPT = await readFile/);
  assert.match(server, /network: trailNetwork\.network/);
  assert.match(page, /id="pickTrailStart"/);
  assert.match(page, /id="pickTrailEnd"/);
  assert.match(page, /id="calculateTrailPath"/);
  assert.match(page, /id="trailSnapRadius"/);
  assert.match(moduleSource, /import \{ findOsmTrailPath \} from '\.\/trails-preview-pathfinder\.mjs'/);
  assert.match(moduleSource, /data-select-osm-route/);
  assert.match(moduleSource, /map\.on\('click', handleTrailMapClick\)/);
  assert.match(moduleSource, /Wyznaczono przebieg/);
  assert.match(moduleSource, /effectiveAccess === 'no' \|\| effectiveAccess === 'private'/);
  assert.match(moduleSource, /Pominięto odcinki z jawnym zakazem ruchu pieszego/);
  assert.doesNotMatch(moduleSource, /localStorage|sessionStorage|indexedDB/);
});

test('browser pathfinder source is identical to the tested backend module and parses as JavaScript', () => {
  assert.equal(pathfinderBrowserSource, pathfinderBackendSource);
  assert.match(pathfinderBrowserSource, /export function findOsmTrailPath/);
  assert.doesNotThrow(() => new vm.Script(pathfinderBrowserSource.replaceAll('export function ', 'function '), { filename: 'trails-preview-pathfinder.mjs' }));
  assert.match(pathfinderBrowserSource, /effectiveAccess === 'no' \|\| effectiveAccess === 'private'/);
});
