# Galeria zdjęć Szlakownika — architektura i pierwszy fundament

## Cel

Zdjęcia mają być dodawane wyłącznie w aktywnej nawigacji pieszej, z pozycją GPS i możliwością przypisania do przebiegu szlaku. Opublikowane fotografie mają być widoczne na mapie i dla innych turystów. Autor może usunąć własne zdjęcie, a użytkownicy mogą zgłaszać materiały do moderacji.

Zwykłe fotografie mogą być publikowane bez ręcznej akceptacji moderatora. Panorama 360° wymaga wcześniejszego złożenia pełnej sfery, podglądu przez autora i jego wyraźnej akceptacji. Autor musi móc poprawić wybrane ujęcia lub powtórzyć całą panoramę.

## Granice obecnego etapu

- Aktualne zdjęcia z wersji 0.80–0.81 pozostają lokalnymi szkicami IndexedDB na telefonie.
- Nowy klient API i migracja SQL są przygotowaniem architektury. Nie są jeszcze podłączone do ekranu aparatu.
- Nie utworzono projektu Supabase, konta w chmurze, tabel ani magazynu zdjęć.
- Nie ma jeszcze logowania, synchronizacji, publicznej galerii ani publikowania zdjęć.
- Ten etap nie zmienia routingu, GPS ani nawigacji.

## Zalecana architektura

1. **PWA Szlakownika** — przechwytuje zdjęcie, opis i lokalizację, pokazuje podgląd oraz komunikuje się wyłącznie z API Szlakownika.
2. **API Szlakownika** — weryfikuje użytkownika, tryb pieszy, uprawnienia właściciela, limity, status publikacji i zgłoszenia. API nie jest związane z jednym dostawcą hostingu.
3. **Warstwa tożsamości** — mapuje identyfikator logowania z dowolnego dostawcy na własny identyfikator użytkownika Szlakownika. Nie zapisujemy sekretów dostawcy w repozytorium ani w aplikacji.
4. **PostgreSQL + PostGIS** — przechowuje użytkowników, metadane fotografii, punkt GPS, odniesienie do szlaku, status publikacji, pliki pochodne i zgłoszenia. Nie przechowuje samych plików zdjęć.
5. **Magazyn obiektowy S3-compatible** — przechowuje oryginał oraz wygenerowane warianty zdjęcia. W bazie zapisujemy logiczny klucz obiektu, nie stały adres URL dostawcy.
6. **Procesor mediów** — po przesłaniu sprawdza typ i rozmiar, usuwa metadane EXIF z publicznych kopii, tworzy mniejszy obraz do wyświetlania i miniaturę. Oryginał pozostaje prywatny zgodnie z przyjętą polityką przechowywania.
7. **Moderacja** — zgłoszenie może ukryć fotografię do weryfikacji. Zwykłe zdjęcie nie czeka na ręczną akceptację moderatora przed pierwszą publikacją.

Supabase może być pierwszym dostawcą testowym, ale wyłącznie za adapterami API, bazy i magazynu. Docelowy serwer powinien móc korzystać ze zwykłego PostgreSQL/PostGIS oraz magazynu zgodnego z S3 bez zmiany formatu danych i logiki ekranu.

## Model danych

- **app_users** — własny identyfikator użytkownika Szlakownika.
- **user_identities** — powiązanie użytkownika z zewnętrznym systemem logowania. Dzięki temu zmiana dostawcy logowania nie zmienia właściciela zdjęć.
- **photos** — typ zdjęcia, autor, podpis do 240 znaków, pozycja GPS, dokładność, źródło lokalizacji, czas wykonania, kontekst szlaku oraz status publikacji i kontroli jakości.
- **photo_assets** — logiczne pliki: źródło, obraz do wyświetlania, miniatura oraz składniki panoramy. Rekord nie przechowuje URL dostawcy.
- **photo_quality_reviews** i **photo_quality_review_items** — historia akceptacji panoramy przez autora oraz decyzja, które ujęcia przyjąć, a które powtórzyć.
- **photo_reports** — zgłoszenia i stan ich rozpatrzenia.

Współrzędne przechowujemy jako punkt WGS84 w PostGIS. API przelicza parę latitude/longitude na punkt z kolejnością długość, szerokość geograficzna. Odniesienie do trasy jest na tym etapie luźnym identyfikatorem i migawką nazwy: obecny planer PWA nie ma jeszcze wspólnej tabeli trwałych szlaków, dlatego migracja nie zakłada takiej tabeli ani nie tworzy fikcyjnych identyfikatorów.

### Statusy i zasady publikacji

- Zwykłe zdjęcie: szkic → publikacja po zakończeniu wysyłania. Nie wymaga ręcznej akceptacji moderatora.
- Panorama 360°: szkic → oczekuje na kontrolę autora → autor zatwierdza albo wskazuje ujęcia do poprawy. Baza blokuje publikację panoramy bez statusu zatwierdzonego przez autora.
- Każde opublikowane zdjęcie może później zostać ukryte po wiarygodnym zgłoszeniu lub działaniu moderatora.
- Usunięcie przez autora natychmiast ukrywa zdjęcie; usunięcie obiektów z magazynu może być wykonywane przez kolejkę porządkową.

## Kontrakt API

Klient w services/photo-gallery-client.mjs jest cienkim, niezależnym od dostawcy adapterem REST. Oczekuje API pod ścieżką /v1:

- GET /photos/nearby — opublikowane zdjęcia w pobliżu GPS lub związane z trasą.
- POST /photos — utworzenie szkicu zdjęcia.
- POST /photos/{id}/upload-intents — uzyskanie krótkotrwałego, podpisanego adresu wysyłki.
- PUT pod adresem zwróconym przez API — bezpośrednia wysyłka pliku do magazynu obiektowego.
- POST /photos/{id}/assets/{assetId}/complete — potwierdzenie zakończenia wysyłki i uruchomienie przetwarzania.
- POST /photos/{id}/quality-review — decyzja autora o jakości panoramy i wskazanie ujęć do zachowania lub ponowienia.
- POST /photos/{id}/publish — publikacja po spełnieniu warunków.
- DELETE /photos/{id} — usunięcie własnego zdjęcia.
- POST /photos/{id}/reports — zgłoszenie fotografii (w obecnym teście wyłącznie przez operatora).
- GET /operator/reports — prywatna kolejka zgłoszeń moderatora.
- PATCH /operator/reports/{id} — zmiana stanu zgłoszenia; decyzja actioned ukrywa wyłącznie zdjęcie już opublikowane.

Klient zawiera metodę reportPhoto, a backend v0.92 implementuje prywatną symulację zgłoszeń i kolejkę moderatora dla jednego operatora. Nie jest to jeszcze wieloużytkownikowe zgłaszanie: reporter_user_id pochodzi z PHOTO_GALLERY_OWNER_ID, a wszystkie trasy API wymagają tokenu operatora. Publikacja nadal zwraca HTTP 409. Przed podłączeniem publicznego przycisku zgłoszenia potrzebne są SZ-074: logowanie, autoryzacja właściciela/reporta, ograniczenia antyspamowe i role moderatora.

## Bezpieczeństwo i prywatność

- Przeglądarka nie łączy się bezpośrednio z bazą danych i nie dostaje klucza administracyjnego.
- Token dostępu jest przekazywany klientowi przez adapter logowania; nie jest zapisywany w kodzie ani w localStorage przez ten moduł.
- Oryginały zdjęć powinny być prywatne. Publiczne mogą być wyłącznie przetworzone kopie dla zdjęć opublikowanych.
- Publiczne warianty powinny mieć usunięte EXIF, w tym potencjalne dane GPS i model urządzenia. Pozycja mapowa jest przechowywana oddzielnie i udostępniana zgodnie z widocznością zdjęcia.
- Serwer ponownie sprawdza typ pliku, rozmiar, uprawnienia, tryb pieszy i poprawność współrzędnych; kontrola w JavaScript nie jest zabezpieczeniem.
- Potrzebne będą limity wysyłania, ochrona przed spamem, kopie zapasowe, polityka retencji i procedura usuwania danych użytkownika.
- Przed publicznym uruchomieniem należy przygotować politykę prywatności, podstawę przetwarzania danych lokalizacyjnych i zasady moderacji.

## Etapy wdrożenia

1. **Fundament (ten etap):** model danych, kontrakt API, niezależny klient REST i testy walidacji.
2. **Prywatny backend testowy:** uruchomienie PostgreSQL/PostGIS i prywatnego magazynu w środowisku testowym; bez publicznego katalogu.
3. **Logowanie i prywatne wysyłanie:** połączenie jednego testowego konta, przesłanie własnego zdjęcia i kontrola usuwania.
4. **Galeria zwykłych zdjęć:** miniatury, widoczność na mapie i wzdłuż trasy, publikacja bez ręcznej moderacji oraz zgłoszenia.
5. **Panoramy 360°:** przechwytywanie ujęć, składanie sfery, podgląd, poprawianie wybranych ujęć i obowiązkowa akceptacja autora.
6. **Przygotowanie produkcyjne:** testy obciążenia, kopie zapasowe, bezpieczeństwo, RODO, koszty, monitoring i dopiero potem decyzja o publicznym uruchomieniu.
