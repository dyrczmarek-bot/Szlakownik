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

## 3. Waymarked Trails — gotowa wizualizacja relacji OSM

- Warstwa: https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png
- Rozpoznaje relacje typu `route`/`superroute` z `route=foot`, `route=walking` lub `route=hiking`.
- Atrybucja kafelków: „© waymarkedtrails.org, © OpenStreetMap contributors, CC BY-SA 3.0 DE”.
- Jest to warstwa rastrowa do przeglądania, a nie źródło danych wektorowych do własnego routingu; kliknięcie kafelka nie daje identyfikatora/nazwy pojedynczej trasy.
- W tej gałęzi dodano prywatny podgląd warstwy na mapie Polski. Nie jest to jeszcze zintegrowana funkcja głównej PWA ani potwierdzona baza wszystkich oficjalnych szlaków.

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