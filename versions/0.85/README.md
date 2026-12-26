# Szlakownik 0.85 — zweryfikowany prywatny podgląd zdjęć

## Zakres

Rozszerza wyłącznie prywatny backend galerii. Nie zmienia PWA, mapy, nawigacji, routingu ani lokalnego zapisu zdjęć.

## Zmiany

- Dodano funkcję ponownej inspekcji gotowych wariantów obrazu na podstawie bajtów pobranych z prywatnego Supabase Storage.
- Kontrola sprawdza rzeczywisty format WebP, wymiary, rozmiar, zgodność SHA-256 oraz brak EXIF, IPTC, XMP i ICC.
- Dodano ekran /operator-preview, który przyjmuje UUID zdjęcia i token operatora lokalnie, nie zapisuje tokenu i pokazuje wyłącznie sprawdzone kopie.
- Dodano uwierzytelniony endpoint GET /v1/photos/{photoId}/private-preview, dostępny wyłącznie dla zwykłego szkicu należącego do skonfigurowanego operatora.
- Dodano uwierzytelnione endpointy GET /v1/photos/{photoId}/private-preview/display i /thumbnail; zwracają wyłącznie zweryfikowane bajty WebP.
- Odpowiedzi obrazów mają Cache-Control: private, no-store; po stronie przeglądarki wykorzystywane są wyłącznie tymczasowe Blob URL-e w pamięci karty.
- Oryginał source nigdy nie jest wysyłany przez podgląd ani udostępniany przez URL.
- Prywatne warianty WebP są zapisywane z zerowym wiekiem cache.
- Dodano testy inspekcji metadanych źródła i wariantów.

## Granice i bezpieczeństwo

- Oryginał pozostaje niezmieniony i prywatny; może zawierać EXIF/GPS.
- Kopie pochodne pozostają w prywatnym buckecie.
- Nie ma podpisanych ani udostępnialnych URL-i podglądu.
- Nie zmieniono RLS, polityk Storage ani widoczności bucketa.
- Nie dodano migracji SQL.
- Nie ma publicznej galerii ani publikacji zdjęć.
- Panorama 360° pozostaje wyłączona.
- Model nadal jest prywatnym testem single-operator, nie gotowym rozwiązaniem wieloużytkownikowym.

## Testy

- Testy jednostkowe procesu i inspekcji obrazu są uruchamiane przez GitHub Actions.
- Test rzeczywisty wymaga wdrożenia backendu, wejścia na /operator-preview i sprawdzenia istniejącego zdjęcia testowego.
