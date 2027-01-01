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

const hikingRoutesLayer = L.tileLayer('https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png', {
  minZoom: 1,
  maxZoom: 18,
  opacity: 0.96,
  attribution: '&copy; <a href="https://hiking.waymarkedtrails.org/">waymarkedtrails.org</a>, &copy; OpenStreetMap contributors, CC BY-SA 3.0 DE'
});

const toggleButton = document.getElementById('toggleHikingOverlay');
const resetButton = document.getElementById('resetPoland');
const status = document.getElementById('trailStatus');
const bdlStatus = document.getElementById('bdlStatus');
const loadBdlButton = document.getElementById('loadBdlTrails');
const clearBdlButton = document.getElementById('clearBdlTrails');
const bdlTrailsLayer = L.geoJSON(null, {
  style: { color: '#b04a24', weight: 4, opacity: 0.92 }
}).addTo(map);
const osmStatus = document.getElementById('osmStatus');
const loadOsmButton = document.getElementById('loadOsmTrails');
const clearOsmButton = document.getElementById('clearOsmTrails');
const osmTrailsLayer = L.geoJSON(null, {
  style: feature => {
    const colours = {
      red: '#d52f2f', blue: '#2875d2', green: '#278b4c',
      yellow: '#c69a12', black: '#353535', orange: '#e27c28',
      purple: '#8551ad', violet: '#8551ad'
    };
    const sourceColour = String(feature?.properties?.colour || '').toLowerCase().split(':')[0];
    return { color: colours[sourceColour] || '#6e4aa8', weight: 5, opacity: 0.94 };
  }
}).addTo(map);
let bdlRequestInProgress = false;
let osmRequestInProgress = false;

function setStatus(message, state = 'info') {
  status.textContent = message;
  status.dataset.state = state;
}

 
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
    osmTrailsLayer.clearLayers();
    osmTrailsLayer.addData({
      type: 'FeatureCollection',
      features: payload.features
    });
    osmTrailsLayer.eachLayer(layer => {
      layer.bindPopup(formatOsmPopup(layer.feature));
    });

    const acquired = payload.acquiredAt
      ? new Date(payload.acquiredAt).toLocaleString('pl-PL')
      : 'czas nieudostępniony';
    if (payload.featureCount === 0) {
      setOsmStatus(
        'Zapytanie zakończone. Nie znaleziono relacji route=hiking/foot w tym wycinku. ' +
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
  setOsmStatus('Wyczyszczono podgląd relacji OSM. Dane nie były zapisywane.');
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

function setOverlayEnabled(enabled) {
  if (enabled && !map.hasLayer(hikingRoutesLayer)) hikingRoutesLayer.addTo(map);
  if (!enabled && map.hasLayer(hikingRoutesLayer)) map.removeLayer(hikingRoutesLayer);
  toggleButton.setAttribute('aria-pressed', String(enabled));
  toggleButton.textContent = enabled
    ? 'Wyłącz oznakowane szlaki OSM'
    : 'Włącz oznakowane szlaki OSM';

  if (enabled) {
    setStatus(
      'Warstwa aktywna. Widoczne są oznakowane relacje piesze zapisane w OpenStreetMap. ' +
      'Przybliż mapę do regionu, aby zobaczyć przebiegi. To nie jest pełna baza oficjalnych szlaków PTTK.',
      'success'
    );
  } else {
    setStatus('Warstwa szlaków OSM jest wyłączona. Podkład mapy pozostaje aktywny.');
  }
}

toggleButton.addEventListener('click', () => {
  setOverlayEnabled(!map.hasLayer(hikingRoutesLayer));
});

resetButton.addEventListener('click', () => {
  map.setView(POLAND_CENTER, POLAND_ZOOM);
});

hikingRoutesLayer.on('tileerror', () => {
  setStatus(
    'Nie udało się pobrać części kafelków Waymarked Trails. Sprawdź połączenie lub otwórz zewnętrzną mapę źródłową.',
    'error'
  );
});

hikingRoutesLayer.on('load', () => {
  if (map.hasLayer(hikingRoutesLayer)) {
    setStatus(
      'Kafelki warstwy szlaków zostały pobrane. Dane pochodzą z relacji OSM; ich kompletność zależy od regionu.',
      'success'
    );
  }
});

map.on('zoomend', () => {
  if (map.hasLayer(hikingRoutesLayer)) {
    setStatus(
      'Skala mapy: ' + map.getZoom() + '. Przybliżenie pokazuje bardziej szczegółowy przebieg oznakowanych relacji OSM.',
      'success'
    );
  }
});

setOverlayEnabled(false);
