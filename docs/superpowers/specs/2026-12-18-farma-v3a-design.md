# Farma v3a: konie (imiona, pielęgnacja, ujeżdżalnia, zawody, stroje) i targ (dokument projektowy)

Data: 2026-12-18
Status: zaakceptowany w rozmowie (2026-12-18)
Bazuje na: v1 `docs/superpowers/specs/2026-11-15-farma-design.md` i v2 `docs/superpowers/specs/2026-12-04-farma-v2-design.md` (ich zasady obowiązują).
Następna część (osobny dokument, później): v3b — barak i pracownicy.

Oznaczenia: **[ustalone]** decyzja rodzica, **[decyzja projektanta]** propozycja do zmiany, **[do strojenia]** liczby startowe.

---

## 1. Cel
- Córka chce **więcej zajęć z końmi**. Wybrała wszystkie cztery propozycje: imiona i pielęgnacja, ujeżdżalnia ze skokami, zawody z rozetami, stroje dla koni. **[ustalone]**
- Rodzic chce móc **kupować plony** (np. paszę zimą), z cenami **zależnymi od pory roku**. **[ustalone]**
- Aktualizacja **nie może zmienić istniejącego zapisu** (jak w v2). **[ustalone]**
- Wszystkie zajęcia z końmi to praca gracza, więc **dają doświadczenie**. **[ustalone]**

### Czego nie robimy w v3a
- Barak i pracownicy (v3b).
- Jazda konna po mapie, rywale online, sterowanie koniem poza mini-grą.

---

## 2. Zgodność zapisu
- Zapis dostaje `version: 3`. v1 → v2 → v3 i v2 → v3 migrują przy wczytaniu i „Wczytaj kopię”. Nic istniejącego się nie zmienia; wczytanie nie zmienia poziomu.
- Kopia przed migracją v2 → v3 pod `farma.save.backup-v2` (jednorazowo, jak `backup-v1`).
- Gra v2 (np. starsza karta) na zapisie v3 przechodzi w tryb tylko do odczytu (to już działa w v2: wersja > 2), więc nie nadpisze farmy.
- Domyślne wartości dla migracji (2.1). Test akceptacyjny: zapis rodzica (`tests/fixtures/farma-kopia-2026-11-15.json`, v1) oraz zapis v2 wygenerowany w teście wczytują się bez zmian istniejących danych.

### 2.1 Nowe pola stanu
- Koń (`Animal` z `species: 'horse'`): `name: string` (migracja: imię z listy domyślnej, deterministycznie po id), `happiness: number` (0–3, migracja: 2), `skill: number` (punkty treningu, migracja: 0), `careAtMs: { brush: number; hooves: number }` (czas następnej możliwej czynności, migracja: 0), `trainAtMs: number` (migracja: 0), `outfit: { blanket: string | null; saddle: string | null; ribbon: string | null; halter: string | null }` (migracja: wszystko null).
- Stan gry: `rosettes: { gold: number; silver: number; bronze: number }` (0), `trophies: Trophy[]` (`{ id, year, season, place, horseName }`, pusta), `ownedGear: string[]` (pusta), `competition: { year: number; season: Season; done: boolean } | null` (null).
- Zwierzęta inne niż konie bez zmian.

---

## 3. Targ (kupowanie plonów) **[ustalone]**
- Zakładka **„Targ”** w sklepie, od **2. poziomu**. Kupuje się tylko **plony** (rośliny), tylko odblokowane. Produkty (jajka, mleko, wełna, mąka, ser) nie są na sprzedaż. **[decyzja projektanta]**
- Cena kupna sztuki = `ceil(cena sprzedaży × mnożnik)`:
  - roślina **w sezonie** (`canPlantNow` dla obecnej pory): ×**2**,
  - poza sezonem: jesień ×**2,5**, wiosna/lato ×**2,5**, **zima ×3**. **[do strojenia]**
- Kupno zawsze jest droższe niż sprzedaż **i** droższe niż nagroda za zamówienie (1,5 × wartość), żeby nie dało się zarabiać ani zdobywać doświadczenia na kupowaniu i oddawaniu. Kupno nie daje doświadczenia.
- Wybór ilości jak przy sprzedaży (pole, −1 / +1 / +10, „Za tyle monet”, podgląd kosztu). Przy cenie poza sezonem ikona pory (np. śnieżynka) i krótki napis „Drożej zimą” / „Taniej w sezonie”.

---

## 4. Konie

### 4.1 Imiona **[ustalone]**
- Każdy koń i źrebak ma imię. Przy kupnie i przy narodzinach źrebaka pojawia się okienko z imieniem do wpisania (klawiatura iPada), z gotową propozycją z listy polskich imion (np. Iskra, Burza, Kasztanka, Wicher, Gwiazdka, Bursztyn) i przyciskiem „Losuj”. Max 12 znaków, puste → propozycja. Imię można zmienić w panelu konia.
- Imię widać w panelu konia, w kolekcji i na zawodach (nad koniem na mapie tylko po stuknięciu).

### 4.2 Pielęgnacja i zadowolenie **[ustalone]**
- `happiness` 0–3 (serduszka, pokazywane w połówkach). Spada o **1 serce na 20 min** gry. **[do strojenia]**
- Czynności w panelu konia (pełnoekranowe zbliżenie konia):
  - **Szczotkowanie**: przesuwanie palcem po koniu; pasek napełnia się po ok. 2 s ruchu → +1 serce, +1 XP (dostrojone symulacją 2026-12-18; było 2). Potem przerwa **10 min** (czas gry). **[do strojenia]**
  - **Kopyta**: stuknięcie w 4 kopyta po kolei (podświetlone) → +0,5 serca, +1 XP (dostrojone symulacją 2026-12-18; było 2), przerwa 15 min.
  - **Marchewka**: istniejący smakołyk dla konia daje też +0,5 serca.
- Start: kupiony koń ma **1 serce**, źrebak urodzony na farmie **2 serca**. Źrebaki można pielęgnować (nie trenować). **[decyzja projektanta]**
- XP za szczotkowanie i kopyta tylko wtedy, gdy czynność **faktycznie podnosi serca** (przy 3 sercach czynność jest możliwa, ale bez XP). **[decyzja projektanta]**
- Skutki: przy ≥ 2 sercach szansa na źrebaka ×1,5; cena sprzedaży konia **urodzonego na farmie** +10% za każde pełne serce (max +30%). Konie kupione sprzedają się po cenie bazowej (inaczej „kup, wyszczotkuj, sprzedaj” byłoby zyskowną pętlą). **[decyzja projektanta]** Przy 0 sercach koń ma ikonkę smutku; nic nie przepada, nie choruje od tego.
- Czynności niedostępne dla chorego konia (najpierw weterynarz) — jak smakołyki w v1.

### 4.3 Ujeżdżalnia i skoki **[ustalone]**
- Budynek **ujeżdżalnia** (2×2, piaskowy plac z płotkiem i przeszkodą), od **5. poziomu**, koszt **600**, jedna na farmę. Bez zwierząt i koryta.
- Panel ujeżdżalni: wybór konia (dorosły, zdrowy, nie zmęczony) → „Trening”.
- **Mini-gra „Skoki”** (pełny ekran, widok z boku w stylu pikselowym gry): koń biegnie sam w prawo, nadjeżdżają przeszkody; **stuknięcie = skok**. Przejazd treningowy: **8 przeszkód**, ok. 30 s. Strącenie przeszkody: przeszkoda się przewraca, koń biegnie dalej (bez upadków). Wynik: liczba czystych skoków.
- Umiejętność konia: `skill` w punktach, **gwiazdki 0–5** (progi np. 0, 10, 25, 45, 70, 100 **[do strojenia]**). Trening dodaje punkty = liczba czystych skoków. Wyższe gwiazdki: koń skacze wyżej i dłużej (łatwiejsze wyczucie momentu skoku).
- Trening męczy: po treningu koń odpoczywa **15 min** (dostrojone symulacją 2026-12-18; było 10), a zadowolenie spada o 0,5 serca (zachęca do pielęgnacji). XP za trening: liczba czystych skoków (dostrojone symulacją 2026-12-18; było 3 + skoki).
- Mini-gra pauzuje się, gdy karta jest ukryta; czas farmy w tle płynie normalnie po wyjściu z mini-gry (podczas mini-gry farma stoi). **[decyzja projektanta]**

### 4.4 Zawody i rozety **[ustalone]**
- Wymagają ujeżdżalni. **Raz na porę roku** jedne zawody (tablica w panelu ujeżdżalni: „Zawody: Wiosna — zapisz konia”).
- Przejazd zawodów: ta sama mini-gra, **12 przeszkód**, trochę szybciej. Wynik gracza = czyste skoki + premia za gwiazdki konia (+0,5 pkt za gwiazdkę) + premia za serduszka (+0,5 pkt przy pełnych 3).
- Rywale: 4 komputerowi zawodnicy z wynikami losowanymi z `rng` w przedziale zależnym od liczby odbytych zawodów (rosnąca trudność, ale zawsze do wygrania przy czystym przejeździe dobrze wytrenowanego konia).
- Nagrody: 1. miejsce rozeta złota + 300 monet + 10 XP; 2. srebrna + 150 + 6; 3. brązowa + 75 + 3; dalej 25 monet + 2 XP (XP dostrojone symulacją 2026-12-18; było 30/20/10/5).
- Każde zawody zapisują trofeum `{ rok, pora, miejsce, imię konia }`. **Gablota** w panelu stajni pokazuje puchary i rozety.

### 4.5 Stroje **[ustalone]**
- Zakładka **„Stroje”** w sklepie (od 5. poziomu). Kategorie: **derka**, **siodło**, **wstążki** (w grzywie), **kantar**. Każdy przedmiot w kilku kolorach (np. czerwony, niebieski, różowy, fioletowy, zielony, złoty).
- Ceny: zwykłe kolory za monety (np. 80–250), **złote i specjalne za rozety** (np. 1 złota / 2 srebrne). **[do strojenia]**
- Kupiony przedmiot trafia do `ownedGear` i można go założyć dowolnemu koniowi w panelu konia (kilka koni może nosić ten sam przedmiot — to kolor, nie sztuka). **[decyzja projektanta]**
- Strój widać na koniu na mapie i w mini-grze. Własna derka zastępuje zimową czerwoną derkę.

---

## 5. Interfejs
- Panel konia (zbliżenie): imię (edycja), serduszka, gwiazdki, strój, przyciski Szczotka / Kopyta / Marchewka / Weterynarz / Sprzedaj (z ceną uwzględniającą serduszka), czas do następnej czynności.
- Panel ujeżdżalni: Trening (wybór konia), Zawody tej pory roku (zapis i start), ostatnie wyniki.
- Gablota w panelu stajni.
- Sklep: zakładki Kup / Sprzedaj / **Targ** / **Stroje**.
- Wszystkie nowe teksty po polsku, krótkie, w `copy.ts`; cele dotykowe ≥ 48 px; tylko dotyk.

## 6. Grafika (styl rund 1–3)
Ujeżdżalnia (+`@winter`), mini-gra: tło łąki i trybun w 4 porach roku, konie z boku (5 ras, klatki biegu i skoku), przeszkody (stacjonata, okser, przewracająca się belka), nakładki strojów pasujące do wszystkich ras (mapa i widok z boku), ikony: szczotka, kopyto, serce (pełne/połówka/puste), gwiazdka umiejętności, rozety (złota/srebrna/brązowa), puchar, ikona targu, ikona strojów.

## 7. Tempo
Zajęcia z końmi dają XP, więc symulacja (bot 40 akcji/min) z **pełną stajnią (3 konie, po rozbudowie 6)**: pielęgnacja każdego konia i trening każdego co przerwę, zawody raz na porę roku. Czasy lvl 2/3/6 nie mogą spaść o więcej niż **10%** względem v2; **złagodzone przez prowadzącego:** lvl 10 i lvl 15 nie krócej niż **80%** v2 (≥ 445 / ≥ 870 min). Powód: kupowanie paszy na targu (dodane na prośbę) samo skraca czas o ok. 10%, a krótka przerwa treningu (15 min) wybrana dla córki, bo trening to jej główne zajęcie. Jeśli spadają — zmniejszyć XP za konie (nie progi).

**Wynik strojenia (dostrojone symulacją 2026-12-18, seedy 1–3, 20 h, przerwa treningu 15 min):** lvl 2/3/6/10/15 = 6 / 15 / ~102–103 / 567–570 / 1112–1120 min (bot nie zbiera akcji podczas mini-gry) (v2: 6 / 15 / ~98 / ~556 / ~1080). Sam targ z paszą (bez koni) daje ok. 521 / 974 min. XP: szczotka 1, kopyta 1, trening = czyste skoki, nagrody XP 10/6/3, reszta 2.

## 8. Wdrożenie
Gałąź `feat/farma-v3a`; strojenie w osobnej kopii; na `main` dopiero po recenzji całości, teście migracji i po „Zapisz kopię” na iPadzie.

## 9. Do decyzji budującego
Struktura modułów (np. `src/core/horsecare.ts`, `competitions.ts`, `market.ts`, `gear.ts`; mini-gra jako osobna scena Phaser `JumpScene`), fizyka skoku, dobór imion, wygląd paneli.
