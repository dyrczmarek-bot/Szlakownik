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
const connectorAccessSource = await readFile(new URL('../src/osm-trail-connector-access.mjs', import.meta.url), 'utf8');
const trailSnapshotSource = await readFile(new URL('../src/osm-trail-snapshot.mjs', import.meta.url), 'utf8');
const trailRegionSource = await readFile(new URL('../src/osm-trail-region.mjs', import.meta.url), 'utf8');
const regionalBuilderSource = await readFile(new URL('../scripts/build-pedestrian-trails-snapshot.mjs', import.meta.url), 'utf8');
const regionalParserSource = await readFile(new URL('../../tools/osm/parse-pedestrian-osm.py', import.meta.url), 'utf8');
const regionalWorkflowSource = await readFile(new URL('../../.github/workflows/build-pedestrian-osm-region.yml', import.meta.url), 'utf8');

test('private trail preview is served only after operator preview authorization', () => {
  assert.match(server, /if \(TRAILS_PREVIEW_ENABLED\) \{[\s\S]*?import\('\.\/osm-trail-region\.mjs'\)/);
  assert.match(server, /trailsPreviewCodeAvailable = true/);
  assert.match(server, /preview code unavailable; trails preview disabled/);
  assert.match(server, /path === '\/trails-preview'[\s\S]*?if \(!trailsPreviewCodeAvailable\)/);
  assert.match(server, /path === '\/trails-preview\.mjs'[\s\S]*?if \(!trailsPreviewCodeAvailable\)/);
  assert.match(server, /function trailsPreviewHtml\(res, status, body\)/);
  assert.match(server, /referrer-policy': 'strict-origin-when-cross-origin'/);
  assert.match(server, /https:\/\/tile\.openstreetmap\.org/);
});

test('preview page presents the OSM hiking layer as optional and explains its limits', () => {
  assert.match(page, /Szlakownik — piesze szlaki Świdnicy i okolic/);
  assert.match(page, /meta name="referrer" content="strict-origin-when-cross-origin"/);
  assert.doesNotMatch(page, /meta name="referrer" content="no-referrer"/);
  assert.match(page, /Pokaż obszar Świdnicy/);
  assert.match(page, /nie kompletny ani urzędowy rejestr szlaków PTTK/);
  assert.match(page, /© OpenStreetMap contributors/);
  assert.match(page, /openstreetmap\.org\/fixthemap/);
  assert.match(page, /PTTK — wybór regionu/);
  assert.match(page, /id="showOsmSwitchPoints" type="checkbox" checked/);
  assert.match(page, /Pokaż żółte punkty wspólnych węzłów/);
  assert.match(page, /id="showOsmTopologyGaps" type="checkbox"/);
  assert.match(page, /Pokaż podejrzane przerwy topologiczne/);
  assert.match(page, /nie tworzy połączenia w grafie ani nie zmienia wyznaczania tras/);
  assert.match(page, /id="showOsmConnectorWays" type="checkbox"/);
  assert.match(page, /Pokaż istniejące łączniki OSM/);
  assert.match(page, /Dostęp pieszy wymaga osobnej oceny/);
});

test('preview map uses OSM base tiles with clear attribution and no restricted Waymarked Trails overlay', () => {
  assert.match(moduleSource, /https:\/\/tile\.openstreetmap\.org\/\{z\}\/\{x\}\/\{y\}\.png/);
  assert.match(moduleSource, /OpenStreetMap contributors/);
  assert.doesNotMatch(moduleSource, /tile\.waymarkedtrails\.org/);
  assert.doesNotMatch(moduleSource, /hikingRoutesLayer|toggleHikingOverlay/);
  assert.match(moduleSource, /setView\(SWIDNICA_CENTER, SWIDNICA_ZOOM\)/);
  assert.match(moduleSource, /fetch\('\/trails-preview-osm-data\?/);
  assert.doesNotMatch(moduleSource, /localStorage|sessionStorage|indexedDB/);
});

test('trail source audit records source status, reuse rules, and the separation between official and community data', () => {
  assert.match(dataSources, /PTTK — źródło do potwierdzania/);
  assert.match(dataSources, /OpenStreetMap — ogólnopolska warstwa otwarta/);
  assert.match(dataSources, /Waymarked Trails — źródło nieużywane w aplikacji/);
  assert.match(dataSources, /open-source i niekomercyjna/);
  assert.match(dataSources, /sam tag nie jest dowodem zarządzania przez PTTK/);
  assert.match(dataSources, /Nie kierować zwykłych użytkowników aplikacji do publicznego Overpass/);
});

test('trail preview browser module has valid JavaScript syntax', () => {
  assert.doesNotThrow(() => new vm.Script(moduleSource.split(String.fromCharCode(10)).filter(line => !line.startsWith('import ')).join(String.fromCharCode(10)), { filename: 'trails-preview.mjs' }));
});


test('private trail preview is focused exclusively on pedestrian OSM data', () => {
  assert.match(page, /piesze szlaki Świdnicy i okolic/);
  assert.match(page, /Piesze szlaki OSM — test Świdnica i okolice/);
  assert.match(page, /Wczytaj piesze szlaki OSM z widocznego obszaru/);
  assert.match(page, /regionalny wyciąg BBBike/);
  assert.match(page, /OpenStreetMap contributors/);
  assert.doesNotMatch(page, /BDL|konne|ścieżka konna|loadBdlTrails|clearBdlTrails/i);
  assert.doesNotMatch(moduleSource, /BDL|bdl|trails-preview-data|loadBdlTrails|clearBdlTrails/i);
  assert.match(moduleSource, /fetch\('\/trails-preview-osm-data\?/);
  assert.doesNotMatch(moduleSource, /localStorage|sessionStorage|indexedDB/);
});


test('pedestrian preview explains that OSM data is community-maintained and is not an official PTTK registry', () => {
  assert.match(page, /nie kompletny ani urzędowy rejestr szlaków PTTK/);
  assert.match(page, /Linia na mapie nie potwierdza sama w sobie aktualnego oznakowania w terenie/);
  assert.match(page, /ODbL 1\.0/);
  assert.doesNotMatch(page, /Bank Danych o Lasach|ścieżka konna|trasy konne|BDL/i);
});


test('pedestrian OSM endpoint is operator-protected and serves a bounded local regional snapshot', () => {
  assert.match(server, /path === '\/trails-preview-osm-data'[\s\S]*?authorizedPanoramaPreview\(req\)/);
  assert.match(server, /REGIONAL_TRAIL_SNAPSHOT_FILE/);
  assert.match(server, /loadPedestrianTrailSnapshot\(REGIONAL_TRAIL_SNAPSHOT_FILE\)/);
  assert.match(server, /catch \(error\) \{[\s\S]*?regionalPedestrianTrailSnapshot = null;/);
  assert.match(server, /filterPedestrianTrailSnapshot\(regionalPedestrianTrailSnapshot, bounds\)/);
  assert.match(server, /SWIDNICA_PILOT_BOUNDS/);
  assert.match(server, /width > 0\.4 \|\| height > 0\.4/);
  assert.match(server, /const clientWaitMs = 3_000 - \(now - previousRequestAt\)/);
  assert.match(server, /license: regionalPedestrianTrailSnapshot\.license/);
  assert.doesNotMatch(server, /https:\/\/overpass\.private\.coffee\/api\/interpreter/);
  assert.doesNotMatch(server, /parseRetryAfterMs\(upstream\.headers\.get\('retry-after'\)\)/);
});

test('regional OSM builder records BBBike provenance and ODbL share-alike metadata', () => {
  assert.match(regionalBuilderSource, /dolnoslaskie\.osm\.pbf/);
  assert.match(regionalBuilderSource, /sourceSha256/);
  assert.match(regionalBuilderSource, /SWIDNICA_PILOT_BOUNDS/);
  assert.match(regionalBuilderSource, /ODbL 1\.0/);
  assert.match(regionalBuilderSource, /BBBike/);
  assert.match(regionalBuilderSource, /© OpenStreetMap contributors/);
  assert.match(regionalBuilderSource, /This regional database is derived from OpenStreetMap data/);
  assert.match(server, /filterPedestrianTrailSnapshot\(regionalPedestrianTrailSnapshot, bounds\)/);
  assert.match(server, /regionalPedestrianTrailSnapshot/);
  assert.match(regionalWorkflowSource, /-c version -c timestamp -c changeset -c uid -c user/);
  assert.match(regionalWorkflowSource, /pbf,add_metadata=false/);
  assert.match(regionalWorkflowSource, /osm,add_metadata=false/);
  assert.match(regionalWorkflowSource, /data\.bbbike\.org\/osm\/pbf\/region\/europe\/poland\/dolnoslaskie\.osm\.pbf/);
  assert.doesNotMatch(regionalWorkflowSource, /overpass\.private\.coffee/);
  assert.match(regionalParserSource, /PEDESTRIAN_ROUTE_TYPES = {"hiking", "foot", "walking"}/);
  assert.match(regionalParserSource, /RELATION_TAG_ALLOWLIST/);
  assert.match(regionalParserSource, /WAY_TAG_ALLOWLIST/);
  assert.match(trailNetworkSource, /ROUTE_TAG_ALLOWLIST/);
  assert.match(trailNetworkSource, /selectRouteTags\(tags\)/);
  assert.doesNotMatch(regionalParserSource, /tags_for\(element\)/);
  assert.doesNotMatch(regionalParserSource, /relation\["version"\]/);
  assert.doesNotMatch(regionalParserSource, /relation\["timestamp"\]/);
  assert.match(regionalParserSource, /this pipeline accepts only public extracts without contributor personal data/);
  assert.match(server, /filterPedestrianTrailSnapshot/);
  assert.match(regionalParserSource, /Contributor usernames, user IDs and changeset IDs were not copied/);
  assert.match(trailRegionSource, /filterPedestrianTrailSnapshot/);
  assert.match(trailRegionSource, /SWIDNICA_PILOT_BOUNDS/);
});

test('OSM route data is rendered as vector relations with source metadata and ODbL attribution', () => {
  assert.match(page, /Piesze szlaki OSM — test Świdnica i okolice/);
  assert.match(page, /Wczytaj piesze szlaki OSM z widocznego obszaru/);
  assert.match(page, /regionalny wyciąg BBBike/);
  assert.match(page, /openstreetmap\.org\/copyright/);
  assert.match(moduleSource, /loadOsmTrailsForCurrentView/);
  assert.match(moduleSource, /renderOsmRoutePreview/);
  assert.match(moduleSource, /renderOsmSwitchPoints/);
  assert.match(moduleSource, /if \(!osmSwitchPointsToggle\.checked\) return;/);
  assert.match(moduleSource, /osmSwitchPointsToggle\.addEventListener\('change', renderOsmRoutePreview\)/);
  assert.match(moduleSource, /function renderOsmTopologyGaps\(visibleFeatures = osmRouteFeatures\)/);
  assert.match(moduleSource, /maximumDiagnosticGapMeters = 15/);
  assert.match(moduleSource, /dashArray: '7 6'/);
  assert.match(moduleSource, /osmTopologyGapsToggle\.addEventListener\('change', renderOsmRoutePreview\)/);
  assert.match(moduleSource, /renderOsmTopologyGaps\(filtered\)/);
  assert.match(moduleSource, /function renderOsmConnectorWays\(visibleFeatures = osmRouteFeatures\)/);
  assert.match(moduleSource, /osmConnectorWaysToggle\.addEventListener\('change', renderOsmRoutePreview\)/);
  assert.match(moduleSource, /payload\.diagnosticConnectors/);
  assert.match(moduleSource, /connector\.accessAssessment/);
  assert.match(moduleSource, /Ocena dostępu pieszego/);
  assert.match(moduleSource, /Nie potwierdza stanu prawnego ani bezpieczeństwa/);
  assert.match(connectorAccessSource, /export function assessOsmPedestrianConnectorAccess/);
  assert.match(connectorAccessSource, /CONDITIONAL_OR_DIRECTIONAL_TAGS/);
  assert.match(trailSnapshotSource, /assessOsmPedestrianConnectorAccess\(connector\?\.connectorWayTags \|\| \{\}\)/);
  assert.match(moduleSource, /Nie jest dopisywany do relacji, grafu ani wyznaczania tras/);
  assert.match(server, /diagnosticConnectors: regionalView\.diagnosticConnectors/);
  assert.match(moduleSource, /osmTrailsLayer\.addData/);
  assert.match(moduleSource, /relation\/\' \+ Number\(properties\.osmId\)/);
  assert.match(moduleSource, /Tag sieci i oznaczenia pochodzą ze społecznościowych danych OSM/);
  assert.doesNotMatch(moduleSource, /p\.operator|Operator \(tag OSM\)/);
  assert.match(moduleSource, /Nie potwierdzają oficjalnego statusu PTTK ani aktualnego oznakowania w terenie/);
  assert.doesNotMatch(moduleSource, /localStorage|sessionStorage|indexedDB/);
});

test('regional snapshot includes only pedestrian route tags and exposes colour and topology filtering', () => {
  assert.match(regionalParserSource, /PEDESTRIAN_ROUTE_TYPES = {"hiking", "foot", "walking"}/);
  assert.match(regionalParserSource, /relation_tags.get\("type"\) == "route"/);
  assert.match(regionalBuilderSource, /buildOsmTrailNetwork\(input\.elements, generatedAt, diagnosticConnectorWays\)/);
  assert.match(regionalWorkflowSource, /osmium getid -r/);
  assert.match(regionalWorkflowSource, /diagnostic-connectors\.osm/);
  assert.match(regionalParserSource, /parse_osm_connector_ways/);
  assert.match(trailNetworkSource, /DIAGNOSTIC_CONNECTOR_TAG_ALLOWLIST/);
  assert.match(trailNetworkSource, /diagnosticConnectors/);
  assert.match(server, /filterPedestrianTrailSnapshot\(regionalPedestrianTrailSnapshot, bounds\)/);
  assert.doesNotMatch(server, /overpass\.private\.coffee/);
  assert.match(trailNetworkSource, /PEDESTRIAN_ROUTE_TYPES = new Set\(\['hiking', 'foot', 'walking'\]\)/);
  assert.match(trailNetworkSource, /nodeIds/);
  assert.match(trailNetworkSource, /switchPoints/);
  assert.match(page, /osmRouteSearch/);
  assert.match(page, /osmColourFilter/);
  assert.match(page, /osmNetworkStatus/);
  assert.match(moduleSource, /SWIDNICA_CENTER/);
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
  assert.match(server, /readFile\(new URL\('\.\.\/public\/trails-preview-pathfinder\.mjs'/);
  assert.match(server, /path === '\/trails-preview-pathfinder\.mjs'[\s\S]*?authorizedPanoramaPreview\(req\)/);
  assert.match(server, /readFile\(new URL\('\.\.\/public\/trails-preview-pathfinder\.mjs'/);
  assert.match(server, /network: regionalView\.network/);
  assert.match(page, /id="pickTrailStart"/);
  assert.match(page, /id="pickTrailEnd"/);
  assert.match(page, /id="calculateTrailPath"/);
  assert.match(page, /id="trailSnapRadius"/);
  assert.match(moduleSource, /import \{ findOsmTrailPath, isFootAccessRestricted \} from '\.\/trails-preview-pathfinder\.mjs'/);
  assert.match(moduleSource, /data-select-osm-route/);
  assert.match(moduleSource, /map\.on\('click', handleTrailMapClick\)/);
  assert.match(moduleSource, /Wyznaczono przebieg/);
  assert.match(moduleSource, /isFootAccessRestricted\(memberWay\)/);
  assert.match(moduleSource, /ograniczeniami dostępu dla pieszych/);
  assert.doesNotMatch(moduleSource, /localStorage|sessionStorage|indexedDB/);
});

test('browser pathfinder source is identical to the tested backend module and parses as JavaScript', () => {
  assert.equal(pathfinderBrowserSource, pathfinderBackendSource);
  assert.match(pathfinderBrowserSource, /export function findOsmTrailPath/);
  assert.doesNotThrow(() => new vm.Script(pathfinderBrowserSource.replaceAll('export function ', 'function '), { filename: 'trails-preview-pathfinder.mjs' }));
  assert.match(pathfinderBrowserSource, /ALLOWED_FOOT_ACCESS_VALUES/);
  assert.match(pathfinderBrowserSource, /ALLOWED_GENERAL_ACCESS_VALUES/);
});
