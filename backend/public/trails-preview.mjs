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

function setStatus(message, state = 'info') {
  status.textContent = message;
  status.dataset.state = state;
}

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
