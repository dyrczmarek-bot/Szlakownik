# Regionalny pakiet pieszych szlaków OSM — Dolny Śląsk

Plik `pedestrian-trails-dolnoslaskie.json.gz` jest generowany automatycznie przez workflow
`Build Dolnośląskie pedestrian OSM snapshot` z publicznego pliku PBF Geofabrik:

- strona źródła: https://download.geofabrik.de/europe/poland/dolnoslaskie/
- plik źródłowy: https://download-ext2.geofabrik.de/europe/poland/dolnoslaskie/dolnoslaskie-latest.osm.pbf
- dane źródłowe: OpenStreetMap contributors
- licencja danych i tej pochodnej bazy: Open Database License 1.0 (ODbL 1.0)
- tekst licencji: https://opendatacommons.org/licenses/odbl/1-0/
- atrybucja: © OpenStreetMap contributors

Pakiet zawiera wyłącznie piesze relacje `type=route` z tagiem `route=hiking`, `route=foot` lub
`route=walking`, powiązane odcinki `way`, identyfikatory węzłów i współrzędne potrzebne do grafu.
Dane konne nie są filtrowane ani używane przez ten pakiet.

Publiczny wyciąg Geofabrik nie zawiera nazw użytkowników, identyfikatorów użytkowników ani
identyfikatorów changesetów kontrybutorów; generator nie kopiuje tych pól.

Jest to pochodna baza OSM. Każda redystrybucja tej bazy lub jej pochodnej musi zachować warunki
ODbL 1.0, w tym obowiązki share-alike, oraz atrybucję OpenStreetMap. Metadane źródła, data pliku,
licencja i atrybucja są zapisane również wewnątrz wygenerowanego pakietu.

To nie jest oficjalny ani kompletny rejestr PTTK. Relacje OSM nie potwierdzają aktualnego
oznakowania, zarządcy, prawa przejścia, drożności ani bezpieczeństwa w terenie.

Aktualizacja: ręczne uruchomienie workflow GitHub Actions; przed każdą aktualizacją sprawdź
aktualne warunki Geofabrik i zgodność licencyjną. Podgląd na Render odczytuje ten pakiet lokalnie
i nie odpytuje Overpass ani Geofabrik podczas wczytywania mapy.
