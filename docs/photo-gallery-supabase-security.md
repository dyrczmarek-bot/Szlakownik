# Galeria zdjęć — warstwa bezpieczeństwa Supabase

## Cel i kolejność

Migracja `001_photo_gallery.sql` tworzy neutralny względem dostawcy model danych. Nie konfiguruje autoryzacji Supabase, RLS ani magazynu plików.

Migracja `002_supabase_photo_gallery_security.sql` dodaje warstwę specyficzną dla Supabase:
- mapowanie `auth.users` na wewnętrzne `photo_gallery.app_users`;
- polityki RLS dla wszystkich tabel galerii;
- ograniczone uprawnienia SQL dla ról `anon` i `authenticated`;
- prywatny bucket `szlakownik-photo-gallery`;
- polityki Storage rozróżniające oryginały i publiczne warianty;
- kontrolowane funkcje RPC do akceptacji panoramy, publikacji i usuwania zdjęcia.

**Kolejność:** najpierw `001_photo_gallery.sql`, następnie `002_supabase_photo_gallery_security.sql`. Nie uruchamiać drugiej migracji w bazie, w której pierwsza nie zakończyła się prawidłowo.

## Co zapewnia baza

### Tożsamość
Po utworzeniu konta Supabase Auth trigger tworzy wewnętrzny rekord Szlakownika i mapowanie identyfikatora Supabase. Migracja uzupełnia też mapowania dla istniejących kont Auth. Aplikacja nie może samodzielnie wybierać `owner_user_id`.

### Dostęp do zdjęć
- Niezalogowany użytkownik może odczytać wyłącznie opublikowane zdjęcia i ich warianty pochodne.
- Zalogowany autor może odczytać własne szkice i wszystkie własne pliki, w tym oryginał.
- Inni użytkownicy nie otrzymują dostępu do plików źródłowych.
- Użytkownik może utworzyć szkic, zmienić podpis własnego szkicu, dodać/usunąć pliki szkicu i wysłać zgłoszenie dotyczące opublikowanego zdjęcia.
- Bezpośrednia zmiana właściciela, statusów publikacji, statusu kontroli jakości i pól moderacji jest zablokowana uprawnieniami kolumnowymi/RLS.

### Panorama 360°
- Nowa panorama zaczyna jako szkic oczekujący na kontrolę autora.
- Funkcja `photo_gallery.review_own_panorama` wymaga podglądu, manifestu i co najmniej jednego kafla panoramy.
- Decyzja autora jest zapisywana w tabelach historii kontroli jakości.
- Publikacja panoramy wymaga stanu `approved_by_author`.
- Po decyzji `needs_recapture` trzeba wgrać nowy podgląd, manifest i zestaw kafli przed ponowną kontrolą.
- Po zakończeniu wysyłania zwykłego zdjęcia lub zaakceptowanej panoramy funkcja `photo_gallery.publish_own_photo` sprawdza wymagane rekordy i obecność plików w Storage.

### Magazyn plików
Bucket jest prywatny. Oryginały (`source`) są dostępne wyłącznie właścicielowi. Warianty pochodne mogą być pobierane przez wszystkich dopiero po publikacji zdjęcia. Polityki ograniczające są również dodane jako polityki RLS typu RESTRICTIVE, aby inne ogólne polityki Storage nie rozszerzyły dostępu do tego konkretnego bucketu.

## Co nadal musi zrobić backend/API

Ta migracja nie tworzy działającego serwera galerii i nie podłącza ekranu aparatu. Klient zdjęć w repozytorium pozostaje adapterem do przyszłego API Szlakownika. Przed podłączeniem aplikacji trzeba jeszcze:
1. wdrożyć API, które przekazuje token zalogowanego użytkownika i wywołuje operacje zgodnie z uprawnieniami;
2. przygotować upload intents lub bezpieczną procedurę wysyłania plików do prywatnego bucketu;
3. sprawdzać rzeczywistą zawartość pliku, rozmiar i MIME po stronie serwera;
4. usuwać EXIF z publicznych kopii, tworzyć miniatury i warianty wyświetlania oraz składać pełną panoramę;
5. egzekwować limity, ochronę przed spamem, skanowanie plików, kopie zapasowe i retencję;
6. wdrożyć bezpieczną ścieżkę moderacji. Zgłaszanie zdjęć jest dostępne, ale zwykły użytkownik nie może zmieniać statusów moderacyjnych;
7. przygotować sprzątanie plików Storage po usunięciu zdjęcia lub nieudanym przesłaniu.

SQL nie potwierdza, że obraz jest prawidłową sferą 360° ani że jego jakość wizualna jest dobra. Wymaga to procesora mediów i podglądu w aplikacji.

## Ustawienie Supabase Dashboard

Schemat `photo_gallery` nie powinien być dodawany do **Project Settings → API → Exposed schemas**, dopóki aplikacja nie jest gotowa do korzystania z jego tabel i RPC. Gdy nastąpi integracja, można go dodać; ograniczone uprawnienia i RLS z migracji pozostają obowiązkowe.

Nigdy nie umieszczać klucza `service_role` w aplikacji przeglądarkowej ani mobilnej. Klucz ten omija RLS. Operacje administracyjne i moderacyjne muszą pozostać po stronie zaufanego serwera.

## Testy przed użyciem

Migracja wymaga testu w osobnym projekcie Supabase:
- brak sesji: odczyt tylko opublikowanych wariantów pochodnych;
- konto A: widzi i edytuje własny szkic, nie widzi szkiców konta B;
- konto A: nie może zmienić właściciela ani samodzielnie ustawić statusu publikacji/akceptacji;
- konto B: nie może pobrać oryginału ani usunąć zdjęcia konta A;
- panorama bez akceptacji: publikacja odrzucona;
- panorama zaakceptowana przez autora: publikacja możliwa po obecności wymaganych plików;
- panorama odrzucona: ponowna akceptacja wymaga nowego podglądu, manifestu i kafli;
- zgłoszenie: autor zgłoszenia może odczytać własne zgłoszenie, ale nie może zmienić wyniku moderacji.

Ta zmiana nie uruchamia migracji na żadnej bazie danych. To wersjonowany plik do przeglądu i testu w środowisku testowym.
