import { REMIX } from '../remix.config.ts';
import { EXTRA_ANOMALY_ENCOUNTERS, EXTRA_SAFE_ENCOUNTERS, SHIFT_ENCOUNTERS } from './encounters.ts';
import type { EncounterSpec } from './types.ts';

const SHIFT_CLOCK_SLOTS = [
  '12:14 AM',
  '12:41 AM',
  '01:15 AM',
  '01:48 AM',
  '02:24 AM',
  '03:06 AM',
  '03:44 AM',
  '04:18 AM',
  '04:47 AM',
] as const;

const RANDOM_SHIRT_PALETTE = [
  0x266c75, 0x4b5842, 0x6c2f3b, 0x3c5c7e, 0x6e5439, 0x2f3b4a, 0x523e5c, 0x39594b, 0x7a4834,
];

const RANDOM_SKIN_PALETTE = [0xeac4a8, 0xd9ae90, 0xf1d1b8, 0xc7926f, 0xdfba9c, 0xa87654, 0xf4d8c0];
const RANDOM_HAIR_PALETTE = [0x1a1718, 0x2a1f1a, 0x4a3525, 0x6b6058, 0x3b2d24, 0x7c5a38];
const MAN_HAIRS: Array<'short01' | 'short02' | 'short04'> = ['short01', 'short02', 'short04'];
const WOMAN_HAIRS: Array<'ponytail01' | 'braid01'> = ['ponytail01', 'braid01'];

const VEHICLE_LABELS: Record<EncounterSpec['vehicle'], string> = {
  sedan: '1980 FAIRHEAVEN LT',
  wagon: '1984 FAIRHEAVEN SW',
  hatch: '1986 KIRI HATCH',
  pickup: '1978 DOUTRIVE PICKUP',
  van: '1992 SHVAN CARGO',
  taxi: '1975 CANYON TAXI',
  police: 'COUNTY PATROL CRUISER',
  ambulance: '1992 SHVAN AMBULANCE',
  coupe: '1988 COASTLINE GT COUPE',
  suv: '2013 HARBOR SRT SUV',
};

const RESERVED_BOLO_PREFIXES = new Set(['4KX', 'COP', 'EMS']);
const SHIFT_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const SHIFT_CODE_MASK = 0xfffff; // 20-bit seed -> exact 4-char Base32 code (1,048,576 shifts)

/**
 * Formats a numeric shift seed into a short, stream-readable share code (e.g. `B9-47A9`).
 */
export function formatShiftCode(seed: number): string {
  const n = (seed >>> 0) & SHIFT_CODE_MASK;
  const c0 = SHIFT_CODE_ALPHABET[(n >>> 15) & 31];
  const c1 = SHIFT_CODE_ALPHABET[(n >>> 10) & 31];
  const c2 = SHIFT_CODE_ALPHABET[(n >>> 5) & 31];
  const c3 = SHIFT_CODE_ALPHABET[n & 31];
  return `B9-${c0}${c1}${c2}${c3}`;
}

/**
 * Parses a user-entered shift code (`B9-XXXX`, `SHIFT-XXXX`, or any custom phrase) into a
 * deterministic 20-bit seed that round-trips cleanly through `formatShiftCode()`.
 */
export function parseShiftCode(raw: string): number | null {
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned) return null;

  const exactMatch = /^(?:B9-|SHIFT-)?([23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4})$/.exec(cleaned);
  if (exactMatch) {
    const chars = exactMatch[1];
    let val = 0;
    for (let i = 0; i < 4; i++) {
      const idx = SHIFT_CODE_ALPHABET.indexOf(chars[i]);
      if (idx < 0) return null;
      val = (val << 5) | idx;
    }
    return val & SHIFT_CODE_MASK;
  }

  // Deterministic FNV-1a 32-bit hash folded into 20-bit space for arbitrary stream phrases
  let h = 2166136261;
  for (let i = 0; i < cleaned.length; i++) {
    h ^= cleaned.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return ((h ^ (h >>> 12)) >>> 0) & SHIFT_CODE_MASK;
}

/**
 * Resolves an optional shift code string into a deterministic seed and canonical `B9-XXXX` code.
 */
export function resolveShiftSeed(rawCode?: string): { seed: number; shiftCode: string } {
  const parsed = rawCode ? parseShiftCode(rawCode) : null;
  const seed = parsed !== null ? parsed : Math.floor(Math.random() * (SHIFT_CODE_MASK + 1)) & SHIFT_CODE_MASK;
  return { seed, shiftCode: formatShiftCode(seed) };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length) % list.length];
}

function shuffleInPlace<T>(rng: () => number, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function makeCoastalPlate(rng: () => number): string {
  const letters = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  let prefix = '';
  do {
    const d1 = 2 + Math.floor(rng() * 8);
    const c1 = letters[Math.floor(rng() * letters.length)];
    const c2 = letters[Math.floor(rng() * letters.length)];
    prefix = `${d1}${c1}${c2}`;
  } while (RESERVED_BOLO_PREFIXES.has(prefix));
  const num = String(100 + Math.floor(rng() * 899));
  return `${prefix}-${num}`;
}

function mutatePlateDigit(rng: () => number, plate: string): string {
  const chars = plate.split('');
  const last = chars.length - 1;
  const origDigit = Number.parseInt(chars[last], 10);
  const nextDigit = Number.isFinite(origDigit) ? (origDigit + 1 + Math.floor(rng() * 7)) % 10 : 7;
  chars[last] = String(nextDigit);
  return chars.join('');
}

function rewriteEncounterPlateText(enc: EncounterSpec, oldPlate: string, newPlate: string): void {
  if (!oldPlate || oldPlate === newPlate) return;
  enc.greetSubtitle = enc.greetSubtitle.replaceAll(oldPlate, newPlate);
  enc.askSubtitle = enc.askSubtitle.replaceAll(oldPlate, newPlate);
  enc.debriefReason = enc.debriefReason.replaceAll(oldPlate, newPlate);
  if (enc.pass.anomalyNote) {
    enc.pass.anomalyNote = enc.pass.anomalyNote.replaceAll(oldPlate, newPlate);
  }
  enc.violatedRules = enc.violatedRules.map((r) => r.replaceAll(oldPlate, newPlate));
}

function cloneEncounter(src: EncounterSpec): EncounterSpec {
  return {
    ...src,
    driverCast: { ...src.driverCast },
    violatedRules: [...src.violatedRules],
    preDispatch: src.preDispatch
      ? {
          ...src.preDispatch,
          boloEntry: src.preDispatch.boloEntry ? { ...src.preDispatch.boloEntry } : undefined,
        }
      : undefined,
    thermalTargets: src.thermalTargets.map((t) => ({ ...t, scale: [...t.scale] as [number, number, number] })),
    pass: { ...src.pass },
  };
}

function driverThermalPos(vehicle: EncounterSpec['vehicle']): { x: number; y: number; z: number } {
  switch (vehicle) {
    case 'van':
      return { x: 0.46, y: 1.34, z: 1.00 };
    case 'ambulance':
      return { x: 0.46, y: 1.36, z: 1.06 };
    case 'suv':
      return { x: 0.42, y: 1.22, z: 0.04 };
    case 'taxi':
      return { x: 0.40, y: 1.18, z: 0.22 };
    case 'coupe':
      return { x: 0.38, y: 0.82, z: -0.23 };
    case 'pickup':
      return { x: 0.36, y: 0.90, z: -0.07 };
    case 'hatch':
      return { x: 0.38, y: 0.88, z: 0.03 };
    case 'police':
      return { x: 0.40, y: 0.92, z: -0.05 };
    default:
      return { x: 0.40, y: 0.90, z: -0.04 };
  }
}

export interface ShiftDeckOptions {
  guidedTutorial?: boolean;
  endless?: boolean;
  seed?: number;
  wave?: number;
}

/**
 * Generates a fresh, varied 9-vehicle shift deck with randomized order, vehicle paint coats,
 * realistic plates, MakeHuman/Suit/Doctor cast appearances, and all 8 anomaly detection mechanics.
 */
export function generateShiftDeck(options: ShiftDeckOptions = {}): EncounterSpec[] {
  const { guidedTutorial = false, endless = false, wave = 0 } = options;
  const seed = options.seed ?? ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff) ^ (wave * 2654435761)) >>> 0);
  const rng = mulberry32(seed);

  const baseSafe = SHIFT_ENCOUNTERS.filter((e) => !e.isAnomaly).map(cloneEncounter);
  const extraSafe = EXTRA_SAFE_ENCOUNTERS.map(cloneEncounter);
  const baseAnom = SHIFT_ENCOUNTERS.filter((e) => e.isAnomaly && e.id !== 'c9_final_mimic').map(cloneEncounter);
  const extraAnom = EXTRA_ANOMALY_ENCOUNTERS.map(cloneEncounter);

  const randomizeSafeLook = (enc: EncounterSpec, keepExact = false): EncounterSpec => {
    if (keepExact) return enc;
    if (enc.vehicle !== 'ambulance' && enc.vehicle !== 'taxi' && enc.vehicle !== 'police') {
      enc.paintHex = pick(rng, REMIX.cars.paintColors);
    }
    if (enc.vehicle !== 'ambulance' && enc.vehicle !== 'taxi') {
      const prevPlate = enc.actualPlate;
      const p = makeCoastalPlate(rng);
      enc.actualPlate = p;
      enc.pass.plateOnPass = p;
      enc.pass.vehicleDesc = VEHICLE_LABELS[enc.vehicle];
      rewriteEncounterPlateText(enc, prevPlate, p);
    }
    if (enc.driverCast.cast === 'woman') {
      enc.driverCast.hair = pick(rng, WOMAN_HAIRS);
    } else if (enc.driverCast.cast === 'man' || enc.driverCast.cast === 'suit') {
      enc.driverCast.hair = pick(rng, MAN_HAIRS);
    }
    enc.driverCast.shirtHex = pick(rng, RANDOM_SHIRT_PALETTE);
    enc.driverCast.skinHex = pick(rng, RANDOM_SKIN_PALETTE);
    enc.driverCast.hairHex = pick(rng, RANDOM_HAIR_PALETTE);
    enc.voiceRate = Number((0.94 + rng() * 0.14).toFixed(2));
    return enc;
  };

  const randomizeAnomalyLook = (enc: EncounterSpec): EncounterSpec => {
    if (enc.anomaly === 'plate_forger') {
      const vehicles: Array<EncounterSpec['vehicle']> = ['coupe', 'suv', 'sedan', 'wagon', 'pickup'];
      enc.vehicle = pick(rng, vehicles);
      enc.paintHex = pick(rng, REMIX.cars.paintColors);
      const passPlate = makeCoastalPlate(rng);
      const realPlate = rng() < 0.25 ? 'NO-PLATE' : mutatePlateDigit(rng, passPlate);
      enc.actualPlate = realPlate;
      enc.pass.plateOnPass = passPlate;
      enc.pass.vehicleDesc = VEHICLE_LABELS[enc.vehicle];
      const pos = driverThermalPos(enc.vehicle);
      enc.thermalTargets = [{ ...pos, heat: 0.91, scale: [0.40, 0.62, 0.36], kind: 'human' }];
      enc.breachBehavior = rng() < 0.5 ? 'front_lunge' : 'rear_stalk';
    } else if (enc.anomaly === 'expired_northbound') {
      const vehicles: Array<EncounterSpec['vehicle']> = ['suv', 'pickup', 'coupe', 'sedan', 'wagon'];
      enc.vehicle = pick(rng, vehicles);
      enc.paintHex = pick(rng, REMIX.cars.paintColors);
      const plate = makeCoastalPlate(rng);
      enc.actualPlate = plate;
      enc.pass.plateOnPass = plate;
      enc.pass.vehicleDesc = VEHICLE_LABELS[enc.vehicle];
      const pos = driverThermalPos(enc.vehicle);
      enc.thermalTargets = [{ ...pos, heat: 0.12, scale: [0.38, 0.62, 0.36], kind: 'human' }];
      enc.breachBehavior = rng() < 0.55 ? 'front_lunge' : 'rear_stalk';
    } else if (enc.anomaly === 'rear_decoy_stalker') {
      const vehicles: Array<EncounterSpec['vehicle']> = ['suv', 'coupe', 'sedan', 'wagon'];
      enc.vehicle = pick(rng, vehicles);
      enc.paintHex = pick(rng, REMIX.cars.paintColors);
      const plate = makeCoastalPlate(rng);
      enc.actualPlate = plate;
      enc.pass.plateOnPass = plate;
      enc.pass.vehicleDesc = VEHICLE_LABELS[enc.vehicle];
      const pos = driverThermalPos(enc.vehicle);
      enc.thermalTargets = [{ ...pos, heat: 0.90, scale: [0.38, 0.60, 0.36], kind: 'human' }];
    } else if (enc.anomaly === 'backseat_stowaways') {
      const prevPlate = enc.actualPlate;
      enc.paintHex = pick(rng, REMIX.cars.paintColors);
      const plate = makeCoastalPlate(rng);
      enc.actualPlate = plate;
      enc.pass.plateOnPass = plate;
      rewriteEncounterPlateText(enc, prevPlate, plate);
    } else if (enc.anomaly === 'bolo_white_van') {
      const prevPlate = enc.actualPlate;
      const suffix = String(100 + Math.floor(rng() * 899));
      const nextPlate = `4KX-${suffix}`;
      enc.actualPlate = nextPlate;
      enc.pass.plateOnPass = nextPlate;
      rewriteEncounterPlateText(enc, prevPlate, nextPlate);
    } else if (enc.anomaly === 'final_mimic') {
      const finaleVehicles: Array<EncounterSpec['vehicle']> = ['coupe', 'suv', 'sedan', 'wagon'];
      const darkCoats = [0x12151a, 0x1d161b, 0x121c22, 0x201a16];
      enc.vehicle = pick(rng, finaleVehicles);
      enc.paintHex = pick(rng, darkCoats);
      enc.pass.vehicleDesc = `UNMARKED ${VEHICLE_LABELS[enc.vehicle]}`;
      const pos = driverThermalPos(enc.vehicle);
      enc.thermalTargets = [
        { ...pos, heat: 0.08, scale: [0.38, 0.62, 0.36], kind: 'human' },
        { x: 0.06, y: 0.86, z: -0.78, heat: 0.96, scale: [0.44, 0.62, 0.42], kind: 'crawler' },
      ];
      if (rng() < 0.45) {
        enc.driverCast = {
          cast: 'suit',
          hair: pick(rng, MAN_HAIRS),
          shirtHex: 0x14171c,
          skinHex: 0xc2c9c5,
          hairHex: 0x151518,
          corruptedEyes: true,
        };
      }
    }

    if (enc.anomaly !== 'final_mimic') {
      if (enc.driverCast.cast === 'man' || enc.driverCast.cast === 'suit') {
        enc.driverCast.hair = pick(rng, MAN_HAIRS);
        enc.driverCast.shirtHex = pick(rng, RANDOM_SHIRT_PALETTE);
      } else if (enc.driverCast.cast === 'woman') {
        enc.driverCast.hair = pick(rng, WOMAN_HAIRS);
        enc.driverCast.shirtHex = pick(rng, RANDOM_SHIRT_PALETTE);
      }
    }
    if (endless && wave > 0) {
      enc.patienceSec = Math.max(32, Math.round(enc.patienceSec - wave * 4));
    }
    enc.voiceRate = Number((0.92 + rng() * 0.14).toFixed(2));
    return enc;
  };

  const finalMimic = randomizeAnomalyLook(cloneEncounter(SHIFT_ENCOUNTERS[SHIFT_ENCOUNTERS.length - 1]));

  const safePool = shuffleInPlace(
    rng,
    [...baseSafe.filter((e) => e.id !== 'c1_clara'), ...extraSafe].map((e) => randomizeSafeLook(e)),
  );
  const anomPool = shuffleInPlace(
    rng,
    [...baseAnom, ...extraAnom].map((e) => randomizeAnomalyLook(e)),
  );

  const { safeCarsPerShift, monsterCarsPerShift } = REMIX.cars;
  // The training car is one of the safe cars. An endless wave always mixes 3 safe cars and 5 anomalies.
  const chosenSafe = safePool.slice(0, endless ? 3 : guidedTutorial ? safeCarsPerShift - 1 : safeCarsPerShift);
  const chosenAnom = anomPool.slice(0, endless ? 5 : monsterCarsPerShift);

  const deck: EncounterSpec[] = [];
  if (guidedTutorial) {
    const clara = cloneEncounter(SHIFT_ENCOUNTERS[0]);
    deck.push(clara);
    const middle = shuffleInPlace(rng, [...chosenSafe, ...chosenAnom]);
    if (middle.length >= 2 && middle[0].isAnomaly && !middle[1].isAnomaly) {
      const tmp = middle[0];
      middle[0] = middle[1];
      middle[1] = tmp;
    }
    deck.push(...middle);
    deck.push(finalMimic);
  } else {
    const allNine = endless
      ? shuffleInPlace(rng, [...chosenSafe, ...chosenAnom, finalMimic])
      : [...shuffleInPlace(rng, [...chosenSafe, ...chosenAnom]), finalMimic];
    if (wave === 0 && allNine.length > 0 && !allNine[0].preDispatch) {
      allNine[0].preDispatch = SHIFT_ENCOUNTERS[0].preDispatch ? { ...SHIFT_ENCOUNTERS[0].preDispatch } : undefined;
    }
    deck.push(...allNine);
  }

  for (let idx = 0; idx < deck.length; idx++) {
    const enc = deck[idx];
    enc.id = `${enc.id}_w${wave}_s${idx}_${Math.floor(rng() * 9999)}`;
    enc.hourLabel = SHIFT_CLOCK_SLOTS[idx % SHIFT_CLOCK_SLOTS.length];
  }
  return deck;
}
