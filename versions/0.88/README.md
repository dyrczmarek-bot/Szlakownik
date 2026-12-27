# Szlakownik 0.88 — bezpieczne ponowienie przetwarzania oryginału

## Cel
Umożliwić ponowne utworzenie kopii WebP dla prywatnego szkicu, którego oryginał jest już zapisany w prywatnym Supabase Storage, ale nie ma jeszcze wariantów display i thumbnail.

## Zmiany
- Lista szkiców otrzymuje nieujawniającą ścieżek obiektów flagę `source_ready`.
- Dla zwykłego szkicu z oryginałem i bez żadnej kopii pojawia się przycisk „Utwórz brakujące kopie WebP”.
- Dodano uwierzytelniony `POST /v1/photos/{photoId}/reprocess`.
- Endpoint ogranicza operację do skonfigurowanego operatora, statusu `draft`, typu `ordinary` i oryginału z prawidłowym prefiksem prywatnego storage key.
- Endpoint odmawia pracy, jeśli istnieją już obie kopie albo istnieje częściowy wynik. Nie usuwa, nie nadpisuje i nie dubluje zapisanych wariantów.
- Ponowne przetwarzanie używa istniejącego procesora Sharp: kontrola formatu i rozmiaru, korekta orientacji, utworzenie display i thumbnail WebP, usunięcie EXIF/IPTC/XMP/ICC, SHA-256 i zapis prywatny.
- Po powodzeniu galeria ponownie uruchamia weryfikację obu zapisanych kopii.

## Bezpieczeństwo i granice
- Oryginał pozostaje niezmieniony w prywatnym bucketcie i nigdy nie jest wysyłany do przeglądarki przez funkcję ponowienia.
- Token operatora jest wymagany; wszystkie dane i obrazy pozostają prywatne.
- Funkcja dotyczy tylko zwykłych szkiców bez żadnej kopii. Częściowe wyniki wymagają osobnej kontroli.
- Bez publikacji, udostępniania, usuwania, raportowania, moderacji i obsługi panoram 360°.
- Bez migracji SQL, zmian RLS, polityk Storage, sekretów, bucketa, PWA, mapy i nawigacji.

## Testy
- Testy backendu sprawdzają obecność bezpiecznego przepływu i warunków ograniczających ponowienie.
- Test galerii renderuje template HTML i parsuje rzeczywisty skrypt inline.
- Po CI wymagany jest test z prywatną galerią na Render; przed nim nie uznawać konkretnego szkicu za przetworzony.