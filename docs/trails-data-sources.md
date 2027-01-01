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

## 4. Bank Danych o Lasach — źródło uzupełniające, z warunkami ponownego użycia

- Oficjalny katalog usług OGC: https://bdl.lasy.gov.pl/portal/uslugi-ogc
- WMS „Mapa turystyczna” wymienia infrastrukturę, program „Zanocuj w lesie”, ścieżki dydaktyczne i szlaki turystyczne.
- Osobna usługa ArcGIS REST `WFS_BDL_mapa_turystyczna` wykazuje liniową warstwę „Szlaki turystyczne” (layer 61), geometrię polyline i pola m.in. `tur_line_cd`, `tur_obj_desc`, `tur_line_course_cd`, `dlugosc`, `active_fl`. Maksymalny limit odpowiedzi warstwy to 2000 rekordów.
- Regulamin BDL mówi, że dostęp do usług jest publiczny i nieodpłatny, lecz mapy mają charakter poglądowy i nie mogą być traktowane jako dokument oficjalny. Ponowne wykorzystywanie informacji wymaga wskazania źródła i czasu pozyskania, dalszego udostępnienia informacji w pierwotnej postaci oraz poinformowania DGLP i operatora BDL o przetworzeniu informacji.
- Wniosek: traktować jako potencjalne uzupełnienie, nie jako pełną bazę PTTK. Przed trwałym importem, przetwarzaniem geometrii lub redystrybucją trzeba uzgodnić tryb ponownego wykorzystania z BDL. WMS jest bezpieczniejszym sposobem podglądu niż kopiowanie danych, o ile zakres warstwy rzeczywiście zawiera interesujące nas szlaki piesze.

## 5. Docelowy model danych Szlakownika

Każdy rekord musi mieć jawne pochodzenie i klasę wiarygodności:
- `source`: PTTK, OSM, BDL lub inny operator;
- `sourceFeatureId`: identyfikator oryginalnego obiektu, jeśli jest dostępny;
- `managementStatus`: potwierdzony przez zarządcę / społecznościowy / nieustalony;
- `routeType`, `network`, `colour`, `symbol`, `name`, `ref`, `operator`;
- `geometry` wraz z datą pobrania, wersją źródła i statusem kontroli;
- długość i przewyższenie liczyć tylko wtedy, gdy są dostępne lub wyliczone z opisanym sposobem i poziomem dokładności.

Nie wyprowadzać poziomu trudności z koloru szlaku. Nie sklejać automatycznie fragmentów różnych źródeł w jedną trasę bez tożsamości i dowodu ciągłości. Każdy zrzut lub import geometrii musi zachować identyfikator źródłowy, datę pozyskania i atrybucję.