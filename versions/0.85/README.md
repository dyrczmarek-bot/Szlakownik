# Szlakownik 0.85 — zweryfikowany prywatny podgląd zdjęć

## Zakres

Rozszerza wyłącznie prywatny backend galerii. Nie zmienia PWA, mapy, nawigacji, routingu ani lokalnego zapisu zdjęć.

## Zmiany

- Dodano funkcję ponownej inspekcji gotowych wariantów obrazu na podstawie bajtów pobranych z prywatnego Supabase Storage.
- Kontrola sprawdza rzeczywisty format WebP, wymiary, rozmiar, zgodność SHA-256 oraz brak EXIF, IPTC, XMP i ICC.
- Dodano GET /v1/photos/{photoId}/private-preview, dostępny wyłącznie z tokenem operatora.
- Endpoint działa tylko dla zwykłego zdjęcia w statusie draft, którego właścicielem jest skonfigurowany operator.
- Endpoint nigdy nie udostępnia oryginału source; tworzy wyłącznie tymczasowe podpisane adresy do wariantów display i thumbnail po przejściu wszystkich kontroli.
- Linki podglądu wygasają po 180 sekundach.
- Dodano ekran /operator-preview, który przyjmuje UUID zdjęcia i token lokalnie, nie zapisuje tokenu i pokazuje wyłącznie sprawdzone kopie.
- Dodano testy inspekcji metadanych źródła i wariantów.

## Granice i bezpieczeństwo

- Oryginał pozostaje niezmieniony i prywatny; może zawierać EXIF/GPS.
- Kopie pochodne pozostają w prywatnym buckecie. Podpisany link jest krótkotrwałym adresem typu bearer — nie należy go udostępniać.
- Nie zmieniono polityk Storage ani RLS.
- Nie dodano migracji SQL.
- Nie ma publicznej galerii, stałych publicznych URL-i ani publikacji zdjęć.
- Panorama 360° pozostaje wyłączona.
- Model nadal jest prywatnym testem single-operator, nie gotowym rozwiązaniem wieloużytkownikowym.

## Testy

- Testy jednostkowe procesu i inspekcji obrazu są uruchamiane przez GitHub Actions.
- Test rzeczywisty wymaga wdrożenia backendu, wejścia na /operator-preview i sprawdzenia istniejącego zdjęcia testowego.
