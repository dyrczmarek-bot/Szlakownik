const POLAND_CENTER = [52.05, 19.25];
const POLAND_ZOOM = 6;

const map = L.map('map', {
  zoomControl: true,
  preferCanvas: true
}).setView(POLAND_CENTER, POLAND_ZOOM);

L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  minZoom: 1,
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
}).addTo(map);

const resetButton = document.getElementById('resetPoland');
const bdlStatus = document.getElementById('bdlStatus');
const loadBdlButton = document.getElementById('loadBdlTrails');
const clearBdlButton = document.getElementById('clearBdlTrails');
const bdlTrailsLayer = L.geoJSON(null, {
  style: { color: '#b04a24', weight: 4, opacity: 0.92 }
}).addTo(map);
const osmStatus = document.getElementById('osmStatus');
const loadOsmButton = document.getElementById('loadOsmTrails');
const clearOsmButton = document.getElementById('clearOsmTrails');
const osmRouteSearch = document.getElementById('osmRouteSearch');
const osmColourFilter = document.getElementById('osmColourFilter');
const osmRouteList = document.getElementById('osmRouteList');
const osmNetworkStatus = document.getElementById('osmNetworkStatus');
const osmSwitchPointsLayer = L.layerGroup().addTo(map);
const osmTrailsLayer = L.geoJSON(null, {
  style: feature => ({
    color: getOsmColourCss(feature?.properties?.colour),
    weight: osmHighlightedRouteId && String(feature?.properties?.osmId) === osmHighlightedRouteId ? 7 : 4.5,
    opacity: osmHighlightedRouteId && String(feature?.properties?.osmId) !== osmHighlightedRouteId ? 0.2 : 0.94
  })
}).addTo(map);
let osmRouteFeatures = [];
let osmSwitchPoints = [];
let osmHighlightedRouteId = '';
let bdlRequestInProgress = false;
let osmRequestInProgress = false;

function setBdlStatus(message, state = 'info') {
  bdlStatus.textContent = message;
  bdlStatus.dataset.state = state;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function formatBdlPopup(feature) {
  const properties = feature?.properties || {};
  const rows = [
    ['Opis źródłowy', properties.tur_obj_desc],
    ['Nazwa / obiekt', properties.nzw_ob],
    ['Numer inwentarzowy', properties.inv_nr],
    ['Kod szlaku', properties.tur_line_cd],
    ['Długość źródłowa', properties.dlugosc],
    ['Aktywność — kod źródłowy', properties.active_fl],
    ['Zarządzanie — kod źródłowy', properties.tur_line_management_cd],
    ['ID rekordu', properties.objectid ?? properties.OBJECTID],
    ['ID linii', properties.tur_line_id]
  ].filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '');
  const content = rows.map(([label, value]) =>
    '<div><strong>' + escapeHtml(label) + ':</strong> ' + escapeHtml(value) + '</div>'
  ).join('');
  return '<div><strong>Rekord BDL — ścieżka konna (źródło uzupełniające)</strong></div>' +
    (content || '<div>Brak dodatkowych pól opisowych.</div>') +
    '<p style="margin:7px 0 0;font-size:12px">To nie jest pieszy szlak PTTK ani potwierdzenie aktualnego oznakowania w terenie.</p>';
}

function setOsmStatus(message, state = 'info') {
  osmStatus.textContent = message;
  osmStatus.dataset.state = state;
}

function formatOsmPopup(feature) {
  const properties = feature?.properties || {};
  const labels = [
    ['Nazwa', properties.name],
    ['Numer / ref', properties.ref],
    ['Typ relacji', properties.route],
    ['Sieć', properties.network],
    ['Operator (tag OSM)', properties.operator],
    ['Kolor', properties.colour],
    ['Symbol', properties.osmcSymbol || properties.symbol],
    ['Początek', properties.from],
    ['Koniec', properties.to],
    ['Dystans — tag źródłowy', properties.distance],
    ['Liczba odcinków', properties.memberWayCount],
    ['Data obiektu OSM', properties.timestamp],
    ['Wersja obiektu OSM', properties.version]
  ].filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '');
  const rows = labels.map(([label, value]) =>
    '<div><strong>' + escapeHtml(label) + ':</strong> ' + escapeHtml(value) + '</div>'
  ).join('');
  const relationUrl = Number.isSafeInteger(Number(properties.osmId))
    ? 'https://www.openstreetmap.org/relation/' + Number(properties.osmId)
    : '';
  const link = relationUrl
    ? '<p style="margin:7px 0 0"><a href="' + relationUrl + '" target="_blank" rel="noopener noreferrer">Otwórz relację w OpenStreetMap ↗</a></p>'
    : '';
  return '<div><strong>Relacja pieszej trasy OSM</strong></div>' + rows + link +
    '<p style="margin:7px 0 0;font-size:12px">Tag operatora i sieci pochodzi z OSM. Nie jest samodzielnym potwierdzeniem zarządzania przez PTTK ani aktualnego oznakowania w terenie.</p>';
}


const OSM_ROUTE_COLOURS = {
  red: '#d52f2f', blue: '#2875d2', green: '#278b4c',
  yellow: '#c69a12', black: '#353535', orange: '#e27c28',
  purple: '#8551ad', violet: '#8551ad', pink: '#d65b91',
  brown: '#83512d', white: '#e8e8e8'
};

function getOsmColourKey(value) {
  return String(value || '').split(':')[0].trim().toLowerCase();
}

function getOsmColourCss(value) {
  const key = getOsmColourKey(value);
  if (/^#[0-9a-f]{6}$/i.test(key)) return key;
  return OSM_ROUTE_COLOURS[key] || '#6e4aa8';
}

function routeMatchesOsmColour(feature, filter) {
  if (!filter) return true;
  const raw = String(feature?.properties?.colour || '').trim();
  const key = getOsmColourKey(raw);
  if (filter === 'other') return !key || (!OSM_ROUTE_COLOURS[key] && !/^#[0-9a-f]{6}$/i.test(key));
  return key === filter;
}

function formatOsmSwitchPointPopup(point) {
  const routes = (point.routes || []).map(route => {
    const colour = getOsmColourCss(route.colour);
    const routeName = escapeHtml(route.name || 'Szlak bez nazwy');
    const ref = route.ref ? ' · ' + escapeHtml(route.ref) : '';
    const rawColour = route.colour ? escapeHtml(route.colour) : 'kolor nieustalony';
    return '<li><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:' +
      colour + ';border:1px solid #596b60;margin-right:5px"></span><strong>' +
      routeName + '</strong>' + ref + '<br><small>' + rawColour + ' · relacja ' +
      escapeHtml(route.osmId) + '</small></li>';
  }).join('');
  const nodeId = String(point.nodeId || '');
  const nodeLink = /^\d+$/.test(nodeId)
    ? '<a href="https://www.openstreetmap.org/node/' + encodeURIComponent(nodeId) +
      '" target="_blank" rel="noopener noreferrer">Otwórz węzeł OSM ↗</a>'
    : '';
  return '<div><strong>Wspólny węzeł szlaków</strong></div>' +
    '<p>Węzeł OSM: ' + escapeHtml(nodeId) + '</p>' +
    '<p>W tym miejscu łączą się relacje:</p><ul style="padding-left:18px;margin:6px 0">' + routes + '</ul>' +
    nodeLink +
    '<p style="font-size:11px;margin-top:8px">Połączenie wykryto na podstawie wspólnego identyfikatora węzła OSM, a nie tylko bliskości linii.</p>';
}

function renderOsmSwitchPoints(visibleFeatures = osmRouteFeatures) {
  osmSwitchPointsLayer.clearLayers();
  const visibleRouteIds = new Set(visibleFeatures.map(feature => String(feature.properties?.osmId)));
  osmSwitchPoints.forEach(point => {
    if (!(point.routes || []).some(route => visibleRouteIds.has(String(route.osmId)))) return;
    if (!Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lon))) return;
    L.circleMarker([Number(point.lat), Number(point.lon)], {
      radius: 7,
      color: '#ffffff',
      weight: 2,
      fillColor: '#f0b52c',
      fillOpacity: 1
    }).bindPopup(formatOsmSwitchPointPopup(point)).addTo(osmSwitchPointsLayer);
  });
}

function renderOsmRouteList(features) {
  if (!features.length) {
    osmRouteList.innerHTML = '<p class="note">Brak szlaków pasujących do wybranego filtra.</p>';
    return;
  }
  osmRouteList.innerHTML = features.map(feature => {
    const p = feature.properties || {};
    const id = String(p.osmId || '');
    const name = escapeHtml(p.name || 'Szlak bez nazwy');
    const ref = p.ref ? ' · ' + escapeHtml(p.ref) : '';
    const colour = getOsmColourCss(p.colour);
    const colourLabel = p.colour ? escapeHtml(p.colour) : 'kolor nieustalony';
    const connected = osmSwitchPoints.filter(point =>
      (point.routes || []).some(route => String(route.osmId) === id)
    ).length;
    const network = p.network ? 'Sieć: ' + escapeHtml(p.network) : 'Sieć: nieokreślona';
    const operator = p.operator ? ' · ' + escapeHtml(p.operator) : '';
    return '<article class="osm-route-card">' +
      '<div class="osm-route-card-head"><span class="osm-route-swatch" style="background:' + colour + '"></span>' +
      '<div><strong>' + name + '</strong>' + ref + '</div></div>' +
      '<p>' + colourLabel + ' · ' + network + operator + '</p>' +
      '<p>' + Number(p.memberWayCount || 0) + ' odcinków OSM · ' + connected + ' wspólnych węzłów</p>' +
      '<button type="button" data-focus-osm-route="' + escapeHtml(id) + '">Pokaż przebieg</button>' +
      '</article>';
  }).join('');
}

function renderOsmRoutePreview() {
  const query = String(osmRouteSearch.value || '').trim().toLocaleLowerCase('pl');
  const colour = osmColourFilter.value;
  const filtered = osmRouteFeatures.filter(feature => {
    const p = feature.properties || {};
    const searchText = [p.name, p.ref, p.network, p.operator, p.from, p.to]
      .join(' ').toLocaleLowerCase('pl');
    return searchText.includes(query) && routeMatchesOsmColour(feature, colour);
  });

  osmTrailsLayer.clearLayers();
  osmTrailsLayer.addData({ type: 'FeatureCollection', features: filtered });
  osmTrailsLayer.eachLayer(layer => layer.bindPopup(formatOsmPopup(layer.feature)));
  renderOsmSwitchPoints(filtered);
  renderOsmRouteList(filtered);
}

function focusOsmRoute(routeId) {
  const feature = osmRouteFeatures.find(item => String(item.properties?.osmId) === String(routeId));
  if (!feature) return;
  osmHighlightedRouteId = String(routeId);
  renderOsmRoutePreview();
  let bounds = null;
  osmTrailsLayer.eachLayer(layer => {
    if (String(layer.feature?.properties?.osmId) === String(routeId)) bounds = layer.getBounds();
  });
  if (bounds?.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 16 });
  setOsmStatus('Podświetlono przebieg: ' + (feature.properties?.name || 'Szlak bez nazwy') +
    '. Wspólne węzły połączeń są oznaczone żółtymi punktami.', 'success');
}

async function loadOsmTrailsForCurrentView() {
  if (osmRequestInProgress) return;
  const bounds = map.getBounds();
  const west = bounds.getWest();
  const south = bounds.getSouth();
  const east = bounds.getEast();
  const north = bounds.getNorth();
  if (map.getZoom() < 11) {
    setOsmStatus('Przybliż mapę do poziomu 11 lub większego, aby pobrać mały wycinek szlaków.', 'error');
    return;
  }
  if (![west, south, east, north].every(Number.isFinite)) {
    setOsmStatus('Nie udało się odczytać granic widocznego obszaru.', 'error');
    return;
  }

  osmRequestInProgress = true;
  loadOsmButton.disabled = true;
  setOsmStatus('Pobieram relacje pieszych szlaków OSM dla widocznego obszaru. To może chwilę potrwać…');
  try {
    const query = new URLSearchParams({
      west: west.toFixed(6),
      south: south.toFixed(6),
      east: east.toFixed(6),
      north: north.toFixed(6)
    });
    const response = await fetch('/trails-preview-osm-data?' + query.toString(), {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { accept: 'application/json' }
    });
    const payload = await response.json();
    if (!response.ok || !payload?.ok || !Array.isArray(payload.features)) {
      throw new Error(payload?.error || 'Nie udało się pobrać relacji OSM.');
    }
    osmRouteFeatures = payload.features;
    osmSwitchPoints = Array.isArray(payload.network?.switchPoints) ? payload.network.switchPoints : [];
    osmHighlightedRouteId = '';
    renderOsmRoutePreview();
    osmNetworkStatus.textContent = 'Wykryto ' + Number(payload.switchPointCount || osmSwitchPoints.length) +
      ' wspólnych węzłów między relacjami pieszych tras. Żółte punkty pokazują miejsca, w których dane OSM wskazują rzeczywiste połączenie. ' +
      'Odcinki bez identyfikatorów węzłów: ' + Number(payload.memberWaysWithoutNodeRefs || 0) + '.';

    const acquired = payload.acquiredAt
      ? new Date(payload.acquiredAt).toLocaleString('pl-PL')
      : 'czas nieudostępniony';
    if (payload.featureCount === 0) {
      setOsmStatus(
        'Zapytanie zakończone. Nie znaleziono relacji route=hiking/foot/walking w tym wycinku. ' +
        'To nie dowodzi braku szlaków w terenie — mapa OSM może nie mieć ich relacji lub mogą być opisane inaczej. ' +
        'Relacje bez geometrii: ' + (payload.relationsWithoutGeometry || 0) + '. Pozyskano: ' + acquired + '.',
        'error'
      );
    } else {
      setOsmStatus(
        'Pobrano ' + payload.featureCount + ' relacji z geometrią (z ' + payload.routeRelationCount +
        ' relacji znalezionych). Brak geometrii: ' + payload.relationsWithoutGeometry +
        '. Pozyskano: ' + acquired +
        '. Linie są wyświetlane tylko w tej sesji — nie zostały zapisane ani przesłane do galerii.',
        'success'
      );
    }
  } catch (error) {
    setOsmStatus(error?.message || 'Nie udało się pobrać relacji pieszych z OSM.', 'error');
  } finally {
    osmRequestInProgress = false;
    loadOsmButton.disabled = false;
  }
}

loadOsmButton.addEventListener('click', loadOsmTrailsForCurrentView);
clearOsmButton.addEventListener('click', () => {
  osmTrailsLayer.clearLayers();
  osmSwitchPointsLayer.clearLayers();
  osmRouteFeatures = [];
  osmSwitchPoints = [];
  osmHighlightedRouteId = '';
  osmRouteSearch.value = '';
  osmColourFilter.value = '';
  osmRouteList.innerHTML = '';
  osmNetworkStatus.textContent = 'Po pobraniu danych pojawią się tu wykryte wspólne węzły szlaków.';
  setOsmStatus('Wyczyszczono podgląd relacji OSM. Dane nie były zapisywane.');
});

osmRouteSearch.addEventListener('input', renderOsmRoutePreview);
osmColourFilter.addEventListener('change', renderOsmRoutePreview);
osmRouteList.addEventListener('click', event => {
  const button = event.target.closest('[data-focus-osm-route]');
  if (button) focusOsmRoute(button.dataset.focusOsmRoute);
});

async function loadBdlTrailsForCurrentView() {
  if (bdlRequestInProgress) return;
  const bounds = map.getBounds();
  const west = bounds.getWest();
  const south = bounds.getSouth();
  const east = bounds.getEast();
  const north = bounds.getNorth();
  if (map.getZoom() < 9) {
    setBdlStatus('Przybliż mapę do regionu (co najmniej poziom 9), zanim pobierzesz geometrie.', 'error');
    return;
  }
  if (![west, south, east, north].every(Number.isFinite)) {
    setBdlStatus('Nie udało się odczytać granic widocznego obszaru.', 'error');
    return;
  }

  bdlRequestInProgress = true;
  loadBdlButton.disabled = true;
  setBdlStatus('Pobieram linie ścieżek konnych BDL dla widocznego obszaru…');
  try {
    const query = new URLSearchParams({
      west: west.toFixed(6),
      south: south.toFixed(6),
      east: east.toFixed(6),
      north: north.toFixed(6)
    });
    const response = await fetch('/trails-preview-data?' + query.toString(), {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { accept: 'application/json' }
    });
    const payload = await response.json();
    if (!response.ok || !payload?.ok || !Array.isArray(payload.features)) {
      throw new Error(payload?.error || 'Nie udało się pobrać geometrii BDL.');
    }
    bdlTrailsLayer.clearLayers();
    bdlTrailsLayer.addData({
      type: 'FeatureCollection',
      features: payload.features
    });
    bdlTrailsLayer.eachLayer(layer => {
      const popup = formatBdlPopup(layer.feature);
      layer.bindPopup(popup);
    });

    const acquired = payload.acquiredAt
      ? new Date(payload.acquiredAt).toLocaleString('pl-PL')
      : 'czas nieudostępniony';
    const truncated = payload.exceededTransferLimit
      ? ' Limit źródła został osiągnięty — przybliż mapę i pobierz mniejszy obszar.'
      : '';
    setBdlStatus(
      'Pobrano ' + payload.featureCount + ' obiektów liniowych BDL (źródło ścieżek konnych). Pozyskano: ' + acquired +
      '. Geometrie są wyświetlane tylko w tej sesji przeglądarki; nie zostały zapisane ani zmienione.' + truncated,
      payload.exceededTransferLimit ? 'error' : 'success'
    );
  } catch (error) {
    setBdlStatus(error?.message || 'Nie udało się pobrać geometrii BDL.', 'error');
  } finally {
    bdlRequestInProgress = false;
    loadBdlButton.disabled = false;
  }
}

loadBdlButton.addEventListener('click', loadBdlTrailsForCurrentView);
clearBdlButton.addEventListener('click', () => {
  bdlTrailsLayer.clearLayers();
  setBdlStatus('Wyczyszczono podgląd BDL. Dane nie były zapisywane.');
});

resetButton.addEventListener('click', () => {
  map.setView(POLAND_CENTER, POLAND_ZOOM);
});

