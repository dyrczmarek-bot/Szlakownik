# Pakiet testowy pieszych szlaków OSM — Świdnica i okolice

Plik `pedestrian-trails-swidnica.json.gz` jest generowany przez workflow GitHub Actions
`Build BBBike pedestrian OSM snapshot — Świdnica pilot` z regionalnego PBF BBBike dla województwa dolnośląskiego, a następnie przycinany do obszaru testowego obejmującego Świdnicę i okolice:

- strona źródła: https://data.bbbike.org/osm/region/europe/poland/dolnoslaskie/
- plik źródłowy: https://data.bbbike.org/osm/pbf/region/europe/poland/dolnoslaskie.osm.pbf
- dane źródłowe: OpenStreetMap contributors
- licencja danych i tej pochodnej bazy: Open Database License 1.0 (ODbL 1.0)
- tekst licencji: https://opendatacommons.org/licenses/odbl/1-0/
- atrybucja: © OpenStreetMap contributors

Pakiet zawiera wyłącznie piesze relacje `type=route` z tagiem `route=hiking`, `route=foot` lub
`route=walking`, powiązane odcinki `way`, identyfikatory węzłów i współrzędne potrzebne do grafu.
Dodatkowo snapshot zawiera osobną kolekcję `diagnosticConnectors`, budowaną wyłącznie z jawnie
wybranych obiektów OSM zapisanych w `tools/osm/diagnostic-connector-candidates.txt`. Pierwszy
kandydat to way `532491244` („Hodowlana”, `highway=track`). Geometria jest używana wyłącznie do
pokazania dokładnego segmentu OSM pomiędzy sąsiednimi identyfikatorami węzłów, które są końcami
kolejnych członków relacji pieszej. Kolekcja diagnostyczna nie jest częścią `features` ani
`network.nodes`, nie tworzy krawędzi pathfindera i nie jest dowodem prawa przejścia lub
bezpieczeństwa drogi. Brak jawnych tagów `foot`/`access` pozostaje stanem niepotwierdzonym.
Nie dodawać takiego waya do routingu bez osobnej decyzji i weryfikacji dostępu.

Zakres jest celowo ograniczony do prostokąta testowego: west 16.15, south 50.60, east 16.85,
north 51.10 (WGS84). Nie jest to pełna baza Dolnego Śląska ani Polski.

Surowy plik PBF BBBike może zawierać metadane kontrybutorów. Workflow usuwa przed filtrowaniem
i parsowaniem atrybuty `user`, `uid`, `changeset`, `version` i `timestamp` przy użyciu
Osmium `cat -c ... -f pbf,add_metadata=false`. Dopiero oczyszczony PBF jest filtrowany i
konwertowany do XML z `add_metadata=false`. Parser odrzuca każdy plik, w którym nadal wykryje
pola `user`, `uid` lub `changeset`.

Surowy PBF jest plikiem tymczasowym w runnerze GitHub Actions: nie jest artefaktem, cache'em,
commitem ani plikiem wdrażanym na Render. Do snapshotu może trafić wyłącznie oczyszczona
geometria i biała lista atrybutów potrzebnych do grafu pieszych relacji. Z relacji zachowujemy wyłącznie `type`, `route`, `name`, `ref`, `network`, `colour`, `osmc:symbol`, `symbol`, `from`, `to`, `distance`, `roundtrip`; z odcinków wyłącznie `access` i `foot`. Pola `operator`, `description`, `website`, `contact:*`, e-mail, telefon i dowolne tagi nieobjęte listą są odrzucane.

BBBike podaje, że regionalne wyciągi są aktualizowane tygodniowo; bezpłatny serwer jest przeznaczony do ogólnego użytku przez użytkowników końcowych i podlega zasadzie fair use. Zastosowania komercyjne wymagają planu Pro. Ten snapshot jest używany wyłącznie w prywatnym prototypie; przed publicznym lub komercyjnym udostępnieniem trzeba ponownie sprawdzić warunki BBBike i uzyskać plan/zgodę, jeżeli będzie wymagany.

Jest to pochodna baza OSM. Każda redystrybucja tej bazy lub jej pochodnej musi zachować warunki
ODbL 1.0, w tym obowiązki share-alike, oraz atrybucję OpenStreetMap. Metadane źródła, data pliku,
licencja i atrybucja są zapisane również wewnątrz wygenerowanego pakietu.

To nie jest oficjalny ani kompletny rejestr PTTK. Relacje OSM nie potwierdzają aktualnego
oznakowania, zarządcy, prawa przejścia, drożności ani bezpieczeństwa w terenie.

Aktualizacja: workflow GitHub Actions po zmianach w zaufanej gałęzi testowej; aktualizacja danych jest osobnym procesem z kontrolą SHA-256, czyszczeniem metadanych i testami. Przed każdą aktualizacją sprawdź aktualne warunki BBBike i zgodność licencyjną. Podgląd na Render odczytuje ten pakiet lokalnie i nie odpytuje Overpass ani BBBike podczas wczytywania mapy.

## Wynik pierwszego zbudowania pilota

Snapshot wygenerowano z regionalnego wyciągu BBBike z datą źródła 1 stycznia 2027 r.
W oknie testowym znalazło się:

- 250 relacji pieszych z geometrią,
- 61 004 węzły grafu,
- 17 233 punkty wspólne (miejsca możliwego przejścia między relacjami),
- 16 063 502 bajty JSON przed kompresją (ok. 15,3 MiB),
- 2 320 563 bajty gzip (ok. 2,21 MiB).

Wynik mieści się w limitach generatora: 35 MiB dla JSON i 12 MiB dla gzip.
Te liczby opisują pierwszą wygenerowaną wersję pilota; po aktualizacji danych mogą się zmienić.

## Ograniczenia dostępu w wyznaczaniu przebiegu

Podgląd i algorytm wyznaczania przebiegu sprawdzają najpierw tag `foot`, a dopiero gdy go nie ma — ogólny `access`.

- Dla `foot` dopuszczane są wyłącznie jawne wartości `yes`, `permissive`, `designated` i `official`.
- Dla ogólnego `access`, bez osobnego tagu `foot`, dopuszczane są wyłącznie jawne wartości `yes` i `permissive`.
- Brak obu tagów nie blokuje odcinka.
- Każda inna jawna wartość, w tym `no`, `private`, `destination`, `permit`, `customers`, `delivery`, `agricultural`, `forestry`, `military`, `unknown` i nierozpoznane wartości, blokuje odcinek w tym pilotażu.
- Jawne `foot=yes`, `foot=permissive`, `foot=designated` lub `foot=official` może nadpisać ogólne ograniczenie `access`, zgodnie z hierarchią tagów OSM.

To konserwatywny filtr techniczny do testowego wyznaczania przebiegu, a nie prawna ocena każdego odcinka ani gwarancja przechodniości. Dane OSM mogą być niepełne lub nieaktualne.

Opis wartości tagów i dziedziczenia ograniczeń: https://wiki.openstreetmap.org/wiki/Key:access

## Ocena dostępu dla diagnostycznych łączników OSM

Diagnostyczne łączniki spoza relacji otrzymują oddzielną ocenę metadanych:
`allowed`, `blocked` albo `unconfirmed`. Ocena nie dodaje odcinka do relacji,
grafu ani pathfindera i nie jest prawną oceną dostępu w terenie.

Reguły:
- Jawny tag trybu pieszego `foot=*` ma pierwszeństwo przed ogólnym `access=*`.
- `foot=yes`, `foot=permissive`, `foot=designated` i `foot=official` są klasyfikowane jako jawna wskazówka dostępu pieszego.
- Bez `foot=*`, ogólne `access=yes` i `access=permissive` są klasyfikowane jako jawna wskazówka dostępu.
- Znane jawne ograniczenia, np. `foot=no`, `foot=private`, `access=no`, `access=private`, `access=destination`, `access=forestry` lub `access=agricultural`, otrzymują status zablokowany dla automatycznego przejścia łącznikiem.
- Brak tagów, nieobsługiwane wartości, reguły `*:conditional` i ograniczenia kierunkowe (`foot:forward`, `foot:backward`, `access:forward`, `access:backward`) otrzymują status niepotwierdzony.
- Nieznana lub nieobsługiwana wartość nie jest traktowana jako zgoda.

Status `allowed` oznacza wyłącznie, że jawny tag OSM wskazuje na dostęp pieszy.
Nie oznacza potwierdzenia aktualnego oznakowania, prawa przejścia, fizycznej
przechodniości ani bezpieczeństwa. Na tym etapie żaden status łącznika nie
zmienia zachowania pathfindera; kwalifikacja i routing pozostają oddzielnymi
mechanizmami.

## Ochrona istniejącego API galerii

Plik szlaków jest opcjonalnym zasobem serwera. Jego ładowanie ma limity 12 MiB dla gzip i 35 MiB po rozpakowaniu. Jeśli plik jest nieobecny, uszkodzony, ma nieobsługiwany schemat lub przekracza limity, serwer wyłącza wyłącznie endpoint podglądu szlaków (odpowiedź 503). Nie może to przerwać uruchamiania istniejącego API prywatnej galerii zdjęć.

## Flaga wdrożeniowa

Podgląd szlaków jest domyślnie wyłączony. Serwer udostępnia nowe endpointy tylko wtedy,
gdy zmienna środowiskowa `TRAILS_PREVIEW_ENABLED` ma dokładną wartość `true`.
Bez tej flagi serwer nie wczytuje ani nie rozpakowuje lokalnego snapshotu, a nowe endpointy
zwracają 404. Brak lub błąd pliku snapshotu po włączeniu flagi wyłącza wyłącznie podgląd
szlaków (503) — nie może blokować uruchomienia istniejącego API galerii zdjęć.
