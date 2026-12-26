# Szlakownik 0.84 — prywatne przetwarzanie zwykłych zdjęć

## Zakres

Ta wersja rozszerza wyłącznie prywatny backend galerii działający z gałęzi `security/photo-gallery-private-test`. Nie zmienia aplikacji PWA, mapy, nawigacji, routingu ani lokalnego zapisu zdjęć.

## Zmiany

- Dodano `sharp` 0.35.6 do backendowego przetwarzania obrazów (Node.js 20.9+).
- Po potwierdzeniu uploadu zwykłego zdjęcia backend odczytuje oryginał z prywatnego bucketa.
- Backend weryfikuje rzeczywisty format JPEG/PNG/WebP, poprawność obrazu, limit 50 MB, limit 32 megapikseli i odrzuca obrazy animowane.
- Orientacja EXIF jest stosowana do pikseli.
- Tworzone są dwa warianty WebP: obraz do wyświetlania (maks. krawędź 1920 px) i miniatura (maks. krawędź 480 px).
- Każdy wariant jest ponownie odczytywany i sprawdzany pod kątem braku EXIF, IPTC, XMP i ICC.
- Rekordy wariantów zapisują SHA-256, rozmiar i wymiary w `photo_gallery.photo_assets`.
- Przetworzone pliki są zapisywane w tym samym prywatnym buckecie, pod prefiksami `display/` i `thumbnail/`.
- Ponowne potwierdzenie kompletnego przetworzenia jest idempotentne.

## Granice i bezpieczeństwo

- Oryginał pozostaje niezmieniony i prywatny; może zawierać metadane EXIF/GPS.
- Kopie pochodne także pozostają w prywatnym buckecie. Ta wersja nie wystawia publicznych URL-i ani nie zmienia polityk Storage.
- Publikacja zdjęć nadal jest zablokowana.
- Przetwarzanie panoram 360° nadal jest wyłączone.
- Nie dodano migracji SQL.
- Wymagany jest wdrożony backend z gałęzi `feat/photo-gallery-media-processing-v0.84`; wersja PWA 0.83 pozostaje bez zmian.

## Testy

- Dodano testy tworzenia wariantów, usuwania metadanych, rozpoznawania formatu, odrzucania niezgodnego MIME, uszkodzonych danych oraz obrazów ponad limit pikseli.
- Wdrożenie i test rzeczywistym plikiem z telefonu są wymagane przed uznaniem przetwarzania za potwierdzone produkcyjnie.
