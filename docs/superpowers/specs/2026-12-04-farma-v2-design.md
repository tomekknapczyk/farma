# Farma v2: muzyka i poziomy 11–15 (dokument projektowy)

Data: 2026-12-04
Status: zaakceptowany w rozmowie (2026-12-04)
Bazuje na: `docs/superpowers/specs/2026-11-15-farma-design.md` (v1; wszystkie jego zasady nadal obowiązują).

Oznaczenia jak w v1: **[ustalone]** decyzja rodzica, **[decyzja projektanta]** propozycja do zmiany, **[do strojenia]** liczby startowe (strojone symulacją).

---

## 1. Cel

Rodzic i dziecko grali w v1 i gra im się podoba. Prośby: **muzyczka w tle** oraz **kolejne poziomy z nowymi rzeczami**. **[ustalone]**

Twarde wymaganie rodzica: **aktualizacja nie może zmienić istniejącego zapisu**. Gra po wdrożeniu ma wczytać obecne farmy bez utraty czegokolwiek i bez przeskoków poziomu. **[ustalone]**

### Czego nie robimy w v2
- Efekty dźwiękowe (tylko muzyka; efekty ewentualnie później). **[decyzja projektanta]**
- Konta, serwer, synchronizacja między urządzeniami.
- Zmiany balansu poziomów 1–10.

---

## 2. Zgodność zapisu (najważniejsze)

- Zapis v1 (`version: 1`) jest **migrowany** przy wczytaniu i przy „Wczytaj kopię” do v2: brakujące towary i darmowe nasiona dostają 0, nowe pola stanu dostają wartości domyślne (patrz 2.1). Nic istniejącego się nie zmienia. **[ustalone: stan bez zmian]**
- Walidacja pozostaje ścisła dla pól, które są obecne (jak w v1), ale **brak nowych kluczy nie jest błędem** w zapisie v1.
- Progi XP poziomów 1–10 są **identyczne** jak w v1 (`xpToNext(l) = round(150·l^1.8)` dla l = 1…9). Gracz nie zmienia poziomu przez samą aktualizację. Gracz, który był na poziomie 10 i zbierał dalej XP, po pierwszej akcji dostanie zaległe awanse 11+ (to pożądane: „kolejne levele wpadną”).
- Test akceptacyjny na **prawdziwym zapisie rodzica** (`farma-kopia-2026-11-15.json`, skopiowany do `tests/fixtures/`; zawiera wyłącznie stan gry): wczytanie daje ten sam poziom, XP (po `normalizeProgress`), monety, pola, budynki, zwierzęta i magazyn co przed migracją.
- Zapis nowej wersji ma `version: 2`, pod tym samym kluczem `farma.save.v1` (nazwa klucza to tylko etykieta). Gra v2 wczytuje v1 i v2. **[decyzja projektanta]**
- **Wczytanie nigdy nie zmienia poziomu.** `normalizeProgress` tylko podnosi XP do progu obecnego poziomu. Zaległe awanse (np. gracz na lvl 10 z nadwyżką XP) przychodzą przy pierwszej akcji dającej XP, przez zwykłe `addXp` z ekranem awansu. Zapis rodzica: poziom 5, XP 3487 (po normalizacji 3575). **[decyzja projektanta]**
- **Kopia przed migracją:** przy pierwszej migracji v1 → v2 surowy tekst zapisu v1 trafia pod `farma.save.backup-v1` (jednorazowo, nie nadpisywany). **[decyzja projektanta]**
- **Nieznana nowsza wersja** (`version` > 2, np. gdy kiedyś starsza kopia gry trafi na nowszy zapis): gra **nie nadpisuje** zapisu. Startuje w trybie tylko do odczytu na świeżej farmie z komunikatem „Zaktualizuj grę” i nie zapisuje niczego, dopóki strona nie zostanie odświeżona do nowszej wersji. Uszkodzony zapis (nieczytelny JSON, złe typy) dalej trafia pod `farma.save.corrupt`, jak w v1. **[decyzja projektanta]**
- Ryzyko starej wersji gry na nowym zapisie: na jednym urządzeniu PWA najpierw uruchamia starą wersję na starym zapisie (bez szkody), a od następnego uruchomienia nową, która migruje. Starej, już wdrożonej v1 nie da się zmienić; nowa wersja chroni zapis od siebie w górę.

### 2.1 Nowe pola stanu (domyślne dla migracji)
- `storage` / `freeSeeds`: nowe klucze = 0.
- `Building.proc` (tylko młyn i mleczarnia): `{ queued: 0, progressMs: 0, ready: 0 }`; stare budynki go nie mają.
- `hasHarvester: false`.
- `orders: []`, `ordersAtMs: 0` (czas następnego uzupełnienia tablicy).

---

## 3. Muzyka **[ustalone: muzyczka w tle]**

- Spokojna pikselowa muzyka w stylu starych konsol, **generowana w grze** (Web Audio): bez plików, działa offline, bez kwestii licencyjnych. **[decyzja projektanta]**
- Jedna melodia w 4 wariantach pór roku (inna tonacja/tempo/barwa: wiosna jasna, lato żywsza, jesień spokojniejsza, zima delikatna, np. dzwoneczki). Pętla ok. 30–60 s, bez wyraźnego „szwu”. Przejście pory roku = płynne przejście wariantu.
- Cicho z założenia (głośność ok. 15–20% maks.), bez gwałtownych dźwięków.
- **Przycisk głośnika w górnym pasku** (≥48 px): włącza/wyłącza muzykę; wybór pamiętany w przeglądarce osobno od zapisu gry (`farma.music`), więc nie dotyka farmy. Domyślnie: **włączona**. **[decyzja projektanta]**
- Safari wymaga gestu: muzyka startuje przy pierwszym stuknięciu w grę. Pauza, gdy karta jest ukryta lub aplikacja w tle; wznowienie po powrocie.

---

## 4. Nowe poziomy 11–15 **[ustalone: zestaw zaakceptowany]**

`MAX_LEVEL` = 15. Odblokowania:

| Lvl | Nowość |
|---|---|
| 11 | **Owce** (owczarnia, wełna) i **ziemniaki** |
| 12 | **Młyn**: pszenica → mąka |
| 13 | **Słonecznik** i **mleczarnia**: mleko → ser |
| 14 | **Haflinger** i **appaloosa** (nowe rasy koni) oraz **kombajn** |
| 15 | **Truskawki** i **zamówienia** |

Liczby poniżej są **[do strojenia]** (symulacja; cel w 4.7).

### 4.1 Nowe rośliny

_Liczby w tej sekcji: dostrojone symulacją 2026-12-04 (bez zmian względem założeń; bot używa tej treści)._
| Roślina | Lvl | Pory sadzenia | Wzrost | Nasiona | Plon | Cena/szt. | XP | Pasza |
|---|---|---|---|---|---|---|---|---|
| Ziemniaki | 11 | wiosna, lato, jesień | 120 s | 12 | 6 | 10 | 4 | 1 |
| Słonecznik | 13 | lato | 180 s | 20 | 4 | 25 | 5 | 0 |
| Truskawki | 15 | wiosna, lato | 150 s | 30 | 5 | 30 | 6 | 0 |

Zasady jak w v1 (podlewanie, mały plon, pory roku, zima bez sadzenia).

### 4.2 Owce

_Liczby w tej sekcji: dostrojone symulacją 2026-12-04 (bez zmian względem założeń; bot używa tej treści)._
- Budynek **owczarnia** (2×2), lvl 11, koszt 250, pojemność 4 (po rozbudowie 8, koszt rozbudowy 350, rozbudowa od lvl 9 jak inne — czyli od razu dostępna).
- Owca: koszt 120, pasza: pszenica lub ziemniaki (2 punkty na cykl), cykl 180 s, produkt **wełna** (cena 40, XP 4), młode 180 s, weterynarz 30.
- Choroby, młode, smakołyki, koryto — dokładnie jak kury i krowy.

### 4.3 Przetwórnie: młyn i mleczarnia (nowa mechanika)

_Liczby w tej sekcji: dostrojone symulacją 2026-12-04 (bez zmian względem założeń; bot używa tej treści)._
- Budynki 2×2, stawiane jak inne: **młyn** lvl 12, koszt 800; **mleczarnia** lvl 13, koszt 1200. Bez zwierząt i koryta.
- Panel przetwórni: „Włóż” przyjmuje surowiec w porcjach (1 / 5 / max porcji) do kolejki o pojemności **5 porcji**; przetwarzanie po jednej porcji; gotowe produkty czekają w budynku (max **10**), a nad budynkiem pojawia się ikona produktu. Stuknięcie (Ręka/Zbierz) lub przycisk w panelu odbiera wszystko do magazynu.
- **Młyn:** 3 pszenicy → 1 **mąka**, 60 s, mąka 20 monet, XP 3 za odbiór sztuki.
- **Mleczarnia:** 2 mleka → 1 **ser**, 90 s, ser 70 monet, XP 5 za odbiór sztuki.
- Gdy bufor gotowych jest pełny, przetwarzanie stoi (nic nie przepada).

### 4.4 Nowe rasy koni

_Liczby w tej sekcji: dostrojone symulacją 2026-12-04 (bez zmian względem założeń; bot używa tej treści)._
- **Haflinger** (złocisty z jasną grzywą) lvl 14, koszt 1500, sprzedaż 1200.
- **Appaloosa** (biała w ciemne cętki) lvl 14, koszt 2000, sprzedaż 1600.
- Dziedziczenie, źrebaki, kolekcja ras jak w v1 (kolekcja ma teraz 5 ras).

### 4.5 Kombajn

_Liczby w tej sekcji: dostrojone symulacją 2026-12-04 (bez zmian względem założeń; bot używa tej treści)._
- Lvl 14, koszt 2500, kupowany raz (`hasHarvester`).
- Narzędzie **Kombajn** w pasku narzędzi: stuknięcie zbiera wszystkie **gotowe** pola w kwadracie **3×3** wokół stukniętego kafelka (nie podlewa, nie sadzi). Traktor zostaje bez zmian.

### 4.6 Zamówienia

_Liczby w tej sekcji: dostrojone symulacją 2026-12-04 (bez zmian względem założeń; bot używa tej treści)._
- Od lvl 15 w pasku narzędzi przycisk **Zamówienia** (tablica). **[decyzja projektanta: przycisk, nie budynek]**
- Na tablicy do **3** zamówień. Każde: 2–3 różne towary spośród **odblokowanych** (surowce i przetwory), ilości dopasowane do poziomu (np. 5–20 szt.), nagroda = **1,5 × wartość sprzedaży** monet + XP (= suma XP towarów, min. 10).
- „Oddaj” działa, gdy wszystko jest w magazynie: zabiera towary, daje nagrodę. „Odrzuć” usuwa zamówienie. Puste miejsce uzupełnia się po **2 min**.
- Zamówienia losowane z `rng` gry (deterministyczne przy `?seed`).

### 4.7 XP i tempo
**Wynik strojenia (dostrojone symulacją 2026-12-04): `XP_SCALE_ABOVE_10 = 0.5`** (z 1; bez niego lvl 15 po ok. 1610 min). Bot 40 akcji/min, seed 1/2/3 — czasy w minutach gry:

| Lvl | 2 | 3 | 6 | 10 | 11 | 12 | 13 | 14 | 15 |
|---|---|---|---|---|---|---|---|---|---|
| seed 1 | 6 | 15 | 98.2 | 555.8 | 628.8 | 703.7 | 839.7 | 931.9 | 1089.2 |
| seed 2 | 6 | 15 | 98 | 545.6 | 620.4 | 694.4 | 831.2 | 922.9 | 1078.4 |
| seed 3 | 6 | 15 | 97.8 | 562.4 | 636.9 | 706.7 | 844.6 | 937.6 | 1099.1 |

Lvl 1–10 identyczne jak w v1; lvl 15 po ok. 18 h od nowej gry. Ceny, czasy i koszty z 4.1–4.6 bez zmian.
- `xpToNext` dla poziomów 1–9 bez zmian (patrz 2). Kroki 10→15 liczone tą samą funkcją; jeśli symulacja tego wymaga, kroki **od 10 w górę** można przeskalować stałą, nigdy nie ruszając 1–9.
- Cel symulacji (bot 40 akcji/min, seed 1–3): czasy lvl 2/3/6/10 jak dziś (±5%), **lvl 15 po ok. 15–20 h gry liczonych od nowej gry** (czyli ok. 6–11 h po lvl 10; ok. 1–2 sesje na poziom w 11–15). Funkcja bez zmian dałaby ok. 26 h, więc kroki od 10 w górę należy przeskalować w dół stałą `XP_SCALE_ABOVE_10`. **[decyzja projektanta]**
- Kolejność zakupów bota rozszerzona o nowe budynki, owce, młyn, mleczarnię, kombajn; bot oddaje zamówienia, gdy ma towary.

---

## 5. Interfejs

- **Pasek magazynu**: pokazuje towary **odblokowane** na obecnym poziomie (przy 12 towarach wszystkie naraz nie zmieszczą się na iPadzie); na poziomach 1–10 wygląda jak dziś. **[decyzja projektanta]** Zera dalej przygaszone.
- Sklep: nowe budynki (owczarnia, młyn, mleczarnia), owce, nowe rasy, kombajn, nowe rośliny w „Sadź”; zablokowane z kłódką „Od poziomu N”.
- Panel przetwórni (4.3), tablica zamówień (4.6), narzędzie Kombajn, przycisk głośnika.
- Ekran awansu pokazuje nowe odblokowania (z konfiguracji).
- Wszystkie nowe teksty po polsku, krótkie, w `copy.ts`; cele dotykowe ≥ 48 px.

## 6. Grafika
W stylu rund 1–2 (kontur 1 px, światło z lewej góry, paleta), każdy obiekt mapy z wariantem `@winter`:
ziemniaki/słonecznik/truskawki (etapy 0–3), owca i jagnię, owczarnia, młyn (ze skrzydłami), mleczarnia, haflinger i appaloosa ze źrebakami, kombajn (ikona narzędzia), ikony towarów (ziemniak, słonecznik, truskawka, wełna, mąka, ser), ikona zamówień, ikona głośnika (wł./wył.).

## 7. Wdrożenie
Praca na gałęzi `feat/farma-v2`; strojenie balansu w osobnej kopii (worktree). Na `main` (a więc na GitHub Pages) trafia dopiero po recenzji całości i po teście migracji na zapisie rodzica.

## 8. Do decyzji budującego
Struktura modułów (np. `src/core/processors.ts`, `orders.ts`, `harvester.ts`, `src/audio/music.ts`), kompozycja melodii, dokładny algorytm losowania zamówień (w granicach 4.6), drobne animacje (obracające się skrzydła młyna — opcjonalnie, bez alokacji na klatkę).
