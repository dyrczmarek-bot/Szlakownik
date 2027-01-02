# Bezpieczna integracja pieszych szlaków z nawigacją i zdjęciami

Ten dokument wyznacza granice zmian dla modułu pieszych szlaków. Celem jest dodanie danych i przejść między relacjami OSM bez ryzyka naruszenia istniejącej nawigacji, aparatu, galerii lub lokalnych szkiców.

## Stan istniejącej aplikacji — baza, której nie nadpisujemy

W PWA na gałęzi `main` (0.87) działają już:
- planer i aktywna nawigacja GPS z trybem pełnoekranowym;
- przycisk „Dodaj zdjęcie z trasy”, widoczny wyłącznie przy aktywnej nawigacji pieszej planera i po uzyskaniu pozycji GPS;
- aparat systemowy i wybór zdjęcia z galerii;
- lokalne szkice w osobnej bazie IndexedDB `szlakownik_trail_photos_v1`;
- wysyłanie prywatnych szkiców do istniejącego API galerii — bez publicznej publikacji.

Przy robieniu zdjęcia aplikacja zapamiętuje współrzędne, dokładność GPS, czas i źródło lokalizacji. Klient galerii już obsługuje opcjonalne `routeContext` i wysyła je jako `route_context`. Obecny przepływ PWA przekazuje jednak `null`, więc zdjęcie ma lokalizację, lecz nie jest jeszcze powiązane z konkretną relacją szlaku. Nie należy udawać, że to powiązanie już istnieje.

## Zakres PR #117

PR #117 jest etapem backendowego pilota i prywatnego podglądu:
- osobna strona `/trails-preview` i własne pliki modułu przeglądarkowego;
- endpoint tylko dla operatora, ograniczony do danych w oknie Świdnica i okolice;
- lokalny snapshot OSM; bez zapytań do Overpass/BBBike podczas przeglądania;
- bez zmian w PWA `index.html`, Service Workerze, `services/photo-gallery-client.mjs`, galerii, aparacie, Supabase lub bazie zdjęć;
- brak zmian w głównej gałęzi `main` i brak wdrożenia w ramach tego PR.

## Bezpiecznik wdrożeniowy

Podgląd nowych szlaków wymaga zmiennej środowiskowej:

- `TRAILS_PREVIEW_ENABLED` — domyślnie wyłączona; moduł jest aktywny wyłącznie przy dokładnej wartości `true`.
- Gdy flaga jest wyłączona, nowe endpointy podglądu zwracają 404.
- Przy wyłączonej fladze serwer nie wczytuje ani nie rozpakowuje snapshotu.
- Przy włączonej fladze loader sprawdza regularny plik, limit 12 MiB gzip i limit 35 MiB po rozpakowaniu, schemat, źródło, licencję i atrybucję.
- Brak, uszkodzenie, nieobsługiwany schemat lub przekroczenie limitu wyłącza wyłącznie podgląd szlaków (503). Nie może przerwać uruchamiania API galerii.
- Flagi nie należy włączać na istniejącej usłudze Render przed sprawdzeniem stanu galerii po wdrożeniu kodu z flagą wyłączoną.

Nie tworzymy drugiej usługi Render. Nie przełączamy gałęzi usługi ani nie wdrażamy bez odrębnej decyzji i kontroli.

## Zasady przyszłej integracji z PWA

Integracja z główną aplikacją musi powstać w osobnym PR opartym bezpośrednio na `main`, po sprawdzeniu prywatnego podglądu backendu.

1. Warstwa szlaków musi być osobną warstwą Leaflet i osobnym modułem/adapterem. Nie może nadpisywać istniejącej `routeLine`, `routeGeometry`, punktów planera ani wytycznych manewrów.
2. Nowy tryb szlakowy musi mieć własny stan sesji i jednoznaczne wejście/wyjście. Nie może zmieniać ani czyścić aktywnej sesji istniejącego planera. Nie może przejmować jego GPS watch bez jawnego, przetestowanego przekazania.
3. Najpierw należy testować mapę, wybór relacji, wspólne węzły i ścieżkę grafową. Prowadzenie GPS po szlaku jest osobnym etapem i nie może udawać instrukcji manewrowych, jeśli ich nie wyznaczono.
4. Zdjęcia pozostają obsługiwane przez istniejący aparat i galerię. Dopiero gdy aktywna jest konkretna relacja lub zestaw relacji OSM, można przekazać opcjonalny `routeContext` typu `public_trail`. W trybie zwykłego planera i dla starych szkiców wartość nadal pozostaje `null`.
5. Powiązanie zdjęcia z trasą musi być dodatkowymi metadanymi. Nie wolno zmieniać istniejącego sposobu zapisu pliku, GPS, dokładności, czasu, lokalnego szkicu ani etapów bezpiecznej wysyłki.
6. Nie wolno zmieniać istniejącej bazy IndexedDB, usuwać ani migrować szkiców zdjęć ani zmieniać prywatności/publication status zdjęć w ramach integracji szlaków.
7. Funkcję można wyłączyć jedną flagą. Przy wyłączeniu PWA zachowuje dotychczasowe zachowanie, a planer, GPS, głos, aparat i galeria działają bez nowego modułu.

## Minimalny plan regresji przed wdrożeniem

- Testy backendu i parsera OSM przechodzą na dokładnym head PR.
- Test loadera: plik brakujący, uszkodzony, zły schemat, zbyt duży gzip i zbyt duży JSON.
- Test kontraktu endpointu: flaga wyłączona = brak dostępu; flaga włączona = tylko operator i granice pilota.
- Testy PWA: planowanie piesze, nawigacja, głos, zatrzymanie/wznowienie GPS i przełączenie mapy nie zmieniają się.
- Testy aparatu: zdjęcie z nawigacji, dokładność GPS, zapis lokalny, lista szkiców, ponowienie wysyłki i zachowanie szkicu po błędzie.
- Test wstecznej zgodności: stare szkice bez `routeContext` nadal otwierają się, edytują, usuwają i wysyłają z `route_context: null`.
- Dopiero po tych testach osobny prywatny test na telefonie. Bez publicznego włączenia i bez publikacji zdjęć.

