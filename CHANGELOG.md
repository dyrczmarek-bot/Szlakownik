# Historia wersji Szlakownika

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
