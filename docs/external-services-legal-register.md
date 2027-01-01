# Rejestr zewnętrznych usług i zgodności prawnej — Szlakownik

Stan roboczy: 2027-01-01. To rejestr techniczny do dalszego audytu, a nie formalna opinia prawna. Status „wstępnie sprawdzone” nie oznacza automatycznie pełnej zgodności całego produktu.

## Zasada

Przed dodaniem, aktywowaniem lub rozszerzeniem zewnętrznej usługi należy sprawdzić jej aktualne oficjalne warunki, licencję, dozwolone zastosowanie, limity, wymagane oznaczenia, zasady prywatności i ewentualne wymogi konta/klucza. Nie używać usług o niejasnych warunkach w produkcji bez potwierdzenia lub odpowiedniej alternatywy.

## Główna PWA — stan po zmianach w tej gałęzi

| Usługa | Rola w aplikacji | Status |
|---|---|---|
| OpenStreetMap tile server | Domyślny podkład mapy | Wstępnie sprawdzone. Używany jest oficjalny HTTPS URL, atrybucja jest linkiem do strony praw i licencji OSM. Nie dodawać pobierania masowego, prefetchu ani własnego offline cache kafelków z publicznego serwera. Strona nie ustawia polityki no-referrer; należy zachować domyślną politykę przekazywania Referer. |
| OSM data / ODbL | Dane obiektów mapowych i wybrane dane społecznościowe | Wstępnie sprawdzone. Zachować widoczną atrybucję i link do ODbL. Dla baz pochodnych ocenić obowiązki share-alike przed trwałym importem lub redystrybucją. |
| Esri World Imagery + Reference | Dawny przełącznik widoku satelitarnego | Tymczasowo wyłączone w aplikacji. Warstwy nie są już pobierane przez Leaflet. Publiczny element World Imagery wskazuje Esri Master License Agreement; nie mamy potwierdzenia, że dotychczasowe osadzenie w samodzielnej aplikacji Leaflet jest objęte właściwym uprawnieniem. Przywrócić wyłącznie po potwierdzeniu Esri lub wyborze dostawcy z odpowiednią licencją. |
| Open-Meteo | Prognoza pogody | Atrybucja i CC BY 4.0 są widoczne w aplikacji. Warunki API, ograniczenia użycia, obowiązki przy większym ruchu i politykę prywatności należy jeszcze zweryfikować przed publicznym skalowaniem. |
| Photon (Komoot) | Wyszukiwanie adresów i miejsc | Wymaga dalszej weryfikacji aktualnych warunków instancji, limitów, atrybucji i zasad prywatności. Nie zwiększać obciążenia bez sprawdzenia. |
| Valhalla public instance | Wyznaczanie tras | Wymaga potwierdzenia warunków publicznej instancji, limitów, niezawodności i dopuszczalnego ruchu aplikacyjnego. Nie zakładać SLA ani produkcyjnego wsparcia. |
| Publiczne instancje Overpass | Dane OSM dla urządzeń/obiektów wzdłuż trasy | Wymaga osobnego sprawdzenia każdej instancji wskazanej w kodzie. Warunków jednej instancji nie wolno przenosić na pozostałe. Ograniczyć zapytania i nie wysyłać danych osobowych. |
| Wikimedia Commons | Fotografie atrakcji | Aplikacja pokazuje autora i link do licencji. Nadal trzeba kontrolować licencję każdego konkretnego pliku i zachować wymagane oznaczenia, w tym informacje o zmianach, jeśli są wymagane. |
| Geoportal / GDDKiA WMS | Utrudnienia drogowe | Wymaga dokumentacji dokładnej usługi i ponownego wykorzystania danych, wymaganej atrybucji, limitów i zastrzeżeń aktualności. |
| Render / Supabase | Hosting i przechowywanie danych/zdjęć | Wymaga odrębnej kontroli aktualnych warunków, umów powierzenia danych, lokalizacji przetwarzania, retencji, zabezpieczeń i procedur RODO przed otwarciem aplikacji dla innych użytkowników. |

## Zmiana wykonana w tej gałęzi PWA

- Atrybucja podkładu OSM jest klikalnym linkiem do https://www.openstreetmap.org/copyright.
- Osadzone kafelki Esri World Imagery i warstwa etykiet nie są pobierane z aplikacji.
- Przycisk widoku satelitarnego jest wyłączony i wyjaśnia, że trwa weryfikacja licencji.
- Nie zmieniono gałęzi main, danych, backendu, Render, Supabase ani lokalnej serii 38 zdjęć panoramy.

## Warunki zamknięcia audytu

1. Zweryfikować każdą usługę z tabeli na podstawie aktualnych warunków jej operatora.
2. Oddzielić zgodę na używanie API od licencji na pobrane dane lub kafelki.
3. Udokumentować atrybucję i obowiązki licencyjne przy każdym ekranie/modułach korzystających ze źródła.
4. Przeprowadzić audyt RODO: GPS, zapytania wyszukiwania, IP, zdjęcia, identyfikatory, logi, retencja, prawa użytkowników, umowy powierzenia.
5. Oznaczyć każdą nierozstrzygniętą usługę jako wyłączoną lub zastąpić ją usługą z warunkami potwierdzonymi dla planowanego modelu Szlakownika.