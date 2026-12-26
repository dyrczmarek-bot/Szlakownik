# Galeria zdjęć — warstwa bezpieczeństwa Supabase

## Cel i kolejność

Migracja `001_photo_gallery.sql` tworzy neutralny względem dostawcy model danych. Nie konfiguruje autoryzacji Supabase, RLS ani magazynu plików.

Migracja `002_supabase_photo_gallery_security.sql` dodaje warstwę specyficzną dla Supabase:
- mapowanie `auth.users` na wewnętrzne `photo_gallery.app_users`;
- polityki RLS dla wszystkich tabel galerii;
- ograniczone uprawnienia SQL dla ról `anon` i `authenticated`;
- kontrolę konfiguracji prywatnego bucketu `szlakownik-photo-gallery` utworzonego wcześniej w Supabase;
- polityki Storage rozróżniające oryginały i publiczne warianty;
- historię plików: zastąpione zasoby są wycofywane, a nie kasowane z tabeli, żeby zachować historię kontroli jakości;
- kontrolowane funkcje RPC do akceptacji panoramy, publikacji i usuwania zdjęcia.

**Kolejność:** najpierw `001_photo_gallery.sql`, następnie `002_supabase_photo_gallery_security.sql`. Nie uruchamiać drugiej migracji w bazie, w której pierwsza nie zakończyła się prawidłowo.

## Co zapewnia baza

### Tożsamość
Po utworzeniu konta Supabase Auth trigger tworzy wewnętrzny rekord Szlakownika i mapowanie identyfikatora Supabase. Migracja uzupełnia też mapowania dla istniejących kont Auth. Aplikacja nie może samodzielnie wybierać `owner_user_id`.

Funkcje `SECURITY DEFINER` znajdują się w schemacie `photo_gallery_private`, który nie może być dodany do Supabase **Exposed schemas**. Mają pusty `search_path`, a odwołania do obiektów są kwalifikowane nazwami schematów. To ogranicza ryzyko wynikające z udostępniania funkcji uprzywilejowanych przez Data API.

### Dostęp do zdjęć
- Niezalogowany użytkownik może odczytać wyłącznie opublikowane zdjęcia i ich warianty pochodne.
- Zalogowany autor może odczytać własne szkice i wszystkie własne pliki, w tym oryginał.
- Inni użytkownicy nie otrzymują dostępu do plików źródłowych.
- Użytkownik może utworzyć szkic, zmienić podpis własnego szkicu, dodać pliki szkicu i wycofać jego pliki, a także wysłać zgłoszenie dotyczące opublikowanego zdjęcia.
- Bezpośrednia zmiana właściciela, statusów publikacji, statusu kontroli jakości i pól moderacji jest zablokowana uprawnieniami kolumnowymi/RLS.

### Panorama 360°
- Nowa panorama zaczyna jako szkic oczekujący na kontrolę autora.
- Funkcja `photo_gallery_private.review_own_panorama` wymaga podglądu, manifestu i kafli panoramy.
- Autor musi jawnie oznaczyć każdy kafel jako `keep` albo `retake`; decyzja jest zapisywana w tabelach historii kontroli jakości.
- Publikacja panoramy wymaga stanu `approved_by_author`.
- Po decyzji `needs_recapture` trzeba wycofać poprzedni podgląd i manifest, a następnie wgrać ich nowe wersje.
- Wymieniane są tylko kafle oznaczone `retake`: stary kafel należy wycofać, a nowy wgrać z tym samym numerem sekwencji. Kafle oznaczone `keep` pozostają aktywne i nie trzeba ich fotografować ponownie.
- Przed ponowną kontrolą baza sprawdza, czy każdy kafel oznaczony `retake` ma nowy odpowiednik, a kafle `keep` nie zostały wycofane.
- Rekordy wycofanych plików pozostają w bazie, dzięki czemu wcześniejsze decyzje `keep`/`retake` zachowują historię.
- Po zakończeniu wysyłania zwykłego zdjęcia lub zaakceptowanej panoramy funkcja `photo_gallery_private.publish_own_photo` sprawdza wymagane rekordy i obecność plików w Storage.

### Magazyn plików
Bucket jest prywatny. Oryginały (`source`) są dostępne wyłącznie właścicielowi, dopóki zdjęcie nie zostanie usunięte. Warianty pochodne mogą być pobierane przez wszystkich dopiero po publikacji zdjęcia. Polityki ograniczające są również dodane jako polityki RLS typu RESTRICTIVE, aby inne ogólne polityki Storage nie rozszerzyły dostępu do tego konkretnego bucketu.

**Ważne:** bucketu nie tworzymy ani nie modyfikujemy przez SQL. Tabela `storage` jest zarządzana przez Supabase. Przed migracją 002 utwórz w panelu Supabase prywatny bucket `szlakownik-photo-gallery` z limitem **50 MiB** i dokładnie tymi typami MIME: `image/jpeg`, `image/png`, `image/webp`, `image/avif`, `image/heic`, `application/json`. Migracja tylko odczyta konfigurację i przerwie się, jeśli jej nie będzie albo będzie niezgodna.

Wymiana pliku w szkicu odbywa się w tej kolejności: najpierw oznacz rekord starego zasobu jako `retired_at` (to natychmiast blokuje kolejne wysłanie pod tym kluczem), następnie usuń stary obiekt przez Storage API, a na końcu dodaj nowy rekord i prześlij plik pod nowym, unikalnym kluczem. Polityka Storage pozwala właścicielowi usunąć obiekt należący do jego szkicu także po wycofaniu rekordu, ale nie pozwala już ponownie wysłać pliku pod wycofanym kluczem. Przy panoramie 360° podgląd i manifest trzeba wygenerować ponownie po każdej decyzji `needs_recapture`; kafle wymienia się tylko wtedy, gdy autor oznaczył je `retake`, zachowując ich dotychczasowe numery sekwencji. Nie używaj `upsert` ani nadpisywania istniejącej ścieżki. Storage ma blokadę aktualizacji obiektów w tym bucketcie; nowy plik musi dostać nową nazwę. Nie usuwaj rekordu `photo_assets`, bo jest częścią historii kontroli jakości.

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

1. W **Storage → Buckets** utwórz prywatny bucket `szlakownik-photo-gallery`.
2. Ustaw maksymalny rozmiar pliku na **50 MiB**.
3. Ustaw dozwolone typy MIME: `image/jpeg`, `image/png`, `image/webp`, `image/avif`, `image/heic`, `application/json`.
4. Dopiero po utworzeniu bucketu uruchom migrację 002. Skrypt sprawdzi, czy ustawienia są dokładnie zgodne.

Schemat `photo_gallery` można dodać do **Project Settings → API → Exposed schemas** dopiero wtedy, gdy klient ma korzystać z jego tabel przez Data API. Schemat `photo_gallery_private` musi pozostać niewystawiony na stałe. Wywołania uprzywilejowanych funkcji powinny przechodzić przez zaufane API Szlakownika, a nie bezpośrednio z przeglądarki. Ograniczone uprawnienia i RLS z migracji pozostają obowiązkowe.

Nigdy nie umieszczać klucza `service_role` w aplikacji przeglądarkowej ani mobilnej. Klucz ten omija RLS. Operacje administracyjne i moderacyjne muszą pozostać po stronie zaufanego serwera.

## Testy przed użyciem

Migracja wymaga testu w osobnym projekcie Supabase:
- brak sesji: odczyt tylko opublikowanych wariantów pochodnych;
- konto A: widzi i edytuje własny szkic, nie widzi szkiców konta B;
- konto A: nie może zmienić właściciela ani samodzielnie ustawić statusu publikacji/akceptacji;
- konto B: nie może pobrać oryginału ani usunąć zdjęcia konta A;
- wycofany zasób: po usunięciu obiektu przez Storage API nie jest już widoczny ani możliwy do pobrania, a jego rekord i historia kontroli pozostają;
- próba nadpisania pliku przez `upsert`: odrzucona; wymiana używa nowego, unikalnego klucza;
- bucket nie istnieje lub ma inny limit/typy MIME: migracja 002 przerywa się przed założeniem polityk;
- panorama bez akceptacji: publikacja odrzucona;
- panorama zaakceptowana przez autora: publikacja możliwa po obecności wymaganych plików;
- panorama odrzucona: ponowna akceptacja wymaga nowego podglądu i manifestu, nowych kafli dla wszystkich pozycji `retake` oraz zachowania aktywnych kafli `keep`;
- zgłoszenie: autor zgłoszenia może odczytać własne zgłoszenie, ale nie może zmienić wyniku moderacji.

Ta zmiana nie uruchamia migracji na żadnej bazie danych. To wersjonowany plik do przeglądu i testu w środowisku testowym.
