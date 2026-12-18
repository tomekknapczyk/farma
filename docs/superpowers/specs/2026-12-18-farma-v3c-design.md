# Farma v3c: pracownicy dla całych gatunków, weterynarz, nowe treningi koni (dokument projektowy)

Data: 2026-12-18
Status: zaakceptowany w rozmowie (2026-12-18, uwagi po wdrożeniu v3b + wybór córki)
Bazuje na: v1, v2, v3a, v3b (`docs/superpowers/specs/`); ich zasady obowiązują.

Oznaczenia: **[ustalone]** decyzja rodzica/córki, **[decyzja projektanta]**, **[do strojenia]**.

---

## 1. Cel
- Opiekun ma odpowiadać za **wszystkie zwierzęta jednego gatunku** (wszystkie kurniki / obory / zagrody), nie za jeden budynek: „jeden za jedno odpowiedzialny”. **[ustalone]**
- **Młynarz** obsługuje **wszystkie młyny i mleczarnie razem**. **[ustalone]**
- Opiekun **wzywa weterynarza**, gdy zwierzę jest chore i jest kasa. **[ustalone]**
- Treningi koni bardziej urozmaicone: **coraz szybsza jazda i więcej przeszkód** z każdą gwiazdką oraz **nowe mini-gry: Slalom, Cross w terenie, Łapanie przysmaków**. **[ustalone]**
- Aktualizacja nie zmienia istniejącego zapisu (poza przeniesieniem zadań pracowników, 2). **[ustalone]**

## 2. Zgodność zapisu
- Zapis `version: 5`; v1…v4 migrują łańcuchowo; kopia przed migracją v4 → v5 pod `farma.save.backup-v4` (jednorazowo, także z v1–v3).
- Gra v3b (obecna na stronie) na zapisie v5 przechodzi w tryb tylko do odczytu (wersja > 4) i nie nadpisuje farmy.
- Migracja zadań v4 → v5:
  - `{ kind: 'animals', buildingId }` → `{ kind: 'animals', species }` wg rodzaju budynku (kurnik → kura, obora → krowa, zagroda → owca); budynek nie istnieje → `null`.
  - Dwóch opiekunów tego samego gatunku po migracji → pierwszy (wg kolejności w zapisie) zostaje, kolejni dostają `job = null` (odpoczywają, gracz przydzieli ich na nowo). **[decyzja projektanta]**
  - `{ kind: 'miller', buildingId }` → `{ kind: 'miller' }`; drugi młynarz → `null`.
  - Rolnik bez zmian.
- Naprawa przy wczytaniu jak w v3b (nigdy odrzucenie zapisu).

## 3. Pracownicy

### 3.1 Opiekun gatunku **[ustalone]**
- Zadanie: `{ kind: 'animals', species: 'chicken' | 'cow' | 'sheep' }` — wszystkie budynki tego gatunku (kurniki / obory / zagrody), także zbudowane później. Jeden opiekun na gatunek.
- Runda (`animalsRoundMs`): opiekun idzie do **następnego budynku z pracą** (gotowe produkty, koryto < połowy, chore zwierzę z kasą na weterynarza), po kolei w kółko; po dojściu robi tam to, co w v3b (zbiór bez XP, dosypanie paszy) + weterynarz (3.2). Brak budynków danego gatunku → odpoczywa przy barakach.
- Dymek jak w v3b, liczony dla wszystkich jego budynków (pierwsza potrzeba wg priorytetu: chore bez kasy → `sick`, brak paszy → `feed`).
- Konie nadal tylko dla gracza.

### 3.2 Weterynarz **[ustalone]**
- Opiekun przy chorym zwierzęciu: jeśli monety ≥ koszt weterynarza (`SPECIES[...].vet`), płaci i leczy (jak gracz, **bez XP**). Brak monet → dymek „chore zwierzę” jak teraz.
- Bez progu oszczędności: dziecko widzi wydatek w monetach. **[decyzja projektanta]**

### 3.3 Młynarz **[ustalone]**
- Zadanie `{ kind: 'miller' }` — wszystkie młyny i mleczarnie. Runda (`millerRoundMs`): idzie do następnego budynku z pracą (gotowe produkty do odbioru albo miejsce w kolejce i wsad w magazynie), odbiera i dokłada wsad (jak v3b). Jeden młynarz na farmę. Brak młyna i mleczarni → odpoczywa.

### 3.4 Interfejs
- Wybór zadania: **Kury / Krowy / Owce** (ikony zwierząt; zajęty gatunek wyszarzony z imieniem; niedostępny bez budynku), **Rolnik**, **Młynarz** (wyszarzony bez młyna i mleczarni).
- Karta pracownika: zadanie słowem („Kury”, „Młynarz”) + liczba budynków.
- Panel każdego budynku gatunku / młyna / mleczarni: „Pracuje tu: …”.
- Lista z numerami kurników z v3b znika (niepotrzebna).

## 4. Treningi koni

### 4.1 Wybór treningu **[ustalone]**
- W panelu ujeżdżalni po wyborze konia: 4 duże przyciski z ikonami — **Skoki**, **Slalom**, **Cross**, **Przysmaki**. Wszystkie od razu dostępne. Wspólna przerwa po treningu (15 min) i te same zasady (zdrowy, dorosły koń; serduszka −0,5).
- Wynik każdego treningu przeliczany na **punkty 0–8**: `round(8 × wynik / maks)`. Punkty dodają się do umiejętności i dają XP jak dotąd (XP = punkty). Dzięki temu tempo gry się nie zmienia. **[decyzja projektanta]**
- Zawody bez zmian (skoki).

### 4.2 Postęp z gwiazdkami (wszystkie treningi) **[ustalone]**
- Prędkość: `× (1 + 0,08 × gwiazdki)` **[do strojenia]**.
- Liczba przeszkód/elementów: `bazowa + gwiazdki` (np. skoki 8 → 13). Przy 5 gwiazdkach trening jest wyraźnie szybszy i dłuższy.
- Gwiazdki dalej ułatwiają wyczucie (wyższy, dłuższy skok), więc trudność rośnie łagodnie.

### 4.3 Skoki (jak v3a) — tylko postęp z 4.2.

### 4.4 Slalom
- Widok z boku jak skoki, dwa tory: **bliski** (dół) i **daleki** (góra). Na trasie chorągiewki: czerwona = przejedź **górą**, niebieska = przejedź **dołem** (kolor + strzałka). Stuknięcie w **górną połowę** ekranu → koń zmienia tor na daleki, w **dolną** → na bliski; zmiana toru trwa chwilę (płynnie).
- Wynik: chorągiewki minięte z właściwej strony. Błędna strona: chorągiewka się chwieje, koń biegnie dalej.
- Bazowo 10 chorągiewek; uczciwe odstępy (zawsze czas na reakcję).

### 4.5 Cross w terenie
- Jak skoki, ale przeszkody terenowe: **kłoda** (zwykły skok), **rów z wodą** (szeroki — trzeba skoczyć wcześniej), **podwójna** (dwie przeszkody blisko — dwa skoki tuż po sobie), **górka** (bez skakania, koń zwalnia pod górę i przyspiesza z górki). Tło: łąka z drzewami (pora roku).
- Wynik: czyste przeszkody (górka się nie liczy). Bazowo 8 przeszkód.

### 4.6 Łapanie przysmaków
- Koń na dole ekranu (widok z boku), dziecko **przesuwa go palcem w lewo/prawo** (koń idzie za palcem; odwraca się w stronę ruchu). Z góry spadają: **przysmaki** (marchewka, jabłko, kostka cukru) i **nie-przysmaki** (kamień, stary but, oset).
- Złapany przysmak +1 (koń mlaska, serduszko), złapany nie-przysmak −1 (min 0; koń kręci głową). Bazowo 30 s; spadają coraz szybciej, z gwiazdkami szybciej i gęściej.
- Wynik: punkty; maks = liczba przysmaków w rundzie.

### 4.7 Wspólne
- Ta sama obsługa co skoki: pełny ekran, „Wyjdź” (nic się nie zużywa), ekran wyniku z „Dalej”, pauza przy ukryciu karty, farma stoi w czasie gry, jedno wywołanie zwrotne po powrocie farmy, ochrona przed szybkim stukaniem.
- Cele dotykowe ≥ 48 px; teksty krótkie po polsku w `copy.ts`.

## 5. Grafika
Chorągiewki slalomu (czerwona/niebieska ze strzałką, chwiejąca się), przeszkody crossu (kłoda, rów z wodą, podwójna, górka), tło crossu (4 pory), przysmaki (marchewka, jabłko, kostka cukru) i nie-przysmaki (kamień, but, oset), ikony treningów (skoki, slalom, cross, przysmaki), ikona gatunku w karcie pracownika (z istniejących).

## 6. Tempo
XP za trening = punkty 0–8 jak dotąd, więc tempo bez zmian. Weterynarz z kasy to wydatek, nie XP. Symulacja z v3b: czasy lvl 10/15 nie krótsze niż 90% v3b (≥ 531 / ≥ 1041 min).

**Wynik symulacji (Task 6, 20 h, seedy 1–3, bot losuje rodzaj treningu, wynik ~75% maks; stałe bez zmian).** Minuty gry:

| Pracownicy | Seed | lvl 2 | lvl 3 | lvl 6 | lvl 8 | lvl 10 | lvl 15 |
|---|---|---|---|---|---|---|---|
| włączeni | 1 | 6 | 15 | 102.7 | 287.5 | 578.1 | 1192.2 |
| włączeni | 2 | 6 | 15 | 102.6 | 292 | 583.9 | 1195 |
| włączeni | 3 | 6 | 15 | 102.3 | 288.9 | 570.8 | 1184.8 |
| wyłączeni (`--workers 0`) | 1 | 6 | 15 | 102.7 | 287.5 | 562.4 | 1109 |
| wyłączeni | 2 | 6 | 15 | 102.6 | 292 | 567.4 | 1104.5 |
| wyłączeni | 3 | 6 | 15 | 102.3 | 288.9 | 560 | 1116.8 |

Cel (≥ 531 / ≥ 1041) spełniony w obu wariantach. Wariant z pracownikami (570–584 / 1185–1195) vs v3b (590–598 / 1157–1169): lvl 10 ok. 2–4% wolniej, lvl 15 ok. 2% szybciej.

## 7. Wdrożenie
Gałąź `feat/farma-v3c`; test na iPadzie (Safari, sieć domowa); na `main` po recenzji całości, teście migracji i „Zapisz kopię”.
