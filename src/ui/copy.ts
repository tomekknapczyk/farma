/** Every player-visible string. Short labels only (spec 3.2: mało tekstu). */
import type {
  BreedId, BuildingKind, CropId, GearSlot, ItemId, Reason, RosetteColor, Season, KeeperSpecies, SpeciesId, WorkerNeed,
} from '../core/types';
import type { TrainingKind } from '../game/train/progress';

const ITEM: Record<ItemId, string> = {
  wheat: 'Pszenica', carrot: 'Marchew', corn: 'Kukurydza', pumpkin: 'Dynia', egg: 'Jajko', milk: 'Mleko',
  potato: 'Ziemniaki', sunflower: 'Słonecznik', strawberry: 'Truskawki', wool: 'Wełna', flour: 'Mąka', cheese: 'Ser',
};
const SPECIES: Record<SpeciesId, string> = {
  chicken: 'Kura', cow: 'Krowa', horse: 'Koń',
  sheep: 'Owca',
};
const BREED: Record<BreedId, string> = {
  pony: 'Kuc', arabian: 'Arab', friesian: 'Fryz',
  haflinger: 'Haflinger', appaloosa: 'Appaloosa',
};
const BUILDING: Record<BuildingKind, string> = {
  coop: 'Kurnik', barn: 'Obórka', stable: 'Stajnia',
  pen: 'Owczarnia', mill: 'Młyn', dairy: 'Mleczarnia',
  arena: 'Ujeżdżalnia',
  barracks: 'Baraki',
};

const SEASON: Record<Season, string> = { spring: 'Wiosna', summer: 'Lato', autumn: 'Jesień', winter: 'Zima' };
const SLOT: Record<GearSlot, string> = { blanket: 'Derka', saddle: 'Siodło', ribbon: 'Wstążki', halter: 'Kantar' };
const ROSETTE: Record<RosetteColor, string> = { gold: 'Złota', silver: 'Srebrna', bronze: 'Brązowa' };
/** "m:ss" of a game-time wait. */
const mmss = (ms: number) => {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
/** 7.5 -> "7,5" (one decimal, Polish comma; whole numbers without one). */
const score = (n: number) => (Math.round(n * 10) / 10).toLocaleString('pl-PL', { maximumFractionDigits: 1 });

const REASON: Record<Exclude<Reason, 'locked'>, string> = {
  'no-money': 'Za mało monet',
  'out-of-season': 'Nie w tej porze',
  occupied: 'Zajęte',
  'not-ready': 'Jeszcze rośnie',
  full: 'Brak miejsca',
  'no-item': 'Brak w magazynie',
  sick: 'Najpierw weterynarz',
  young: 'Jeszcze młode',
  invalid: 'Nie da się',
};

export const T = {
  crop: ITEM as Record<CropId, string>,
  item: ITEM,
  species: SPECIES,
  breed: BREED,
  building: BUILDING,
  tractor: 'Traktor',
  harvester: 'Kombajn',
  parcel: 'Działka',
  field: 'Pole',
  upgradeItem: 'Rozbudowa',

  tool: { hand: 'Ręka', plant: 'Sadź', water: 'Podlej', harvest: 'Zbierz', tractor: 'Traktor', harvester: 'Kombajn', shop: 'Sklep', orders: 'Zamówienia' },

  // processors (mill, dairy) and the order board
  load: 'Włóż',
  take: 'Odbierz',
  ready: 'Gotowe',
  queued: 'W kolejce',
  orders: 'Zamówienia',
  give: 'Oddaj',
  drop: 'Odrzuć',
  noOrders: 'Brak zamówień',
  have: (have: number, need: number) => `${have}/${need}`,
  reward: (coins: number, xp: number) => `+${coins} monet  +${xp} XP`,

  buy: 'Kup',
  sell: 'Sprzedaj',
  storage: 'Magazyn',
  music: 'Muzyka',
  feed: 'Nakarm',
  treat: 'Smakołyk',
  vet: 'Weterynarz',
  collect: 'Zbierz',
  upgrade: 'Rozbuduj',
  cancel: 'Anuluj',
  close: 'Zamknij',
  one: '1',
  five: '5',
  max: 'Max',
  all: 'Wszystko',
  minus1: '−1',
  plus1: '+1',
  plus10: '+10',
  qty: 'Ile?',
  sellFor: (n: number, coins: number) => `Sprzedaj ${n} → ${coins}`,
  owned: 'Masz',
  empty: 'Pusto',
  super: 'Super!',
  bought: 'Kupione!',
  plus: (n: number) => `+${n}`,
  times: (n: number) => `×${n}`,
  freeSeeds: (n: number) => `×${n} gratis`,
  closeMark: '✕',
  parent: {
    title: 'Menu rodzica',
    save: 'Zapisz kopię',
    load: 'Wczytaj kopię',
    newGame: 'Nowa gra',
    loaded: 'Wczytano',
    saveFailed: 'Nie udało się',
    badFile: 'Zły plik',
    sure: 'Na pewno?',
    yesNew: 'Tak, nowa gra',
    levelUp: '+Poziom',
  },
  where: 'Gdzie?',
  placeHere: 'Stuknij na mapie',
  placeAgain: 'Stuknij znowu',
  placeOk: 'Postaw',
  noSave: 'Brak zapisu',
  updateGame: 'Zaktualizuj grę',

  locked: (level: number) => `Od poziomu ${level}`,
  needFirst: (what: string) => `Najpierw: ${what}`,
  buildFirst: 'Najpierw zbuduj zagrodę',
  allUpgraded: 'Wszystko rozbudowane',
  reason(r: Reason, level = 0): string {
    return r === 'locked' ? T.locked(level) : REASON[r];
  },

  /** Name for an unlocksAt() key ('crop:carrot', 'building:coop', 'parcels', ...). */
  unlockName(key: string): string {
    const [kind, id] = key.split(':');
    switch (kind) {
      case 'crop': return ITEM[id as CropId];
      case 'building': return BUILDING[id as BuildingKind];
      case 'species': return SPECIES[id as SpeciesId];
      case 'breed': return BREED[id as BreedId];
      case 'parcels': return 'Działki';
      case 'tractor': return 'Traktor';
      case 'upgrade': return 'Rozbudowa';
      case 'harvester': return 'Kombajn';
      case 'orders': return 'Zamówienia';
      default: return '';
    }
  },
  levelUp: (level: number) => `Poziom ${level}!`,
  born: 'Urodziło się młode!',
  sick: 'Zwierzę zachorowało',
  safetyNet: 'Prezent: nasiona',
  safetyNetWinter: 'Prezent: pszenica i monety',
  gainXp: (n: number) => `+${n} XP`,

  season: SEASON,
  wait: mmss,

  // shop tabs (spec 3, 4.5)
  tab: { buy: 'Kup', sell: 'Sprzedaj', market: 'Targ', gear: 'Stroje' },
  market: {
    buyFor: (n: number, coins: number) => `Kup ${n} → ${coins}`,
    afford: 'Za tyle monet',
    winter: 'Drożej zimą',
    offSeason: 'Poza sezonem',
    empty: 'Brak plonów',
  },
  gear: {
    slot: SLOT,
    owned: 'Kupione',
    none: 'Brak',
  },
  rosette: ROSETTE,

  // horse panel (spec 4.1, 4.2)
  horse: {
    rename: 'Zmień',
    brush: 'Szczotka',
    hooves: 'Kopyta',
    carrot: 'Marchewka',
    brushHint: 'Przesuwaj palcem po koniu',
    hoovesHint: 'Stuknij kopyta po kolei',
    outfit: 'Strój',
    foal: 'Źrebak',
    toStable: 'Do stajni',
    resting: (ms: number) => `Odpoczywa ${mmss(ms)}`,
  },
  name: {
    title: 'Jak ma na imię?',
    random: 'Losuj',
    ok: 'OK',
  },

  // arena (spec 4.3, 4.4)
  arena: {
    pick: 'Wybierz konia',
    train: 'Trening',
    noHorse: 'Brak koni',
    competition: (season: Season) => `Zawody: ${SEASON[season]}`,
    start: 'Start',
    finish: 'Dokończ zawody',
    done: 'Odbyte',
    missed: 'Przegapione zawody',
    nextSeason: 'Następne w kolejnej porze',
    last: (place: number, name: string, season: Season) => `Ostatnio: ${place}. miejsce — ${name} (${SEASON[season]})`,
    /** toast after a training: points 0..of (spec 4.1) */
    trained: (n: number, of: number) => `Punkty: ${n}/${of}`,
    /** the four trainings (spec 4.1), panel order */
    kinds: { jumps: 'Skoki', slalom: 'Slalom', cross: 'Cross', treats: 'Przysmaki' } as Record<TrainingKind, string>,
  },
  result: {
    title: 'Wynik zawodów',
    place: (n: number) => `${n}. miejsce!`,
    thanks: 'Brawo za udział!',
    you: 'Ty',
    rivals: ['Błyskawica', 'Rubin', 'Mewa', 'Tornado'],
    score,
  },
  cabinet: {
    title: 'Gablota',
    empty: 'Jeszcze bez pucharów',
    trophy: (name: string, season: Season, year: number, place: number) => `${name} — ${SEASON[season]}, rok ${year + 1} — ${place}. miejsce`,
  },

  // barracks and hired workers (v3b spec 3-5)
  barracks: {
    hire: 'Zatrudnij',
    pick: 'Kogo?',
    stay: 'Zostań na rok',
    bye: 'Do widzenia',
    noRefund: 'Pensja nie wraca',
    idle: 'Bez zadania',
    /** n = seasons left, 1..4 */
    left: (n: number) => `Zostało: ${n} ${n === 1 ? 'pora' : 'pory'} roku`,
  },
  worker: {
    /** job words: a keeper per species, the farmer, the miller */
    job: { chicken: 'Kury', cow: 'Krowy', sheep: 'Owce', farmer: 'Rolnik', miller: 'Młynarz' } as Record<KeeperSpecies | 'farmer' | 'miller', string>,
    rest: 'Odpocznij',
    /** a job greyed because the farm has no building for it */
    noBuilding: { chicken: 'Brak kurnika', cow: 'Brak obórki', sheep: 'Brak owczarni', miller: 'Brak młyna' } as Record<KeeperSpecies | 'miller', string>,
    pickFields: (n: number, max: number) => `Stuknij grządki: ${n}/${max}`,
    tapField: 'Stuknij grządkę',
    done: 'Gotowe',
    taken: (name: string) => `Tu pracuje ${name}`,
    worksHere: (name: string) => `Pracuje tu: ${name}`,
    need: {
      feed: 'Brak paszy', input: 'Brak wsadu', coins: 'Brak monet', sick: 'Chore zwierzę', sleep: 'Odpoczywa',
      contract: 'Koniec umowy',
    } as Record<WorkerNeed, string>,
    /** the miller's 'input' need by building */
    input: { mill: 'Brak zboża', dairy: 'Brak mleka' } as Record<string, string>,
  },

  // jump mini-game (spec 4.3)
  jump: {
    start: 'Stuknij, aby ruszyć',
    hint: 'Stuknij = skok',
    exit: 'Wyjdź',
    next: 'Dalej',
    result: (clean: number, of: number) => `Czyste skoki: ${clean}/${of}`,
    clean: (n: number) => `✓ ${n}`,
  },

  // v3c trainings (spec 4.4–4.7): shared result card and the per-game lines
  train: {
    /** result card of a training: points 0..of */
    points: (n: number, of: number) => `Punkty: ${n}/${of}`,
    /** the raw result under the points */
    result: {
      jumps: (n: number, of: number) => `Czyste skoki: ${n}/${of}`,
      slalom: (n: number, of: number) => `Chorągiewki: ${n}/${of}`,
      cross: (n: number, of: number) => `Czyste przeszkody: ${n}/${of}`,
      treats: (n: number, of: number) => `Przysmaki: ${n}/${of}`,
    } as Record<TrainingKind, (n: number, of: number) => string>,
    slalomHint: 'Stuknij górę lub dół',
    far: '▲ Górą',
    near: '▼ Dołem',
    crossHint: 'Stuknij = skok',
    treatsStart: 'Dotknij, aby zacząć',
    treatsHint: 'Prowadź palcem',
    treatsScore: (n: number) => `Punkty: ${n}`,
  },
};
