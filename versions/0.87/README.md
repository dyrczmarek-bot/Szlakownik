# Szlakownik 0.87 — weryfikacja bezpiecznych kopii galerii

## Cel
Umożliwić operatorowi sprawdzenie, czy dwie pochodne kopie zdjęcia (display i thumbnail) zapisane w prywatnym Supabase Storage są zgodne z rekordami i pozbawione metadanych.

## Zmiany
- W galerii `/operator-gallery` dodano przycisk „Sprawdź kopie WebP” dla zwykłych szkiców, które mają przygotowane obie kopie.
- Przycisk wywołuje istniejący endpoint `GET /v1/photos/{photoId}/private-preview`.
- Backend pobiera obie kopie bezpośrednio z prywatnego bucketa i sprawdza format WebP, rozmiar, wymiary, SHA-256 oraz brak EXIF, IPTC, XMP i ICC.
- Wynik pokazuje osobno status kopii display i thumbnail oraz poszczególne kontrole.
- Oryginał, współrzędne GPS i ścieżki obiektów nie są zwracane do przeglądarki.
- Szkice bez obu kopii są opisane jako oczekujące na przetworzenie; nie otrzymują pozytywnego wyniku.

## Granice
- Nadal prywatny test single-operator.
- Bez publikacji, udostępniania, usuwania, raportowania, moderacji i obsługi panoram 360°.
- Bez migracji SQL i zmian w Supabase RLS, Storage, buckecie lub sekretach.
- Bez zmian w PWA, mapie, nawigacji, routingu i lokalnym zapisie zdjęć.

## Testy
- Test parsuje JavaScript z HTML po wyrenderowaniu template literal, aby wychwycić problemy z escapowaniem.
- Test sprawdza obecność kontroli kopii WebP i wywołania prywatnego endpointu.
- Pełna kontrola danych produkcyjnych odbywa się dopiero po wdrożeniu i uruchomieniu przycisku w prywatnej galerii.