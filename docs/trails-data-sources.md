# Szlaki piesze — audyt źródeł i bezpieczna integracja

Stan audytu: 2027-01-01. Ten dokument rozdziela źródła oficjalne, społecznościowe i uzupełniające. Nie zakłada, że jedno źródło stanowi kompletną bazę szlaków w Polsce.

## 1. PTTK — źródło do potwierdzania szlaków zarządzanych przez PTTK

- Portal krajowy: https://szlaki.pttk.pl/
- Portal krajowy działa jako mapa województw prowadząca do regionalnych platform. W publicznie dostępnej stronie nie znaleziono jednej ogólnopolskiej usługi API ani jednego otwartego zbioru geometrii do pobrania.
- Regionalna platforma Dolnego Śląska: https://dolnoslaskie.szlaki.pttk.pl/mapa
- Opis platformy Dolnego Śląska podaje ponad 7000 km prezentowanych szlaków, planowanie tras i eksport GPX. PTTK wskazuje, że odpowiada za aktualność wyłącznie tych szlaków pieszych, którymi administruje; nie odpowiada za szlaki innych organizacji.
- Wniosek: linkować do map regionalnych jako źródła weryfikacji. Nie kopiować geometrii z interfejsu PTTK ani nie automatyzować eksportu bez potwierdzenia warunków/licencji i uzgodnienia dostępu do danych.

## 2. OpenStreetMap — ogólnopolska warstwa otwarta

- Dane OSM opisują oznakowane szlaki piesze jako relacje `type=route` i `route=hiking` (w praktyce także `route=foot` lub `route=walking`), zwykle z dodatkowymi tagami `name`, `ref`, `network`, `operator`, `colour` i `osmc:symbol`.
- Typy sieci `iwn`, `nwn`, `rwn`, `lwn` oznaczają odpowiednio znaczenie międzynarodowe, krajowe, regionalne i lokalne. Polska instrukcja mapowania zaleca `network=rwn` dla szlaków PTTK, ale sam tag nie jest dowodem zarządzania przez PTTK.
- Licencja: ODbL. Wymagana czytelna atrybucja „© OpenStreetMap contributors”; przy redystrybucji zmodyfikowanej/połączonej bazy trzeba uwzględnić obowiązki share-alike.
- Linki: https://www.openstreetmap.org/copyright, https://wiki.openstreetmap.org/wiki/Pl:Mapowanie_szlaków_turystycznych
- Nie kierować zwykłych użytkowników aplikacji do publicznego Overpass jako backendu do ciągłych zapytań. Główna instancja Overpass opisuje aplikacyjne użycie jako odradzane. W dłuższej perspektywie należy użyć własnego/zarządzanego ekstraktu lub usługi z warunkami nadającymi się do użycia w aplikacji.


### Pilotaż wektorowych geometrii relacji pieszych

- Polskie zasady OSM opisują piesze szlaki turystyczne jako relacje `type=route`, najczęściej `route=hiking`, rzadziej `route=foot`. Znaczące tagi do zachowania to `name`, `ref`, `network`, `operator`, `colour`, `osmc:symbol`, `symbol`, `source`, `from`, `to`, `distance`, `roundtrip` oraz `check_date`.
- Samo `network=rwn` jest zalecane dla części szlaków PTTK w polskiej konwencji mapowania, ale nie jest niezależnym dowodem, że dany szlak administruje PTTK. Zachowujemy tag operatora i poziom potwierdzenia jako odrębne pola.
- Jednorazowy podgląd operatora używa ręcznie uruchamianego, małego zapytania do instancji Overpass Private.coffee. To wyłącznie test audytowy: brak automatycznego odświeżania, brak wywołań przy przesuwaniu/zoomowaniu mapy, limit obszaru, limit 15 sekund między zapytaniami, limit rozmiaru odpowiedzi i brak trwałego zapisu.
- Warunki Private.coffee (aktualizacja 10 kwietnia 2026 r.) dopuszczają użycie API także w projektach komercyjnych, nakazują optymalizować zapytania, ograniczać równoległość, nie przesyłać danych osobowych i stosować sensowny User-Agent z identyfikatorem projektu oraz sposobem kontaktu. Szlakownik używa POST, ograniczonego bbox, jednego żądania na kliknięcie, maksymalnego rozmiaru odpowiedzi i User-Agent z nazwą projektu oraz adresem repozytorium. Warunki i polityka prywatności: https://overpass.private.coffee/.
- Po odpowiedzi HTTP 429 serwer odczytuje standardowy nagłówek `Retry-After` (sekundy lub data HTTP), ustawia wspólną dla instancji aplikacji przerwę i zwraca użytkownikowi HTTP 429 z własnym `Retry-After`. Jeśli źródło nie poda czasu, Szlakownik stosuje ostrożny fallback 60 sekund oraz nie ponawia zapytania automatycznie.
- Główna instancja Overpass jest przeznaczona przede wszystkim do jednorazowych zapytań i QA społeczności; używanie jej jako stałego backendu aplikacji jest odradzane. Produkcyjny import powinien opierać się na regionalnych ekstraktach lub usłudze z uzgodnionymi warunkami i limitami, nie na zapytaniach każdego użytkownika aplikacji.
- Geofabrik udostępnia publiczny wyciąg OSM dla województwa dolnośląskiego w PBF i GeoPackage/Shapefile; przykładowy plik PBF miał 176 MB przy aktualizacji z 18 godzin wcześniej (stan strony w dniu audytu). Wyciągi danych pochodnych są na ODbL 1.0; trzeba zachować atrybucję i obowiązki licencji dla baz pochodnych.
- Linki: https://download.geofabrik.de/europe/poland/dolnoslaskie/, https://wiki.openstreetmap.org/wiki/Pl:Mapowanie_szlaków_turystycznych, https://overpass.private.coffee/.
- Docelowo: pobrać regionalny ekstrakt okresowo, filtrować relacje `route=hiking/foot` i ich członków, walidować kompletność geometrii, zachować identyfikatory OSM i wersje, następnie zapisać do własnej bazy z jasnym oznaczeniem ODbL. Osobny proces musi monitorować aktualizacje i usuwać/oznaczać obiekty usunięte z OSM.

## 3. Waymarked Trails — źródło nieużywane w aplikacji

- Serwis: https://hiking.waymarkedtrails.org/
- Operator Waymarked Trails ogłosił 23 października 2026 r., że kafelki i API mogą być używane na innych stronach/aplikacjach wyłącznie wtedy, gdy aplikacja jest jednocześnie open-source i niekomercyjna. Operator doprecyzował, że przychody pośrednie z reklam i afiliacji również oznaczają charakter komercyjny. Informacja została opublikowana przez operatora projektu w społeczności OpenStreetMap: https://community.openstreetmap.org/t/find-cycle-routes-near-you-try-my-android-app-built-on-osm/149188/3
- Ponieważ Szlakownik nie ma obecnie potwierdzonej licencji open-source dla całego kodu, a jego przyszły model udostępniania i finansowania nie jest rozstrzygnięty, nie korzystamy z kafelków ani API Waymarked Trails.
- Warstwa kafelkowa i jej kod zostały usunięte z prywatnego podglądu mapy. Pozostawiono wyłącznie zwykły odnośnik do niezależnego serwisu zewnętrznego; kliknięcie go nie osadza kafelków ani nie wywołuje API Waymarked Trails z poziomu Szlakownika.
- Ponowne użycie kafelków lub API wymagałoby wcześniejszego potwierdzenia, że aplikacja spełnia łącznie aktualne warunki operatora, albo uzyskania jego pisemnej zgody. Nie należy przywracać tej integracji bez nowej kontroli warunków.


## 4. Bank Danych o Lasach — wektorowe źródło ścieżek konnych

- Katalog usług OGC: https://bdl.lasy.gov.pl/portal/uslugi-ogc
- Katalog wymienia warstwę WMS „Mapa turystyczna”, w tym „Szlaki turystyczne”. Publiczny katalog WFS danych turystycznych wymienia infrastrukturę, ścieżki dydaktyczne i „Zanocuj w lesie”, ale nie wymienia linii szlaków.
- Publiczny ArcGIS REST MapServer `WFS_BDL_mapa_turystyczna` udostępnia Feature Layer ID 61 o nazwie „Szlaki turystyczne”: `esriGeometryPolyline`, formaty JSON/GeoJSON/PBF, układ źródłowy EPSG:2180, limit maksymalny 2000 rekordów. Jednak oficjalna usługa WMS BDL klasyfikuje grupę „Szlaki turystyczne” wyłącznie przez podwarstwę „ścieżka konna” (ID 19). Do czasu uzyskania słownika potwierdzającego szerszy zakres należy traktować tę geometrię jako dane tras konnych, a nie pieszych.
- Endpoint metadanych: https://mapserver.bdl.lasy.gov.pl/arcgis/rest/services/WFS_BDL_mapa_turystyczna/MapServer/61
- Endpoint zapytań: https://mapserver.bdl.lasy.gov.pl/arcgis/rest/services/WFS_BDL_mapa_turystyczna/MapServer/61/query
- Istotne pola do zachowania bez automatycznej interpretacji: `objectid`, `tur_line_id`, `inv_nr`, `tur_line_cd`, `tur_obj_desc`, `nzw_ob`, `agreement`, `loop`, `tur_line_management_cd`, `tur_line_course_cd`, `active_fl`, `dlugosc`.
- Dane można odpytwać przestrzennie przez bbox, żądając `returnGeometry=true`, `outSR=4326` i `f=geojson`. Warstwa ma ograniczenie 2000 rekordów na odpowiedź; prototyp ustawia niższy limit 1500 i wymaga małego obszaru, aby uniknąć obcinania wyników.
- To źródło uzupełniające dotyczące ścieżek konnych w zagospodarowaniu turystycznym/lasów. Nie jest ono źródłem ogólnopolskiej sieci szlaków pieszych i rekordy nie są automatycznie szlakami PTTK, a kody `active_fl`, `tur_line_management_cd`, `tur_line_course_cd` i `dlugosc` wymagają słownika BDL. Nie należy interpretować kodów, jednostek ani stanu szlaku na podstawie samej nazwy pola.
- Regulamin BDL: https://bdl.lasy.gov.pl/portal/regulamin. Dostęp do usług jest publiczny i nieodpłatny, lecz mapy mają charakter poglądowy i nie są dokumentem oficjalnym. Przy ponownym wykorzystaniu należy wskazać źródło oraz czas wytworzenia i pozyskania informacji. Jeżeli informacje są wykorzystywane w postaci przetworzonej, BDL wymaga powiadomienia o przetworzeniu na adres `bdl@bdl.lasy.gov.pl`.
- W pilotażowym podglądzie linie potencjalnych ścieżek konnych pobierane są wyłącznie na żądanie operatora, dla aktualnego niewielkiego wycinka mapy. Geometrie są wyświetlane w bieżącej sesji, bez zapisu do localStorage/IndexedDB, bez importu do bazy Szlakownika i bez modyfikowania danych źródłowych.
- Wniosek: BDL pozwala technicznie pobrać rzeczywiste linie wektorowe ścieżek konnych, ale nie może zastąpić zweryfikowanej bazy szlaków pieszych PTTK. Przed trwałym importem lub przetwarzaniem geometrii należy uzgodnić słownik pól i obowiązki ponownego wykorzystania z BDL.

## 5. Docelowy model danych Szlakownika

Każdy rekord musi mieć jawne pochodzenie i klasę wiarygodności:
- `source`: PTTK, OSM, BDL lub inny operator;
- `sourceFeatureId`: identyfikator oryginalnego obiektu, jeśli jest dostępny;
- `managementStatus`: potwierdzony przez zarządcę / społecznościowy / nieustalony;
- `routeType`, `network`, `colour`, `symbol`, `name`, `ref`, `operator`;
- `geometry` wraz z datą pobrania, wersją źródła i statusem kontroli;
- długość i przewyższenie liczyć tylko wtedy, gdy są dostępne lub wyliczone z opisanym sposobem i poziomem dokładności.

Nie wyprowadzać poziomu trudności z koloru szlaku. Nie sklejać automatycznie fragmentów różnych źródeł w jedną trasę bez tożsamości i dowodu ciągłości. Każdy zrzut lub import geometrii musi zachować identyfikator źródłowy, datę pozyskania i atrybucję.

## 6. Zasady korzystania z kafelków OpenStreetMap w aplikacji

- Oficjalna polityka kafelków: https://operations.osmfoundation.org/policies/tiles/.
- Szlakownik korzysta z dokładnego adresu HTTPS `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, pokazuje widoczną atrybucję OpenStreetMap i link do zasad/licencji oraz udostępnia link do zgłaszania błędów mapy.
- Strona podglądu wysyła politykę `strict-origin-when-cross-origin`; nie ustawia `no-referrer`, dzięki czemu przeglądarka przekazuje prawidłowy nagłówek `Referer` z samym originem przy żądaniach cross-origin.
- Kafelki są pobierane wyłącznie przez zwykłe, aktywne oglądanie mapy w przeglądarce. Nie dodajemy prefetchu, masowego pobierania ani trybu offline opartego na publicznym serwerze kafelków OSM. Przeglądarka ma respektować nagłówki cache zwracane dla kafelków; odpowiedź HTML podglądu z `Cache-Control: no-store` nie zmienia nagłówków cache osobnych żądań kafelków.
- Używanie publicznego serwera kafelków jest usługą best-effort bez SLA. Przed zwiększeniem skali lub dodaniem trybu offline trzeba wybrać dostawcę z odpowiednimi warunkami albo utrzymywać własne kafelki.


### Topologia pilotażowa relacji OSM — wykrywanie wspólnych węzłów

W prywatnym podglądzie operatora rozszerzono przetwarzanie pobranego wycinka relacji pieszych:
- zapytanie pobiera relacje `route=hiking`, `route=foot` i `route=walking`; pozostałe typy, w szczególności trasy konne, nie są częścią tej warstwy;
- dla każdego członkowskiego odcinka `way` zachowywane są jego identyfikator, rola w relacji, kolejność i identyfikatory węzłów OSM;
- role `backward` i `reverse` odwracają równocześnie kolejność geometrii oraz referencji węzłów;
- wspólny punkt przełączania jest wykrywany wyłącznie wtedy, gdy co najmniej dwie odrębne relacje pieszych tras odwołują się do tego samego identyfikatora węzła OSM;
- samo przecięcie linii na ekranie, bez wspólnego identyfikatora węzła OSM, nie jest traktowane jako potwierdzone połączenie;
- podgląd pokazuje wyszukiwarkę relacji, filtr koloru, listę przebiegów oraz żółte znaczniki wspólnych węzłów.

Ograniczenia etapu:
- to nadal jednorazowy, operator-only podgląd dla małego bbox; geometrie i topologia pozostają wyłącznie w pamięci bieżącej sesji i nie są zapisywane do bazy ani przeglądarki;
- znalezienie wspólnego węzła potwierdza topologiczne połączenie w danych OSM, ale nie potwierdza aktualności oznakowania, prawa przejścia, bezpieczeństwa terenowego ani zarządzania przez PTTK;
- nie wszystkie relacje OSM mają kompletne identyfikatory węzłów w odpowiedzi. Takie odcinki są raportowane osobno jako `memberWaysWithoutNodeRefs` i nie tworzą automatycznych połączeń;
- superrelacje, łączenie tras w kompletną ścieżkę od A do B, wybór kierunku i prowadzenie nawigacyjne pozostają poza zakresem tego etapu.

To jest fundament topologiczny do późniejszego grafu szlaków, a nie gotowa funkcja nawigacji po kolorach.


### Graf przebiegu po wybranych relacjach — etap obliczeniowy

W kolejnym etapie pilotażu dodano niezależny moduł budowania przebiegu po rzeczywistych sekwencjach węzłów OSM:
- odpowiedź sieci zawiera współrzędne węzłów z identyfikatorami OSM, a relacje nadal przechowują uporządkowane listy identyfikatorów węzłów dla każdego członkowskiego odcinka;
- wyszukiwanie korzysta wyłącznie z kolejnych par węzłów w obrębie tego samego odcinka OSM; przecięcie geometrii bez wspólnego identyfikatora nie tworzy krawędzi;
- wywołujący musi jawnie przekazać identyfikatory dozwolonych relacji, więc algorytm nie przełącza po cichu na niewybraną trasę;
- algorytm Dijkstry wyznacza najkrótszy przebieg według długości geodezyjnej odcinków i zwraca kolejność węzłów, współrzędne, identyfikatory dróg i relacje wykorzystane na przebiegu;
- brak ciągłości, brak węzłów, nieprawidłowy wybór oraz przekroczenie limitu przeszukiwania mają osobne statusy wyniku;
- wspólny fragment tej samej drogi OSM używany przez kilka wybranych relacji jest reprezentowany jako jedna krawędź z zachowaniem identyfikatorów wszystkich tych relacji;
- brakująca lub nieprawidłowa współrzędna dzieli ciąg drogi; algorytm nie tworzy krawędzi przez lukę.
- członkowskie odcinki zachowują tagi `access` i `foot`; jawne `foot=no/private` blokuje odcinek, a ogólny `access=no/private` jest stosowany tylko wtedy, gdy nie ma osobnego tagu `foot`. Jawny tag `foot=yes` może więc nadpisać ogólny zakaz, zgodnie z hierarchią tagów trybu ruchu.

Ograniczenia etapu:
- wyznaczanie przebiegu przyjmuje na wejściu identyfikatory węzłów początkowego i końcowego; automatyczne przyciąganie punktu GPS/mapy do bezpiecznego odcinka, planowanie od dowolnych współrzędnych, prowadzenie nawigacyjne i obsługa powrotu do szlaku nie są jeszcze podłączone;
- graf jest budowany wyłącznie z relacji wybranych przez wywołującego i dostępnych w pobranym bbox; wynik nie dowodzi aktualności znakowania, prawa przejścia, bezpieczeństwa terenowego ani statusu zarządcy;
- wynik jest funkcją testową/pilotażową dostępną wyłącznie w prywatnym podglądzie operatora; interfejs oblicza trasę w bieżącej sesji przeglądarki. Nie jest podłączony do głównej PWA ani normalnej nawigacji użytkownika;
- długość liczona jest z odległości geodezyjnej pomiędzy kolejnymi współrzędnymi OSM, a nie z pomiaru terenowego. Nie uwzględnia przewyższeń, nawierzchni, trudności ani zamknięć szlaku.
