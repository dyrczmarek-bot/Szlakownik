# Prywatny podgląd prototypu panoramy 360° (Render)

Ten serwis służy wyłącznie do testu aparatu w prototypie SZ-075 v0.88. Nie jest serwisem produkcyjnym i nie łączy się z bazą danych. Nie zmieniaj istniejącego serwisu Render „Szlakownik”.

## Dlaczego osobny serwis

Repozytorium GitHub jest publiczne, więc podgląd gałęzi przez zwykły GitHub Pages nie byłby prywatny. Ten serwer wymaga HTTP Basic Auth i udostępnia tylko statyczne pliki aplikacji. Nie udostępnia katalogu backendu, testów, dokumentacji ani konfiguracji GitHub.

## Ustawienia nowego serwisu

W Render utwórz nowy **Web Service** z repozytorium `dyrczmarek-bot/Szlakownik`.

- Name: `szlakownik-panorama-preview`
- Branch: `feat/panorama-360-guided-capture-v0.88`
- Runtime: Node
- Root Directory: pozostaw puste
- Build Command: `node --check preview-server.mjs`
- Start Command: `node preview-server.mjs`
- Health Check Path: `/health`

Dodaj zmienne środowiskowe:

- `PREVIEW_USERNAME`: `szlakownik-test`
- `PREVIEW_PASSWORD`: wygeneruj własne, unikalne hasło o długości co najmniej 20 znaków. Nie wpisuj go do repozytorium i nie wysyłaj w czacie.

Render automatycznie ustawi `PORT`. Nie ustawiaj żadnych zmiennych Supabase, operator tokenów ani kluczy API. Ten podgląd nie potrzebuje ich.

## Test na telefonie

Po wdrożeniu otwórz HTTPS URL nowego serwisu w Chrome. Przeglądarka poprosi o nazwę użytkownika i hasło HTTP Basic Auth. Wpisz je bezpośrednio w Chrome.

Aparat wymaga HTTPS i zgody Chrome na korzystanie z kamery. Testuj tylko aparat oraz lokalny zapis 38 klatek. Ujęcia pozostają w oddzielnej bazie IndexedDB na telefonie; nie są wysyłane do Render ani Supabase.

## Zasady bezpieczeństwa

- Nie dodawaj tego serwisu do istniejącej produkcyjnej usługi.
- Nie ustawiaj żadnych tokenów operatora, Supabase ani kluczy.
- Nie udostępniaj hasła do podglądu.
- Nie zmieniaj ustawień ani danych obecnej galerii.
- Po zakończeniu testów usuń osobny serwis preview w Render.
