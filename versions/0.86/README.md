# Szlakownik 0.86 — prywatna galeria szkiców

## Zakres

Pierwszy użyteczny widok galerii dla kontrolowanych testów prywatnych. Działa wyłącznie w backendzie operatora; nie zmienia PWA, mapy, nawigacji, routingu ani lokalnego zapisu zdjęć.

## Zmiany

- Dodano stronę /operator-gallery z listą maksymalnie 100 szkiców przypisanych do skonfigurowanego operatora.
- Dla zdjęć z gotowymi wariantami strona pobiera miniaturę i pełną kopię WebP przez uwierzytelnione endpointy.
- Starsze szkice bez wariantów są widoczne na liście jako oczekujące na przetworzenie.
- Token jest trzymany tylko w pamięci karty, pole wejściowe jest czyszczone, a Blob URL-e są odwoływane przy odłączeniu lub zamknięciu strony.
- Lista nie zwraca dokładnych współrzędnych GPS, storage_key ani oryginalnego pliku.
- Dodano diagnostyczny endpoint źródłowych metadanych. Sprawdza EXIF, GPS, IPTC, XMP i ICC, ale zwraca tylko flagi obecności; same współrzędne GPS nigdy nie są zwracane.
- Diagnostyka pobiera oryginał wyłącznie po stronie serwera z prywatnego bucketa; przeglądarka nie otrzymuje oryginału.
- Dodano testy wykrywania rzeczywistych współrzędnych GPS zapisanych w EXIF JPEG.

## Granice i bezpieczeństwo

- Galeria jest wyłącznie dla jednego operatora i szkiców w statusie draft.
- Nie ma publikacji, udostępniania, usuwania, raportowania ani moderacji.
- Nie zmieniono RLS, polityk Storage ani widoczności bucketa.
- Nie dodano migracji SQL.
- Nie włączono dostępu wieloużytkownikowego ani publicznej galerii.
- Panorama 360° pozostaje nieobsługiwana w podglądzie.

## Testy

- GitHub Actions sprawdza składnię serwera, parser metadanych i testy obrazu.
- Po pozytywnym CI potrzebne jest wdrożenie backendu i test z przeglądarki na Render.
- Test źródłowego GPS nie powinien ujawniać współrzędnych; wynik ma jedynie potwierdzić obecność lub brak tagów.
