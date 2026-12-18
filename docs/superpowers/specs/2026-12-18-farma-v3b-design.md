# Farma v3b: baraki i pracownicy (dokument projektowy)

Data: 2026-12-18
Status: zaakceptowany w rozmowie (2026-12-18; szkic + „ok, ale może być za 1000” = pensja 1000 za rok)
Bazuje na: v1, v2, v3a (`docs/superpowers/specs/2026-11-15-farma-design.md`, `2026-12-04-farma-v2-design.md`, `2026-12-18-farma-v3a-design.md`; ich zasady obowiązują).

Oznaczenia: **[ustalone]** decyzja rodzica, **[decyzja projektanta]** propozycja do zmiany, **[do strojenia]** liczby startowe.

---

## 1. Cel
- Rodzic chce **baraków i pracowników**: zatrudnianych **na rok**, przydzielanych do zadań, **widocznych, jak chodzą po mapie**. 2–3 pracowników. **[ustalone]**
- Pracownicy **karmią zwierzęta** i zbierają produkty; gracz (córka) w zamian zajmuje się końmi (v3a). Konie zostają tylko dla gracza. **[ustalone]**
- Aktualizacja **nie zmienia istniejącego zapisu**. **[ustalone]**
- Pracownik pomaga, ale **nie gra za dziecko**: działa wolniej niż gracz i nie daje doświadczenia. **[decyzja projektanta]**

### Czego nie robimy
- Pracownicy przy koniach, ujeżdżalni, zawodach, zamówieniach, targu, weterynarzu, smakołykach, sprzedaży.
- Zwalnianie z karą, choroby/zmęczenie pracowników, awanse, pensje co porę roku.
- Szukanie drogi (pathfinding) — pracownik idzie prosto między kafelkami.

---

## 2. Zgodność zapisu
- Zapis dostaje `version: 4`. v1/v2/v3 migrują łańcuchowo przy wczytaniu i „Wczytaj kopię”; nic istniejącego się nie zmienia; poziom bez zmian.
- Kopia przed migracją v3 → v4 pod `farma.save.backup-v3` (jednorazowo, także gdy migruje v1/v2).
- Gra v3a (obecna na stronie) na zapisie v4 przechodzi w tryb tylko do odczytu (już działa: wersja > 3) i nie nadpisze farmy (strażnik zapisu z v3a).
- Nowe pole stanu: `workers: Worker[]` (migracja: `[]`). Barak to zwykły budynek (`BuildingKind` + `'barracks'`).
- Pola kosmetyczne pracownika (imię, wygląd) naprawiane przy wczytaniu zamiast odrzucania zapisu (jak imiona koni w v3a). Odwołania do nieistniejących budynków/pól w zadaniu → zadanie zdjęte przy wczytaniu (pracownik wraca do baraku), nigdy odrzucenie zapisu.

---

## 3. Baraki **[ustalone: cena, rok]**
- Budynek **„Baraki”** 2×2 w sklepie (zakładka Kup → budynki), od **8. poziomu**, koszt **1000**, jeden na farmę, XP jak za inne budynki (`XP.buy`). **[decyzja projektanta: poziom]**
- Miejsca: **1** od 8. poziomu, **2** od 11., **3** od 14. **[decyzja projektanta]**
- Stuknięcie w baraki → panel baraków: lista pracowników, „Zatrudnij” (gdy jest wolne miejsce).

## 4. Pracownicy

### 4.1 Zatrudnianie na rok **[ustalone]**
- „Zatrudnij” pokazuje **3 kandydatów** (imię + wygląd), losowanych przy otwarciu z list `WORKER_NAMES` (polskie imiona, np. Bartek, Zosia, Franek, Hania, Staś, Julka, Antek, Ola) i `WORKER_LOOKS` (**4 wyglądy**: kapelusz, chustka, czapka z daszkiem, beret). Bez wpisywania imion. **[decyzja projektanta]**
- Pensja **1000 monet za rok, z góry**. Rok = **4 pory roku z przejściami** = 4 × 65 min = 260 min gry (gra płynie tylko, gdy jest włączona). Umowa: `contractUntilMs = timeMs + YEAR_MS`. **[ustalone: 1000]**
- Nowy pracownik pojawia się przy barakach bez zadania.
- Koniec umowy: pracownik przerywa pracę, wraca do baraków, ma dymek „?”; w panelu: **„Zostań na rok (1000)”** albo **„Do widzenia”** (zwolnienie, miejsce wolne). Bez opłaty nic nie robi, ale zostaje. Zatrudnienie i przedłużenie dają `XP.buy`. **[decyzja projektanta]**
- „Do widzenia” można też w trakcie umowy (bez zwrotu pensji; tekst „Pensja nie wraca”).

### 4.2 Zadania **[ustalone: rodzaje]**
Jeden pracownik = jedno zadanie. Budynek/pole może mieć tylko jednego pracownika.

1. **Opiekun zwierząt** (kurnik, obora lub zagroda; **nie stajnia**). Co **runda** (`animalsRoundMs` 45 s **[do strojenia]**):
   - zbiera gotowe produkty wszystkich zwierząt budynku do magazynu (bez XP),
   - gdy koryto < połowy pojemności: dosypuje do pełna z magazynu paszą dozwoloną dla budynku (z tej, której jest najwięcej),
   - brak paszy → dymek z ikoną paszy; chore zwierzę → dymek „chory” (weterynarz to zadanie gracza).
2. **Rolnik**: wybrana **roślina** + **do 6 grządek** wskazanych na mapie. Co **krok** (`farmerStepMs` 8 s **[do strojenia]**) idzie do następnej grządki z pracą i robi jedną rzecz: zbiór gotowej (bez XP) → zasiew pustej (nasiono za monety, darmowe nasiona zostają dla gracza; bez XP) → podlanie niepodlanej. Gdy roślina nie rośnie w tej porze (np. zima) → wraca do baraków, dymek „zzz”. Brak monet na nasiono → dymek z monetą. Grządkę z inną rośliną (zasianą przez gracza) też podlewa i zbiera, ale sieje tylko swoją.
3. **Młynarz** (młyn albo mleczarnia). Co rundę (`millerRoundMs` 30 s **[do strojenia]**): odbiera gotowe produkty do magazynu (bez XP) i dokłada wsad z magazynu do pełnej kolejki. Brak wsadu → dymek z ikoną wsadu.
- Gracz może dalej sam robić wszystko w przydzielonych budynkach i na grządkach.
- „Zmień zadanie” / „Odpocznij” w panelu pracownika w każdej chwili.

### 4.3 Chodzenie po mapie **[ustalone]**
- Pozycja pracownika jest częścią stanu gry (`x, y` w kafelkach, ułamkowo), więc to, co widać, zgadza się z tym, co się dzieje. Pracownik idzie prosto do celu z prędkością **1,5 kafelka/s** **[do strojenia]**; praca odbywa się **dopiero po dojściu**.
- Opiekun i młynarz stoją przy swoim budynku (przed nim) i lekko się przechadzają między rundami; rolnik chodzi od grządki do grządki.
- Bez zadania, poza sezonem albo po końcu umowy → idzie do baraków i stoi przy nich.
- Animacja: 2 kierunki (lustrzane odbicie), klatki chodu i pracy (pochylenie). Dymek nad głową dla potrzeb z 4.2.

## 5. Interfejs
- Panel baraków: karty pracowników (wygląd, imię, zadanie z ikoną, „Zostało: 2 pory roku”, dymek potrzeby), „Zatrudnij” / kandydaci, zakończona umowa → „Zostań na rok” / „Do widzenia”.
- Stuknięcie w pracownika na mapie → jego karta.
- Panel pracownika: wybór zadania (3 duże przyciski z ikonami) → wybór budynku z listy (zajęte wyszarzone z imieniem) albo dla rolnika: wybór rośliny + tryb wskazywania grządek na mapie („Stuknij grządki: 3/6”, „Gotowe”).
- Panele kurnika/obory/zagrody/młyna/mleczarni pokazują „Pracuje tu: Bartek”.
- Teksty po polsku, krótkie, w `copy.ts`; cele ≥ 48 px; tylko dotyk.

## 6. Grafika (styl rund 1–4)
Baraki 2×2 (+`@winter`), 4 wyglądy pracownika (ok. 12×20 px: stoi, 2 klatki chodu, praca), dymki: pasza, wsad, moneta, chory, zzz, „?”; ikony zadań (zwierzęta, pole, młyn) i ikona pracownika. Znacznik grządki rolnika w trybie wskazywania i nieduży znaczek na jego grządkach.

## 7. Tempo
Pracownicy nie dają XP, ale zwalniają ręce gracza. Symulacja (bot 40 akcji/min, jak v3a) z barakami od 8. poziomu i pełną obsadą (opiekun obory, rolnik pszenicy, młynarz): czasy lvl 10 i 15 nie krótsze niż **90%** v3a (≥ 510 / ≥ 1000 min); lvl 2/3/6 bez zmian (baraki od 8). Gdy za szybko — wolniejsze rundy (nie progi XP, nie pensja).

**Wynik (zmierzone symulacją 2026-12-18, bez zmian):** seedy 1–3, 20 h, bot z barakami, 3 pracownikami (pensja 1000, odnawiana co rok gry) i bez ręcznej pracy tego, co robią pracownicy. Lvl 10: 590–598 min (v3a 560–567), lvl 15: 1157–1169 min (v3a 1105–1117); lvl 2/3/6/8 bez zmian (6 / 15 / 102–103 / 288–292). Cele ≥ 510 / ≥ 1000 spełnione z zapasem — stałe `WORKERS` bez zmian (pensja zjada więcej, niż pracownicy oszczędzają ręcznej pracy; bot ma limit akcji, więc pracownicy nie przyspieszają).

## 8. Wdrożenie
Gałąź `feat/farma-v3b`; strojenie w osobnej kopii; test na iPadzie przez Safari w sieci domowej; na `main` po recenzji całości, teście migracji i „Zapisz kopię”.

## 9. Do decyzji budującego
Struktura `src/core/workers.ts`, kolejność kroków rolnika, wygląd paneli, rysowanie dymków. Przy okazji: usunąć cykliczne importy `panels` ↔ `horse` (zaległość z v3a).
