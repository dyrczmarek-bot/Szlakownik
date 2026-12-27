# Historia wersji Szlakownika

## 0.88 — bezpieczne ponowienie przetwarzania prywatnego oryginału
- Dodano w galerii przycisk „Utwórz brakujące kopie WebP” dla zwykłych szkiców, które mają prywatny oryginał, ale nie mają ani kopii display, ani thumbnail.
- Operator może ponowić przetwarzanie bez ponownego przesyłania oryginału. Backend pobiera go bezpośrednio z prywatnego Supabase Storage i korzysta z istniejącego, sprawdzonego procesora.
- Endpoint wymaga tokenu operatora, sprawdza właściciela, status draft, typ ordinary, istnienie źródła i brak obu kopii.
- Jeśli istnieje już choć jedna kopia, automatyczne ponowienie jest blokowane. Nie nadpisuje ani nie usuwa istniejących danych.
- Po przetworzeniu galeria ponownie weryfikuje zapisane kopie przez istniejący endpoint; oryginał pozostaje niezmieniony i prywatny.
- Bez migracji SQL i zmian w RLS, Storage, buckecie, tokenach, publikacji, PWA, mapie i nawigacji.

## 0.87 — weryfikacja bezpiecznych kopii WebP w galerii
- Dodano przycisk „Sprawdź kopie WebP” dla szkiców, które mają przygotowane obie kopie: display i thumbnail.
- Galeria wywołuje uwierzytelniony endpoint prywatnego podglądu, który ponownie pobiera obie kopie z prywatnego Supabase Storage i sprawdza format WebP, rozmiar, wymiary, SHA-256 oraz brak EXIF, IPTC, XMP i ICC.
- Wynik kontroli pokazuje status każdej kopii i flagi metadanych; nie zwraca oryginału, współrzędnych GPS ani ścieżek obiektów.
- Szkice bez obu kopii są wyraźnie oznaczone jako oczekujące na przetworzenie; nie są traktowane jako zaliczone.
- Bez zmian w bazie, migracjach SQL, RLS, politykach Storage, tokenach, publikacji, PWA, mapie i nawigacji.

## 0.86 — prywatna galeria szkiców i kontrola EXIF/GPS
- Dodano ekran /operator-gallery z listą maksymalnie 100 prywatnych szkiców operatora, podglądem miniatur i kopii WebP.
- Lista nie ujawnia dokładnych współrzędnych GPS, ścieżek obiektów ani oryginałów zdjęć.
- Dodano diagnostyczne sprawdzanie metadanych oryginału: EXIF, GPS, IPTC, XMP i ICC. Endpoint zwraca jedynie flagi obecności, nigdy samych współrzędnych.
- Token pozostaje wyłącznie w pamięci bieżącej karty; obrazy są pobierane przez autoryzowane żądania z no-store.
- Brak publikacji, usuwania, raportowania, moderacji i dostępu wieloużytkownikowego. Nie zmieniono RLS, polityk Storage ani bucketa.
- Bez zmian w PWA, mapie, nawigacji, routingu i lokalnym zapisie zdjęć.


## 0.85 — zweryfikowany prywatny podgląd zdjęć
- Dodano uwierzytelniony podgląd zwykłych szkiców zdjęć dostępny wyłącznie dla operatora.
- Backend ponownie pobiera kopie WebP z prywatnego Supabase Storage i weryfikuje format, wymiary, rozmiar, SHA-256 oraz brak EXIF, IPTC, XMP i ICC.
- Ekran /operator-preview przyjmuje UUID i token operatora lokalnie; token nie jest zapisywany.
- Obrazy są pobierane przez autoryzowane żądania z nagłówkiem Bearer i odpowiedziami Cache-Control: private, no-store. Przeglądarka używa tylko tymczasowych Blob URL-i w pamięci karty; nie powstają podpisane ani udostępnialne URL-e.
- Oryginał source nigdy nie jest zwracany przez endpoint podglądu.
- Nie zmieniono RLS, polityk Storage, widoczności bucketa ani statusów publikacji. Nie dodano migracji SQL.
- Bez zmian w PWA, mapie, nawigacji, routingu i lokalnym zapisie zdjęć. Panorama 360° i publiczna publikacja pozostają wyłączone.


## 0.82 — fundament architektury galerii zdjęć (bez publicznej publikacji)
- Dodano niezależnego od dostawcy klienta REST, który komunikuje się wyłącznie z przyszłym API Szlakownika.
- Dodano bazowy schemat PostgreSQL/PostGIS dla użytkowników, zdjęć z pozycją GPS, plików, kontroli jakości panoram 360° i zgłoszeń.
- Opisano kontrakt API, prywatny magazyn oryginałów, publiczne warianty po przetworzeniu, mapowanie dostawcy logowania i etapy uruchomienia.
- Dodano testy walidacji klienta i obsługi odpowiedzi API.
- Nie utworzono projektu Supabase ani żadnej usługi zewnętrznej. Migracja SQL nie została uruchomiona, klient REST nie jest podłączony do UI, zdjęcia nadal zapisują się wyłącznie jako lokalne szkice IndexedDB.
- Bez zmian w routingu, GPS, nawigacji, aparacie i istniejącym zapisie lokalnym.

## 0.81 — poprawa widoczności przycisku zdjęcia
- Na podstawie zrzutu ekranu z Androida ustalono, że przycisk aparatu nakładał się na kartę następnego manewru i był niemal niewidoczny przez niski kontrast.
- Przeniesiono przycisk na prawą krawędź, do środkowej części ekranu, z dala od górnych komunikatów, karty manewru i przycisku „Wyśrodkuj”.
- Zwiększono przycisk do 60 px, dodano białe tło, ciemne obramowanie, wyraźny symbol i wysoki poziom warstwy.
- Dodano jawny selektor `.navigation-photo-button[hidden]`, żeby ukrywanie działało mimo bazowego stylu `display:grid`.
- Bez zmian w logice nawigacji, routingu, GPS ani zapisu zdjęć. Wymaga ponownego testu na Androidzie.

## 0.80 — prototyp zdjęć z pieszej nawigacji
- Dodano mały przycisk aparatu w pełnoekranowej nawigacji; jest widoczny wyłącznie dla aktywnej trasy pieszej z planera, po uzyskaniu pozycji GPS. Nie zmieniono routingu ani logiki nawigacji.
- Panel aparatu pozwala wybrać zwykłe zdjęcie; pozycja „Panorama sferyczna 360°” jest pokazana jako „w przygotowaniu”, bez uruchamiania niegotowego modułu.
- Zwykłą fotografię można zrobić tylnym aparatem telefonu przez wejście plikowe Androida albo wybrać z galerii. Dodano podgląd, opis do 240 znaków i lokalizację z ostatniego odczytu GPS nawigacji.
- Przy zdjęciu wybranym z galerii użytkownik musi potwierdzić, że fotografia została wykonana w bieżącym miejscu; odczyt EXIF i ręczna korekta pinezki pozostają na kolejny etap.
- Dodano lokalne szkice w IndexedDB wraz z listą i usuwaniem. Ograniczenie do 25 MB na plik chroni pamięć urządzenia.
- Publiczna publikacja i wspólna mapa zdjęć nie są jeszcze dostępne. Wymagają zaprojektowania i uruchomienia backendu, bazy danych i magazynu zdjęć; nie wysyłamy fotografii do zewnętrznej usługi.
- Bez zmian w geokodowaniu, katalogu atrakcji, routingu pieszym/samochodowym/rowerowym, nawigacji GPS, głosie, warstwach drogowych i GPX.

## 0.79 — audyt lokalizacji atrakcji, partia 1
- Zmieniono kryterium weryfikacji współrzędnych: źródło musi wskazywać ten sam rodzaj punktu, który opisuje `coordinatePoint`; ogólny GPS atrakcji nie potwierdza automatycznie wejścia ani kasy.
- Białowieski Park Narodowy: pinezka przeniesiona z obszaru Rezerwatu Pokazowego Żubrów do Muzeum Przyrodniczo-Leśnego przy Parku Pałacowym 11 (korekta ok. 3,45 km).
- Park Mużakowski: pinezka przeniesiona do głównego wejścia od polskiej strony przy skrzyżowaniu ul. Hutniczej i Wybrzeżnej.
- Łazienki Królewskie: obniżono status jakości do `approximate`; dotychczasowe źródło podawało lokalizację pawilonu toalety przy Pomniku Chopina, a nie dokładnej bramy.
- Katalog: 80 pozycji, 79 `verified-source`, 1 `approximate`.
- Pozostałe współrzędne pozostawiono bez zmian do czasu potwierdzenia ich rzeczywistego punktu docelowego.

## 0.78 — automatyczny obrót mapy według kierunku ruchu
- Dodano tryb heading-up: mapa obraca się odwrotnie do rzeczywistego kierunku przemieszczania z GPS, aby kierunek ruchu był u góry ekranu.
- Kurs GPS jest filtrowany według trybu podróży, prędkości i dokładności. Jeśli `coords.heading` jest niedostępny, kierunek jest wyliczany z kilku pozycji zebranych w oknie odległości/czasu.
- Wygładzanie wykorzystuje najkrótszą różnicę kątową i szybszą reakcję na duży skręt. W czasie postoju lub słabego sygnału mapa zachowuje ostatni prawidłowy kierunek.
- Obracany jest tylko kontener warstw mapy; kontrolki, przyciski i panele pozostają poziome, a znacznik pozycji jest kontr-obracany wokół kotwicy GPS.
- Ręczne przeciąganie/zbliżanie przełącza widok na północ u góry; „Wyśrodkuj” przywraca nawigację heading-up.
- Działa dla trybu pieszego, rowerowego i samochodowego. Nie zmieniono logiki tras, głosu, GPS, automatycznego przeliczania, pogody ani wyszukiwania.
- Kafelki podkładu OSM są rastrowe — ich napisy i symbole obracają się razem z mapą.

## 0.77 — znaczniki środków transportu
- Zmieniono wyłącznie ikonę bieżącej pozycji podczas nawigacji: pieszo pozostaje wędrowiec, samochodem jest samochód, rowerem rowerzysta.
- Zachowano ten sam wymiar ikony, punkt zakotwiczenia, cień i sposób aktualizowania współrzędnych GPS.
- Zmiana ikony jest stosowana przy pierwszym utworzeniu znacznika oraz przy ponownym rozpoczęciu nawigacji po zmianie trybu.
- Bez zmian w routingu, automatycznym przeliczaniu samochodowym, GPS, głosie, pogodzie, wyszukiwaniu adresów i pozostałych funkcjach.

## 0.76 — czytelny panel pogody w nawigacji poziomej
- Usunięto zbyt wąskie ograniczenie szerokości widżetu pogody w poziomie (190 px, a na niskim ekranie 160 px).
- Rozwijany panel pogody ma teraz do 320 px szerokości, a na bardzo niskim ekranie poziomym do 300 px; przycisk „Pogoda” zachowuje kompaktowy wygląd i położenie.
- Ograniczono maksymalną wysokość panelu i włączono przewijanie jego zawartości wewnątrz, aby prognoza pozostała dostępna.
- Zmiany dotyczą tylko orientacji poziomej. Widok pionowy i pozostałe poprawki nawigacji pozostają bez zmian.

## 0.75 — bardziej kompaktowa nawigacja pozioma
- Zmniejszono kartę manewru w poziomie (do 310 px / 34% szerokości), zmniejszono ikonę, tekst i odstępy; karta jest przypięta 8 px od dolnej krawędzi.
- Pasek statusu GPS ograniczono do maksymalnie 420 px / 44% szerokości, a przycisk zakończenia nawigacji zmniejszono.
- Ukryto stały pozytywny komunikat o utrzymaniu ekranu włączonego; ostrzeżenia o zwolnionej blokadzie nadal są widoczne.
- W poziomie ukryto dodatkową nazwę ulicy pod treścią manewru. Pogoda pozostaje po prawej stronie poniżej górnych kontrolek, a przycisk wyśrodkowania przy dolnej prawej krawędzi.
- Zmiany dotyczą wyłącznie poziomego układu. Widok pionowy, automatyczne przeliczanie tras samochodowych z 0.74 i routing pieszy/rowerowy pozostają bez zmian.

## 0.74 — automatyczne przeliczanie tras samochodowych i układ poziomy
- Dodano adaptacyjny układ poziomej nawigacji: ograniczono szerokość statusu GPS, przeniesiono kartę manewru do dolnego lewego rogu i zmniejszono jej elementy, pozostawiając pogodę i wyśrodkowanie przy krawędziach ekranu.
- Po trzech kolejnych wiarygodnych odczytach GPS potwierdzających zjazd z trasy samochodowej aplikacja automatycznie pyta Valhallę o nowy przebieg od aktualnej lokalizacji do celu; przy dokładności gorszej niż ±45 m wymaga czterech potwierdzeń, a dopuszczalny próg GPS dla auta rozszerzono do ±65 m.
- Zachowywane są nieosiągnięte punkty pośrednie; wynik jest wyświetlany bez dopasowania mapy do całej trasy, aby nie zmieniać bieżącego zbliżenia.
- Zabezpieczenia: pojedyncze aktywne przeliczenie, ograniczenie częstotliwości, narastający odstęp po błędach i identyfikator sesji uniemożliwiający zastosowanie starego wyniku po zatrzymaniu nawigacji.
- Automatyczne przeliczanie dotyczy tylko samochodu. Zachowano routing pieszy (w tym preferencję najkrótszej trasy z 0.73), routing rowerowy, wyszukiwanie adresów i pozostałe funkcje.

## 0.73 — krótsze trasy piesze i synchronizacja nawigacji GPS
- Dla tras pieszych dodano jawne `costing_options.pedestrian.shortest=true`; ranking alternatyw pieszych preferuje najkrótszy przebieg zamiast kompromisu czasu i długości. Trasy samochodowe i rowerowe zachowują dotychczasowe kryteria.
- Ta sama opcja najkrótszej odległości jest stosowana w każdym odcinku długiej trasy pieszej.
- Dopasowanie GPS ograniczono do lokalnego okna postępu trasy i oczekiwanego ruchu. Powtórzone/starsze odczyty są ignorowane, a bliskie równoległe fragmenty nie powinny przestawiać postępu na dalszy odcinek.
- Zwiększono wyprzedzenie zapowiedzi głosowych w zależności od prędkości i dokładności GPS; zwykła zapowiedź nie anuluje poprzedniej, a komenda „Teraz” może ją zastąpić.
- Manewry, które zostały już minięte, są pomijane, zamiast odczytywać spóźnioną instrukcję.
- Bez zmian w wyszukiwaniu adresów, routingu samochodowym i rowerowym oraz katalogu atrakcji.

## 0.72 — audyt i weryfikacja ostatnich 11 lokalizacji
- Zweryfikowano pozostałe 11 współrzędnych atrakcji na podstawie źródeł publikujących jawne GPS lub geometrię konkretnych obiektów.
- Wszystkie 80 rekordów katalogu ma teraz status `verified-source`; liczba wpisów `approximate` wynosi 0.
- Każdy zweryfikowany rekord zawiera `coordinatePoint`, `coordinateSource` i `coordinateSourceUrl`.
- Pinezki wskazują konkretne budynki, terminal, komorę śluzy albo punkt wejściowy. Dla KPN wybrano bramę przy Wang; dla Łazienek pawilon z oficjalnym GPS w rejonie bramy przy Pomniku Chopina; dla Słowińskiego Parku Narodowego punkt dojazdowy i wejściowy w Rąbce na szlak do Wydmy Łąckiej.
- Zaktualizowano numer katalogu, stopkę aplikacji oraz wersję Service Workera/cache do 0.72.
- Zachowano pozostałe funkcje aplikacji. Bez zmian w logice geokodowania, wyszukiwania adresów, routingu pieszym/samochodowym/rowerowym i nawigacji GPS.

## 0.71 — kolejna korekta 25 pinezek katalogu atrakcji
- Poprawiono 25 kolejnych lokalizacji na podstawie jawnych współrzędnych GPS lub współrzędnych obiektów.
- Dla każdej nowej lokalizacji zapisano `coordinatePoint`, `coordinateSource` i `coordinateSourceUrl`.
- Po zmianie 69 z 80 atrakcji ma potwierdzone współrzędne źródłowe; 11 rekordów nadal pozostaje orientacyjnych.
- Skorygowano m.in. Kazimierz Dolny, Księży Młyn, Arkadię, Morskie Oko, Krupówki, Górę Świętej Anny, Solinę, Połoninę Wetlińską, Białowieżę, Malbork, Westerplatte, Jasną Górę, Pszczynę, Ogrodzieniec, Sandomierz, Frombork, Grunwald, Poznań, Gniezno, Szczecin, Kołobrzeg, Międzyzdroje i Świnoujście.
- Dla parków i dużych obiektów wskazano konkretny punkt wejściowy lub reprezentacyjny; pinezka nie udaje granicy całego obszaru.
- Bez zmian w logice geokodowania, routingu i nawigacji.

## 0.70 — korekta 38 pinezek katalogu atrakcji
- Poprawiono 38 lokalizacji na podstawie jawnych współrzędnych GPS lub współrzędnych obiektu ze wskazanych źródeł.
- Dodano do wszystkich 44 zweryfikowanych rekordów metadane `coordinatePoint`, `coordinateSource` i `coordinateSourceUrl`.
- Łącznie 44 z 80 rekordów mają współrzędne ze źródeł; 36 pozycji pozostaje orientacyjnych i wymaga kolejnej kontroli.
- Korygowano m.in. Rynek Wrocławia, Szczeliniec, Błędne Skały, Biskupin, Ciechocinek, Mysią Wieżę, Lublin, Kozłówkę, Zwierzyniec, Łagów, Palmiarnię, Łódź, Wawel, Wieliczkę, Trzy Korony, Żelazową Wolę, Czersk, Płock, Krasiejów, Łańcut, Sanok, Przemyśl, Kruszyniany, Gdańsk, Hel, Nikiszowiec, Guido, Chęciny, Krzyżtopór, Kadzielnię, Olsztyn i Kórnik.
- Bez zmian w logice filtrowania, wyszukiwania, routingu i nawigacji.

## 0.69 — cały katalog Polski i poprawa lokalizacji Panoramy
- Dodano opcję zasięgu „Cała Polska — wszystkie atrakcje”, która pomija filtr odległości, ale zachowuje filtrowanie kategorii i wyszukiwanie.
- Katalog krajowy działa także bez GPS; lista pokazuje miejscowość i województwo, jest sortowana regionalnie, a wybór pozycji centruje mapę.
- W trybie całego kraju na mapie wyświetlana jest tylko pinezka wybranej atrakcji, żeby zachować czytelność.
- Poprawiono współrzędne Panoramy Racławickiej zgodnie z oficjalnymi współrzędnymi MNWr: 51°06′38.3″ N, 17°02′40.9″ E; rekord zmieniono na `verified-source`.
- Karkonoski Park Narodowy zachowuje reprezentacyjny punkt w okolicy Karpacza; nie jest to próba oznaczenia granic całego parku jedną pinezką.
- W katalogu jest teraz 8 rekordów ze współrzędnymi ze źródeł jawnych i 72 lokalizacje orientacyjne.
- Bez zmian w geokodowaniu, routingu i nawigacji.

## 0.68 — ogólnopolski katalog atrakcji
- Dodano statyczny plik `data/attractions-poland.json` zawierający 80 wybranych atrakcji, po 5 z każdego województwa.
- Katalog jest pobierany z tego samego hosta co aplikacja i dołączony do Service Workera; panel nie wykonuje już zapytań do publicznych serwerów Overpass.
- Zachowano sześć dotychczasowych atrakcji pilotażowych z Gór Sowich.
- Status panelu rozróżnia katalog krajowy, pilotaż i propozycje lokalne.
- 7 współrzędnych ma potwierdzenie w źródłach z jawnymi wartościami, 73 lokalizacje są orientacyjne i wymagają kontroli mapowej.
- Zdjęcia nadal są pobierane na żądanie z Wikimedia Commons; propozycje społeczności pozostają lokalne i niezsynchronizowane.
- Bez zmian w wyszukiwaniu adresów, routingu, nawigacji i informacjach drogowych.

## 0.67 — kontrolki nawigacji i pojedyncze znaczniki RedLight
- Przy uruchomieniu nawigacji zdejmowane są klasy kompaktowego planowania, które wygrywały kaskadę CSS i ukrywały kartę manewru, pogodę oraz przycisk wyśrodkowania.
- Po zakończeniu nawigacji przywracany jest tryb planowania, jeśli nadal jest aktywny.
- Podczas nawigacji widoczne są karta strzałki/manewru, pogoda, wskaźnik ekranu i stale dostępny przycisk „Wyśrodkuj”.
- Relacja OSM RedLight tworzy jeden znacznik skrzyżowania, a nie osobne znaczniki dla każdego urządzenia z relacji.
- Bliskie znaczniki RedLight są grupowane w promieniu 55 m przy zbliżonym położeniu wzdłuż trasy. Dymek prezentuje liczbę urządzeń i powiązane obiekty OSM.
- Podsumowanie pokazuje liczbę skrzyżowań i łączną liczbę elementów RedLight; fotoradary i OPP pozostają oddzielne.
- Bez zmian w logice geokodowania, routingu i nawigacji głosowej.

## 0.66 — przycisk Nawiguj obok wyznaczania trasy
- Przeniesiono istniejący przycisk startu GPS obok „Wyznacz trasę” i skrócono etykietę do „Nawiguj”.
- Przycisk pozostaje ukryty do chwili poprawnego wyznaczenia trasy; nadal korzysta z istniejącego handlera `startNavigation` i kontroli widoczności.
- Podczas nawigacji przycisk startu znika, a niżej pozostają sterowanie zakończeniem i głosem.
- Bez zmian w geokodowaniu, obliczaniu tras i nawigacji.

## 0.65 — bardziej kompaktowy ekran planowania
- Usunięto powtórzony nagłówek i wstępne bloki objaśnień w trybie planowania.
- Zmniejszono wysokość mapy do 170–205 px na telefonie i maks. 260 px na większych ekranach.
- Ukryto wyłącznie początkowy status „Gotowy do planowania”; komunikaty o wyszukiwaniu i błędach pozostają widoczne.
- Uporządkowano kolejność: A/B, punkty pośrednie, sposób podróży, wyznaczenie trasy, a na końcu narzędzia czyszczenia.
- Bez zmian w widoku głównym, geokodowaniu, routingu i nawigacji.

## 0.64 — bezpośredni dostęp do narzędzi planowania
- Panel A–B został przeniesiony bezpośrednio pod mapę wewnątrz panelu mapy.
- W trybie planowania mapa jest kompaktowa, a pod nią od razu widać przycisk lokalizacji oraz formularz punktów A/B, punktów pośrednich, wybór trybu podróży i wyznaczenie trasy.
- Pozostałe narzędzia i widgety strony głównej są ukrywane tylko w trybie planowania.
- Strona główna zachowuje dotychczasowy układ.
- Naprawiono markup komunikatu diagnostycznego planowania.
- Bez zmian w geokodowaniu, routingu, wariantach tras i nawigacji GPS.

## 0.63 — poprawa rozpoznawania adresów
- Obsługa numeru przed nazwą ulicy, numeru doklejonego na końcu oraz prefiksu „ul.”.
- Nieudane rozpoznanie sklejonej miejscowości nie blokuje lokalnego wyszukiwania w pobliżu GPS/mapy.
- Po nieudanej próbie rozdzielenia ciągu na miejscowość i ulicę parser przechodzi do zapytań dla strukturalnych kandydatów.
- Weryfikacja dokładnego numeru domu i nazwy ulicy, jeśli Photon zwróci to pole.
- Testy parsera obejmują sześć wariantów ulicy i numeru oraz pięć kolejności adresu z miejscowością.
- Bez zmian w logice nawigacji i obliczaniu tras.

## 0.62 — naprawa nawigacji GPS i komunikatów
- Naprawiono powielony selektor CSS pełnego ekranu; panel mapy jest jawnie przełączany w tryb fixed viewport i zajmuje cały ekran.
- Pomiar pozycji względem trasy korzysta z projekcji na segmenty i interpoluje postęp w metrach, zamiast mierzyć do punktów geometrii.
- Wykrywanie zejścia z trasy wymaga trzech wiarygodnych odczytów GPS; słaba dokładność nie powoduje alarmu.
- Ograniczono skok postępu pojedynczym odczytem i zachowano postęp monotoniczny.
- Głosowe komendy są budowane z aktualnej odległości (etapy około 120/45/15 m), zamiast korzystać ze stałego tekstu alertu API.
- Potwierdzenie celu mierzy odległość do rzeczywistego punktu końcowego i wymaga dwóch kolejnych odczytów; głos „Dotarłeś do celu” nie jest anulowany przy zatrzymaniu nawigacji.
- Warianty tras, adresy i algorytm routingu pozostają bez zmian.

## 0.61 — lżejsze, kategoryzowane zapytania OSM
- Dodano osobne zapytania OSM dla kategorii atrakcji; zmiana filtra kategorii uruchamia pobieranie odpowiednich rekordów.
- Skrócono deklarowany czas zapytania do 20 sekund, ustawiono limit pamięci 64 MiB i ograniczono wynik do 700 obiektów.
- Jedna akcja wyszukiwania wykonuje maksymalnie dwie próby na różnych instancjach Overpass; kolejne próby rotują serwery.
- Dodano przycisk ręcznego ponowienia z 20-sekundową przerwą.
- Skrócono komunikaty błędów i usunięto surowe odpowiedzi serwera z tekstu statusu.
- Cache jest rozdzielony według promienia i kategorii, a ręczne ponowienie omija cache.
- Bez zmian w zdjęciach, nawigacji i routingu.

## 0.60 — poprawa pobierania danych OSM
- Dodano dodatkowe kategorie i tagi obiektów turystycznych OSM, aby katalog wykrywał szerszy zakres atrakcji.
- Dodano trzy instancje Overpass i sekwencyjny fallback przy błędach HTTP, CORS i timeoutach.
- Zwiększono czas na zapytanie do 60 sekund i limit wyniku do 1200 obiektów.
- Zmieniono deduplikację: odrzuca duplikaty po nazwie i bliskiej lokalizacji lub bardzo bliskie punkty tej samej kategorii, ale nie różne atrakcje w sąsiedztwie.
- Skrócono cache pustych wyników do 5 minut; poprawne katalogi pozostają buforowane 12 godzin.
- Status wyników pokazuje liczbę pobranych i dodanych obiektów oraz użyty serwer Overpass.
- Bez zmian w zdjęciach, nawigacji i routingu.

## 0.59 — większy katalog i fotografie atrakcji
- Dodano dynamiczne pobieranie nazwanych atrakcji z OpenStreetMap/Overpass w wybranym promieniu 10/25/50/100 km.
- Zmiana promienia odświeża katalog; wyniki są sortowane od najbliższych, deduplikowane i buforowane lokalnie przez 12 godzin.
- Zapytanie wysyła do Overpass zaokrąglone współrzędne punktu odniesienia (około 100 m), o czym informuje panel.
- Dodano fotografie pilotażowych miejsc z konkretnych plików Wikimedia Commons oraz wyszukiwanie zdjęć z OSM/Commons dla nowych atrakcji.
- Wyświetlane są wyłącznie zdjęcia, dla których Commons zwrócił rozpoznaną otwartą licencję; karta pokazuje autora, link do źródła i licencję.
- Zamiast ikony kategorii karta pokazuje fotografię albo komunikat o braku fotografii z dozwoloną licencją.
- Dodano atrybucję danych OpenStreetMap (ODbL). Routing i nawigacja bez zmian.

## 0.58 — poprawa panelu i przewijania atrakcji
- Schowano promień, kategorię, wyszukiwarkę i przyciski lokalizacji pod rozwijanym przyciskiem „Filtry i wyszukiwanie”.
- Powiększono kartę szczegółową; opis jest pełnoszerokościowy i przewijany niezależnie od reszty ekranu.
- Dostosowano podział wysokości mapy i karty oraz obliczanie wysokości widoku względem rzeczywistego nagłówka, także po zmianie orientacji.
- Bez zmian w danych atrakcji, geokodowaniu, routingu i nawigacji GPS.

## 0.57 — dzielony widok mapy i szczegółów atrakcji
- Tryb atrakcji zajmuje ekran: mapa w górnej części, karta szczegółowa wybranego miejsca pod mapą.
- Zastąpiono dymki na mapie małymi ikonami; kliknięcie ikony zmienia wybraną kartę.
- Dodano poziomy wybór wyników, miniaturę zdjęcia, atrybucję źródła/licencji i przewijany opis.
- Dodano zdjęcie Zamku Książ z Wikimedia Commons (Agnieszeczka, CC BY-SA 4.0) wraz z widocznym podpisem i linkiem do licencji.
- Pozostałe rekordy mogą pokazywać zdjęcia po uzupełnieniu zweryfikowanych zasobów i licencji.
- Bez zmian w logice geokodowania, silniku tras, routingu i nawigacji GPS.

## 0.56 — atrakcje w pobliżu i propozycje społeczności
- Zastąpiono stałą sekcję polecanych atrakcji zwijanym panelem „Atrakcje w pobliżu”.
- Domyślny promień 50 km od GPS, regulacja 10/25/50/100 km, filtry kategorii i wyszukiwarka.
- Atrakcje są dodawane do mapy tylko przy otwartym panelu; warstwa jest czyszczona po zamknięciu i przed uruchomieniem nawigacji.
- Dodano formularz propozycji społeczności z lokalizacją GPS lub punktem mapy, kategorią, opisem i opcjonalnym adresem strony.
- Propozycje są lokalne, niezweryfikowane i możliwe do przekazania linkiem; brak globalnej synchronizacji i moderacji bez backendu.
- Bez zmian w geokodowaniu, silniku tras, routingu i nawigacji GPS.

## 0.55 — zgłoszenia drogowe kierowców (prototyp bez konta)
- Dodano zgłoszenia korków, wypadków/kolizji, remontów, zamknięć i zagrożeń.
- Lokalizacja z GPS lub wskazanie punktu na mapie.
- Lokalne przechowywanie, znaczniki na mapie, lista zgłoszeń i automatyczne wygasanie.
- Udostępnianie zgłoszeń przez link oraz import otwartego linku na innym urządzeniu.
- Brak automatycznej wspólnej bazy i synchronizacji — do tego potrzebny jest backend. Bez dodatkowych kont i usług zewnętrznych.
- Routing i nawigacja bez zmian.

## 0.54.1 — widoczne komunikaty warstwy GDDKiA
- Dodano status warstwy bezpośrednio pod przyciskiem, również gdy zwijany panel „Informacje drogowe” jest zamknięty.
- Podczas łączenia przycisk pokazuje stan ładowania; po błędzie wyświetlany jest czytelny komunikat i przycisk wraca do normalnego stanu.
- Rozróżniono timeout od pozostałych błędów połączenia.
- Zwiększono wersję Service Workera/cache.
- Bez zmian w logice WMS, tras i nawigacji.

## 0.54 — remonty i utrudnienia GDDKiA na trasie
- Dodano automatyczne próbkowanie geometrii wybranej trasy samochodowej przez GetFeatureInfo oficjalnej usługi WMS.
- Wyniki prezentowane są na mapie i na liście wraz z kilometrażem od początku trasy.
- Dodano buforowanie odpowiedzi i obsługę wyników częściowych.
- Wyraźnie oznaczono ograniczenie zasięgu do sieci dróg GDDKiA oraz orientacyjny charakter punktu odczytu WMS.
- Bez zmian w routingu i nawigacji GPS.

## 0.53 — poprawa stabilności danych urządzeń na długich trasach
- Zastąpiono jedno rozległe zapytanie korytarzem podzielonym na mniejsze fragmenty trasy.
- Dodano fallback na kilka publicznych instancji Overpass.
- Dodano buforowanie per fragment oraz ostrzeżenie, gdy wyniki są częściowe.
- Zwiększono Service Worker/cache do 0.53.
- Routing i nawigacja bez zmian.

## 0.52 — urządzenia kontroli ruchu na wyznaczonej trasie
- Po wyznaczeniu trasy samochodowej pobierane są oznaczone obiekty OSM w korytarzu trasy.
- Dodano oznaczenia fotoradarów, punktów OPP i kamer RedLight.
- Relacje OPP są rysowane jako odcinki; markery są dopasowywane do geometrii wybranego wariantu.
- Dodano listę urządzeń posortowaną według odległości od początku trasy.
- Dodano tymczasowy cache odpowiedzi Overpass i obsługę dwóch publicznych endpointów.
- Zachowano oficjalny link do CANARD i wyraźne oznaczenie niekompletności danych społecznościowych.
- Bez zmian w logice geokodowania, routingu pieszo/samochodem/rowerem i nawigacji GPS.

## 0.51 — warstwa utrudnień GDDKiA
- Dodano przełączaną warstwę WMS Geoportalu na mapie.
- Warstwy i format informacji o obiekcie są wykrywane z GetCapabilities.
- Kliknięcie mapy przy włączonej warstwie odpytuje GetFeatureInfo, jeśli usługa udostępnia ten interfejs.
- Dodano status połączenia i obsługę błędów.
- Zwiększono wersję cache Service Workera.
- Bez zmian w logice geokodowania, planowania tras i nawigacji.
- Zakres danych ograniczony do zdarzeń raportowanych na sieci GDDKiA; to nie jest dostawca korków/live traffic.

## 0.50 — odświeżanie PWA
- Wymuszenie sprawdzenia aktualizacji Service Workera i odświeżenia aplikacji po zmianie kontrolera.
