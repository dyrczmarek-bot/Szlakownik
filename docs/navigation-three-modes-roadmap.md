# Nawigacja Szlakownika — trzy tryby planowania i stan realizacji

**Data zapisu:** 2027-01-01  
**Status:** wymagania i mapa drogowa; dokumentacja, bez zmian w działającej aplikacji  
**Punkt odniesienia audytu kodu:** gałąź `main`, commit `083d7024c57ff95655b6bdccf0ddc82a11ebf3fec866b64d5951dd869ef5cef7` (PWA 0.87).

## 1. Cel

Szlakownik ma oferować rozbudowaną nawigację pieszą dla różnych sposobów planowania wycieczki. Użytkownik wybiera jeden z trzech równorzędnych trybów. Po rozpoczęciu marszu wszystkie tryby korzystają ze wspólnych, możliwie spójnych mechanizmów GPS, prezentacji postępu, ostrzeżeń i statystyk.

Trzy tryby nie są trzema osobnymi aplikacjami ani trzema niezależnymi silnikami nawigacji. Różnią się sposobem utworzenia geometrii trasy i zasadami jej prowadzenia.

## 2. Trzy tryby planowania

### A. Trasa własna — rysowanie palcem

Użytkownik sam rysuje przebieg na mapie, także poza znakowanymi szlakami i drogami, np. przez las lub między wybranymi punktami terenu.

Wymagane zachowanie:
- rysowanie palcem na ekranie telefonu i zapis narysowanej geometrii;
- możliwość nazwania, zapisania, ponownego otwarcia, edycji/wyczyszczenia i eksportu trasy;
- nawigacja GPS śledząca narysowaną linię, bez samowolnego zastępowania jej inną drogą;
- ostrzeżenie po wiarygodnym potwierdzeniu zejścia z narysowanego przebiegu;
- możliwość prowadzenia z komunikatami głosowymi, o ile da się je rzetelnie wyznaczyć z samej geometrii.

**Ograniczenie bezpieczeństwa:** narysowana linia nie potwierdza, że teren jest dostępny, bezpieczny ani że wolno przez niego przechodzić. Interfejs powinien jasno o tym informować. W miarę dostępności zweryfikowanych danych można dodawać ostrzeżenia o zakazach wstępu, terenach zamkniętych, przeszkodach i ograniczeniach, ale nie wolno sugerować, że brak ostrzeżenia oznacza prawo przejścia.

### B. Trasa z punktów — wskazanie lub wyszukanie

Użytkownik podaje punkt startowy, cel i opcjonalne punkty pośrednie. Każdy punkt może zostać:
- wskazany na mapie;
- wpisany jako adres, nazwa miejscowości lub miejsce;
- wyszukany z uwzględnieniem kontekstu lokalizacji.

Wymagane zachowanie:
- dodawanie, usuwanie i zmiana kolejności punktów pośrednich;
- wyznaczanie wariantów trasy i czytelne przedstawienie różnic;
- tryb pieszy, a także inne środki transportu obsługiwane przez aplikację;
- instrukcje manewrów, postęp, dystans, orientacyjny czas i — gdy dane są wiarygodne — przewyższenie;
- obsługa miast, gdzie użytkownik może chcieć prowadzenia po ulicach, przejściach i ścieżkach bez korzystania ze znakowanych szlaków.

Trasa wyznaczona przez silnik drogowy lub pieszy zależy od jakości i zakresu jego grafu. Nie może być przedstawiana jako prowadzenie po oficjalnym szlaku, jeśli nie pochodzi z geometrii tego szlaku.

### C. Wyprawa po znakowanych szlakach

To specjalistyczny tryb turystyczny. Użytkownik wybiera szlak według oznaczenia/koloru i kierunku albo celu, np. żółty szlak z Przełęczy Tąpadła na Ślężę.

Wymagane zachowanie:
- pokazywanie rzeczywistego przebiegu znakowanych szlaków na mapie i ich oznaczeń;
- wyszukiwanie/wybór konkretnego szlaku, kierunku i docelowego miejsca;
- prowadzenie po geometrii wybranego szlaku, nie po dowolnej drodze w jego pobliżu;
- możliwość łączenia kolejnych odcinków różnych szlaków w jedną wyprawę;
- na skrzyżowaniu możliwość przełączenia np. z żółtego na czarny, a później na niebieski, bez kończenia nawigacji;
- wykrywanie zejścia ze szlaku i prowadzenie z powrotem do właściwego odcinka lub bezpiecznego punktu ponownego wejścia — bez wyznaczania skrótu na przełaj;
- wyraźne oznaczanie niepewności danych: brak koloru, niekompletna geometria, niepotwierdzony zarządca, nieaktualny status albo brak potwierdzenia drożności.

Kolor szlaku jest oznaczeniem przebiegu, a nie poziomem trudności. Sam kolor lub tag społecznościowy nie jest dowodem, że dany szlak administruje PTTK ani że jego oznakowanie w terenie jest aktualne.

## 3. Wspólny silnik nawigacji

W miarę możliwości wszystkie trzy tryby korzystają z tych samych usług i komponentów:
- GPS: wiarygodność pomiaru, filtrowanie pozycji, obsługa utraty sygnału;
- dopasowanie pozycji do geometrii i monotoniczny postęp na trasie;
- pełnoekranowy ekran nawigacji, centrowanie i obrót mapy według kierunku ruchu;
- komunikaty głosowe i wizualne, status odchylenia od trasy;
- odległość do końca, przebyta/pozostała część, przewyższenie i ETA, jeśli dane są dostępne;
- wznowienie sesji i zachowanie planu po chwilowym przejściu aplikacji w tło;
- rozróżnienie między „wróć na zaplanowaną linię” a „przelicz inną trasę”.

Zasada: tryb własnego rysunku i tryb znakowanych szlaków mają respektować geometrię wybraną przez użytkownika. Nie wolno automatycznie zastępować tej geometrii zwykłym routingiem pieszym.

## 4. Stan istniejącego kodu — audyt gałęzi main

Audyt źródła kodu wykonano na `index.html`, `CHANGELOG.md` oraz UI głównej gałęzi. Nie jest to potwierdzenie pełnego testu terenowego każdej funkcji.

| Obszar | Stan w kodzie | Co już istnieje / czego brakuje |
|---|---|---|
| Rysowanie własnej trasy | **Zaimplementowane** | Osobny ekran „Narysuj własną trasę”; dotykowe rysowanie po mapie, tryb pieszy/rowerowy, zakończenie, podgląd długości/liczby punktów, lokalny zapis i biblioteka tras. |
| Nawigacja po narysowanej trasie | **Podstawowa obsługa istnieje** | Geometria rysunku jest przekazywana do wspólnego śledzenia GPS. Nie jest to jednak graf dróg ani szlaków; geometria zależy od próbek z gestu palca. Komunikaty o manewrach nie są automatycznie generowane tak jak dla trasy z Valhalli. Zachowanie głosu dla tego trybu wymaga osobnego testu i dopracowania. |
| Ostrzeganie po zejściu z narysowanej trasy | **Częściowa wspólna logika** | Wspólny kod śledzi odległość od geometrii i rozpoznaje odchylenie. Dla trybu nie-samochodowego może wydać ostrzeżenie, ale nie ma automatycznego wyznaczenia legalnego, bezpiecznego powrotu do dowolnej linii. |
| Import GPX | **Zaimplementowany** | Lokalny import plików GPX, wyświetlenie śladu i punktów, zapis w bibliotece, ponowne otwarcie, nawigacja i eksport. To pozwala użytkownikowi przejściowo korzystać z własnego śladu, ale nie tworzy krajowej sieci szlaków. |
| Planowanie z punktów | **Zaimplementowane** | Start, cel i punkty pośrednie; wpisywanie nazw/adresów oraz wskazanie punktów na mapie; pieszo/samochodem/rowerem; wyznaczenie wariantów przez obecny serwis Valhalla. |
| Instrukcje trasy z punktów | **Zaimplementowane w kodzie** | Instrukcje manewrów z danych trasy, prowadzenie GPS, komunikaty głosowe i postęp. |
| Alternatywy tras | **Zaimplementowane** | Kod obsługuje więcej niż jeden wariant i wybór wybranego przebiegu, jeżeli dostawca zwróci alternatywy. |
| Automatyczne ponowne wyznaczanie po zejściu z trasy | **Ograniczone** | Kod automatycznego przeliczania jest ograniczony do nawigacji samochodowej. Pieszy i rowerowy tryb otrzymują ostrzeżenie, ale nie mają równoważnego automatycznego przeliczenia. |
| Szlaki piesze — ekran główny | **Placeholder / informacje** | Ekran „Szlaki piesze” prezentuje źródła i odnośniki oraz import GPX. Sam kod informuje, że zweryfikowana geometria oficjalnych szlaków PTTK nie jest jeszcze zintegrowana. |
| Nawigacja po kolorach szlaków | **Niezaimplementowana** | Brakuje wyboru koloru/kierunku jako obiektu szlaku, prowadzenia po jego geometrii i opisu odcinka. |
| Łączenie i przełączanie szlaków | **Niezaimplementowane** | Brakuje grafu odcinków i skrzyżowań, relacji sąsiedztwa oraz zmiany z jednego szlaku na drugi podczas aktywnej wyprawy. |

### Ważne elementy wspólnego fundamentu już obecne

- `navigator.geolocation.watchPosition` utrzymuje aktualizację pozycji podczas aktywnej nawigacji.
- Kod mierzy pozycję względem geometrii, pilnuje postępu i odfiltrowuje część błędnych/starych odczytów GPS.
- Wspólny pełnoekranowy ekran nawigacji, przycisk centrowania i obrót mapy według kierunku ruchu były rozwijane w wersjach 0.73–0.78.
- Dla planowania z punktów trasa jest dekodowana z geometrii odcinków Valhalla, a instrukcje tworzone są na podstawie manewrów dostawcy.
- Biblioteka tras i import GPX przechowują geometrię lokalnie w przeglądarce.

## 5. Oddzielny pilotaż szlaków — backend, nie główna aplikacja

Na gałęzi `security/photo-gallery-private-test` istnieje chroniony podgląd operatora `/trails-preview`. Nie jest on zintegrowany z głównym UI PWA i nie stanowi jeszcze nawigacji.

W pilotażu:
- można ręcznie pobrać ograniczony przestrzennie wycinek relacji pieszych z OSM/Overpass;
- zachowywane są dostępne metadane relacji, m.in. nazwa, ref, sieć, operator, kolor, symbol, początek/koniec i identyfikator;
- geometrie są wyświetlane tylko w bieżącej sesji, bez zapisu trwałego;
- występowały odpowiedzi HTTP 429 od Overpass — to ograniczenie usługi, a nie dowód braku szlaków;
- test warstwy BDL ID 61 dotyczy danych opisanych jako ścieżka konna i nie może być uznany za potwierdzoną geometrię pieszych szlaków.

Dokument źródeł `docs/trails-data-sources.md` opisuje ograniczenia PTTK, OSM, Waymarked Trails i BDL. Ten pilotaż jest źródłowym rozpoznaniem technicznym, nie produkcyjną bazą.

## 6. Warunki prawne przed wykorzystaniem w wersji publicznej

Żadne źródło nie trafia do publicznego trybu nawigacji, dopóki nie przejdzie kontroli:
- aktualna licencja i regulamin oficjalnego dostawcy;
- prawo do użycia w aplikacji wieloużytkownikowej w planowanej skali i modelu działania;
- możliwość pobierania, przechowywania, aktualizacji, przetwarzania i redystrybucji geometrii;
- wymagania ODbL/share-alike, atrybucja, oznaczenie zmian i identyfikacja źródła;
- limity zapytań, SLA, ograniczenia współbieżności, zasady User-Agent i kontakt z operatorem;
- przekazywanie lokalizacji użytkownika, logowanie zapytań, retencja, role administratorów danych, DPA i wymagania RODO;
- data pozyskania, wersja obiektu i mechanizm oznaczania danych nieaktualnych/usuniętych.

Nie traktować publicznego endpointu testowego jako automatycznie dopuszczonego backendu dla wszystkich użytkowników. Nie kopiować geometrii PTTK ani automatyzować eksportu z serwisu PTTK bez potwierdzenia praw i warunków.

### Status dostawców obecnego planera — kontrola przed publicznym uruchomieniem

Obecny planner punktowy korzysta z zewnętrznego geokodowania Photon (instancja publiczna Komoot) oraz publicznego serwera Valhalla utrzymywanego przez FOSSGIS. Fakt, że funkcje działają w prywatnym prototypie, nie oznacza zatwierdzenia ich do publicznej, wieloużytkownikowej aplikacji.

- **Photon / Komoot:** publiczna instancja jest przeznaczona do sporadycznego wyszukiwania i nie stanowi gwarantowanej usługi produkcyjnej dla aplikacji o rosnącym ruchu. Przed publicznym uruchomieniem trzeba uzyskać odpowiednie warunki/zgodę dostawcy albo wybrać rozwiązanie z warunkami odpowiednimi do skali.
- **Valhalla / FOSSGIS:** publiczny serwer jest udostępniony do testów i fair use, bez SLA. Przed publikacją aplikacji należy poinformować utrzymujących zgodnie z ich wytycznymi lub zapewnić własną/uzgodnioną instancję.
- **Status na dzień audytu:** nie znaleziono potwierdzenia uzyskania takiej zgody/powiadomienia ani zakontraktowania usługi produkcyjnej. Dlatego oba źródła należy traktować jako niezatwierdzone do publicznego obciążenia, dopóki warunki nie zostaną potwierdzone.

Przed publikacją trzeba ponownie sprawdzić aktualne oficjalne regulaminy i limity. Nie wolno przenosić obecnego publicznego endpointu testowego bezpośrednio do obsługi wszystkich użytkowników.

## 7. Docelowy model danych szlaków i grafu

Każdy odcinek powinien zachować co najmniej:
- identyfikator źródła i identyfikator obiektu źródłowego;
- nazwę, ref, kolor, symbol i typ trasy;
- operatora/zarządcę oraz osobno poziom potwierdzenia zarządzania;
- geometrię, wersję źródła, datę pozyskania i datę weryfikacji;
- status kompletności geometrii i jakość połączeń z sąsiednimi odcinkami;
- punkty początku/końca, węzły skrzyżowań i połączenia z innymi odcinkami;
- informację o kierunkowości, jeżeli jest znana i uzasadniona źródłem;
- źródłowe wartości długości/statusu bez zgadywania znaczenia nieznanych kodów.

Graf nie może scalać odcinków tylko dlatego, że leżą blisko siebie. Połączenie musi wynikać z topologii i kontroli geometrii. Zmiana szlaku w nawigacji ma następować na rzeczywistym węźle/skrzyżowaniu, nie przez arbitralne przeskoczenie do najbliższej linii.

## 8. Proponowana kolejność realizacji

1. **Ustabilizować istniejące tryby** — testy terenowe i regresyjne rysowania, GPX, punktów pośrednich, GPS, głosu, postępu i ostrzeżeń.
2. **Ujednolicić kontrakt trasy** — jeden format geometrii i metadanych z rozróżnieniem źródła: rysunek, planner, GPX, szlak.
3. **Zatwierdzić źródło danych szlakowych** — przed importem, cache, indeksowaniem lub użyciem przez użytkowników.
4. **Zbudować i zweryfikować graf szlaków** — relacje, odcinki, węzły, kolory, topologia, kompletność i aktualność.
5. **Dodać planowanie po szlakach** — wybór konkretnego szlaku/koloru, kierunku i celu; łączenie odcinków.
6. **Dodać przełączanie na skrzyżowaniach podczas marszu** — zachowanie dotychczasowego postępu i płynna zmiana kolejnego odcinka.
7. **Dopracować zejścia z trasy i powrót** — wiarygodność GPS, próg i potwierdzanie odchylenia, powrót do właściwego węzła bez skrótów przez teren.
8. **Testy terenowe i prywatności** — Android/Chrome, utrata sygnału, tryb oszczędzania energii, brak sieci, błędna geometria, nieaktualny szlak, ograniczenia wstępu i informowanie o przekazywaniu lokalizacji.

## 9. Kryteria akceptacji docelowej nawigacji szlakowej

Przykładowy scenariusz kontrolny:
1. Użytkownik jest na Przełęczy Tąpadła i wybiera żółty szlak na Ślężę.
2. Szlakownik wyznacza przebieg po geometrii żółtego szlaku i jasno pokazuje źródło/aktualność danych.
3. W czasie marszu GPS wskazuje pozycję i postęp względem wybranego odcinka.
4. Na skrzyżowaniu dostępny jest wybór rzeczywiście połączonych szlaków, np. czarnego.
5. Użytkownik wybiera czarny, a nawigacja zachowuje historię przebytej trasy i kontynuuje po następnym odcinku.
6. Na kolejnym skrzyżowaniu analogicznie można wybrać szlak niebieski.
7. Przy zejściu z linii aplikacja odróżnia słaby GPS od potwierdzonego zejścia i wskazuje powrót do właściwego odcinka, nie proponując niebezpiecznego skrótu.
8. Jeżeli dane są niekompletne, nieaktualne lub prawnie niezatwierdzone, aplikacja nie przedstawia ich jako oficjalnej, pewnej nawigacji.

---

**Zasada projektu:** rozwijamy istniejący Szlakownik etapami. Nie przepisujemy od nowa działającej nawigacji. Najpierw wykorzystujemy i dopracowujemy już istniejące rysowanie, planner, GPS i GPX, a osobno budujemy legalnie zweryfikowaną sieć szlaków i jej nawigację.
