import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { normalizeSupabaseProjectUrl } from './supabase-url.mjs';
import { processPhotoImage, inspectProcessedImage } from './image-processor.mjs';
import { inspectSourceMetadata } from './source-metadata-inspector.mjs';
import { collectPrivatePhotoStorageKeys } from './photo-storage-keys.mjs';
import { normalizePhotoCaption } from './photo-caption.mjs';
import { normalizePhotoReport, normalizePhotoReportStatus, canTransitionPhotoReportStatus } from './photo-report.mjs';

const PORT = Number(process.env.PORT || 8787);
const SUPABASE_URL = normalizeSupabaseProjectUrl(process.env.SUPABASE_URL);
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const PHOTO_GALLERY_OPERATOR_TOKEN = process.env.PHOTO_GALLERY_OPERATOR_TOKEN;
const TRAILS_PREVIEW_ENABLED = process.env.TRAILS_PREVIEW_ENABLED === 'true';
const PHOTO_GALLERY_OWNER_ID = process.env.PHOTO_GALLERY_OWNER_ID;
const PHOTO_GALLERY_BUCKET = process.env.PHOTO_GALLERY_BUCKET || 'szlakownik-photo-gallery';
const PUBLIC_API_BASE_URL = process.env.PUBLIC_API_BASE_URL;
const APP_ORIGIN = process.env.APP_ORIGIN;

for (const [name, value] of Object.entries({
  SUPABASE_URL, SUPABASE_SECRET_KEY, PHOTO_GALLERY_OPERATOR_TOKEN,
  PHOTO_GALLERY_OWNER_ID
})) {
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
}
if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(PHOTO_GALLERY_OWNER_ID)) {
  throw new Error('PHOTO_GALLERY_OWNER_ID must be a UUID.');
}
if (PHOTO_GALLERY_OPERATOR_TOKEN.length < 32) {
  throw new Error('PHOTO_GALLERY_OPERATOR_TOKEN must contain at least 32 characters.');
}
const apiBase = PUBLIC_API_BASE_URL ? new URL(PUBLIC_API_BASE_URL) : null;
const appOriginUrl = APP_ORIGIN ? new URL(APP_ORIGIN) : null;
const appOrigin = appOriginUrl ? appOriginUrl.origin : null;
if (appOriginUrl && appOriginUrl.protocol !== 'https:' && appOriginUrl.hostname !== 'localhost') {
  throw new Error('APP_ORIGIN must use HTTPS outside localhost.');
}
if (apiBase && apiBase.protocol !== 'https:' && apiBase.hostname !== 'localhost') {
  throw new Error('PUBLIC_API_BASE_URL must use HTTPS outside localhost.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});
const db = supabase.schema('photo_gallery');
const MAX_BODY_BYTES = 50 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const photoProcessingJobs = new Map();
const bdlTrailQueryTimestamps = new Map();
const osmTrailQueryTimestamps = new Map();
const REGIONAL_TRAIL_SNAPSHOT_FILE = new URL('../data/pedestrian-trails-swidnica.json.gz', import.meta.url);
let regionalPedestrianTrailSnapshot = null;
let filterPedestrianTrailSnapshot = null;
let SWIDNICA_PILOT_BOUNDS = null;
let loadPedestrianTrailSnapshot = null;
let trailsPreviewCodeAvailable = false;
let TRAILS_PREVIEW_HTML = '';
let TRAILS_PREVIEW_SCRIPT = '';
let TRAILS_PREVIEW_PATHFINDER_SCRIPT = '';
const PANORAMA_PREVIEW_SCRIPT = await readFile(
  new URL('../public/panorama-preview.mjs', import.meta.url),
  'utf8'
);
const PANORAMA_GUIDE_HTML = await readFile(
  new URL('../public/panorama-guide.html', import.meta.url),
  'utf8'
);
const PANORAMA_GUIDE_SCRIPT = await readFile(
  new URL('../public/panorama-guide.mjs', import.meta.url),
  'utf8'
);
const PANORAMA_ORIENTATION_SCRIPT = await readFile(
  new URL('../public/panorama-orientation.mjs', import.meta.url),
  'utf8'
);
const PANORAMA_STITCHING_SCRIPT = await readFile(
  new URL('../public/panorama-stitching.mjs', import.meta.url),
  'utf8'
);

if (TRAILS_PREVIEW_ENABLED) {
  try {
    const [regionModule, snapshotModule, previewHtml, previewScript, pathfinderScript] = await Promise.all([
      import('./osm-trail-region.mjs'),
      import('./osm-trail-snapshot.mjs'),
      readFile(new URL('../public/trails-preview.html', import.meta.url), 'utf8'),
      readFile(new URL('../public/trails-preview.mjs', import.meta.url), 'utf8'),
      readFile(new URL('../public/trails-preview-pathfinder.mjs', import.meta.url), 'utf8')
    ]);

    if (typeof regionModule.filterPedestrianTrailSnapshot !== 'function' ||
        !regionModule.SWIDNICA_PILOT_BOUNDS ||
        typeof snapshotModule.loadPedestrianTrailSnapshot !== 'function') {
      throw new Error('Regional trail preview modules have an unsupported interface.');
    }

    filterPedestrianTrailSnapshot = regionModule.filterPedestrianTrailSnapshot;
    SWIDNICA_PILOT_BOUNDS = regionModule.SWIDNICA_PILOT_BOUNDS;
    loadPedestrianTrailSnapshot = snapshotModule.loadPedestrianTrailSnapshot;
    TRAILS_PREVIEW_HTML = previewHtml;
    TRAILS_PREVIEW_SCRIPT = previewScript;
    TRAILS_PREVIEW_PATHFINDER_SCRIPT = pathfinderScript;
    trailsPreviewCodeAvailable = true;
  } catch (error) {
    // Optional trail source code is loaded only when explicitly enabled.
    // Missing or broken trail modules/assets must never prevent the photo API from starting.
    console.error('[trails-osm] preview code unavailable; trails preview disabled:', error?.message || error?.name || 'Error');
  }

  if (trailsPreviewCodeAvailable) {
    try {
      regionalPedestrianTrailSnapshot = await loadPedestrianTrailSnapshot(REGIONAL_TRAIL_SNAPSHOT_FILE);
    } catch (error) {
      // Trail data is optional: a missing, corrupt or oversized snapshot must never
      // prevent the existing private photo gallery API from starting.
      console.error('[trails-osm] local trail preview disabled because the snapshot is unavailable:', error?.message || error?.name || 'Error');
      regionalPedestrianTrailSnapshot = null;
    }
  }
}

function json(res, status, payload, responseHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...responseHeaders
  });
  res.end(body);
}

function html(res, status, body) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
    'x-frame-options': 'DENY',
    'x-robots-tag': 'noindex, nofollow, noarchive',
    'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin'
  });
  res.end(body);
}

function trailsPreviewHtml(res, status, body) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; script-src 'self' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; connect-src 'self'; img-src 'self' data: https://unpkg.com https://tile.openstreetmap.org; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    'x-frame-options': 'DENY',
    'x-robots-tag': 'noindex, nofollow, noarchive',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'cross-origin-resource-policy': 'same-origin'
  });
  res.end(body);
}

const PANORAMA_PREVIEW_HTML = "<!doctype html>\n<html lang=\"pl\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<meta name=\"referrer\" content=\"no-referrer\">\n<meta name=\"robots\" content=\"noindex,nofollow,noarchive\">\n<title>Szlakownik — test aparatu panoramy 360°</title>\n<style>\n:root{color-scheme:light;font-family:system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif;background:#f4f7f3;color:#193326}\n*{box-sizing:border-box}\nbody{margin:0;padding:16px 12px calc(24px + env(safe-area-inset-bottom));line-height:1.45}\nmain{max-width:760px;margin:0 auto;background:#fff;border:1px solid #dfe7df;border-radius:16px;padding:18px;box-shadow:0 4px 18px #173b2b12}\nh1{font-size:1.4rem;line-height:1.2;margin:0 0 8px}\nh2{font-size:1.1rem;margin:0 0 8px}\np{margin:8px 0}\n.note{font-size:.9rem;color:#596b60}\n.warning{padding:11px 12px;border:1px solid #e6d6a5;background:#fff8e6;border-radius:10px;color:#664b14;font-size:.9rem;margin:12px 0}\nbutton{min-height:44px;border:1px solid #b9c9bd;border-radius:10px;background:#f4f8f3;color:#183d2b;padding:10px 13px;font:inherit;font-weight:700;cursor:pointer}\nbutton:disabled{opacity:.5;cursor:default}\n.primary{background:#17603f;color:#fff;border-color:#17603f}\n.actions{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}\n.actions button{flex:1 1 150px}\n.status{min-height:42px;padding:10px 12px;border-radius:10px;background:#edf3ed;color:#354b3c;font-size:.9rem;white-space:pre-wrap;overflow-wrap:anywhere;margin:12px 0}\n.status[data-state=\"error\"]{background:#fff0eb;color:#8a321e}\n.status[data-state=\"success\"]{background:#e8f5e9;color:#245b36}\n.panel{margin-top:14px}\n.panel[hidden],.stage[hidden],.review[hidden]{display:none!important}\n.session-list{display:grid;gap:9px;margin:12px 0}\n.session-row{display:flex;align-items:center;justify-content:space-between;gap:8px;border:1px solid #dce5dc;border-radius:10px;padding:10px}\n.session-row strong{display:block;font-size:.9rem}\n.session-row small{display:block;color:#66756a;font-size:.78rem}\n.session-row button{min-height:38px;padding:7px 10px;font-size:.83rem}\n.progress{padding:10px 12px;border:1px solid #dce5dc;border-radius:10px;background:#f5f8f4;font-weight:800}\n.guide{padding:11px 12px;border:1px solid #dce5dc;border-radius:10px;background:#f5f8f4;font-size:.92rem;margin:10px 0}\n.stage{background:#10291e;border-radius:12px;overflow:hidden;margin:12px 0}\nvideo{display:block;width:100%;max-height:48dvh;aspect-ratio:3/4;object-fit:contain;background:#07170f}\n.review-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0}\n.frame-card{min-width:0;border:1px solid #dce5dc;border-radius:10px;padding:8px;background:#f8faf7}\n.frame-card strong{display:block;min-height:34px;font-size:.78rem;line-height:1.3}\n.frame-card img{display:block;width:100%;height:112px;object-fit:cover;background:#17231c;border-radius:7px;margin:6px 0}\n.frame-card p{height:112px;display:grid;place-items:center;color:#718075;font-size:.8rem}\n.frame-card button{width:100%;min-height:38px;padding:6px;font-size:.78rem}\nfooter{max-width:760px;margin:12px auto;color:#68766d;font-size:.78rem;text-align:center}\n@media(min-width:600px){body{padding:28px 18px}main{padding:24px}.review-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}\n</style>\n</head>\n<body>\n<main>\n<h1>Szlakownik — test aparatu 360°</h1>\n<p class=\"note\">Prywatny test techniczny na istniejącym serwerze galerii. Dostęp jest chroniony istniejącym tokenem operatora w natywnym oknie logowania przeglądarki.</p>\n<div class=\"warning\">\n<strong>Ważne:</strong> to jest wyłącznie test aparatu. Zdjęcia nie są zdjęciami z trasy, nie otrzymują lokalizacji GPS, nie są przesyłane do serwera ani Supabase i nie trafiają do galerii. Pozostają w osobnej lokalnej bazie tej przeglądarki.\n</div>\n<section id=\"sessionPanel\" class=\"panel\">\n<h2>Serie testowe zapisane na tym telefonie</h2>\n<p class=\"note\">Możesz wznowić niedokończoną serię lub obejrzeć serię już zapisaną.</p>\n<div id=\"sessionList\" class=\"session-list\"></div>\n<div id=\"sessionStatus\" class=\"status\" role=\"status\" aria-live=\"polite\">Wczytuję lokalne serie testowe…</div>\n<div class=\"actions\">\n<button id=\"newSessionButton\" class=\"primary\" type=\"button\">Rozpocznij nową serię 360°</button>\n</div>\n</section>\n<section id=\"capturePanel\" class=\"panel\" hidden>\n<div id=\"captureProgress\" class=\"progress\">Ujęcie 1 z 38</div>\n<strong id=\"captureRing\">Poziom — dookoła</strong>\n<p id=\"captureInstruction\" class=\"guide\">Stań w jednym miejscu i obracaj się powoli.</p>\n<div id=\"cameraStage\" class=\"stage\" hidden>\n<video id=\"cameraVideo\" autoplay playsinline muted aria-label=\"Podgląd z tylnego aparatu\"></video>\n</div>\n<div id=\"captureStatus\" class=\"status\" role=\"status\" aria-live=\"polite\">Uruchom tylny aparat przyciskiem poniżej.</div>\n<div class=\"actions\">\n<button id=\"startCameraButton\" class=\"primary\" type=\"button\">Uruchom tylny aparat</button>\n<button id=\"captureButton\" type=\"button\" disabled>Zrób ujęcie</button>\n<button id=\"reviewButton\" type=\"button\">Podgląd zapisanych ujęć</button>\n<button id=\"leaveCaptureButton\" type=\"button\">Zapisz postęp i wróć</button>\n</div>\n</section>\n<section id=\"reviewPanel\" class=\"panel review\" hidden>\n<h2>Podgląd serii testowej</h2>\n<p id=\"reviewSummary\" class=\"note\">Sprawdź ujęcia. Możesz powtórzyć każde osobno.</p>\n<div id=\"reviewGrid\" class=\"review-grid\"></div>\n<div class=\"actions\">\n<button id=\"finishButton\" class=\"primary\" type=\"button\" disabled>Zapisz kompletną serię na telefonie</button>\n<button id=\"reviewBackButton\" type=\"button\">Wróć do listy serii</button>\n</div>\n<div id=\"reviewStatus\" class=\"status\" role=\"status\" aria-live=\"polite\"></div>\n</section>\n</main>\n<footer>Szlakownik • SZ-075 • test lokalny aparatu • brak publikacji i wysyłania plików</footer>\n<script type=\"module\" src=\"/panorama-preview.mjs\"></script>\n</body>\n</html>";
const OPERATOR_CHECK_HTML = `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Szlakownik — test prywatnego API</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif}
body{max-width:680px;margin:32px auto;padding:0 18px;line-height:1.5}
main{border:1px solid #8886;border-radius:14px;padding:22px}
h1{font-size:1.5rem;margin-top:0}
p{opacity:.85}
label{display:block;font-weight:600;margin:18px 0 6px}
input{box-sizing:border-box;width:100%;padding:13px;border:1px solid #888;border-radius:8px;font:inherit}
button{margin-top:14px;padding:12px 18px;border:0;border-radius:8px;font:inherit;font-weight:650;cursor:pointer}
button:disabled{opacity:.55}
#result{margin-top:18px;white-space:pre-wrap;overflow-wrap:anywhere;border-radius:8px;padding:14px;background:#8882;min-height:44px}
.note{font-size:.92rem}
</style>
</head>
<body>
<main>
<h1>Test prywatnego API Szlakownika</h1>
<p>Ten ekran sprawdza połączenie backendu z bazą, tabelami galerii i prywatnym bucketem. Nie tworzy ani nie usuwa zdjęć.</p>
<form id="check-form">
<label for="token">Token operatora</label>
<input id="token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required>
<button id="check-button" type="submit">Sprawdź połączenie</button>
</form>
<div id="result" role="status" aria-live="polite">Wklej token operatora i uruchom test.</div>
<p class="note">Token jest wysyłany tylko w nagłówku HTTPS do tego serwera. Strona nie zapisuje go w pamięci przeglądarki ani w adresie.</p>
</main>
<script>
(function(){
  var form=document.getElementById('check-form');
  var input=document.getElementById('token');
  var button=document.getElementById('check-button');
  var result=document.getElementById('result');
  form.addEventListener('submit',async function(event){
    event.preventDefault();
    var token=input.value.trim();
    input.value='';
    if(!token){result.textContent='Wpisz token operatora.';return;}
    button.disabled=true;
    result.textContent='Sprawdzam połączenie...';
    try{
      var response=await fetch('/v1/operator/status',{
        method:'GET',
        headers:{'Authorization':'Bearer '+token},
        cache:'no-store',
        credentials:'same-origin'
      });
      var data=await response.json();
      result.textContent=JSON.stringify(data,null,2);
    }catch(error){
      result.textContent='Nie udało się wykonać testu. Sprawdź połączenie i spróbuj ponownie.';
    }finally{
      input.value='';
      button.disabled=false;
    }
  });
})();
</script>
</body>
</html>`;
const OPERATOR_PREVIEW_HTML = `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Szlakownik — prywatny podgląd zdjęcia</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif}
body{max-width:760px;margin:24px auto;padding:0 16px;line-height:1.5}
main{border:1px solid #8886;border-radius:14px;padding:20px}
h1{font-size:1.45rem;margin-top:0}
label{display:block;font-weight:650;margin:16px 0 6px}
input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #8888;border-radius:8px;font:inherit}
button{margin-top:16px;padding:12px 18px;border:0;border-radius:8px;font:inherit;font-weight:650;cursor:pointer}
button:disabled{opacity:.55}
#result{margin:16px 0;padding:12px;border-radius:8px;background:#8882;white-space:pre-wrap;overflow-wrap:anywhere}
figure{margin:18px 0}
img{display:block;width:100%;height:auto;max-height:70vh;object-fit:contain;background:#7772;border-radius:10px}
figcaption{font-weight:650;margin:8px 0}
.note{font-size:.92rem;opacity:.85}
[hidden]{display:none!important}
</style>
</head>
<body>
<main>
<h1>Prywatny podgląd zdjęcia Szlakownika</h1>
<p>Podgląd dostępny tylko dla operatora. Oryginał ze źródłowymi metadanymi nie jest wyświetlany — pokazujemy wyłącznie sprawdzone kopie WebP.</p>
<form id="preview-form">
<label for="photo-id">ID zdjęcia</label>
<input id="photo-id" inputmode="text" autocomplete="off" spellcheck="false" placeholder="UUID zdjęcia" required>
<label for="token">Token operatora</label>
<input id="token" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false" required>
<button id="preview-button" type="submit">Sprawdź i pokaż kopie</button>
</form>
<div id="result" role="status" aria-live="polite">Wpisz ID zdjęcia i token operatora. Token zostanie wyczyszczony po zapytaniu i nie jest zapisywany.</div>
<section id="preview" hidden>
<figure>
<figcaption>Obraz do wyświetlania — WebP</figcaption>
<img id="display-image" alt="Prywatna kopia obrazu do wyświetlania">
</figure>
<figure>
<figcaption>Miniatura — WebP</figcaption>
<img id="thumbnail-image" alt="Prywatna miniatura zdjęcia">
</figure>
<p class="note">Obrazy są pobierane wyłącznie przez uwierzytelnione żądania operatora i nie otrzymują udostępnialnych linków. Bucket pozostaje prywatny, zdjęcie pozostaje szkicem.</p>
</section>
</main>
<script>
(function(){
  var form=document.getElementById('preview-form');
  var idInput=document.getElementById('photo-id');
  var tokenInput=document.getElementById('token');
  var button=document.getElementById('preview-button');
  var result=document.getElementById('result');
  var preview=document.getElementById('preview');
  var display=document.getElementById('display-image');
  var thumbnail=document.getElementById('thumbnail-image');
  var displayObjectUrl=null;
  var thumbnailObjectUrl=null;
  form.addEventListener('submit',async function(event){
    event.preventDefault();
    var photoId=idInput.value.trim();
    var token=tokenInput.value.trim();
    tokenInput.value='';
    preview.hidden=true;
    display.removeAttribute('src');
    thumbnail.removeAttribute('src');
    if(displayObjectUrl) URL.revokeObjectURL(displayObjectUrl);
    if(thumbnailObjectUrl) URL.revokeObjectURL(thumbnailObjectUrl);
    displayObjectUrl=null;
    thumbnailObjectUrl=null;
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(photoId)){
      result.textContent='Wpisz prawidłowy identyfikator UUID zdjęcia.';
      return;
    }
    if(!token){result.textContent='Wpisz token operatora.';return;}
    button.disabled=true;
    result.textContent='Sprawdzam zapisane kopie w prywatnym magazynie...';
    try{
      var headers={'Authorization':'Bearer '+token,'Accept':'application/json'};
      var response=await fetch('/v1/photos/'+encodeURIComponent(photoId)+'/private-preview',{
        method:'GET',
        headers:headers,
        cache:'no-store',
        credentials:'same-origin'
      });
      var data=await response.json();
      if(!response.ok || !data.ok) throw new Error(data.error || 'Nie udało się potwierdzić kopii zdjęcia.');
      var displayResponse=await fetch('/v1/photos/'+encodeURIComponent(photoId)+'/private-preview/display',{
        method:'GET',headers:headers,cache:'no-store',credentials:'same-origin'
      });
      if(!displayResponse.ok) throw new Error('Nie udało się pobrać zweryfikowanej kopii display.');
      var thumbnailResponse=await fetch('/v1/photos/'+encodeURIComponent(photoId)+'/private-preview/thumbnail',{
        method:'GET',headers:headers,cache:'no-store',credentials:'same-origin'
      });
      if(!thumbnailResponse.ok) throw new Error('Nie udało się pobrać zweryfikowanej miniatury.');
      var displayBlob=await displayResponse.blob();
      var thumbnailBlob=await thumbnailResponse.blob();
      if(displayObjectUrl) URL.revokeObjectURL(displayObjectUrl);
      if(thumbnailObjectUrl) URL.revokeObjectURL(thumbnailObjectUrl);
      displayObjectUrl=URL.createObjectURL(displayBlob);
      thumbnailObjectUrl=URL.createObjectURL(thumbnailBlob);
      display.src=displayObjectUrl;
      thumbnail.src=thumbnailObjectUrl;
      preview.hidden=false;
      result.textContent='Weryfikacja poprawna. Dwie kopie WebP zostały ponownie odczytane z Supabase. EXIF, IPTC, XMP i ICC: brak. SHA-256 i rozmiary: zgodne. Zdjęcie nadal ma status draft.';
    }catch(error){
      result.textContent=error && error.message ? error.message : 'Nie udało się sprawdzić podglądu.';
    }finally{
      token='';
      tokenInput.value='';
      button.disabled=false;
    }
  });
  window.addEventListener('pagehide',function(){
    if(displayObjectUrl) URL.revokeObjectURL(displayObjectUrl);
    if(thumbnailObjectUrl) URL.revokeObjectURL(thumbnailObjectUrl);
  });
  [display,thumbnail].forEach(function(img){
    img.addEventListener('error',function(){
      result.textContent='Nie udało się wyświetlić zweryfikowanej kopii. Uruchom podgląd ponownie.';
      preview.hidden=true;
    });
  });
})();
</script>
</body>
</html>`;

const OPERATOR_GALLERY_HTML = `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Szlakownik — moja prywatna galeria</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif}
body{max-width:900px;margin:20px auto;padding:0 14px;line-height:1.45}
main{border:1px solid #8886;border-radius:16px;padding:18px}
h1{font-size:1.45rem;margin:0 0 8px}
.intro,.note{opacity:.82}
label{display:block;font-weight:650;margin:14px 0 6px}
input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #8888;border-radius:9px;font:inherit}
button{border:0;border-radius:9px;padding:11px 14px;margin:8px 8px 0 0;font:inherit;font-weight:650;cursor:pointer}
button:disabled{opacity:.5;cursor:default}
.primary{background:#14513f;color:#fff}
#status{margin:14px 0;padding:12px;border-radius:9px;background:#8882;white-space:pre-wrap;overflow-wrap:anywhere}
.toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
#gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin-top:16px}
.photo-card{border:1px solid #8886;border-radius:12px;padding:12px;min-width:0}
.photo-card h2{font-size:1.08rem;margin:0 0 6px;overflow-wrap:anywhere}
.photo-meta{font-size:.92rem;opacity:.82;white-space:pre-line}
.photo-image{display:block;width:100%;height:auto;max-height:420px;object-fit:contain;background:#7772;border-radius:8px;margin-top:10px}
.photo-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.photo-actions button{margin:0}
.source-check{font-size:.9rem;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:8px;padding:8px;border-radius:8px;background:#8882}
.empty{padding:18px;text-align:center;border:1px dashed #8888;border-radius:12px}
[hidden]{display:none!important}
@media(min-width:700px){main{padding:24px}}
</style>
</head>
<body>
<main>
<h1>Moja prywatna galeria</h1>
<p class="intro">Twoje prywatne szkice ze Szlakownika. Zdjęcia są widoczne wyłącznie po podaniu tokenu operatora. Nie ma tu publikacji ani udostępniania zdjęć.</p>
<form id="gallery-form">
<label for="token">Token operatora</label>
<input id="token" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false" required>
<div class="toolbar">
<button class="primary" id="load-button" type="submit">Pobierz moje szkice</button>
<button id="clear-button" type="button">Odłącz i wyczyść</button>
</div>
</form>
<div id="status" role="status" aria-live="polite">Podaj token operatora, aby pobrać prywatne szkice.</div>
<section id="gallery" aria-label="Prywatne szkice zdjęć"></section>
<p class="note">Podgląd korzysta z uwierzytelnionych żądań i pamięci bieżącej karty. Oryginały nie są wyświetlane. Wszystkie zdjęcia pozostają szkicami w prywatnym magazynie.</p>
</main>
<script>
(function(){
  var form=document.getElementById('gallery-form');
  var tokenInput=document.getElementById('token');
  var loadButton=document.getElementById('load-button');
  var clearButton=document.getElementById('clear-button');
  var status=document.getElementById('status');
  var gallery=document.getElementById('gallery');
  var accessToken='';
  var objectUrls=[];

  function revokeImages(){
    objectUrls.forEach(function(url){URL.revokeObjectURL(url);});
    objectUrls=[];
    gallery.querySelectorAll('img').forEach(function(img){img.removeAttribute('src');});
  }
  function clearGallery(message){
    revokeImages();
    gallery.replaceChildren();
    accessToken='';
    tokenInput.value='';
    status.textContent=message||'Odłączono. Token i podglądy zostały wyczyszczone z pamięci karty.';
  }
  function makeText(tag, text, className){
    var node=document.createElement(tag);
    node.textContent=text;
    if(className) node.className=className;
    return node;
  }
  async function authorizedFetch(path, method){
    var response=await fetch(path,{
      method:method||'GET',
      headers:{'Authorization':'Bearer '+accessToken,'Accept':'application/json'},
      cache:'no-store',
      credentials:'same-origin'
    });
    return response;
  }
  async function loadImage(photoId, role){
    var response=await authorizedFetch('/v1/photos/'+encodeURIComponent(photoId)+'/private-preview/'+role);
    if(!response.ok) throw new Error('Nie udało się pobrać kopii '+role+' (HTTP '+response.status+').');
    var blob=await response.blob();
    if(blob.type!=='image/webp') throw new Error('Serwer nie zwrócił pliku WebP.');
    var url=URL.createObjectURL(blob);
    objectUrls.push(url);
    return url;
  }
  function renderPhoto(photo){
    var card=document.createElement('article');
    card.className='photo-card';
    card.appendChild(makeText('h2',photo.caption||'Zdjęcie bez opisu'));
    var date=photo.captured_at||photo.created_at;
    var lines=[
      'Status: prywatny szkic',
      'Tryb: '+(photo.capture_mode||'—'),
      date?'Data: '+new Date(date).toLocaleString():'',
      photo.gps_accuracy_m!=null?'Dokładność GPS: ±'+photo.gps_accuracy_m+' m':'',
      photo.route_name_snapshot?'Trasa: '+photo.route_name_snapshot:'',
      photo.photo_type==='ordinary'?'Typ: zwykłe zdjęcie':'Typ: panorama 360° — obsługa w przygotowaniu'
    ].filter(Boolean);
    card.appendChild(makeText('p',lines.join(String.fromCharCode(10)),'photo-meta'));

    var image=document.createElement('img');
    image.className='photo-image';
    image.alt='Prywatny podgląd zdjęcia';
    image.hidden=true;
    card.appendChild(image);

    var actions=document.createElement('div');
    actions.className='photo-actions';
    var pendingNote=null;
    var thumbButton=null;
    var displayButton=null;
    var verifyButton=null;

    function addPreviewButtons(){
      if(photo.thumbnail_ready && !thumbButton){
        thumbButton=makeText('button','Pokaż miniaturę');
        thumbButton.type='button';
        thumbButton.addEventListener('click',async function(){
          thumbButton.disabled=true;
          try{
            image.src=await loadImage(photo.id,'thumbnail');
            image.hidden=false;
          }catch(error){status.textContent=error.message;}
          finally{thumbButton.disabled=false;}
        });
        actions.appendChild(thumbButton);
      }
      if(photo.display_ready && !displayButton){
        displayButton=makeText('button','Pokaż pełne zdjęcie');
        displayButton.type='button';
        displayButton.addEventListener('click',async function(){
          displayButton.disabled=true;
          try{
            image.src=await loadImage(photo.id,'display');
            image.hidden=false;
            image.scrollIntoView({behavior:'smooth',block:'center'});
          }catch(error){status.textContent=error.message;}
          finally{displayButton.disabled=false;}
        });
        actions.appendChild(displayButton);
      }
    }

    function describeVariant(checks,role){
      var item=checks[role];
      if(!item) return role+': brak wyniku weryfikacji';
      var flags=item.checks||{};
      return [
        role+': '+(item.ok?'OK':'BŁĄD'),
        'WebP: '+(flags.mime_type?'OK':'NIE'),
        'Rozmiar: '+(flags.byte_size?'zgodny':'NIEZGODNY'),
        'Wymiary: '+(flags.dimensions?'zgodne':'NIEZGODNE'),
        'SHA-256: '+(flags.sha256?'zgodny':'NIEZGODNY'),
        'EXIF: '+(flags.exif_absent?'brak':'WYKRYTO'),
        'IPTC: '+(flags.iptc_absent?'brak':'WYKRYTO'),
        'XMP: '+(flags.xmp_absent?'brak':'WYKRYTO'),
        'ICC: '+(flags.icc_absent?'brak':'WYKRYTO')
      ].join(String.fromCharCode(10));
    }

    function formatVariantResult(response,result){
      var checks=result.checks||{};
      return [
        response.ok && result.ok
          ? 'WYNIK: obie kopie przeszły wszystkie kontrole.'
          : 'WYNIK: weryfikacja nie powiodła się. Kopie pozostają prywatne.',
        describeVariant(checks,'display'),
        describeVariant(checks,'thumbnail'),
        'Oryginał nie został udostępniony.'
      ].join(String.fromCharCode(10)+String.fromCharCode(10));
    }

    async function verifyVariants(){
      variantResult.hidden=false;
      variantResult.textContent='Weryfikuję obie kopie na serwerze: format, rozmiar, wymiary, SHA-256 i brak metadanych...';
      try{
        var response=await authorizedFetch('/v1/photos/'+encodeURIComponent(photo.id)+'/private-preview');
        var result=await response.json();
        variantResult.textContent=formatVariantResult(response,result);
      }catch(error){
        variantResult.textContent='Nie udało się wykonać weryfikacji kopii: '+(error.message||'błąd połączenia.');
      }
    }

    addPreviewButtons();
    if(!photo.display_ready || !photo.thumbnail_ready){
      pendingNote=makeText('p','Brak przetworzonej kopii. To starszy szkic lub zdjęcie oczekujące na przetworzenie.','photo-meta');
      card.appendChild(pendingNote);
    }

    var exifButton=makeText('button','Sprawdź EXIF / GPS oryginału');
    exifButton.type='button';
    var sourceResult=makeText('div','','source-check');
    sourceResult.hidden=true;
    exifButton.addEventListener('click',async function(){
      exifButton.disabled=true;
      sourceResult.hidden=false;
      sourceResult.textContent='Sprawdzam metadane oryginału na serwerze...';
      try{
        var response=await authorizedFetch('/v1/photos/'+encodeURIComponent(photo.id)+'/source-metadata-check');
        var result=await response.json();
        if(!response.ok) throw new Error(result.error||'Nie udało się sprawdzić oryginału.');
        var m=result.metadata;
        sourceResult.textContent=[
          'Oryginał: '+result.source.mime_type+' • '+result.source.byte_size+' B',
          'EXIF: '+(m.exif_present?'obecny':'brak'),
          'GPS w EXIF: '+(m.gps_parse_succeeded?(m.gps_coordinates_present?'OBECNY':'nie znaleziono współrzędnych'):'nie udało się odczytać'),
          'IPTC: '+(m.iptc_present?'obecny':'brak'),
          'XMP: '+(m.xmp_present?'obecny':'brak'),
          'ICC: '+(m.icc_present?'obecny':'brak'),
          'Współrzędne nie są wyświetlane.'
        ].join(String.fromCharCode(10));
      }catch(error){sourceResult.textContent=error.message;}
      finally{exifButton.disabled=false;}
    });
    actions.appendChild(exifButton);

    var variantResult=makeText('div','','source-check');
    variantResult.hidden=true;

    function addVerifyButton(){
      if(verifyButton) return;
      verifyButton=makeText('button','Sprawdź kopie WebP');
      verifyButton.type='button';
      verifyButton.addEventListener('click',async function(){
        verifyButton.disabled=true;
        await verifyVariants();
        verifyButton.disabled=false;
      });
      actions.appendChild(verifyButton);
    }

    if(photo.display_ready && photo.thumbnail_ready){
      addVerifyButton();
    }else if(photo.source_ready && !photo.display_ready && !photo.thumbnail_ready && photo.photo_type==='ordinary'){
      var reprocessButton=makeText('button','Utwórz brakujące kopie WebP');
      reprocessButton.type='button';
      reprocessButton.addEventListener('click',async function(){
        reprocessButton.disabled=true;
        variantResult.hidden=false;
        variantResult.textContent='Serwer pobiera oryginał z prywatnego magazynu i tworzy kopie WebP. Oryginał pozostaje bez zmian...';
        try{
          var response=await authorizedFetch('/v1/photos/'+encodeURIComponent(photo.id)+'/reprocess','POST');
          var result=await response.json();
          if(!response.ok) throw new Error(result.error||'Nie udało się ponowić przetwarzania.');
          if(result.processing_status!=='ready' || !Array.isArray(result.processed_assets) || result.processed_assets.length!==2){
            throw new Error('Serwer nie potwierdził utworzenia obu kopii. Zdjęcie pozostaje prywatnym szkicem.');
          }
          photo.display_ready=true;
          photo.thumbnail_ready=true;
          reprocessButton.hidden=true;
          if(pendingNote) pendingNote.hidden=true;
          addPreviewButtons();
          addVerifyButton();
          await verifyVariants();
          if(variantResult.textContent.indexOf('WYNIK: obie kopie przeszły wszystkie kontrole.')===0){
            image.src=await loadImage(photo.id,'thumbnail');
            image.hidden=false;
          }
          status.textContent='Przetwarzanie zakończone. Zdjęcie nadal jest prywatnym szkicem.';
        }catch(error){
          if(photo.display_ready && photo.thumbnail_ready){
            variantResult.textContent='Kopie zostały utworzone, ale nie udało się dokończyć kontroli lub podglądu: '+(error.message||'błąd serwera.');
          }else{
            variantResult.textContent='Nie udało się utworzyć kopii: '+(error.message||'błąd serwera.');
          }
        }finally{
          reprocessButton.disabled=false;
        }
      });
      actions.appendChild(reprocessButton);
      variantResult.textContent='Oryginał jest dostępny. Nie ma jeszcze kopii display ani thumbnail. Można bezpiecznie ponowić przetwarzanie.';
      variantResult.hidden=false;
    }else if(photo.display_ready !== photo.thumbnail_ready){
      variantResult.textContent='Wykryto niepełny wynik przetwarzania. Automatyczne ponowienie jest zablokowane — potrzebna jest osobna kontrola operatora.';
      variantResult.hidden=false;
    }else if(!photo.source_ready && !photo.display_ready && !photo.thumbnail_ready){
      variantResult.textContent='Nie znaleziono oryginału w prywatnym magazynie. Ponowienie przetwarzania jest niedostępne.';
      variantResult.hidden=false;
    }

    card.appendChild(actions);
    card.appendChild(sourceResult);
    card.appendChild(variantResult);
    gallery.appendChild(card);

    if(photo.thumbnail_ready){
      loadImage(photo.id,'thumbnail').then(function(url){
        image.src=url;
        image.hidden=false;
      }).catch(function(){/* The button remains available for a manual retry. */});
    }
  }
  form.addEventListener('submit',async function(event){
    event.preventDefault();
    var token=tokenInput.value.trim();
    tokenInput.value='';
    if(!token){status.textContent='Wpisz token operatora.';return;}
    clearGallery('Pobieram prywatne szkice...');
    accessToken=token;
    loadButton.disabled=true;
    try{
      var response=await authorizedFetch('/v1/operator/drafts');
      var data=await response.json();
      if(!response.ok) throw new Error(data.error||'Nie udało się pobrać szkiców.');
      var items=Array.isArray(data.items)?data.items:[];
      status.textContent='Znaleziono '+items.length+' prywatnych szkiców. Oryginały nie są wyświetlane.';
      if(!items.length){
        gallery.appendChild(makeText('div','Nie ma jeszcze prywatnych szkiców.','empty'));
      }else{
        items.forEach(renderPhoto);
      }
    }catch(error){
      clearGallery(error.message||'Nie udało się pobrać galerii.');
    }finally{
      token='';
      tokenInput.value='';
      loadButton.disabled=false;
    }
  });

  clearButton.addEventListener('click',function(){
    clearGallery();
  });
  window.addEventListener('pagehide',function(){
    revokeImages();
    accessToken='';
    tokenInput.value='';
  });
})();
</script>
</body>
</html>`;

const OPERATOR_MODERATION_HTML = `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Szlakownik — test zgłoszeń i moderacji</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif}
body{max-width:820px;margin:20px auto;padding:0 14px;line-height:1.45}
main{border:1px solid #8886;border-radius:16px;padding:18px}
h1{font-size:1.4rem;margin:0 0 8px}
h2{font-size:1.12rem;margin:22px 0 8px}
p{opacity:.86}
label{display:block;font-weight:650;margin:12px 0 6px}
input,select{box-sizing:border-box;width:100%;padding:12px;border:1px solid #8888;border-radius:9px;font:inherit}
button{border:0;border-radius:9px;padding:11px 14px;margin:8px 8px 0 0;font:inherit;font-weight:650;cursor:pointer}
button:disabled{opacity:.5;cursor:default}
.primary{background:#14513f;color:#fff}
.card{border:1px solid #8886;border-radius:12px;padding:13px;margin:12px 0}
.meta{font-size:.92rem;opacity:.82;white-space:pre-wrap;overflow-wrap:anywhere}
#status{padding:12px;border-radius:9px;background:#8882;white-space:pre-wrap;overflow-wrap:anywhere;margin:14px 0}
.warning{border-left:4px solid #b7791f;padding:10px 12px;background:#b7791f18;border-radius:6px}
.actions{display:flex;flex-wrap:wrap;gap:6px}
.actions button{margin:0}
[hidden]{display:none!important}
</style>
</head>
<body>
<main>
<h1>Test zgłoszeń i moderacji zdjęć</h1>
<p class="warning">Prywatny test jednoosobowy. Zgłoszenie jest tworzone przez konto operatora na potrzeby sprawdzenia kolejki. To nie jest jeszcze zgłoszenie od innego turysty ani publiczna moderacja. Publikacja zdjęć pozostaje wyłączona.</p>
<form id="connect-form">
<label for="token">Token operatora</label>
<input id="token" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false" required>
<div class="actions">
<button class="primary" type="submit">Połącz i pobierz zgłoszenia</button>
<button id="disconnect" type="button">Odłącz</button>
</div>
</form>
<div id="status" role="status" aria-live="polite">Podaj token operatora. Token będzie używany wyłącznie w pamięci tej karty.</div>
<section id="test-create" hidden>
<h2>Utwórz zgłoszenie testowe</h2>
<p>Wybierz jeden z własnych prywatnych szkiców. W teście nie zmieniamy publikacji ani plików zdjęcia.</p>
<form id="report-form">
<label for="photo">Prywatny szkic</label>
<select id="photo" required></select>
<label for="reason">Powód zgłoszenia</label>
<select id="reason" required>
<option value="inappropriate">Niewłaściwa treść</option>
<option value="incorrect_location">Nieprawidłowa lokalizacja</option>
<option value="privacy">Prywatność</option>
<option value="copyright">Prawa autorskie</option>
<option value="spam">Spam</option>
<option value="other">Inny powód</option>
</select>
<label for="details">Dodatkowe informacje (opcjonalnie, maks. 1000 znaków)</label>
<input id="details" maxlength="1000" autocomplete="off">
<button class="primary" id="create-report" type="submit">Utwórz zgłoszenie testowe</button>
</form>
</section>
<section id="queue" hidden>
<h2>Kolejka zgłoszeń</h2>
<div id="reports"></div>
</section>
</main>
<script>
(function(){
  var tokenInput=document.getElementById('token');
  var connectForm=document.getElementById('connect-form');
  var disconnectButton=document.getElementById('disconnect');
  var reportForm=document.getElementById('report-form');
  var photoSelect=document.getElementById('photo');
  var reasonSelect=document.getElementById('reason');
  var detailsInput=document.getElementById('details');
  var status=document.getElementById('status');
  var createSection=document.getElementById('test-create');
  var queueSection=document.getElementById('queue');
  var reportsNode=document.getElementById('reports');
  var createButton=document.getElementById('create-report');
  var accessToken='';

  function textNode(tag,value,className){
    var node=document.createElement(tag);
    node.textContent=String(value==null?'':value);
    if(className)node.className=className;
    return node;
  }
  function showMessage(message){status.textContent=message;}
  async function api(path,method,body){
    var headers={Accept:'application/json','Authorization':'Bearer '+accessToken};
    var options={method:method||'GET',headers:headers,cache:'no-store',credentials:'same-origin'};
    if(body!==undefined){
      headers['Content-Type']='application/json';
      options.body=JSON.stringify(body);
    }
    var response=await fetch('/v1/'+path,options);
    var payload=null;
    try{payload=await response.json();}catch(_error){}
    if(!response.ok)throw new Error(payload&&payload.error?payload.error:'Błąd serwera HTTP '+response.status+'.');
    return payload;
  }
  function makeAction(label,nextStatus){
    var button=textNode('button',label);
    button.type='button';
    button.addEventListener('click',async function(){
      button.disabled=true;
      try{
        await api('operator/reports/'+encodeURIComponent(this.dataset.reportId),'PATCH',{report_status:nextStatus});
        showMessage('Status zgłoszenia został zmieniony.');
        await refresh();
      }catch(error){showMessage(error.message);}
      finally{button.disabled=false;}
    });
    return button;
  }
  function renderReports(items){
    reportsNode.replaceChildren();
    if(!items.length){
      reportsNode.appendChild(textNode('p','Brak zgłoszeń w kolejce. Utwórz zgłoszenie testowe powyżej.'));
      return;
    }
    items.forEach(function(item){
      var card=document.createElement('article');
      card.className='card';
      var photo=item.photo||{};
      card.appendChild(textNode('h3',photo.caption||'Zdjęcie bez opisu'));
      var reasonLabels={
        inappropriate:'Niewłaściwa treść',
        incorrect_location:'Nieprawidłowa lokalizacja',
        privacy:'Prywatność',
        copyright:'Prawa autorskie',
        spam:'Spam',
        other:'Inny powód'
      };
      var lines=[
        'Powód: '+(reasonLabels[item.reason]||item.reason),
        'Status: '+item.report_status,
        'Typ zdjęcia: '+(photo.photo_type||'—'),
        'Status zdjęcia: '+(photo.publication_status||'brak'),
        'ID zgłoszenia: '+item.id,
        'Data: '+(item.created_at?new Date(item.created_at).toLocaleString():'—'),
        item.details?'Informacje: '+item.details:''
      ].filter(Boolean);
      card.appendChild(textNode('p',lines.join('\\n'),'meta'));
      var actions=document.createElement('div');
      actions.className='actions';
      if(item.report_status==='open'){
        var review=makeAction('Przyjmij do rozpatrzenia','reviewing');
        review.dataset.reportId=item.id;
        actions.appendChild(review);
      }
      if(item.report_status==='open'||item.report_status==='reviewing'){
        var dismiss=makeAction('Odrzuć zgłoszenie','dismissed');
        dismiss.dataset.reportId=item.id;
        actions.appendChild(dismiss);
        if(photo.publication_status==='published'||photo.publication_status==='hidden'){
          var hide=makeAction('Ukryj zdjęcie','actioned');
          hide.dataset.reportId=item.id;
          actions.appendChild(hide);
        }else{
          card.appendChild(textNode('p','Ukrycie nie jest dostępne: to zdjęcie pozostaje prywatnym szkicem.','meta'));
        }
      }
      card.appendChild(actions);
      reportsNode.appendChild(card);
    });
  }
  async function refresh(){
    var results=await Promise.all([api('operator/drafts'),api('operator/reports')]);
    var drafts=results[0].items||[];
    var current=photoSelect.value;
    photoSelect.replaceChildren();
    if(!drafts.length){
      var empty=document.createElement('option');
      empty.value='';
      empty.textContent='Brak prywatnych szkiców';
      photoSelect.appendChild(empty);
    }else{
      drafts.forEach(function(photo){
        var option=document.createElement('option');
        option.value=photo.id;
        option.textContent=(photo.caption||'Zdjęcie bez opisu')+' · '+photo.id.slice(0,8);
        photoSelect.appendChild(option);
      });
      if(drafts.some(function(photo){return photo.id===current;}))photoSelect.value=current;
    }
    createButton.disabled=!drafts.length;
    renderReports(results[1].items||[]);
    createSection.hidden=false;
    queueSection.hidden=false;
    showMessage('Połączono. Szkice: '+drafts.length+'. Zgłoszenia: '+((results[1].items||[]).length)+'. Tryb wyłącznie testowy.');
  }
  connectForm.addEventListener('submit',async function(event){
    event.preventDefault();
    var candidate=tokenInput.value.trim();
    tokenInput.value='';
    if(candidate.length<32){showMessage('Token jest pusty albo za krótki.');return;}
    accessToken=candidate;
    try{
      var check=await api('operator/status');
      if(!check.ok||!check.checks||!check.checks.photo_reports_table){
        throw new Error('Backend nie potwierdził tabeli photo_reports. Nie wykonuj migracji SQL automatycznie; najpierw sprawdź stan bazy.');
      }
      await refresh();
    }catch(error){
      accessToken='';
      createSection.hidden=true;
      queueSection.hidden=true;
      showMessage(error.message);
    }
  });
  reportForm.addEventListener('submit',async function(event){
    event.preventDefault();
    if(!accessToken||!photoSelect.value)return;
    createButton.disabled=true;
    try{
      await api('photos/'+encodeURIComponent(photoSelect.value)+'/reports','POST',{
        reason:reasonSelect.value,
        details:detailsInput.value
      });
      detailsInput.value='';
      showMessage('Utworzono zgłoszenie testowe. Odświeżam kolejkę.');
      await refresh();
    }catch(error){showMessage(error.message);}
    finally{createButton.disabled=false;}
  });
  disconnectButton.addEventListener('click',function(){
    accessToken='';
    tokenInput.value='';
    createSection.hidden=true;
    queueSection.hidden=true;
    reportsNode.replaceChildren();
    photoSelect.replaceChildren();
    showMessage('Odłączono. Token usunięto z pamięci strony.');
  });
  window.addEventListener('pagehide',function(){
    accessToken='';
    tokenInput.value='';
  });
})();
</script>
</body>
</html>`;

async function inspectStoredVariant(asset, photoId, expectedRole) {
  const validKey = typeof asset.storage_key === 'string' &&
    asset.storage_key.startsWith(expectedRole + '/' + photoId + '/');
  if (!validKey || asset.asset_role !== expectedRole || asset.mime_type !== 'image/webp') {
    return {
      ok: false,
      role: expectedRole,
      checks: { asset_record: false, storage_key: validKey, mime_type: asset.mime_type === 'image/webp' }
    };
  }

  const { data: blob, error } = await supabase.storage
    .from(PHOTO_GALLERY_BUCKET)
    .download(asset.storage_key);
  if (error || !blob || typeof blob.arrayBuffer !== 'function') {
    return {
      ok: false,
      role: expectedRole,
      checks: { asset_record: true, object_downloaded: false }
    };
  }

  const bytes = Buffer.from(await blob.arrayBuffer());
  let metadata;
  try {
    metadata = await inspectProcessedImage(bytes);
  } catch {
    return {
      ok: false,
      role: expectedRole,
      checks: { asset_record: true, object_downloaded: true, image_decoded: false }
    };
  }

  const hashMatches = typeof asset.sha256 === 'string' &&
    asset.sha256.trim().toLowerCase() === sha256(bytes);
  const checks = {
    asset_record: true,
    object_downloaded: true,
    image_decoded: true,
    mime_type: metadata.format === 'webp' && asset.mime_type === 'image/webp',
    byte_size: bytes.length === Number(asset.byte_size),
    dimensions: metadata.width === Number(asset.width_px) &&
      metadata.height === Number(asset.height_px),
    sha256: hashMatches,
    exif_absent: !metadata.hasExif,
    iptc_absent: !metadata.hasIptc,
    xmp_absent: !metadata.hasXmp,
    icc_absent: !metadata.hasIcc
  };
  return {
    ok: Object.values(checks).every(Boolean),
    role: expectedRole,
    width_px: metadata.width,
    height_px: metadata.height,
    byte_size: bytes.length,
    checks,
    bytes
  };
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}
function authorizedPanoramaPreview(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  let supplied;
  try {
    supplied = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const expected = 'szlakownik-preview:' + PHOTO_GALLERY_OPERATOR_TOKEN;
  const actualBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length &&
    timingSafeEqual(actualBytes, expectedBytes);
}
function panoramaPreviewUnauthorized(res) {
  const body = Buffer.from('Wymagane logowanie operatora.');
  res.writeHead(401, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    'www-authenticate': 'Basic realm="Szlakownik panorama 360 test", charset="UTF-8"',
    'x-content-type-options': 'nosniff',
    'x-robots-tag': 'noindex, nofollow, noarchive'
  });
  res.end(body);
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}
function authorized(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  return safeEqual(token, PHOTO_GALLERY_OPERATOR_TOKEN);
}
async function readBody(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request body is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function readJson(req) {
  const raw = await readBody(req);
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON body.'), { status: 400 }); }
}
function validPoint(location) {
  const latitude = Number(location?.latitude);
  const longitude = Number(location?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw Object.assign(new Error('Valid latitude and longitude are required.'), { status: 400 });
  }
  return { latitude, longitude };
}
function routeFields(route) {
  if (!route) return { route_reference_type: null, route_reference: null, route_name_snapshot: null, route_fingerprint: null };
  const types = new Set(['public_trail', 'planned_route', 'imported_gpx']);
  if (!types.has(route.type) || typeof route.reference !== 'string' || !route.reference.trim()) {
    throw Object.assign(new Error('Invalid route context.'), { status: 400 });
  }
  return {
    route_reference_type: route.type,
    route_reference: route.reference.slice(0, 180),
    route_name_snapshot: typeof route.name === 'string' ? route.name.slice(0, 180) : null,
    route_fingerprint: typeof route.fingerprint === 'string' && /^[a-f0-9]{64}$/i.test(route.fingerprint) ? route.fingerprint : null
  };
}


async function processUploadedPhoto(photoId, assetId) {
  const { data: photo, error: photoError } = await db.from('photos')
    .select('id,owner_user_id,publication_status,photo_type')
    .eq('id', photoId)
    .maybeSingle();
  if (photoError) throw photoError;
  if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID || photo.publication_status !== 'draft') {
    throw Object.assign(new Error('Draft photo not found.'), { status: 404 });
  }
  if (photo.photo_type !== 'ordinary') {
    throw Object.assign(new Error('Panorama processing is not enabled in this stage.'), { status: 409 });
  }

  const { data: source, error: sourceError } = await db.from('photo_assets')
    .select('id,photo_id,asset_role,storage_key,mime_type,byte_size,sha256')
    .eq('id', assetId)
    .eq('photo_id', photoId)
    .maybeSingle();
  if (sourceError) throw sourceError;
  if (!source || source.asset_role !== 'source' ||
      typeof source.storage_key !== 'string' ||
      !source.storage_key.startsWith('source/' + photoId + '/')) {
    throw Object.assign(new Error('Private source image not found.'), { status: 404 });
  }

  const { data: existingVariants, error: variantsError } = await db.from('photo_assets')
    .select('id,asset_role,mime_type,byte_size,width_px,height_px,sha256')
    .eq('photo_id', photoId)
    .in('asset_role', ['display', 'thumbnail']);
  if (variantsError) throw variantsError;

  const existing = existingVariants || [];
  const existingDisplay = existing.find(item => item.asset_role === 'display');
  const existingThumbnail = existing.find(item => item.asset_role === 'thumbnail');
  if (existingDisplay && existingThumbnail) {
    return {
      processing_status: 'ready',
      exif_removed: true,
      processed_assets: existing
    };
  }
  if (existing.length > 0) {
    throw Object.assign(new Error('A partial image-processing result exists and needs operator review.'), { status: 409 });
  }

  if (!ALLOWED_MIME.has(String(source.mime_type || '').toLowerCase())) {
    throw Object.assign(new Error('The stored source image type is not supported.'), { status: 422 });
  }
  const { data: sourceBlob, error: downloadError } = await supabase.storage
    .from(PHOTO_GALLERY_BUCKET)
    .download(source.storage_key);
  if (downloadError) throw downloadError;
  if (!sourceBlob || typeof sourceBlob.arrayBuffer !== 'function') {
    throw Object.assign(new Error('The private source image could not be read.'), { status: 500 });
  }

  const sourceBytes = Buffer.from(await sourceBlob.arrayBuffer());
  if (sourceBytes.length !== Number(source.byte_size)) {
    throw Object.assign(new Error('The private source image size does not match its database record.'), { status: 422 });
  }
  const processed = await processPhotoImage(sourceBytes, source.mime_type);
  const sourceDigest = sha256(sourceBytes);

  const { error: sourceUpdateError } = await db.from('photo_assets')
    .update({
      sha256: sourceDigest,
      width_px: processed.source.width,
      height_px: processed.source.height
    })
    .eq('id', source.id)
    .eq('photo_id', photoId);
  if (sourceUpdateError) throw sourceUpdateError;

  const displayId = randomUUID();
  const thumbnailId = randomUUID();
  const displayKey = 'display/' + photoId + '/' + displayId + '.webp';
  const thumbnailKey = 'thumbnail/' + photoId + '/' + thumbnailId + '.webp';
  const variants = [
    {
      id: displayId,
      photo_id: photoId,
      asset_role: 'display',
      storage_key: displayKey,
      mime_type: 'image/webp',
      byte_size: processed.display.byteSize,
      width_px: processed.display.width,
      height_px: processed.display.height,
      sha256: sha256(processed.display.buffer)
    },
    {
      id: thumbnailId,
      photo_id: photoId,
      asset_role: 'thumbnail',
      storage_key: thumbnailKey,
      mime_type: 'image/webp',
      byte_size: processed.thumbnail.byteSize,
      width_px: processed.thumbnail.width,
      height_px: processed.thumbnail.height,
      sha256: sha256(processed.thumbnail.buffer)
    }
  ];

  const uploadedKeys = [];
  try {
    const displayUpload = await supabase.storage.from(PHOTO_GALLERY_BUCKET).upload(
      displayKey,
      processed.display.buffer,
      { contentType: 'image/webp', cacheControl: '0', upsert: false }
    );
    if (displayUpload.error) throw displayUpload.error;
    uploadedKeys.push(displayKey);

    const thumbnailUpload = await supabase.storage.from(PHOTO_GALLERY_BUCKET).upload(
      thumbnailKey,
      processed.thumbnail.buffer,
      { contentType: 'image/webp', cacheControl: '0', upsert: false }
    );
    if (thumbnailUpload.error) throw thumbnailUpload.error;
    uploadedKeys.push(thumbnailKey);

    const { data: inserted, error: insertError } = await db.from('photo_assets')
      .insert(variants)
      .select('id,asset_role,mime_type,byte_size,width_px,height_px,sha256');
    if (insertError) throw insertError;

    return {
      processing_status: 'ready',
      exif_removed: processed.exifRemoved,
      source: {
        width_px: processed.source.width,
        height_px: processed.source.height,
        sha256: sourceDigest
      },
      processed_assets: inserted || []
    };
  } catch (error) {
    if (uploadedKeys.length) {
      const { error: cleanupError } = await supabase.storage.from(PHOTO_GALLERY_BUCKET).remove(uploadedKeys);
      if (cleanupError) console.error('[photo-gallery-processing] cleanup failed', cleanupError);
    }
    throw error;
  }
}

function processUploadedPhotoOnce(photoId, assetId) {
  const active = photoProcessingJobs.get(photoId);
  if (active) return active;

  const job = processUploadedPhoto(photoId, assetId).finally(() => {
    if (photoProcessingJobs.get(photoId) === job) photoProcessingJobs.delete(photoId);
  });
  photoProcessingJobs.set(photoId, job);
  return job;
}

async function ensureOwner() {
  const { error } = await db.from('app_users').upsert({
    id: PHOTO_GALLERY_OWNER_ID,
    public_name: 'Operator testowy',
    account_status: 'active'
  }, { onConflict: 'id' });
  if (error) throw error;
}
async function handle(req, res) {
  const requestOrigin = req.headers.origin;
  let allowedRequestOrigin = null;
  if (requestOrigin) {
    let normalizedOrigin = null;
    let sameOrigin = false;
    try {
      normalizedOrigin = new URL(requestOrigin).origin;
      const forwardedProto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
      const requestHost = req.headers.host;
      sameOrigin = Boolean(requestHost) &&
        normalizedOrigin === new URL(forwardedProto + '://' + requestHost).origin;
    } catch {
      return json(res, 403, { error: 'Invalid request origin.' });
    }
    if (!sameOrigin && (!appOrigin || normalizedOrigin !== appOrigin)) {
      return json(res, 403, { error: 'Origin not allowed or APP_ORIGIN is not configured.' });
    }
    allowedRequestOrigin = normalizedOrigin;
    res.setHeader('Access-Control-Allow-Origin', allowedRequestOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    if (!allowedRequestOrigin) return json(res, 403, { error: 'Origin not allowed.' });
    res.writeHead(204, {
      'Access-Control-Allow-Origin': allowedRequestOrigin,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin'
    });
    return res.end();
  }
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname.replace(/\/$/, '') || '/';

  if (req.method === 'GET' && path === '/health') {
    return json(res, 200, { ok: true, service: 'szlakownik-photo-gallery-api' });
  }
  if (req.method === 'GET' && path === '/operator-check') {
    return html(res, 200, OPERATOR_CHECK_HTML);
  }
  if (req.method === 'GET' && path === '/operator-preview') {
    return html(res, 200, OPERATOR_PREVIEW_HTML);
  }
  if (req.method === 'GET' && path === '/operator-gallery') {
    return html(res, 200, OPERATOR_GALLERY_HTML);
  }
  if (req.method === 'GET' && path === '/operator-moderation') {
    return html(res, 200, OPERATOR_MODERATION_HTML);
  }
  if (req.method === 'GET' && path === '/panorama-guide') {
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    return html(res, 200, PANORAMA_GUIDE_HTML);
  }
  if (req.method === 'GET' && path === '/panorama-guide.mjs') {
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    const body = Buffer.from(PANORAMA_GUIDE_SCRIPT);
    res.writeHead(200, {
      'content-type': 'text/javascript; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-origin'
    });
    return res.end(body);
  }
  if (req.method === 'GET' && path === '/panorama-orientation.mjs') {
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    const body = Buffer.from(PANORAMA_ORIENTATION_SCRIPT);
    res.writeHead(200, {
      'content-type': 'text/javascript; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-origin'
    });
    return res.end(body);
  }
  if (req.method === 'GET' && path === '/panorama-stitching.mjs') {
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    const body = Buffer.from(PANORAMA_STITCHING_SCRIPT);
    res.writeHead(200, {
      'content-type': 'text/javascript; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-origin'
    });
    return res.end(body);
  }
  if (req.method === 'GET' && path === '/panorama-preview') {
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    return html(res, 200, PANORAMA_PREVIEW_HTML);
  }
  if (req.method === 'GET' && path === '/trails-preview') {
    if (!TRAILS_PREVIEW_ENABLED) return json(res, 404, { ok: false, error: 'Podgląd pieszych szlaków jest wyłączony.' }, { 'cache-control': 'no-store' });
    if (!trailsPreviewCodeAvailable) return json(res, 503, { ok: false, error: 'Kod prywatnego podglądu szlaków jest niedostępny.' }, { 'cache-control': 'no-store' });
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    return trailsPreviewHtml(res, 200, TRAILS_PREVIEW_HTML);
  }
  if (req.method === 'GET' && path === '/trails-preview.mjs') {
    if (!TRAILS_PREVIEW_ENABLED) return json(res, 404, { ok: false, error: 'Podgląd pieszych szlaków jest wyłączony.' }, { 'cache-control': 'no-store' });
    if (!trailsPreviewCodeAvailable) return json(res, 503, { ok: false, error: 'Kod prywatnego podglądu szlaków jest niedostępny.' }, { 'cache-control': 'no-store' });
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    const body = Buffer.from(TRAILS_PREVIEW_SCRIPT);
    res.writeHead(200, {
      'content-type': 'text/javascript; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-origin'
    });
    return res.end(body);
  }
  if (req.method === 'GET' && path === '/trails-preview-pathfinder.mjs') {
    if (!TRAILS_PREVIEW_ENABLED) return json(res, 404, { ok: false, error: 'Podgląd pieszych szlaków jest wyłączony.' }, { 'cache-control': 'no-store' });
    if (!trailsPreviewCodeAvailable) return json(res, 503, { ok: false, error: 'Kod prywatnego podglądu szlaków jest niedostępny.' }, { 'cache-control': 'no-store' });
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    const body = Buffer.from(TRAILS_PREVIEW_PATHFINDER_SCRIPT);
    res.writeHead(200, {
      'content-type': 'text/javascript; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-origin'
    });
    return res.end(body);
  }
  if (req.method === 'GET' && path === '/trails-preview-data') {
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);

    const bounds = {
      west: Number(url.searchParams.get('west')),
      south: Number(url.searchParams.get('south')),
      east: Number(url.searchParams.get('east')),
      north: Number(url.searchParams.get('north'))
    };
    if (!Object.values(bounds).every(Number.isFinite) ||
        bounds.west < 14 || bounds.east > 24.5 ||
        bounds.south < 49 || bounds.north > 55 ||
        bounds.west >= bounds.east || bounds.south >= bounds.north) {
      return json(res, 400, { ok: false, error: 'Nieprawidłowy obszar. Wybierz widok w granicach Polski.' });
    }
    const width = bounds.east - bounds.west;
    const height = bounds.north - bounds.south;
    if (width > 1.2 || height > 1.2 || width * height > 0.8) {
      return json(res, 413, {
        ok: false,
        error: 'Obszar jest zbyt duży do pilotażowego pobrania. Przybliż mapę do mniejszego regionu.'
      });
    }

    const clientKey = req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const previousRequestAt = bdlTrailQueryTimestamps.get(clientKey) || 0;
    if (now - previousRequestAt < 2500) {
      return json(res, 429, { ok: false, error: 'Odczekaj chwilę przed kolejnym pobraniem geometrii.' });
    }
    bdlTrailQueryTimestamps.set(clientKey, now);
    if (bdlTrailQueryTimestamps.size > 200) {
      for (const [key, timestamp] of bdlTrailQueryTimestamps) {
        if (now - timestamp > 60_000) bdlTrailQueryTimestamps.delete(key);
      }
    }

    const query = new URLSearchParams({
      where: '1=1',
      geometry: [bounds.west, bounds.south, bounds.east, bounds.north].join(','),
      geometryType: 'esriGeometryEnvelope',
      inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      outFields: 'objectid,tur_line_id,inv_nr,tur_line_cd,tur_obj_desc,nzw_ob,agreement,loop,tur_line_management_cd,tur_line_course_cd,active_fl,dlugosc',
      returnGeometry: 'true',
      outSR: '4326',
      returnZ: 'false',
      returnM: 'false',
      resultRecordCount: '1500',
      f: 'geojson'
    });
    const upstreamUrl = 'https://mapserver.bdl.lasy.gov.pl/arcgis/rest/services/WFS_BDL_mapa_turystyczna/MapServer/61/query?' + query.toString();

    try {
      const upstream = await fetch(upstreamUrl, {
        headers: { accept: 'application/geo+json, application/json' },
        signal: AbortSignal.timeout(20_000)
      });
      if (!upstream.ok) {
        console.error('[trails-bdl] upstream status', upstream.status);
        return json(res, 502, { ok: false, error: 'Źródło BDL jest chwilowo niedostępne. Spróbuj ponownie później.' });
      }
      const payload = await upstream.json();
      if (payload?.error || payload?.type !== 'FeatureCollection' || !Array.isArray(payload.features)) {
        console.error('[trails-bdl] invalid response', payload?.error?.code || 'unexpected payload');
        return json(res, 502, { ok: false, error: 'Źródło BDL nie zwróciło prawidłowych geometrii.' });
      }
      return json(res, 200, {
        ok: true,
        source: 'Bank Danych o Lasach — warstwa „Szlaki turystyczne”, ID 61',
        sourceUrl: 'https://mapserver.bdl.lasy.gov.pl/arcgis/rest/services/WFS_BDL_mapa_turystyczna/MapServer/61',
        acquiredAt: new Date().toISOString(),
        spatialReference: 'EPSG:4326',
        featureCount: payload.features.length,
        exceededTransferLimit: Boolean(payload.exceededTransferLimit),
        features: payload.features
      });
    } catch (error) {
      console.error('[trails-bdl] request failed', error?.name || 'Error');
      return json(res, 502, {
        ok: false,
        error: error?.name === 'TimeoutError'
          ? 'Źródło BDL nie odpowiedziało w wyznaczonym czasie.'
          : 'Nie udało się pobrać geometrii z BDL.'
      });
    }
  }
  if (req.method === 'GET' && path === '/trails-preview-osm-data') {
    if (!TRAILS_PREVIEW_ENABLED) return json(res, 404, { ok: false, error: 'Podgląd pieszych szlaków jest wyłączony.' }, { 'cache-control': 'no-store' });
    if (!trailsPreviewCodeAvailable) return json(res, 503, { ok: false, error: 'Kod prywatnego podglądu szlaków jest niedostępny.' }, { 'cache-control': 'no-store' });
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    if (!regionalPedestrianTrailSnapshot) {
      return json(res, 503, {
        ok: false,
        error: 'Regionalny pakiet pieszych szlaków OSM nie jest jeszcze dostępny na serwerze. Nie wysłano żadnego zapytania do zewnętrznego API.'
      });
    }

    const bounds = {
      west: Number(url.searchParams.get('west')),
      south: Number(url.searchParams.get('south')),
      east: Number(url.searchParams.get('east')),
      north: Number(url.searchParams.get('north'))
    };
    if (!Object.values(bounds).every(Number.isFinite) ||
        bounds.west < SWIDNICA_PILOT_BOUNDS.west || bounds.east > SWIDNICA_PILOT_BOUNDS.east ||
        bounds.south < SWIDNICA_PILOT_BOUNDS.south || bounds.north > SWIDNICA_PILOT_BOUNDS.north ||
        bounds.west >= bounds.east || bounds.south >= bounds.north) {
      return json(res, 400, {
        ok: false,
        error: 'Wybierz widoczny obszar w granicach pilotażu pieszych szlaków Świdnicy i okolic.'
      });
    }

    const width = bounds.east - bounds.west;
    const height = bounds.north - bounds.south;
    if (width > 0.4 || height > 0.4 || width * height > 0.12) {
      return json(res, 413, {
        ok: false,
        error: 'Widok obejmuje za duży obszar. Przybliż mapę do mniejszego fragmentu obszaru testowego.'
      });
    }

    const now = Date.now();
    const clientKey = req.socket?.remoteAddress || 'unknown';
    const previousRequestAt = osmTrailQueryTimestamps.get(clientKey) || 0;
    const clientWaitMs = 3_000 - (now - previousRequestAt);
    if (clientWaitMs > 0) {
      const retryAfterSeconds = Math.max(1, Math.ceil(clientWaitMs / 1000));
      return json(res, 429, {
        ok: false,
        error: 'Odczekaj chwilę przed kolejnym odczytem regionalnego pakietu szlaków.',
        retryAfterSeconds
      }, { 'retry-after': String(retryAfterSeconds) });
    }
    osmTrailQueryTimestamps.set(clientKey, now);
    if (osmTrailQueryTimestamps.size > 200) {
      for (const [key, timestamp] of osmTrailQueryTimestamps) {
        if (now - timestamp > 60_000) osmTrailQueryTimestamps.delete(key);
      }
    }

    let responsePayload;
    try {
      const regionalView = filterPedestrianTrailSnapshot(regionalPedestrianTrailSnapshot, bounds);
      responsePayload = {
        ok: true,
        source: regionalPedestrianTrailSnapshot.source,
        sourceUrl: regionalPedestrianTrailSnapshot.sourceUrl,
        sourceFileUrl: regionalPedestrianTrailSnapshot.sourceFileUrl,
        region: regionalPedestrianTrailSnapshot.region,
        sourceRegion: regionalPedestrianTrailSnapshot.sourceRegion,
        coverageBounds: regionalPedestrianTrailSnapshot.coverageBounds,
        sourceSha256: regionalPedestrianTrailSnapshot.sourceSha256,
        sourceLastModified: regionalPedestrianTrailSnapshot.sourceLastModified,
        generatedAt: regionalPedestrianTrailSnapshot.generatedAt,
        acquiredAt: regionalPedestrianTrailSnapshot.generatedAt,
        requestedAt: new Date().toISOString(),
        bbox: bounds,
        license: regionalPedestrianTrailSnapshot.license,
        licenseUrl: regionalPedestrianTrailSnapshot.licenseUrl,
        attribution: regionalPedestrianTrailSnapshot.attribution,
        licenseNotice: regionalPedestrianTrailSnapshot.licenseNotice,
        routeRelationCount: regionalView.routeRelationCount,
        featureCount: regionalView.featureCount,
        relationsWithoutGeometry: regionalView.relationsWithoutGeometry,
        memberWaysWithoutNodeRefs: regionalView.memberWaysWithoutNodeRefs,
        switchPointCount: regionalView.switchPointCount,
        features: regionalView.features,
        diagnosticConnectors: regionalView.diagnosticConnectors,
        network: regionalView.network
      };
      if (Buffer.byteLength(JSON.stringify(responsePayload), 'utf8') > 12 * 1024 * 1024) {
        return json(res, 413, {
          ok: false,
          error: 'Wynik jest zbyt duży do bezpiecznego podglądu. Przybliż mapę do mniejszego obszaru.'
        });
      }
      return json(res, 200, responsePayload, {
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff'
      });
    } catch (error) {
      console.error('[trails-osm] local regional snapshot filter failed', error?.name || 'Error');
      return json(res, 500, {
        ok: false,
        error: 'Nie udało się odczytać regionalnego pakietu pieszych szlaków OSM.'
      });
    }
  }
  if (req.method === 'GET' && path === '/panorama-preview.mjs') {
    if (!authorizedPanoramaPreview(req)) return panoramaPreviewUnauthorized(res);
    const body = Buffer.from(PANORAMA_PREVIEW_SCRIPT);
    res.writeHead(200, {
      'content-type': 'text/javascript; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-origin'
    });
    return res.end(body);
  }
  if (!path.startsWith('/v1/')) return json(res, 404, { error: 'Not found.' });

  // One private operator only. The unguessable one-time upload URL is the sole
  // exception because the browser's binary PUT does not send the API bearer token.
  if (!(req.method === 'PUT' && path.startsWith('/v1/uploads/')) && !authorized(req)) {
    return json(res, 401, { error: 'Unauthorized.' });
  }

  if (req.method === 'GET' && path === '/v1/operator/status') {
    const [ownerResult, photosResult, assetsResult, intentsResult, reportsResult, nearbyResult, bucketsResult] = await Promise.all([
      db.from('app_users').select('id,account_status').eq('id', PHOTO_GALLERY_OWNER_ID).maybeSingle(),
      db.from('photos').select('id', { count: 'exact', head: true }).limit(0),
      db.from('photo_assets').select('id', { count: 'exact', head: true }).limit(0),
      db.from('photo_upload_intents').select('id', { count: 'exact', head: true }).limit(0),
      db.from('photo_reports').select('id', { count: 'exact', head: true }).limit(0),
      db.rpc('photos_nearby', { p_latitude: 0, p_longitude: 0, p_radius_m: 100 }),
      supabase.storage.listBuckets()
    ]);
    const bucket = bucketsResult.data?.find(item =>
      item.name === PHOTO_GALLERY_BUCKET || item.id === PHOTO_GALLERY_BUCKET
    );
    const checks = {
      database: !ownerResult.error,
      operator_initialized: Boolean(ownerResult.data && ownerResult.data.account_status === 'active'),
      photos_table: !photosResult.error,
      photo_assets_table: !assetsResult.error,
      upload_intents_table: !intentsResult.error,
      photo_reports_table: !reportsResult.error,
      nearby_function: !nearbyResult.error,
      private_storage_bucket: Boolean(!bucketsResult.error && bucket && bucket.public === false)
    };
    const ok = Object.values(checks).every(Boolean);
    if (!ok) {
      for (const [name, result] of Object.entries({
        operator: ownerResult, photos: photosResult, assets: assetsResult,
        upload_intents: intentsResult, reports: reportsResult, nearby: nearbyResult, buckets: bucketsResult
      })) {
        if (result?.error) console.error('[operator-status]', name, result.error);
      }
    }
    return json(res, ok ? 200 : 503, { ok, checks });
  }

  if (req.method === 'GET' && path === '/v1/operator/drafts') {
    const { data: photos, error: photosError } = await db.from('photos')
      .select('id,photo_type,publication_status,quality_review_status,caption,gps_accuracy_m,capture_mode,created_at,captured_at,route_name_snapshot')
      .eq('owner_user_id', PHOTO_GALLERY_OWNER_ID)
      .eq('publication_status', 'draft')
      .order('created_at', { ascending: false })
      .limit(100);
    if (photosError) throw photosError;

    const photoIds = (photos || []).map(photo => photo.id);
    let assets = [];
    if (photoIds.length) {
      const { data, error } = await db.from('photo_assets')
        .select('photo_id,asset_role,mime_type,width_px,height_px,byte_size')
        .in('photo_id', photoIds)
        .in('asset_role', ['source', 'display', 'thumbnail']);
      if (error) throw error;
      assets = data || [];
    }

    const assetsByPhoto = new Map();
    for (const asset of assets) {
      if (!assetsByPhoto.has(asset.photo_id)) assetsByPhoto.set(asset.photo_id, new Set());
      assetsByPhoto.get(asset.photo_id).add(asset.asset_role);
    }

    return json(res, 200, {
      items: (photos || []).map(photo => {
        const roles = assetsByPhoto.get(photo.id) || new Set();
        return {
          id: photo.id,
          photo_type: photo.photo_type,
          publication_status: photo.publication_status,
          quality_review_status: photo.quality_review_status,
          caption: photo.caption,
          gps_accuracy_m: photo.gps_accuracy_m,
          capture_mode: photo.capture_mode,
          created_at: photo.created_at,
          captured_at: photo.captured_at,
          route_name_snapshot: photo.route_name_snapshot,
          display_ready: roles.has('display'),
          thumbnail_ready: roles.has('thumbnail'),
          source_ready: roles.has('source')
        };
      }),
      limit: 100
    });
  }

  const photoReportMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/reports$/i);
  if (req.method === 'POST' && photoReportMatch) {
    const photoId = photoReportMatch[1];
    let reportInput;
    try {
      reportInput = normalizePhotoReport(await readJson(req));
    } catch (error) {
      return json(res, 400, { error: error.message || 'Invalid photo report.' });
    }

    const { data: photo, error: photoError } = await db.from('photos')
      .select('id,owner_user_id,publication_status')
      .eq('id', photoId)
      .maybeSingle();
    if (photoError) throw photoError;
    if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID || photo.publication_status === 'deleted') {
      return json(res, 404, { error: 'Photo not found in the private operator gallery.' });
    }

    const { data: duplicate, error: duplicateError } = await db.from('photo_reports')
      .select('id')
      .eq('photo_id', photoId)
      .eq('reporter_user_id', PHOTO_GALLERY_OWNER_ID)
      .in('report_status', ['open', 'reviewing'])
      .limit(1)
      .maybeSingle();
    if (duplicateError) throw duplicateError;
    if (duplicate) return json(res, 409, { error: 'An open report already exists for this photo in the private test.' });

    const { data: report, error: insertError } = await db.from('photo_reports')
      .insert({
        photo_id: photoId,
        reporter_user_id: PHOTO_GALLERY_OWNER_ID,
        reason: reportInput.reason,
        details: reportInput.details
      })
      .select('id,photo_id,reason,details,report_status,created_at')
      .single();
    if (insertError) throw insertError;

    return json(res, 201, { ...report, test_scope: 'single_operator_private_test' });
  }

  if (req.method === 'GET' && path === '/v1/operator/reports') {
    const { data: reports, error: reportsError } = await db.from('photo_reports')
      .select('id,photo_id,reason,details,report_status,created_at,reviewed_at')
      .order('created_at', { ascending: false })
      .limit(100);
    if (reportsError) throw reportsError;

    const photoIds = [...new Set((reports || []).map(report => report.photo_id))];
    let photos = [];
    if (photoIds.length) {
      const { data, error } = await db.from('photos')
        .select('id,photo_type,publication_status,caption,created_at')
        .in('id', photoIds);
      if (error) throw error;
      photos = data || [];
    }
    const photosById = new Map(photos.map(photo => [photo.id, photo]));
    return json(res, 200, {
      items: (reports || []).map(report => ({
        ...report,
        photo: photosById.get(report.photo_id) || null
      })),
      limit: 100,
      test_scope: 'single_operator_private_test'
    });
  }

  const reportReviewMatch = path.match(/^\/v1\/operator\/reports\/([0-9a-f-]{36})$/i);
  if (req.method === 'PATCH' && reportReviewMatch) {
    const reportId = reportReviewMatch[1];
    let nextStatus;
    try {
      nextStatus = normalizePhotoReportStatus((await readJson(req)).report_status);
    } catch (error) {
      return json(res, 400, { error: error.message || 'Invalid report status.' });
    }

    const { data: report, error: reportError } = await db.from('photo_reports')
      .select('id,photo_id,report_status')
      .eq('id', reportId)
      .maybeSingle();
    if (reportError) throw reportError;
    if (!report) return json(res, 404, { error: 'Report not found.' });
    if (!canTransitionPhotoReportStatus(report.report_status, nextStatus)) {
      return json(res, 409, { error: 'This report has already been resolved or the requested status transition is not allowed.' });
    }

    if (nextStatus === 'actioned') {
      const { data: photo, error: photoError } = await db.from('photos')
        .select('id,publication_status')
        .eq('id', report.photo_id)
        .maybeSingle();
      if (photoError) throw photoError;
      if (!photo) return json(res, 409, { error: 'The reported photo no longer exists.' });
      if (photo.publication_status === 'published') {
        const { data: hiddenPhoto, error: hideError } = await db.from('photos')
          .update({ publication_status: 'hidden', updated_at: new Date().toISOString() })
          .eq('id', photo.id)
          .eq('publication_status', 'published')
          .select('id')
          .maybeSingle();
        if (hideError) throw hideError;
        if (!hiddenPhoto) {
          const { data: latestPhoto, error: latestError } = await db.from('photos')
            .select('publication_status')
            .eq('id', photo.id)
            .maybeSingle();
          if (latestError) throw latestError;
          if (!latestPhoto || latestPhoto.publication_status !== 'hidden') {
            return json(res, 409, { error: 'The photo changed while moderation was in progress. Refresh the queue before retrying.' });
          }
        }
      } else if (photo.publication_status !== 'hidden') {
        return json(res, 409, { error: 'Only a published photo can be hidden. Private drafts remain unchanged; publication is disabled in this test stage.' });
      }
    }

    const resolution = nextStatus === 'reviewing' ? {} : {
      reviewed_by_user_id: PHOTO_GALLERY_OWNER_ID,
      reviewed_at: new Date().toISOString()
    };
    const { data: updatedReport, error: updateError } = await db.from('photo_reports')
      .update({ report_status: nextStatus, ...resolution })
      .eq('id', reportId)
      .eq('report_status', report.report_status)
      .select('id,photo_id,reason,report_status,reviewed_at')
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updatedReport) return json(res, 409, { error: 'The report changed while moderation was in progress. Refresh the queue and try again.' });
    return json(res, 200, { ...updatedReport, test_scope: 'single_operator_private_test' });
  }

  const captionMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/caption$/i);
  if (req.method === 'PATCH' && captionMatch) {
    const photoId = captionMatch[1];
    const body = await readJson(req);
    let caption;
    try {
      caption = normalizePhotoCaption(body.caption);
    } catch (error) {
      return json(res, 400, { error: error.message || 'Invalid photo caption.' });
    }

    const { data: photo, error: photoError } = await db.from('photos')
      .select('id,owner_user_id,publication_status')
      .eq('id', photoId)
      .maybeSingle();
    if (photoError) throw photoError;
    if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID) {
      return json(res, 404, { error: 'Photo not found.' });
    }
    if (photo.publication_status !== 'draft') {
      return json(res, 409, { error: 'Only private draft captions can be edited in this test stage.' });
    }

    const { data: updatedPhoto, error: updateError } = await db.from('photos')
      .update({ caption })
      .eq('id', photoId)
      .eq('owner_user_id', PHOTO_GALLERY_OWNER_ID)
      .eq('publication_status', 'draft')
      .select('id,caption')
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updatedPhoto) {
      return json(res, 409, { error: 'The draft changed while its caption was being edited. Refresh the gallery and try again.' });
    }

    return json(res, 200, {
      updated: true,
      photo_id: photoId,
      caption: updatedPhoto.caption
    });
  }

  const deleteDraftMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})$/i);
  if (req.method === 'DELETE' && deleteDraftMatch) {
    const photoId = deleteDraftMatch[1];
    const { data: photo, error: photoError } = await db.from('photos')
      .select('id,owner_user_id,publication_status')
      .eq('id', photoId)
      .maybeSingle();
    if (photoError) throw photoError;
    if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID) {
      return json(res, 404, { error: 'Photo not found.' });
    }
    if (photo.publication_status !== 'draft') {
      return json(res, 409, { error: 'Only private draft photos can be deleted in this test stage.' });
    }

    const [assetsResult, intentsResult] = await Promise.all([
      db.from('photo_assets')
        .select('photo_id,asset_role,storage_key')
        .eq('photo_id', photoId),
      db.from('photo_upload_intents')
        .select('photo_id,asset_role,storage_key')
        .eq('photo_id', photoId)
    ]);
    if (assetsResult.error) throw assetsResult.error;
    if (intentsResult.error) throw intentsResult.error;

    let storageKeys;
    try {
      storageKeys = collectPrivatePhotoStorageKeys({
        photoId,
        assets: assetsResult.data || [],
        uploadIntents: intentsResult.data || []
      });
    } catch (error) {
      console.error('[photo-gallery-delete] refused unsafe object keys', { photoId, message: error.message });
      return json(res, 409, { error: 'Photo contains an unsafe storage reference. Deletion was blocked for operator review.' });
    }

    // Invalidate any outstanding one-time upload links before removing their objects.
    const { error: invalidateError } = await db.from('photo_upload_intents')
      .update({ consumed_at: new Date().toISOString() })
      .eq('photo_id', photoId)
      .is('consumed_at', null);
    if (invalidateError) throw invalidateError;

    if (storageKeys.length) {
      const { error: storageError } = await supabase.storage
        .from(PHOTO_GALLERY_BUCKET)
        .remove(storageKeys);
      if (storageError) {
        console.error('[photo-gallery-delete] private storage cleanup failed', { photoId, error: storageError });
        return json(res, 502, { error: 'Private files could not be removed. The draft record was kept; retry deletion later.' });
      }
    }

    const { data: deletedPhoto, error: deleteError } = await db.from('photos')
      .delete()
      .eq('id', photoId)
      .eq('owner_user_id', PHOTO_GALLERY_OWNER_ID)
      .eq('publication_status', 'draft')
      .select('id')
      .maybeSingle();
    if (deleteError) throw deleteError;
    if (!deletedPhoto) {
      return json(res, 409, { error: 'The draft changed while deletion was in progress. Refresh the gallery and review its status.' });
    }

    return json(res, 200, {
      deleted: true,
      photo_id: photoId,
      removed_storage_objects: storageKeys.length
    });
  }

  const reprocessMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/reprocess$/i);
  if (req.method === 'POST' && reprocessMatch) {
    const photoId = reprocessMatch[1];
    const { data: photo, error: photoError } = await db.from('photos')
      .select('id,owner_user_id,photo_type,publication_status')
      .eq('id', photoId)
      .maybeSingle();
    if (photoError) throw photoError;
    if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID) {
      return json(res, 404, { error: 'Photo not found.' });
    }
    if (photo.publication_status !== 'draft') {
      return json(res, 409, { error: 'Only private drafts can be reprocessed.' });
    }
    if (photo.photo_type !== 'ordinary') {
      return json(res, 409, { error: 'Only ordinary photos can be reprocessed in this test stage.' });
    }

    const { data: source, error: sourceError } = await db.from('photo_assets')
      .select('id,photo_id,asset_role,storage_key,mime_type,byte_size')
      .eq('photo_id', photoId)
      .eq('asset_role', 'source')
      .maybeSingle();
    if (sourceError) throw sourceError;
    if (!source || typeof source.storage_key !== 'string' ||
        !source.storage_key.startsWith('source/' + photoId + '/')) {
      return json(res, 404, { error: 'Private source image not found.' });
    }

    const { data: variants, error: variantsError } = await db.from('photo_assets')
      .select('id,asset_role')
      .eq('photo_id', photoId)
      .in('asset_role', ['display', 'thumbnail']);
    if (variantsError) throw variantsError;
    if ((variants || []).length === 2) {
      return json(res, 409, { error: 'Both processed copies already exist. Reprocessing is not needed.' });
    }
    if ((variants || []).length !== 0) {
      return json(res, 409, { error: 'A partial processing result exists. Automatic retry is blocked and requires operator review.' });
    }

    const processing = await processUploadedPhotoOnce(photoId, source.id);
    return json(res, 200, {
      complete: true,
      reprocessed: true,
      processing_status: processing.processing_status,
      exif_removed: processing.exif_removed,
      processed_assets: (processing.processed_assets || []).map(asset => ({
        asset_role: asset.asset_role,
        mime_type: asset.mime_type,
        byte_size: asset.byte_size,
        width_px: asset.width_px,
        height_px: asset.height_px,
        sha256: asset.sha256
      }))
    });
  }

  const sourceMetadataMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/source-metadata-check$/i);
  if (req.method === 'GET' && sourceMetadataMatch) {
    const photoId = sourceMetadataMatch[1];
    const { data: photo, error: photoError } = await db.from('photos')
      .select('id,owner_user_id,photo_type,publication_status')
      .eq('id', photoId)
      .maybeSingle();
    if (photoError) throw photoError;
    if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID) {
      return json(res, 404, { error: 'Photo not found.' });
    }
    if (photo.publication_status !== 'draft') {
      return json(res, 409, { error: 'Source metadata can only be checked for a private draft.' });
    }

    const { data: source, error: sourceError } = await db.from('photo_assets')
      .select('id,photo_id,asset_role,storage_key,mime_type,byte_size')
      .eq('photo_id', photoId)
      .eq('asset_role', 'source')
      .maybeSingle();
    if (sourceError) throw sourceError;
    if (!source || typeof source.storage_key !== 'string' ||
        !source.storage_key.startsWith('source/' + photoId + '/')) {
      return json(res, 404, { error: 'Private source image not found.' });
    }

    const { data: blob, error: downloadError } = await supabase.storage
      .from(PHOTO_GALLERY_BUCKET)
      .download(source.storage_key);
    if (downloadError) throw downloadError;
    if (!blob || typeof blob.arrayBuffer !== 'function') {
      throw Object.assign(new Error('Could not read the private source image.'), { status: 500 });
    }
    const bytes = Buffer.from(await blob.arrayBuffer());
    if (bytes.length !== Number(source.byte_size)) {
      throw Object.assign(new Error('Source image size does not match its database record.'), { status: 422 });
    }

    const inspected = await inspectSourceMetadata(bytes, source.mime_type);
    return json(res, 200, {
      photo_id: photoId,
      source: {
        mime_type: inspected.mimeType,
        byte_size: inspected.byteSize,
        width_px: inspected.width,
        height_px: inspected.height
      },
      metadata: {
        exif_present: inspected.exifPresent,
        gps_parse_succeeded: inspected.gpsParseSucceeded,
        gps_coordinates_present: inspected.gpsCoordinatesPresent,
        iptc_present: inspected.iptcPresent,
        xmp_present: inspected.xmpPresent,
        icc_present: inspected.iccPresent
      },
      privacy: 'GPS coordinates are not returned by this diagnostic endpoint.'
    });
  }

  const privatePreviewAssetMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/private-preview\/(display|thumbnail)$/i);
  if (req.method === 'GET' && privatePreviewAssetMatch) {
    const photoId = privatePreviewAssetMatch[1];
    const role = privatePreviewAssetMatch[2];
    const { data: photo, error: photoError } = await db.from('photos')
      .select('id,owner_user_id,photo_type,publication_status')
      .eq('id', photoId)
      .maybeSingle();
    if (photoError) throw photoError;
    if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID) {
      return json(res, 404, { error: 'Photo not found.' });
    }
    if (photo.photo_type !== 'ordinary' || photo.publication_status !== 'draft') {
      return json(res, 409, { error: 'Private preview is available only for ordinary draft photos.' });
    }

    const { data: asset, error: assetError } = await db.from('photo_assets')
      .select('id,photo_id,asset_role,storage_key,mime_type,byte_size,width_px,height_px,sha256')
      .eq('photo_id', photoId)
      .eq('asset_role', role)
      .maybeSingle();
    if (assetError) throw assetError;
    if (!asset) return json(res, 404, { error: 'Processed preview asset not found.' });

    const inspected = await inspectStoredVariant(asset, photoId, role);
    if (!inspected.ok) {
      const { bytes, ...summary } = inspected;
      return json(res, 409, { ok: false, error: 'Stored image verification failed.', checks: summary });
    }
    res.writeHead(200, {
      'content-type': 'image/webp',
      'content-length': inspected.bytes.length,
      'cache-control': 'private, no-store, max-age=0',
      'pragma': 'no-cache',
      'x-content-type-options': 'nosniff',
      'content-disposition': 'inline; filename="szlakownik-preview.webp"',
      'cross-origin-resource-policy': 'same-origin'
    });
    return res.end(inspected.bytes);
  }

  const privatePreviewMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/private-preview$/i);
  if (req.method === 'GET' && privatePreviewMatch) {
    const photoId = privatePreviewMatch[1];
    const { data: photo, error: photoError } = await db.from('photos')
      .select('id,owner_user_id,photo_type,publication_status')
      .eq('id', photoId)
      .maybeSingle();
    if (photoError) throw photoError;
    if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID) {
      return json(res, 404, { error: 'Photo not found.' });
    }
    if (photo.photo_type !== 'ordinary' || photo.publication_status !== 'draft') {
      return json(res, 409, { error: 'Private preview is available only for ordinary draft photos.' });
    }

    const { data: assets, error: assetsError } = await db.from('photo_assets')
      .select('id,photo_id,asset_role,storage_key,mime_type,byte_size,width_px,height_px,sha256')
      .eq('photo_id', photoId)
      .in('asset_role', ['display', 'thumbnail']);
    if (assetsError) throw assetsError;
    const displayAsset = (assets || []).find(asset => asset.asset_role === 'display');
    const thumbnailAsset = (assets || []).find(asset => asset.asset_role === 'thumbnail');
    if (!displayAsset || !thumbnailAsset) {
      return json(res, 409, { ok: false, error: 'Processed display and thumbnail assets are not both available.' });
    }

    const [displayCheck, thumbnailCheck] = await Promise.all([
      inspectStoredVariant(displayAsset, photoId, 'display'),
      inspectStoredVariant(thumbnailAsset, photoId, 'thumbnail')
    ]);
    const { bytes: displayBytes, ...displaySummary } = displayCheck;
    const { bytes: thumbnailBytes, ...thumbnailSummary } = thumbnailCheck;
    const checks = { display: displaySummary, thumbnail: thumbnailSummary };
    if (!displayCheck.ok || !thumbnailCheck.ok) {
      return json(res, 409, { ok: false, error: 'Stored image verification failed.', checks });
    }

    return json(res, 200, {
      ok: true,
      photo_id: photoId,
      publication_status: 'draft',
      checks: { display: displaySummary, thumbnail: thumbnailSummary }
    });
  }

  if (req.method === 'GET' && path === '/v1/photos/nearby') {
    const lat = Number(url.searchParams.get('lat'));
    const lng = Number(url.searchParams.get('lng'));
    const radius = Number(url.searchParams.get('radius_m') || 5000);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180 ||
        !Number.isInteger(radius) || radius < 100 || radius > 100000) {
      return json(res, 400, { error: 'Invalid coordinates or radius.' });
    }
    const { data, error } = await db.rpc('photos_nearby', {
      p_latitude: lat, p_longitude: lng, p_radius_m: radius
    });
    if (error) throw error;
    return json(res, 200, { items: data || [] });
  }

  if (req.method === 'POST' && path === '/v1/photos') {
    const body = await readJson(req);
    if (body.capture_mode !== 'pedestrian') return json(res, 400, { error: 'Photos can only be captured in pedestrian mode.' });
    const point = validPoint(body.location);
    if (!['navigation-gps-before-camera', 'navigation-gps-gallery-confirmed'].includes(body.location_source)) {
      return json(res, 400, { error: 'Unsupported GPS source.' });
    }
    const photoType = body.photo_type || 'ordinary';
    if (!['ordinary', 'panorama_360'].includes(photoType)) return json(res, 400, { error: 'Unsupported photo type.' });
    const caption = String(body.caption || '').trim();
    if (caption.length > 240) return json(res, 400, { error: 'Caption cannot exceed 240 characters.' });
    const accuracy = body.gps_accuracy_m == null ? null : Number(body.gps_accuracy_m);
    if (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0)) return json(res, 400, { error: 'Invalid GPS accuracy.' });
    const route = routeFields(body.route_context);
    const insert = {
      owner_user_id: PHOTO_GALLERY_OWNER_ID,
      photo_type: photoType,
      publication_status: 'draft',
      quality_review_status: photoType === 'ordinary' ? 'not_required' : 'pending_author',
      caption,
      location: `SRID=4326;POINT(${point.longitude} ${point.latitude})`,
      gps_accuracy_m: accuracy,
      capture_mode: 'pedestrian',
      location_source: body.location_source,
      captured_at: body.captured_at || null,
      ...route
    };
    const { data, error } = await db.from('photos').insert(insert).select('id,photo_type,publication_status,quality_review_status,created_at').single();
    if (error) throw error;
    return json(res, 201, data);
  }

  const intentMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/upload-intents$/i);
  if (req.method === 'POST' && intentMatch) {
    if (!apiBase) return json(res, 503, { error: 'Upload URL is not configured yet.' });
    const body = await readJson(req);
    const photoId = intentMatch[1];
    const { data: photo, error: photoError } = await db.from('photos')
      .select('id,owner_user_id,publication_status').eq('id', photoId).maybeSingle();
    if (photoError) throw photoError;
    if (!photo || photo.owner_user_id !== PHOTO_GALLERY_OWNER_ID || photo.publication_status !== 'draft') {
      return json(res, 404, { error: 'Draft photo not found.' });
    }
    const mime = String(body.mime_type || '').toLowerCase();
    const size = Number(body.byte_size);
    if (!ALLOWED_MIME.has(mime) || !Number.isSafeInteger(size) || size <= 0 || size > MAX_BODY_BYTES) {
      return json(res, 400, { error: 'Only JPEG, PNG or WebP images up to 50 MB are accepted.' });
    }
    if ((body.asset_role || 'source') !== 'source') return json(res, 400, { error: 'Only private source uploads are enabled in this test stage.' });
    const assetId = randomUUID();
    const token = randomBytes(32).toString('base64url');
    const storageKey = `source/${photoId}/${assetId}`;
    const { error } = await db.from('photo_upload_intents').insert({
      photo_id: photoId, asset_id: assetId, token_hash: sha256(token),
      storage_key: storageKey, asset_role: 'source', mime_type: mime,
      byte_size: size, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
    });
    if (error) throw error;
    return json(res, 201, {
      asset_id: assetId,
      upload_url: new URL(`v1/uploads/${token}`, apiBase).toString(),
      method: 'PUT',
      headers: { 'Content-Type': mime },
      expires_in: 600
    });
  }

  const uploadMatch = path.match(/^\/v1\/uploads\/([A-Za-z0-9_-]{30,})$/);
  if (req.method === 'PUT' && uploadMatch) {
    const token = uploadMatch[1];
    const { data: intent, error } = await db.from('photo_upload_intents').select('*')
      .eq('token_hash', sha256(token)).is('consumed_at', null).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (error) throw error;
    if (!intent) return json(res, 404, { error: 'Upload link is invalid, expired or already used.' });
    const mime = String(req.headers['content-type'] || '').split(';')[0].toLowerCase();
    const declaredLength = Number(req.headers['content-length'] || 0);
    if (mime !== intent.mime_type || declaredLength !== Number(intent.byte_size)) {
      return json(res, 400, { error: 'Upload type or size does not match the upload intent.' });
    }
    const bytes = await readBody(req, MAX_BODY_BYTES);
    if (bytes.length !== Number(intent.byte_size)) return json(res, 400, { error: 'Uploaded file size mismatch.' });
    const { error: storageError } = await supabase.storage.from(PHOTO_GALLERY_BUCKET)
      .upload(intent.storage_key, bytes, { contentType: mime, upsert: false });
    if (storageError) throw storageError;
    const { error: assetError } = await db.from('photo_assets').insert({
      id: intent.asset_id, photo_id: intent.photo_id, asset_role: 'source',
      storage_key: intent.storage_key, mime_type: mime, byte_size: bytes.length
    });
    if (assetError) {
      await supabase.storage.from(PHOTO_GALLERY_BUCKET).remove([intent.storage_key]);
      throw assetError;
    }
    const { error: consumeError } = await db.from('photo_upload_intents')
      .update({ consumed_at: new Date().toISOString() }).eq('id', intent.id).is('consumed_at', null);
    if (consumeError) throw consumeError;
    return json(res, 201, { uploaded: true, asset_id: intent.asset_id });
  }

  const completeMatch = path.match(/^\/v1\/photos\/([0-9a-f-]{36})\/assets\/([0-9a-f-]{36})\/complete$/i);
  if (req.method === 'POST' && completeMatch) {
    const { data, error } = await db.from('photo_assets')
      .select('id,photo_id,asset_role,mime_type,byte_size')
      .eq('id', completeMatch[2])
      .eq('photo_id', completeMatch[1])
      .maybeSingle();
    if (error) throw error;
    if (!data || data.asset_role !== 'source') {
      return json(res, 404, { error: 'Uploaded source asset not found.' });
    }

    const processing = await processUploadedPhotoOnce(completeMatch[1], completeMatch[2]);
    return json(res, 200, {
      complete: true,
      asset: data,
      processing_status: processing.processing_status,
      exif_removed: processing.exif_removed,
      source: processing.source || null,
      processed_assets: processing.processed_assets || []
    });
  }

  if (/^\/v1\/photos\/[0-9a-f-]+\/publish$/i.test(path)) {
    return json(res, 409, { error: 'Publishing remains disabled during private testing. Processed assets are still private and no public photo delivery is enabled.' });
  }
  return json(res, 404, { error: 'Not found.' });
}

const server = createServer((req, res) => {
  handle(req, res).catch(error => {
    const status = Number(error.status) || 500;
    if (status >= 500) console.error('[photo-gallery-api]', error);
    if (!res.headersSent) json(res, status, { error: status >= 500 ? 'Internal server error.' : error.message });
    else res.destroy();
  });
});
server.listen(PORT, '0.0.0.0', async () => {
  try {
    await ensureOwner();
    console.log(`Szlakownik photo gallery API listening on ${PORT}`);
  } catch (error) {
    console.error('Could not initialize the private operator:', error);
    process.exitCode = 1;
    server.close();
  }
});
