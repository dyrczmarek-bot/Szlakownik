# Historia wersji Szlakownika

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
