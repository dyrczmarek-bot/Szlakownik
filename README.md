# Szlakownik

**Odkrywaj miejsca. Poznawaj historie. Ruszaj w drogę.**

Szlakownik jest rozwijany jako **ogólnopolska aplikacja turystyczno-nawigacyjna**. Dolny Śląsk i Góry Sowie są pierwszym obszarem pilotażowym, w którym sprawdzamy funkcje w praktyce. Nie są granicą działania wyszukiwarki ani planera tras.

## Zasada rozwoju

Każda nowa funkcja powinna być projektowana dla całej Polski od początku. Dane regionalne mogą być dodawane etapami, ale nie mogą tworzyć regionalnych ograniczeń w mechanizmach aplikacji.

- Jeden mechanizm mapy i planowania tras dla całej Polski.
- Wyszukiwanie adresów i miejscowości bez ograniczenia do województwa.
- Dane i katalogi turystyczne rozwijane z wiarygodnych źródeł krajowych i otwartych.
- Region pilotażowy służy do testów terenowych, a nie do ograniczania zasięgu aplikacji.
- Kolejnym etapem może być obsługa krajów sąsiednich, bez przebudowy podstawowych mechanizmów.

## Stan prototypu

Aktualna wersja: **0.86**.

### Edycja opisów zdjęć — wersja 0.86

- Dodano edycję opisu (maks. 240 znaków) dla lokalnych szkiców w IndexedDB i prywatnych szkiców na serwerze.
- Zmiana opisu zapisuje wyłącznie tekst; nie ponawia wysyłania oryginału ani kopii WebP.
- Edycja serwerowa korzysta z uwierzytelnionego endpointu PATCH i jest ograniczona do własnych rekordów ze statusem draft.
- Można wyczyścić opis, zapisując pusty tekst. Po zmianie lista szkiców jest odświeżana.
- Publikacja i zmiana opisów zdjęć opublikowanych pozostają poza zakresem.

### Zarządzanie prywatnymi szkicami — wersja 0.85

- Dodano w widoku „Moje zdjęcia” przycisk usuwania prywatnego szkicu z serwera.
- Usuwanie wymaga jawnego potwierdzenia i obejmuje prywatny oryginał, pochodne WebP oraz rekord szkicu.
- Lokalna kopia w IndexedDB na telefonie pozostaje niezależna i nie jest usuwana.
- Backend odrzuca usuwanie zdjęć, które nie należą do operatora albo nie mają statusu draft.
- Przed usunięciem serwer unieważnia aktywne jednorazowe linki uploadu i sprawdza, czy wszystkie klucze Storage należą do tego konkretnego zdjęcia.
- Publikowanie nadal pozostaje wyłączone. Brak zmian w migracjach SQL, RLS i konfiguracji Storage.

### Integracja prywatnej galerii w aplikacji — wersja 0.84

- Dodano w oknie zdjęć z pieszej nawigacji widok prywatnych szkiców zapisanych na serwerze.
- Lista jest dostępna dopiero po uwierzytelnionym połączeniu tokenem operatora; nie zmienia lokalnego zapisu zdjęć.
- W aplikacji można pobierać wyłącznie przetworzone kopie WebP (miniaturę i obraz do wyświetlania) przez uwierzytelnione żądania z nagłówkiem Authorization.
- Oryginały, dokładne współrzędne GPS i klucze magazynu nie są udostępniane w tym widoku. Oryginał pozostaje prywatny.
- Tymczasowe podglądy są tworzone jako Blob URL-e, bez zapisywania tokenu lub obrazów w localStorage; token i podglądy są czyszczone po odłączeniu lub opuszczeniu strony.
- Zdjęcia nadal pozostają prywatnymi szkicami. Nie dodano publikacji, usuwania, raportowania, moderacji ani obsługi panoram 360°.

### Integracja klienta prywatnego API — wersja 0.83

- Podłączono klienta REST galerii do prywatnego API Szlakownika z tokenem operatora dostępnym tylko w pamięci bieżącej karty.
- Dodano wysyłanie zwykłego zdjęcia do prywatnego magazynu Supabase po wykonaniu podglądu i potwierdzeniu lokalizacji GPS.
- Zapis lokalny w IndexedDB pozostał niezależny od połączenia z serwerem.
- Publikacja zdjęć i panoramy 360° pozostają wyłączone.

### Fundament galerii zdjęć — wersja 0.82

- Przygotowano niezależny od dostawcy klient REST galerii zdjęć oraz projekt migracji PostgreSQL/PostGIS.
- Zaprojektowano osobne rekordy użytkowników i zewnętrznych tożsamości logowania, metadane zdjęć z punktem GPS, obiekty plików, kontrolę jakości panoram 360° i zgłoszenia.
- Oryginały i publiczne warianty zdjęć są rozdzielone logicznie; baza przechowuje klucze obiektów, a nie adresy konkretnego dostawcy.
- **To wyłącznie fundament techniczny.** Klient API nie jest jeszcze podłączony do interfejsu, migracja SQL nie została uruchomiona, nie ma konta Supabase ani publicznej galerii. Dotychczasowe lokalne szkice IndexedDB działają bez zmian.

### Informacje o wersji 0.81

- Poprawiono przycisk aparatu w pieszej nawigacji: jest umieszczony po prawej stronie, w środkowej części ekranu, poza kartą manewru i przyciskiem „Wyśrodkuj”.
- Wzmocniono kontrast, obramowanie, rozmiar i warstwę przycisku. Dodano jawne ukrywanie przez `[hidden]`, aby styl przycisku nie ujawniał go poza warunkami aktywnej pieszej nawigacji.

### Informacje o wersji 0.80

- Dodano przycisk aparatu dostępny wyłącznie podczas aktywnej nawigacji pieszej, po uzyskaniu pierwszej pozycji GPS. Nie pojawia się w nawigacji samochodowej, rowerowej ani podczas nawigacji zapisanej/rysowanej.
- Po otwarciu przycisku użytkownik wybiera zwykłe zdjęcie; panorama 360° jest widoczna jako funkcja w przygotowaniu.
- Zwykłe zdjęcie można wykonać aparatem telefonu (preferowany tylny aparat) albo wybrać z galerii. Przed zapisem wyświetlany jest podgląd, opis i lokalizacja GPS z nawigacji.
- Przy wyborze z galerii wymagane jest potwierdzenie, że zdjęcie wykonano w aktualnie wskazanej lokalizacji; pierwszy prototyp nie odczytuje jeszcze GPS z metadanych EXIF.
- Zdjęcia można zapisać jako lokalne szkice w IndexedDB na tym urządzeniu. Można je przeglądać na liście szkiców i usuwać.
- Ważne ograniczenie: w wersji 0.80 nie ma jeszcze wspólnego serwera zdjęć ani publicznej publikacji. Szkice nie są synchronizowane i nie są widoczne dla innych użytkowników. Wspólna galeria wymaga osobnego backendu, bazy danych i magazynu plików.

### Informacje o wersji 0.79

- Rozpoczęto ponowny audyt współrzędnych katalogu atrakcji, tym razem z kontrolą zgodności punktu GPS z opisem `coordinatePoint`, a nie tylko obecności źródła z współrzędnymi.
- Białowieski Park Narodowy: poprawiono pinezkę z położenia Rezerwatu Pokazowego Żubrów na Muzeum Przyrodniczo-Leśne przy Parku Pałacowym 11. Różnica względem wcześniejszej pozycji wynosi ok. 3,45 km.
- Park Mużakowski: pinezkę przeniesiono z punktu GPS publikowanego dla parku na główne wejście od polskiej strony, przy skrzyżowaniu ul. Hutniczej i Wybrzeżnej.
- Łazienki Królewskie: status zmieniono na `approximate`, ponieważ dostępne współrzędne wskazują pawilon toalety przy Pomniku Chopina, a nie dokładną bramę wejściową do ogrodów.
- Po pierwszej partii audytu katalog zawiera 80 pozycji: 79 `verified-source` i 1 `approximate`.
- Pozostałe atrakcje nie zostały automatycznie przesunięte. Kolejne korekty będą wprowadzane dopiero po potwierdzeniu konkretnego punktu na wiarygodnej mapie lub w źródle operatora.

### Działające elementy prototypu

- Mapa Leaflet z podkładem OpenStreetMap i widokiem satelitarnym.
- Widok początkowy obejmujący Polskę oraz przycisk powrotu do widoku ogólnopolskiego.
- Wyszukiwanie Photon/OpenStreetMap z uwzględnieniem kraju i kontekstu geograficznego; dodatkowe rozpoznawanie sklejonych zapisów numeru, ulicy i miejscowości z kontrolą dokładnej nazwy miejscowości, ulicy i numeru domu.
- Planowanie tras pieszych, samochodowych i rowerowych przez publiczną usługę Valhalla; długie trasy piesze i rowerowe są dzielone na krótsze odcinki i łączone w jeden przebieg. Dla profilu pieszego wysyłany jest jawny tryb `pedestrian` z kryterium najkrótszej odległości, a warianty piesze są sortowane przede wszystkim według długości. W nawigacji samochodowej po trzech kolejnych wiarygodnych odczytach GPS potwierdzających zjazd z wyznaczonej trasy aplikacja automatycznie wyznacza nową trasę od bieżącej pozycji do celu, zachowując nieosiągnięte punkty pośrednie; przy dokładności gorszej niż ±45 m wymaga czterech potwierdzeń, a próg akceptacji GPS dla auta wynosi ±65 m; ponowienia mają limit i zabezpieczenie przed użyciem wyniku po zakończeniu nawigacji. Ranking wariantów samochodowych i rowerowych pozostaje bez zmian. PWA wymusza sprawdzenie nowego Service Workera i odświeża stronę po jego aktywacji.
- Punkty pośrednie i alternatywne warianty tras A–B, jeżeli usługa je zwraca.
- Rysowanie własnych tras, import i eksport GPX.
- Lokalna biblioteka tras GPX i własnych zapisów na urządzeniu.
- Prototyp dodawania zwykłych zdjęć z aktywnej nawigacji pieszej: aparat telefonu lub galeria, podgląd, opis i lokalizacja GPS; szkice są zapisywane lokalnie w IndexedDB i nie są jeszcze publicznie synchronizowane.
- Nawigacja GPS, komunikaty głosowe i wizualne, tryb pełnoekranowy, blokada wygaszania ekranu oraz swobodne przeglądanie mapy. Postęp jest dopasowywany do lokalnego odcinka trasy z ograniczeniem skoku między odczytami GPS; zapowiedzi głosowe mają wcześniejsze progi i nie przerywają zwykłego komunikatu przy każdym kolejnym etapie. W wersji 0.75 układ poziomy dodatkowo zmniejsza kartę manewru i pasek GPS, ukrywa stały komunikat o pozytywnej blokadzie ekranu oraz pozostawia pogodę przy prawej krawędzi. W wersji 0.77 znacznik bieżącej pozycji podczas nawigacji zmienia symbol zależnie od wybranego trybu: wędrowiec pieszo, samochód w trybie samochodowym, rowerzysta w trybie rowerowym. W wersji 0.78 mapa podczas nawigacji obraca się zgodnie z kierunkiem przemieszczania (heading-up), z wygładzaniem kierunku, filtrem dokładności GPS i zachowaniem ostatniego pewnego azymutu podczas postoju lub słabego sygnału. Przy ręcznym przesuwaniu/zbliżaniu mapa przechodzi tymczasowo na północ u góry; przycisk „Wyśrodkuj” przywraca orientację zgodną z ruchem. Kontrolki, panele i znaczniki nawigacyjne pozostają poziome; obracana jest warstwa mapy. W wersji 0.76 rozwijany panel pogody odzyskuje czytelną szerokość w poziomie, podczas gdy sam przycisk pozostaje kompaktowy.
- Pogoda oparta na Open-Meteo.
- Panel atrakcji: domyślny promień 50 km od GPS, zasięgi 10/25/50/100 km lub „Cała Polska — wszystkie atrakcje”, filtr kategorii i wyszukiwanie nazw/opisów. W trybie całej Polski katalog można przeglądać także bez GPS; wybór miejsca centruje mapę na danej atrakcji, a mapa pokazuje tylko wybraną pinezkę. Katalog zawiera 80 redakcyjnie wybranych atrakcji (po 5 z każdego województwa) oraz dotychczasowe miejsca pilotażowe. Statyczny plik jest buforowany przez Service Workera; panel nie wykonuje zapytań do Overpass. Tryb atrakcji dzieli ekran na górną mapę i dolną kartę wybranego miejsca.
- Ogólnopolski katalog podstawowy znajduje się w `data/attractions-poland.json`: 80 wybranych miejsc z 16 województw, po pięć na region. Plik jest dołączony do Service Workera i pobierany z tego samego hosta co aplikacja; katalog nie odpytuje Overpass podczas korzystania z panelu. Sześć atrakcji Gór Sowich pozostaje jako zestaw pilotażowy. Wszystkie 80 rekordów ma status `verified-source` i zawiera opis wskazywanego punktu, źródło współrzędnych oraz link do tego źródła. Nie pozostały wpisy `approximate`. Każdy potwierdzony rekord zawiera opis punktu i link do źródła współrzędnych.
- Dodawanie propozycji atrakcji przez użytkownika z GPS lub wskazaniem punktu na mapie; wpisy mają status niezweryfikowanych i mogą być przekazywane linkiem. Karta szczegółowa pobiera fotografię z Wikimedia Commons, jeśli znajdzie dopasowany plik z dozwoloną licencją; autor i licencja są wyświetlane przy zdjęciu. Długi opis przewija się niezależnie.
- Warstwa utrudnień drogowych GDDKiA z oficjalnej usługi WMS Geoportalu; po wyznaczeniu trasy samochodowej aplikacja sprawdza punkty przebiegu przez GetFeatureInfo i pokazuje znalezione opisy na mapie oraz listę z kilometrażem.
- Po wyznaczeniu trasy samochodowej aplikacja dzieli jej przebieg na mniejsze fragmenty i pobiera oznaczone w OpenStreetMap fotoradary, relacje OPP i kamery RedLight z wąskiego korytarza drogi. Dane są scalane i dopasowywane do geometrii trasy. Przy awarii jednego fragmentu aplikacja pokazuje ostrzeżenie o niepełnych wynikach zamiast ukrywać błąd.

### Zakres danych — ważne ograniczenia

- Podręczny indeks kilku miejsc z Gór Sowich i okolic jest tylko lokalnym cache'em przyspieszającym wyszukiwanie. Brak wpisu w tym indeksie nie blokuje wyszukania innego miejsca w Polsce — zapytanie trafia do Photona.
- Wbudowany katalog ogólnopolski jest zestawem startowym 80 atrakcji, a nie kompletnym rejestrem wszystkich miejsc turystycznych. Dodatkowe propozycje użytkowników są obecnie zapisywane lokalnie na urządzeniu i nie synchronizują się automatycznie z innymi użytkownikami. Panel pokazuje miejsca w wybranym promieniu od punktu GPS lub ręcznie ustawionego środka mapy.
- Link do krajowej mapy PTTK, Geoportalu i usług Banku Danych o Lasach nie oznacza, że pełna geometria wszystkich szlaków została już zaimportowana do Szlakownika.
- Warstwa WMS pokazuje utrudnienia przekazywane przez GDDKiA dla dróg zarządzanych przez tę instytucję. Nie jest to pełna mapa wszystkich dróg lokalnych ani pomiar ruchu w czasie rzeczywistym. Korki i prędkości ruchu wymagają odrębnego dostawcy danych.
- Warstwa urządzeń kontroli ruchu korzysta z danych społecznościowych OpenStreetMap i nie jest kompletną ani oficjalną bazą CANARD. Brak obiektu w OSM nie oznacza braku urządzenia. Link do oficjalnej mapy CANARD pozostaje dostępny do weryfikacji.
- Trasy, GPX, wyszukiwanie, routing, mapy i pogoda wymagają połączenia z internetem. Prototyp nie zapewnia pełnej nawigacji offline.
- Zapisane trasy i propozycje atrakcji są obecnie przechowywane lokalnie na urządzeniu. Propozycje można przekazywać linkiem, ale nie istnieje jeszcze wspólna baza, automatyczna synchronizacja ani moderacja serwerowa; wpisy społeczności są jawnie oznaczone jako niezweryfikowane.
- Dodanie zdjęć do katalogu społecznościowego, centralna moderacja i synchronizacja będą wymagały backendu oraz zasad ochrony danych i licencjonowania zdjęć.
- Publiczne usługi geokodowania i routingu mogą mieć limity, przerwy lub niepełne dane. Przebieg trasy należy weryfikować w terenie.

## Źródła i usługi

- **OpenStreetMap** — dane mapowe i adresowe; wymagane jest zachowanie atrybucji oraz warunków licencji ODbL: https://www.openstreetmap.org/copyright
- **Photon** — wyszukiwanie miejsc i adresów na podstawie danych OpenStreetMap.
- **Valhalla** — wyznaczanie przebiegów tras pieszych, rowerowych i samochodowych.
- **PTTK — szlaki turystyczne w Polsce**: https://szlaki.pttk.pl/
- **Geoportal — dane przestrzenne i kompozycja Turystyka**: https://www.geoportal.gov.pl/
- **Bank Danych o Lasach — usługi OGC, w tym warstwy turystyczne**: https://bdl.lasy.gov.pl/portal/uslugi-ogc
- **CANARD/GITD — oficjalna mapa urządzeń**: https://canard.gitd.gov.pl/mapa
- **OpenStreetMap — dane mapowe i urządzenia kontroli ruchu**: https://www.openstreetmap.org/copyright
- **GDDKiA — mapa utrudnień**: https://kpd.gddkia.gov.pl/index.php/pl/mapa-utrudnien/
- **Geoportal GUGiK — WMS „Utrudnienia drogowe GDDKiA”**: https://mapy.geoportal.gov.pl/wss/service/utrudnienia
- **Open-Meteo** — prognoza pogody: https://open-meteo.com/

### Informacje o wersji 0.78

- Dodano orientację heading-up: warstwa mapy obraca się przeciwnie do aktualnego kursu GPS, tak aby kierunek przemieszczania był skierowany ku górnej krawędzi ekranu.
- Kurs pochodzi przede wszystkim z `GeolocationCoordinates.heading`, gdy GPS podaje go przy wystarczającej prędkości i dokładności. Gdy kurs nie jest dostępny, aplikacja wylicza kierunek z kilku kolejnych pozycji GPS zebranych w oknie odległości i czasu, zamiast reagować na pojedynczy skok lokalizacji.
- Zmiany azymutu są wygładzane po najkrótszej drodze kątowej; reakcja jest szybsza przy dużym, wiarygodnym skręcie. Przy postoju, niskiej prędkości lub słabej dokładności GPS pozostaje ostatni wiarygodny kierunek.
- Mapa jest obracana wewnątrz osobnego kontenera Leaflet. Przyciski, karta manewru, pogoda, znaczniki UI i kontrolki pozostają poziome; ikona bieżącej pozycji jest kontr-obracana wokół punktu GPS, aby nie zmieniała orientacji na ekranie.
- Ręczne przeciągnięcie lub przybliżenie mapy przełącza ją tymczasowo na północ u góry, aby gesty były przewidywalne. „Wyśrodkuj” przywraca ostatni wiarygodny azymut.
- Mechanizm działa podczas nawigacji pieszej, rowerowej i samochodowej. Nie zmieniano routingu, wyboru tras, auto-reroute, komunikatów głosowych, pogody, wyszukiwania adresów ani katalogu atrakcji.
- Ograniczenie renderera: podkład OSM jest rastrowy, dlatego napisy i symbole w kafelkach mapy obracają się razem z mapą. Elementy interfejsu aplikacji i kontrolki Leaflet pozostają poziome.

### Informacje o wersji 0.77

- Zmieniono wyłącznie symbol znacznika bieżącej pozycji podczas aktywnej nawigacji.
- Tryb pieszy zachowuje dotychczasowego wędrowca.
- Tryb samochodowy pokazuje ikonę samochodu, a rowerowy — rowerzystę.
- Wszystkie warianty korzystają z dotychczasowego rozmiaru znacznika, punktu zakotwiczenia, warstwy i cienia; położenie pozycji GPS na mapie pozostaje bez zmian.
- Ikona jest ustawiana przy tworzeniu znacznika i odświeżana przy rozpoczęciu kolejnej nawigacji, także gdy poprzedni znacznik pozostaje na mapie.
- Nie zmieniano routingu, przeliczania tras, logiki GPS, komunikatów głosowych, pogody, wyszukiwania adresów ani pozostałych elementów interfejsu.

### Informacje o wersji 0.76

- Poprawiono panel pogody w poziomej nawigacji. W wersji 0.75 szerokość całego widżetu była ograniczana do 190 px, a przy niskim ekranie poziomym do 160 px, przez co tytuł i karty pogodowe zawijały się i panel wyglądał na ucięty.
- Rozwijany panel otrzymuje teraz do 320 px szerokości (do 300 px na bardzo niskim ekranie poziomym), niezależnie od małego przycisku „Pogoda”.
- Wysokość panelu jest ograniczona do dostępnej przestrzeni i zawartość przewija się wewnątrz panelu.
- Poprawka dotyczy tylko poziomej nawigacji. Układ pionowy oraz kompaktowe położenie karty manewru i statusu GPS pozostają bez zmian.

### Informacje o wersji 0.75

- Dalsze zmniejszenie nakładek w poziomym układzie telefonu/tabletu: karta manewru ma maksymalnie 310 px i jest przypięta 8 px od dolnej krawędzi, z mniejszą ikoną, tekstem i odstępami.
- Pasek statusu GPS jest ograniczony do maksymalnie 420 px i 44% szerokości ekranu; przycisk zakończenia nawigacji ma mniejsze wymiary.
- Stały komunikat o pozytywnej blokadzie ekranu jest ukryty w poziomie, aby nie zajmował kolejnego fragmentu mapy. Ostrzeżenie o nieaktywnej blokadzie nadal pozostaje widoczne.
- Wskaźnik manewru nie wyświetla w poziomie dodatkowej nazwy ulicy pod treścią polecenia. Pogoda pozostaje po prawej, pod górnym paskiem, a przycisk wyśrodkowania przy dolnej prawej krawędzi.
- Zmiany dotyczą wyłącznie orientacji poziomej. Widok pionowy oraz mechanizm automatycznego przeliczania samochodowego z wersji 0.74 pozostają bez zmian.

### Informacje o wersji 0.74

- Dodano kompaktowy układ nawigacji w orientacji poziomej: pasek statusu jest ograniczony do części szerokości ekranu, karta manewru trafia do dolnego lewego rogu, a przyciski pogody i wyśrodkowania pozostają przy krawędziach.
- Dodano automatyczne przeliczanie tras samochodowych po trzech kolejnych wiarygodnych odczytach GPS potwierdzających zjazd z przebiegu. Nowe zapytanie rozpoczyna się w bieżącej lokalizacji GPS i prowadzi do celu.
- Przy przeliczaniu zachowywane są nieosiągnięte punkty pośrednie. Nowa trasa jest pokazywana bez zmiany poziomu powiększenia mapy.
- Dodano blokadę równoległych zapytań, limit czasu pomiędzy ponowieniami, narastające opóźnienie po błędach oraz identyfikator sesji, który zapobiega zastosowaniu wyniku po zatrzymaniu lub ponownym uruchomieniu nawigacji.
- Automatyczne przeliczanie dotyczy wyłącznie nawigacji samochodowej. Piesza nawigacja, ranking wariantów pieszych, routing rowerowy i wyszukiwanie adresów pozostają bez zmian.

### Informacje o wersji 0.73

- Poprawiono wybór wariantu pieszego: zapytanie do Valhalli używa profilu `pedestrian` z opcją `shortest: true`, a ranking wariantów pieszych preferuje najkrótszy przebieg. Tryb samochodowy i rowerowy zachowują poprzedni ranking czasu i długości.
- Dla długich tras pieszych ta sama opcja najkrótszej odległości jest przekazywana do każdego łączonego odcinka.
- Nawigacja odrzuca powtórzone i starsze odczyty GPS, ogranicza dopasowanie do lokalnego okna wzdłuż trasy i uwzględnia oczekiwany postęp zależny od czasu, prędkości i dokładności GPS. Zmniejsza to ryzyko przeskoku na bliski, dalszy fragment trasy.
- Zapowiedzi głosowe są planowane wcześniej (zależnie od prędkości i dokładności GPS), zwykłe komunikaty nie ucinają poprzedniej wypowiedzi, a pilna komenda „Teraz” może ją zastąpić. Manewr, który został już minięty, nie jest odczytywany z opóźnieniem.
- Karta następnego manewru jest aktualizowana z większą tolerancją na przekroczenie punktu skrętu.
- Nie zmieniano wyszukiwania adresów, routingu samochodowego i rowerowego, danych atrakcji ani pozostałych funkcji aplikacji.

### Informacje o wersji 0.72

- Zweryfikowano pozostałe 11 lokalizacji katalogu na podstawie jawnych współrzędnych GPS lub współrzędnych konkretnych obiektów.
- Wszystkie 80 z 80 rekordów ma teraz status `verified-source`; nie pozostały lokalizacje `approximate`.
- Dla każdej pinezki zapisano `coordinatePoint`, `coordinateSource` i `coordinateSourceUrl`. Opisy wskazują konkretny obiekt lub punkt wejściowy, a nie przypadkowy środek rozległego obszaru.
- KPN: brama przy Świątyni Wang; Lubniewice: budynek Nowego Zamku; Łazienki: punkt GPS pawilonu przy Pomniku Chopina, w rejonie zachodniej bramy; Tykocin: budynek Wielkiej Synagogi; Supraśl: budynek monasteru; Przewięź: komora śluzy; Słowiński Park Narodowy: parking i punkt dojścia w Rąbce na szlak ku Wydmie Łąckiej; Święty Krzyż i Święta Lipka: budynki bazylik; Mikołajki: terminal pasażerski portu; Rogalin: budynek Pałacu Raczyńskich.
- Pinezka Ruchomych Wydm wskazuje punkt wejściowy/dojazdowy w Rąbce, a nie ruchomy obszar wydm. Pinezka Lubniewic wskazuje Nowy Zamek jako konkretny budynek w zespole pałacowo-parkowym.
- Nie zmieniano routingu pieszego, samochodowego i rowerowego, wyszukiwania adresów, nawigacji GPS ani pozostałych funkcji aplikacji. Zmieniono wyłącznie dane lokalizacyjne katalogu i numery wersji/cache.

### Informacje o wersji 0.71

- Skorygowano kolejne 25 pinezek na podstawie jawnych współrzędnych GPS lub współrzędnych obiektów.
- Poprawki objęły m.in. Rynek w Kazimierzu Dolnym, Księży Młyn, Park romantyczny w Arkadii, Morskie Oko, Krupówki, Sanktuarium na Górze Świętej Anny, zaporę w Solinie, Połoninę Wetlińską, Białowieski Park Narodowy, Zamek w Malborku, Westerplatte, Jasną Górę, Pszczynę, Ogrodzieniec, Rynek w Sandomierzu, Frombork, Muzeum Bitwy pod Grunwaldem, Stary Rynek w Poznaniu, katedrę w Gnieźnie, Zamek Książąt Pomorskich w Szczecinie, latarnię w Kołobrzegu, Muzeum Przyrodnicze WPN w Międzyzdrojach, molo w Międzyzdrojach i latarnię w Świnoujściu.
- Dla obiektów rozległych opisano konkretne miejsce wskazywane przez pinezkę: np. wejście, bramę, muzeum przyrodnicze, punkt na zaporze lub reprezentacyjny punkt placu.
- Każdy z 69 rekordów `verified-source` ma pola `coordinatePoint`, `coordinateSource` i `coordinateSourceUrl`.
- Łącznie 69 z 80 rekordów ma jawne współrzędne źródłowe; 11 pozycji nadal pozostaje oznaczonych jako orientacyjne.
- Nie zmieniano logiki mapy, filtrowania, zdjęć, geokodowania, routingu ani nawigacji.

### Informacje o wersji 0.70

- Skorygowano 38 lokalizacji atrakcji na podstawie źródeł publikujących jawne współrzędne GPS lub współrzędne obiektu.
- Poprawki objęły m.in. Rynek we Wrocławiu, Szczeliniec Wielki, Błędne Skały, Biskupin, Tężnie w Ciechocinku, Mysią Wieżę, Zamek Lubelski, Kozłówkę, Kościół na wodzie w Zwierzyńcu, Park Mużakowski, Zamek Joannitów w Łagowie, Palmiarnię w Zielonej Górze, Piotrkowską, Manufakturę, Nieborów, Wawel, Wieliczkę, Trzy Korony, Żelazową Wolę, Czersk, Płock, Łańcut, Sanok, Przemyśl, Meczet w Kruszynianach, Fontannę Neptuna, latarnię w Helu, Nikiszowiec, Kopalnię Guido, Chęciny, Krzyżtopór, Kadzielnię, Olsztyn, Kórnik i Dziekanowice.
- Szczególnie istotne korekty: Meczet w Kruszynianach przesunięto na właściwy obiekt, a Wielkopolski Park Etnograficzny na punkt wejściowy; poprzednie pinezki były zauważalnie przesunięte.
- Każdy z 44 rekordów oznaczonych jako `verified-source` ma teraz opis wskazywanego punktu oraz pola `coordinateSource` i `coordinateSourceUrl`.
- Łącznie 44 z 80 rekordów mają jawne współrzędne źródłowe; 36 nadal pozostaje oznaczonych jako orientacyjne.
- Nie zmieniano kategorii, opisów, zdjęć, filtrowania, geokodowania, routingu ani nawigacji.

### Informacje o wersji 0.69

- Dodano do filtra zasięgu opcję „Cała Polska — wszystkie atrakcje”. W tym trybie filtr odległości od GPS jest pomijany, a nadal działają kategoria i wyszukiwanie nazwy/opisu.
- Katalog całej Polski można otworzyć i przeglądać również bez dostępu do GPS. W takim trybie lista pokazuje miejscowość i województwo zamiast odległości.
- Nagłówek panelu zmienia się na „Katalog atrakcji Polski”. Lista jest sortowana województwem i miejscowością; wybranie pozycji centruje mapę na atrakcji.
- Aby nie zasłaniać mapy 80 pinezkami jednocześnie, w trybie ogólnopolskim na mapie widoczna jest pinezka aktualnie wybranej atrakcji.
- Poprawiono lokalizację Panoramy Racławickiej na podstawie oficjalnych współrzędnych opublikowanych przez Muzeum Narodowe we Wrocławiu: N 51°06′38.3″, E 17°02′40.9″. Rekord ma teraz status `verified-source`.
- Karkonoski Park Narodowy pozostaje reprezentowany przez punkt w okolicy Karpacza; zakres parku obejmuje szerszy obszar Karkonoszy.
- W wersji 0.70 poprawiono 38 pinezek, a w 0.71 kolejne 25. Łącznie 69 rekordów ma jawne współrzędne źródłowe; 11 nadal pozostaje oznaczonych jako orientacyjne.
- Bez zmian w wyszukiwaniu adresów, routingu, nawigacji i informacjach drogowych.

### Informacje o wersji 0.68

- Dodano statyczny katalog startowy 80 atrakcji z całej Polski: po 5 pozycji z każdego z 16 województw.
- Katalog znajduje się w osobnym pliku `data/attractions-poland.json`, dzięki czemu aktualizacja danych nie wymaga edycji dużego pliku `index.html`.
- Plik katalogu jest częścią Service Workera i jest pobierany z tego samego hosta co aplikacja. Panel atrakcji nie odpytuje już publicznych serwerów Overpass.
- Dotychczasowe 6 atrakcji pilotażowych z Gór Sowich pozostaje bez zmian.
- Status panelu pokazuje rozbicie liczby miejsc na katalog ogólnopolski, lokalny zestaw pilotażowy i propozycje społeczności.
- Dla 7 atrakcji współrzędne potwierdzono w źródłach z podanymi wartościami; 73 pozycje mają współrzędne orientacyjne oznaczone w danych jako `approximate` i wymagają sprawdzenia na mapie.
- Zdjęcia nadal są pobierane na żądanie z Wikimedia Commons z kontrolą licencji i atrybucją.
- Propozycje społeczności nadal są zapisywane lokalnie; centralna synchronizacja i moderacja wymagają backendu.
- Nie zmieniano nawigacji, wyszukiwania adresów, routingu ani informacji drogowych.

### Informacje o wersji 0.67

- Naprawiono przejście z trybu kompaktowego planowania do pełnoekranowej nawigacji: podczas startu usuwane są klasy `planner-mode` i `route-planner-mode`, które wcześniej ukrywały kartę manewru, pogodę i elementy sterujące.
- Po zakończeniu nawigacji tryb planowania jest przywracany, jeśli użytkownik nadal znajduje się na stronie planowania.
- Karta następnego manewru, wskaźnik utrzymania ekranu, panel pogody i przycisk „Wyśrodkuj” są dostępne w trybie nawigacji. Przycisk „Wyśrodkuj” pozostaje widoczny także po użyciu.
- Kamery RedLight powiązane relacją OSM są prezentowane jako jeden znacznik skrzyżowania zamiast osobnych znaczników dla każdego członu relacji.
- Dodano grupowanie bliskich punktów RedLight (do 55 m, przy zbliżonym położeniu wzdłuż trasy), a dymek pokazuje liczbę zgrupowanych urządzeń i powiązane obiekty OSM.
- Podsumowanie rozróżnia liczbę skrzyżowań RedLight i liczbę urządzeń w tych grupach.
- Fotoradary i odcinkowe pomiary prędkości pozostają oddzielnymi oznaczeniami.
- Nie zmieniano obliczania tras, geokodowania, zdjęć atrakcji ani logiki głosowego prowadzenia.

### Informacje o wersji 0.66

- Przeniesiono istniejący przycisk rozpoczęcia nawigacji bezpośrednio obok przycisku „Wyznacz trasę”.
- Etykietę skrócono do „Nawiguj”, aby była czytelna na ekranie telefonu.
- Przycisk pozostaje ukryty, dopóki nie zostanie poprawnie wyznaczona trasa; widoczność nadal kontroluje istniejąca funkcja `updateNavigationControls()`.
- Przycisk jest ukrywany podczas aktywnej nawigacji; istniejące sterowanie „Zakończ nawigację” i „Włącz głos” pozostaje niżej w panelu.
- Nie zmieniano obliczania tras, wyboru wariantów, geokodowania ani działania nawigacji GPS.

### Informacje o wersji 0.65

- Uproszczono ekran planowania na telefonie: usunięto z trybu planowania powtórzony nagłówek i dwa bloki tekstu objaśniającego; pozostaje główny nagłówek „Zaplanuj trasę”.
- Zmniejszono mapę w trybie planowania do 170–205 px na małych ekranach (zależnie od wysokości ekranu), a na większych do maks. 260 px.
- Początkowy komunikat „Gotowy do planowania” jest ukryty; komunikaty o wyszukiwaniu, błędach i wyniku nadal pojawiają się w panelu diagnostycznym.
- Uporządkowano kolejność narzędzi: pola A/B i punkty pośrednie, „Dodaj punkt pośredni”, wybór sposobu podróży, główny przycisk „Wyznacz trasę”, a następnie przyciski czyszczenia.
- Strona główna zachowuje wcześniejszy układ; zmiany są ograniczone do trybu planowania.
- Wyszukiwanie adresów, silnik routingu, warianty tras i nawigacja pozostają bez zmian.

### Informacje o wersji 0.64

- Przeniesiono istniejący panel planowania A–B bezpośrednio pod mapę, do wnętrza panelu mapy. Przy wyborze strony „Zaplanuj trasę” formularz i narzędzia planowania są teraz od razu pod mapą.
- W trybie planowania mapa ma bardziej kompaktową wysokość, a z paska narzędzi pozostaje widoczny przycisk „Pokaż moją lokalizację”. Pola A i B, dodawanie punktów pośrednich, wybór środka transportu oraz wyznaczanie trasy są bezpośrednio poniżej.
- Ukrywane są w tym trybie elementy strony głównej, które nie są potrzebne do planowania: pogoda, informacje drogowe, warstwa satelitarna, atrakcje i zgłoszenia drogowe.
- Strona główna zachowuje dotychczasowy układ mapy i wszystkich przycisków.
- Naprawiono rozdzielenie atrybutu id i class w elemencie komunikatów diagnostycznych planowania.
- Geokodowanie, routing, warianty tras i nawigacja GPS pozostają bez zmian.

### Informacje o wersji 0.63

- Naprawiono rozpoznawanie numeru domu przed nazwą ulicy (np. „22 Słobudzkiego”, „2 Długa”), po nazwie ulicy bez spacji (np. „Słobudzkiego22”) oraz skrótu „ul.”.
- Nieudana próba podziału sklejonego zapisu na miejscowość i ulicę nie blokuje już wyszukiwania lokalnego.
- Po nieudanym rozpoznaniu sklejonej miejscowości parser przechodzi do strukturalnych kandydatów adresowych, a następnie do zapytania Photon w pobliżu GPS lub poprzedniego punktu trasy.
- Wyszukiwanie adresu nadal wymaga dokładnego numeru domu; jeśli Photon zwróci nazwę ulicy, jest ona dodatkowo sprawdzana. Aplikacja nie powinna wybierać przypadkowego budynku.
- Komunikat błędu nie wymaga już używania jednego przykładowego formatu adresu.
- Testy parsera obejmują sześć wariantów ulicy i numeru oraz pięć kolejności adresu z miejscowością.
- Nie zmieniano routingu, geometrii tras, nawigacji GPS ani wyboru wariantów tras.

### Informacje o wersji 0.62

- Naprawiono regułę CSS trybu pełnoekranowego nawigacji, która była uszkodzona przez powielony selektor. Dodano jawny stan klasy dla panelu mapy i wymuszono pełny wymiar mapy po wejściu w nawigację.
- Zmieniono pomiar postępu z odległości do najbliższego wierzchołka geometrii na projekcję GPS na najbliższy segment trasy z interpolacją odległości wzdłuż trasy.
- Ograniczono fałszywe ostrzeżenia GPS: wymagane są trzy kolejne wiarygodne odczyty poza trasą; słaba dokładność GPS nie wywołuje alarmu.
- Wprowadzono ograniczenie skoku postępu na pojedynczym odczycie GPS i zachowano monotoniczny postęp na trasie.
- Komunikaty głosowe są generowane na podstawie bieżącej odległości do manewru (etapy około 120 m, 45 m i 15 m), zamiast odtwarzać stały tekst „100 metrów” z poprzedniego komunikatu API.
- Potwierdzenie dotarcia wymaga dwóch odczytów w pobliżu końcowego punktu trasy i odpowiedniego postępu. Komunikat „Dotarłeś do celu” nie jest anulowany przez procedurę zatrzymania nawigacji.
- Karta wizualnego manewru pozostaje aktualizowana na podstawie skorygowanego postępu segmentowego.
- Bez zmian w obliczaniu wariantów tras, wyszukiwaniu adresów, routingu pieszym/rowerowym/samochodowym i katalogu atrakcji.

### Informacje o wersji 0.61

- Zapytania OSM są budowane zależnie od wybranej kategorii; zmiana kategorii pobiera z serwera tylko odpowiedni zestaw tagów, a nie filtruje wyłącznie wcześniejszy katalog.
- Zmniejszono deklarowany czas wykonania zapytania Overpass z 50 do 20 sekund, limit pamięci zapytania ustawiono na 64 MiB i ograniczono wynik do 700 obiektów na zapytanie.
- Jedno wyszukiwanie wykonuje maksymalnie dwie próby na różnych instancjach Overpass. Kolejne próby rotują serwery zamiast wysyłać trzy zapytania przy każdym kliknięciu.
- Dodano przycisk ręcznego ponowienia z 20-sekundową przerwą po przeciążeniu.
- Komunikaty błędów są skrócone do kodu i przyczyny (np. 502 — serwer przeciążony); nie pokazują surowej odpowiedzi HTML/Markdown z serwera.
- Cache jest rozdzielony według promienia i kategorii; wymuszone ponowienie omija cache.
- Nie zmieniano logiki zdjęć, mapy, geokodowania, routingu ani nawigacji GPS.

### Informacje o wersji 0.60

- Wzmocniono wyszukiwanie atrakcji w OpenStreetMap: dodano dodatkowe tagi turystyczne i historyczne (m.in. dziedzictwo, parki, ogrody, wodospady, źródła, skały, młyny, latarnie i wieże).
- Dodano trzy serwery Overpass z sekwencyjnym przełączaniem awaryjnym w razie błędu HTTP, CORS lub timeoutu.
- Wydłużono limit czasu pojedynczego zapytania do 60 sekund i zwiększono limit wyników zapytania do 1200.
- Poprawiono deduplikację: nie odrzuca już różnych atrakcji tej samej kategorii tylko dlatego, że leżą w promieniu 220 m od obiektu pilotażowego. Duplikaty są rozpoznawane po zbliżonej nazwie i lokalizacji albo bardzo bliskich współrzędnych.
- Puste wyniki są buforowane tylko 5 minut; poprawne niepuste katalogi przez 12 godzin.
- Status panelu pokazuje liczbę rekordów pobranych, nowych wpisów, serwer użyty do pobrania i datę danych OSM, jeśli jest dostępna.
- Routing, nawigacja, filtry kategorii i mechanizm zdjęć pozostają bez zmian.

### Informacje o wersji 0.59

- Rozszerzono katalog atrakcji o dynamiczne wyszukiwanie obiektów turystycznych w OpenStreetMap (Overpass) w aktualnym promieniu 10/25/50/100 km.
- Zwiększenie promienia powoduje nowe zapytanie do katalogu OSM; wyniki są sortowane według odległości, deduplikowane względem atrakcji pilotażowych i zapisywane lokalnie na 12 godzin.
- Zapytanie używa zaokrąglonych współrzędnych punktu odniesienia (około 100 m). Interfejs informuje o przekazaniu punktu i promienia do publicznego serwera Overpass.
- Dla sześciu atrakcji pilotażowych wskazano konkretne pliki fotograficzne z Wikimedia Commons. Dla nowych obiektów system korzysta z tagu wikimedia_commons w OSM lub wyszukuje pasującą fotografię.
- Zdjęcie jest wyświetlane tylko wtedy, gdy Commons zwraca dozwoloną otwartą licencję (m.in. CC BY, CC BY-SA, CC0, domena publiczna, GFDL). Autor i licencja są pokazywani przy fotografii.
- W karcie atrakcji nie ma już ikony kategorii w miejscu fotografii; brak dopasowanej fotografii jest jasno oznaczany tekstem.
- Dodano widoczną atrybucję OpenStreetMap (ODbL) i informację o ograniczeniach kompletności danych.
- Nie zmieniano routingu, geokodowania ani nawigacji GPS.

### Informacje o wersji 0.58

- Przeniesiono promień wyszukiwania, kategorię, wyszukiwarkę i wybór punktu odniesienia GPS/środka mapy do zwijanego panelu „Filtry i wyszukiwanie”.
- W widoku atrakcji domyślnie widoczny jest tylko przycisk filtrów i „Dodaj miejsce”; filtry rozwijają się na żądanie.
- Przebudowano kartę szczegółową: zdjęcie i tytuł są na górze, a opis zajmuje osobny, pełnoszerokościowy obszar z niezależnym przewijaniem.
- Zwiększono dostępną przestrzeń karty i proporcje układu dzielonego; wysokość widoku jest obliczana z uwzględnieniem rzeczywistej wysokości nagłówka i reaguje na zmianę rozmiaru ekranu.
- Nie zmieniano danych atrakcji, geokodowania, routingu ani nawigacji GPS.

### Informacje o wersji 0.57

- Tryb „Atrakcje w pobliżu” otrzymał osobny układ dzielonego ekranu: mapa u góry i karta wybranego miejsca pod mapą.
- Ukryto w tym trybie elementy nawigacyjne i drogowe, aby wykorzystać ekran na mapę oraz szczegóły atrakcji.
- Zastąpiono duże okna popup małymi ikonami kategorii. Dotknięcie ikony aktualizuje kartę pod mapą.
- Lista znalezionych miejsc jest prezentowana jako poziomy wybór; wybór miejsca z listy centruje mapę i podświetla ikonę.
- Karta zawiera miniaturę, tytuł, kategorię, odległość, przewijany opis i link do źródła.
- Dodano zdjęcie Zamku Książ z Wikimedia Commons: autor Agnieszeczka, licencja CC BY-SA 4.0; podpis i link do licencji widoczne w karcie.
- Pozostałe atrakcje obsługują pola zdjęcia i atrybucji, ale zdjęcia trzeba dodawać dopiero po potwierdzeniu źródła i licencji.
- Silnik tras i nawigacja GPS pozostają bez zmian.

### Informacje o wersji 0.56

- Usunięto długą sekcję polecanych atrakcji ze strony głównej; dodano zwijany panel „Atrakcje w pobliżu”.
- Atrakcje nie są nanoszone na mapę podczas uruchamiania. Znaczniki pojawiają się tylko przy otwartym panelu i są usuwane po jego zamknięciu oraz przed startem nawigacji pełnoekranowej.
- Panel domyślnie wyszukuje w promieniu 50 km od GPS; można wybrać 10, 25 lub 100 km, filtrować kategorie i przeszukiwać nazwy oraz opisy.
- Dodano ręczne ustawienie punktu odniesienia środkiem mapy, gdy GPS jest niedostępny.
- Dodano formularz społecznościowego zgłaszania miejsca z GPS albo wskazaniem na mapie, kategorią, opisem i opcjonalną stroną internetową.
- Nowe wpisy są oznaczone jako niezweryfikowane, zapisane lokalnie i mogą być udostępniane/importowane przez link. Użytkownik może usunąć własny lokalny wpis.
- Nie ma jeszcze wspólnej bazy, automatycznej synchronizacji ani moderacji między użytkownikami — wymaga to backendu.
- Nie zmieniano silnika geokodowania, routingu pieszo/samochodem/rowerem ani prowadzenia nawigacji GPS. Nawigacja przed startem czyści warstwę atrakcji.

### Informacje o wersji 0.55

- Dodano formularz zgłaszania korków, wypadków/kolizji, remontów, zamknięć i zagrożeń na drodze.
- Miejsce zgłoszenia można pobrać z GPS albo wskazać dotknięciem mapy.
- Zgłoszenia są zapisywane lokalnie na urządzeniu, nanoszone na mapę i automatycznie wygasają po wybranym czasie (1, 2, 6 lub 12 godzin).
- Dodano udostępnianie pojedynczego zgłoszenia jako linku oraz import po otwarciu linku na innym urządzeniu.
- Dodano listę aktywnych zgłoszeń z możliwością pokazania, udostępnienia i usunięcia wpisu.
- Nie jest to jeszcze automatyczna wspólna baza wszystkich użytkowników: aplikacja statyczna bez backendu nie synchronizuje wpisów między urządzeniami. Link jest ręcznym sposobem przekazania zgłoszenia.
- Nie dodano kont, tokenów ani zewnętrznego serwera.
- Bez zmian w logice geokodowania, routingu, nawigacji GPS i integracji WMS.

### Informacje o wersji 0.54.1

- Dodano widoczny komunikat pod przyciskiem „Utrudnienia GDDKiA”, niezależny od zwijanego panelu „Informacje drogowe”.
- Przycisk zmienia napis na „Łączenie z Geoportalem…” w czasie pobierania i przywraca właściwy stan po sukcesie lub błędzie.
- Błędy połączenia i timeout są pokazywane bezpośrednio pod przyciskiem.
- Dodano stan dostępności ARIA przycisku (aria-busy).
- Poprawka diagnostyczna interfejsu; bez zmian w logice WMS, GetFeatureInfo, routingu i nawigacji.

### Informacje o wersji 0.54

- Po wyborze trasy samochodowej aplikacja pobiera GetCapabilities WMS (jeśli nie było wcześniej) i wykonuje serię zapytań GetFeatureInfo wzdłuż geometrii trasy.
- Punkty kontrolne są rozmieszczone adaptacyjnie na całym przebiegu; odpowiedzi są grupowane i buforowane przez 10 minut. Nieudane odczyty są liczone osobno, a lista wyników informuje o skali niekompletności.
- Znalezione obiekty są oznaczane na mapie i wyświetlane na liście w kolejności kilometrów od początku trasy.
- Panel ostrzega, że znaczniki są orientacyjnymi punktami odczytu WMS, a usługa obejmuje wyłącznie sieć dróg GDDKiA.
- Nie znalezienie obiektu w punktach próbkowania nie jest gwarancją, że na drodze nie ma utrudnienia.
- Bez zmian w logice geokodowania, routingu i nawigacji.

### Informacje o wersji 0.53

- Usunięto jedno duże zapytanie obejmujące prostokąt wokół całej trasy.
- Trasa jest dzielona na krótkie odcinki, a każde zapytanie pobiera dane tylko z wąskiego korytarza danego fragmentu.
- Zapytania są grupowane i wykonywane kolejno, z krótką przerwą.
- Dodano trzy globalne publiczne instancje Overpass i automatyczny fallback przy 502/504 lub innych błędach.
- Każdy fragment ma oddzielny cache; gdy część zapytań nie powiedzie się, wyświetlane są dostępne dane z jawnym ostrzeżeniem o niekompletności.
- Zwiększono wersję Service Workera/cache do 0.53.
- Bez zmian w logice geokodowania, routingu i nawigacji.

### Informacje o wersji 0.52

- Po wyborze przebiegu trasy samochodowej pobierane są oznaczone urządzenia z OpenStreetMap przez publiczny Overpass API.
- Punkty i odcinki są lokalnie dopasowywane do geometrii wybranej trasy; na mapie pojawiają się znaczniki fotoradarów, punktów OPP oraz kamer RedLight, a relacje OPP są rysowane jako odcinki.
- Panel pod metryką trasy pokazuje urządzenia posortowane według odległości od początku trasy oraz link do obiektu OSM.
- Wyniki poszczególnych fragmentów są tymczasowo buforowane w pamięci aplikacji (30 minut). Zmiana trybu podróży lub wyczyszczenie trasy czyści warstwę. Zapytania korzystają z kilku publicznych instancji Overpass z mechanizmem przełączenia przy błędzie.
- Dane OSM są społecznościowe i niepełne. Oficjalna mapa CANARD pozostaje źródłem do sprawdzania aktualnych lokalizacji.
- Nie zmieniano silnika wyznaczania tras ani nawigacji GPS.

**Ograniczenia:** usługi Overpass są publiczną współdzieloną infrastrukturą i mogą być ograniczane lub niedostępne. Przed produkcyjnym wykorzystaniem warto wdrożyć własny cache/backend albo wybranego dostawcę z gwarantowanym poziomem usługi. Dane OSM wymagają atrybucji i są udostępniane na licencji ODbL.

### Informacje o wersji 0.51

- Dodano przełączaną warstwę WMS utrudnień GDDKiA na mapie Leaflet.
- Aplikacja odczytuje nazwy warstw i obsługiwane formaty szczegółów z GetCapabilities. Kliknięcie obiektu próbuje pobrać atrybuty przez GetFeatureInfo.
- Warstwa ma osobny panel stanu, atrybucję źródła i obsługę błędu usługi.
- Zwiększono wersję Service Workera i nazwę cache do 0.51.
- Nie zmieniano kodu geokodowania, routingu pieszo/samochodem/rowerem ani prowadzenia nawigacji.

**Ograniczenia prototypu:** działanie zależy od dostępności publicznej usługi WMS oraz od tego, czy serwer zezwala na zapytania GetCapabilities/GetFeatureInfo z przeglądarki. Jeśli polityka CORS Geoportalu blokuje te zapytania, warstwa nie uruchomi się w tej wersji i potrzebny będzie kontrolowany proxy po stronie backendu. Przed zastosowaniem komercyjnym trzeba potwierdzić warunki ponownego wykorzystania i wymagane oznaczenie źródła.

## Kierunek rozwoju

1. Utrzymać ogólnopolski zasięg wyszukiwania i planowania tras.
2. Zbudować krajowy katalog atrakcji ze źródłami, współrzędnymi i datą weryfikacji.
3. Zintegrować zweryfikowane geometrie szlaków pieszych i rowerowych z krajowych oraz otwartych źródeł.
4. Dodać warstwy urządzeń CANARD i automatyczne ostrzeżenia na trasie.
5. Zintegrować zdarzenia drogowe i — po wyborze dostawcy — dane o natężeniu ruchu.
6. Przygotować backend dla kont, synchronizacji, zdjęć, ocen i komentarzy.
7. Rozwijać tryb offline i późniejszą obsługę krajów sąsiednich.

**Zasada wiarygodności:** aplikacja nie może przedstawiać danych przykładowych, niezweryfikowanych lub niedostępnych jako kompletnego, aktualnego i oficjalnego rejestru.
