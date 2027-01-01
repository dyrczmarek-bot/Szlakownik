# Pakiet testowy pieszych szlaków OSM — Świdnica i okolice

Plik `pedestrian-trails-swidnica.json.gz` jest generowany przez workflow GitHub Actions
`Build BBBike Dolnośląskie pedestrian OSM snapshot` z regionalnego PBF BBBike dla województwa dolnośląskiego, a następnie przycinany do obszaru testowego obejmującego Świdnicę i okolice:

- strona źródła: https://data.bbbike.org/osm/region/europe/poland/dolnoslaskie/
- plik źródłowy: https://data.bbbike.org/osm/pbf/region/europe/poland/dolnoslaskie.osm.pbf
- dane źródłowe: OpenStreetMap contributors
- licencja danych i tej pochodnej bazy: Open Database License 1.0 (ODbL 1.0)
- tekst licencji: https://opendatacommons.org/licenses/odbl/1-0/
- atrybucja: © OpenStreetMap contributors

Pakiet zawiera wyłącznie piesze relacje `type=route` z tagiem `route=hiking`, `route=foot` lub
`route=walking`, powiązane odcinki `way`, identyfikatory węzłów i współrzędne potrzebne do grafu.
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
