/** Every player-visible string. Short labels only (spec 3.2: mało tekstu). */
import type { BreedId, BuildingKind, CropId, ItemId, Reason, SpeciesId } from '../core/types';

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
  arena: 'Ujeżdżalnia', // v3a: Task 6/8 (placeholder until the arena UI lands)
};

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

  // jump mini-game (spec 4.3)
  jump: {
    start: 'Stuknij, aby ruszyć',
    hint: 'Stuknij = skok',
    exit: 'Wyjdź',
    next: 'Dalej',
    result: (clean: number, of: number) => `Czyste skoki: ${clean}/${of}`,
    progress: (n: number, of: number) => `${n}/${of}`,
  },
};
