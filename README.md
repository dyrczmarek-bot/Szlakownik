# Szlakownik

**Odkrywaj miejsca. Poznawaj historie. Ruszaj w drogę.**

Szlakownik jest rozwijany jako **ogólnopolska aplikacja turystyczno-nawigacyjna**. Dolny Śląsk i Góry Sowie są pierwszym obszarem pilotażowym, w którym sprawdzamy funkcje w praktyce. Nie są granicą działania wyszukiwarki ani planera tras.

## Zasada rozwoju

Każda nowa funkcja powinna być projektowana dla całej Polski od początku. Dane regionalne mogą być dodawane etapami, ale nie mogą tworzyć regionalnych ograniczeń w mechanizmach aplikacji.

- Jeden mechanizm mapy i planowania tras dla całej Polski.
- Wyszukiwanie adresów i miejscowości bez ograniczenia do województwa.
- Dane i katalogi turystyczne rozwijane z wiarygodnych źródeł krajowych i otwartych.
- Region pilotażowy służy do testów terenowych, a nie do ograniczania zasięgu aplikacji.
- Kolejnym etapem może być obsługa krajów sąsiednich, bez przebudowy podstawowych mechanizmów.

## Stan prototypu

Aktualna wersja: **0.50**.

### Działające elementy prototypu

- Mapa Leaflet z podkładem OpenStreetMap i widokiem satelitarnym.
- Widok początkowy obejmujący Polskę oraz przycisk powrotu do widoku ogólnopolskiego.
- Wyszukiwanie Photon/OpenStreetMap z uwzględnieniem kraju i kontekstu geograficznego; dodatkowe rozpoznawanie sklejonych zapisów numeru, ulicy i miejscowości z kontrolą dokładnej nazwy miejscowości, ulicy i numeru domu.
- Planowanie tras pieszych, samochodowych i rowerowych przez publiczną usługę Valhalla; długie trasy piesze i rowerowe są dzielone na krótsze odcinki i łączone w jeden przebieg. PWA wymusza sprawdzenie nowego Service Workera i odświeża stronę po jego aktywacji.
- Punkty pośrednie i alternatywne warianty tras A–B, jeżeli usługa je zwraca.
- Rysowanie własnych tras, import i eksport GPX.
- Lokalna biblioteka tras GPX i własnych zapisów na urządzeniu.
- Nawigacja GPS, komunikaty głosowe i wizualne, tryb pełnoekranowy, blokada wygaszania ekranu oraz swobodne przeglądanie mapy.
- Pogoda oparta na Open-Meteo.
- Panel odnośników do oficjalnych źródeł informacji drogowych i urządzeń CANARD.

### Zakres danych — ważne ograniczenia

- Podręczny indeks kilku miejsc z Gór Sowich i okolic jest tylko lokalnym cache'em przyspieszającym wyszukiwanie. Brak wpisu w tym indeksie nie blokuje wyszukania innego miejsca w Polsce — zapytanie trafia do Photona.
- Rekomendacje atrakcji są obecnie pilotażowym zestawem z Gór Sowich i Dolnego Śląska. Nie jest to jeszcze ogólnopolski katalog atrakcji.
- Link do krajowej mapy PTTK, Geoportalu i usług Banku Danych o Lasach nie oznacza, że pełna geometria wszystkich szlaków została już zaimportowana do Szlakownika.
- Panel drogowy otwiera oficjalne mapy źródłowe. Zdarzenia, korki, fotoradary, OPP i RedLight nie są jeszcze automatycznie nanoszone na mapę Szlakownika.
- Trasy, GPX, wyszukiwanie, routing, mapy i pogoda wymagają połączenia z internetem. Prototyp nie zapewnia pełnej nawigacji offline.
- Zapisane trasy są obecnie przechowywane lokalnie na urządzeniu. Nie ma jeszcze kont użytkowników ani synchronizacji serwerowej.
- Publiczne usługi geokodowania i routingu mogą mieć limity, przerwy lub niepełne dane. Przebieg trasy należy weryfikować w terenie.

## Źródła i usługi

- **OpenStreetMap** — dane mapowe i adresowe; wymagane jest zachowanie atrybucji oraz warunków licencji ODbL: https://www.openstreetmap.org/copyright
- **Photon** — wyszukiwanie miejsc i adresów na podstawie danych OpenStreetMap.
- **Valhalla** — wyznaczanie przebiegów tras pieszych, rowerowych i samochodowych.
- **PTTK — szlaki turystyczne w Polsce**: https://szlaki.pttk.pl/
- **Geoportal — dane przestrzenne i kompozycja Turystyka**: https://www.geoportal.gov.pl/
- **Bank Danych o Lasach — usługi OGC, w tym warstwy turystyczne**: https://bdl.lasy.gov.pl/portal/uslugi-ogc
- **CANARD/GITD — urządzenia nadzoru ruchu**: https://canard.gitd.gov.pl/mapa
- **GDDKiA — mapa utrudnień**: https://kpd.gddkia.gov.pl/index.php/pl/mapa-utrudnien/
- **Open-Meteo** — prognoza pogody: https://open-meteo.com/

## Kierunek rozwoju

1. Utrzymać ogólnopolski zasięg wyszukiwania i planowania tras.
2. Zbudować krajowy katalog atrakcji ze źródłami, współrzędnymi i datą weryfikacji.
3. Zintegrować zweryfikowane geometrie szlaków pieszych i rowerowych z krajowych oraz otwartych źródeł.
4. Dodać warstwy urządzeń CANARD i automatyczne ostrzeżenia na trasie.
5. Zintegrować zdarzenia drogowe i — po wyborze dostawcy — dane o natężeniu ruchu.
6. Przygotować backend dla kont, synchronizacji, zdjęć, ocen i komentarzy.
7. Rozwijać tryb offline i późniejszą obsługę krajów sąsiednich.

**Zasada wiarygodności:** aplikacja nie może przedstawiać danych przykładowych, niezweryfikowanych lub niedostępnych jako kompletnego, aktualnego i oficjalnego rejestru.
