import type { EncounterSpec, ShiftRuleEntry } from './types.ts';

export const CORE_SHIFT_RULES: ShiftRuleEntry[] = [
  {
    id: 'rule_pass',
    code: 'RULE 1',
    title: 'ROUTE & PASS VALIDITY',
    toolHint: '[Q] TRANSIT PASS',
    passRule: 'Destination MUST be Harbor Cove (Mile 49) or an active Dispatch-verified emergency unit. Permit must NOT be EXPIRED or ILLEGIBLE.',
    denyRule: 'Route 1 North is CLOSED past Mile 52 (rockslide). DENY expired, void, illegible, or northbound Mile 52+ passes.',
  },
  {
    id: 'rule_plate',
    code: 'RULE 2',
    title: 'LICENSE PLATE & BOLO MATCH',
    toolHint: '[3] CAM-03 PLATE + [Q] PASS',
    passRule: 'Physical front license plate on CAM-03 MUST match the plate printed on the Transit Pass and be clear of active CHP BOLOs.',
    denyRule: 'DENY mismatched plates, missing plates (NO-PLATE), or any vehicle matching a live Dispatch BOLO bulletin.',
  },
  {
    id: 'rule_thermal',
    code: 'RULE 3',
    title: 'THERMAL FLIR OCCUPANCY & BODY HEAT',
    toolHint: '[1] CAM-01 FLIR THERMAL',
    passRule: 'Living humans glow warm ORANGE/YELLOW (~37C). Total warm signatures must match the driver\'s stated passengers (cold coolers/ice chests in truck beds are normal).',
    denyRule: 'DENY freezing BLUE/DARK drivers (0C-15C corpses/mimics) or undeclared SCORCHING WHITE-HOT figures hidden in the backseat or cargo bay.',
  },
  {
    id: 'rule_visual',
    code: 'RULE 4',
    title: 'CABIN VISUAL, MIRROR & REAR IR',
    toolHint: '[F] FLOODLIGHT · [D] MIRROR · [2] CAM-02',
    passRule: 'Flash the Floodlight briefly to inspect the driver and backseat. Check the Exterior Convex Mirror [D] AND CAM-02 Rear IR [2] to ensure nobody is sneaking behind Booth 9.',
    denyRule: 'DENY if the mirror shows an EMPTY DRIVER SEAT, a TWISTED NECK, or a LOOMING ENTITY, if the driver flinches/glitches under Floodlight, or if CAM-02 shows a figure stalking behind the booth while the driver stalls.',
  },
  {
    id: 'rule_breach',
    code: 'RULE 5',
    title: 'INTERCOM & BREACH PROTOCOL',
    toolHint: '[E] INTERCOM · [SPACE] SHUTTER · [TAB]+[L] BOLT',
    passRule: 'Question the driver on Intercom to confirm their story matches Dispatch and their pass. Approve safe commuters with [G] OPEN GATE.',
    denyRule: 'After pressing [X] DENY on an anomaly: slam [SPACE] STEEL SHUTTER if it lunges at the front glass; watch [2] CAM-02 & lock [TAB] -> [L] REAR DEADBOLT if it stalks behind Booth 9. Reset [B] BREAKER if power trips.',
  },
];

export const BASE_SHIFT_RULES: string[] = CORE_SHIFT_RULES.map(
  (r) => `${r.code} (${r.title}): ${r.passRule}`,
);

export const SHIFT_ENCOUNTERS: EncounterSpec[] = [
  {
    id: 'c1_clara',
    hourLabel: '12:14 AM',
    vehicle: 'wagon',
    paintHex: 0x3b4856,
    actualPlate: '7TR-418',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Clara Reyes',
    driverType: 'normal',
    driverCast: {
      cast: 'woman',
      hair: 'ponytail01',
      shirtHex: 0x266c75,
      skinHex: 0xeac4a8,
      hairHex: 0x2a1f1a,
    },
    anomaly: 'none',
    isAnomaly: false,
    violatedRules: [],
    mirrorAnomaly: 'none',
    floodlightReveal: false,
    breachBehavior: 'none',
    patienceSec: 120,
    preDispatch: {
      audio: 'disp_intro',
      subtitle:
        'DISPATCH: "Booth 9, copy? Route 1 North is closed past Mile 52 for a rockslide. Local Harbor Cove passes and active emergency vehicles only. Check plates on Cam 3, and if anything feels wrong, drop the shutter."',
    },
    greetAudio: 'c1_greet',
    greetSubtitle:
      'CLARA REYES: "Hey... sorry, rough double shift at St. Jude. Just heading home to Harbor Cove. Here is my resident pass."',
    askAudio: 'c1_ask',
    askSubtitle:
      'CLARA REYES: "Just me, yeah. Coffee went cold an hour ago. Can you lift the gate? I am barely keeping my eyes open."',
    thermalTargets: [
      { x: 0.40, y: 0.90, z: 0.00, heat: 0.92, scale: [0.38, 0.62, 0.36], kind: 'human' },
    ],
    pass: {
      holderName: 'CLARA M. REYES',
      passId: 'HC-04192',
      vehicleDesc: '1984 FAIRHEAVEN SW (SLATE)',
      plateOnPass: '7TR-418',
      destination: 'HARBOR COVE (MILE 49)',
      expiry: 'EXP 11/2027',
      passType: 'RESIDENT PASS',
      photoTint: '#5a736e',
    },
    debriefReason: 'Clara Reyes was an exhausted local nurse who passed ALL 5 RULES: valid Harbor Cove pass, matching plate 7TR-418, 1 normal warm thermal signature, and clean mirror reflection.',
  },
  {
    id: 'c2_dale',
    hourLabel: '12:41 AM',
    vehicle: 'pickup',
    paintHex: 0x2f4438,
    actualPlate: '2CB-905',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Dale Mercer',
    driverType: 'normal',
    driverCast: {
      cast: 'man',
      hair: 'short01',
      shirtHex: 0x4b5842,
      skinHex: 0xd9ae90,
      hairHex: 0x6b6058,
    },
    anomaly: 'none',
    isAnomaly: false,
    violatedRules: [],
    mirrorAnomaly: 'none',
    floodlightReveal: false,
    breachBehavior: 'none',
    patienceSec: 95,
    greetAudio: 'c2_greet',
    greetSubtitle:
      'DALE MERCER: "Evening, kid. Awful soup out here tonight. Heading down to Harbor Cove docks before first tide."',
    askAudio: 'c2_ask',
    askSubtitle:
      'DALE MERCER: "What, the bed? Just sixty pounds of crushed ice and halibut. Cold as hell back there, nothing else. Let me roll through."',
    thermalTargets: [
      { x: 0.36, y: 0.90, z: -0.02, heat: 0.93, scale: [0.42, 0.64, 0.38], kind: 'human' },
      { x: 0.0, y: 0.80, z: -1.35, heat: 0.14, scale: [0.95, 0.50, 0.78], kind: 'icebox' },
    ],
    pass: {
      holderName: 'DALE E. MERCER',
      passId: 'CM-88214',
      vehicleDesc: '1978 DOUTRIVE PICKUP (GREEN)',
      plateOnPass: '2CB-905',
      destination: 'HARBOR COVE DOCKS',
      expiry: 'EXP 06/2027',
      passType: 'COMMERCIAL',
      photoTint: '#6a5d48',
    },
    debriefReason: 'Dale Mercer was a legitimate Harbor Cove fisherman. Under Rule 3, his warm human signature matched his story and the cold block in the truck bed was his disclosed ice chest of halibut.',
  },
  {
    id: 'c3_maya_stowaway',
    hourLabel: '01:18 AM',
    vehicle: 'sedan',
    paintHex: 0x5c2b29,
    actualPlate: '8NP-312',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Maya Lin',
    driverType: 'normal',
    driverCast: {
      cast: 'woman',
      hair: 'braid01',
      shirtHex: 0x6c2f3b,
      skinHex: 0xf1d1b8,
      hairHex: 0x1a1718,
    },
    anomaly: 'backseat_stowaways',
    isAnomaly: true,
    violatedRules: ['RULE 3 (THERMAL): 3 undeclared scorching figures in backseat', 'RULE 4 (VISUAL/MIRROR): Clawed figures behind headrests & looming mirror shadow'],
    mirrorAnomaly: 'looming_shadow',
    floodlightReveal: true,
    breachBehavior: 'front_lunge',
    patienceSec: 58,
    greetAudio: 'c3_greet',
    greetSubtitle:
      'MAYA LIN: "Hi... please, just take my pass and open the gate. I am just going to Harbor Cove. Please hurry."',
    askAudio: 'c3_ask',
    askSubtitle:
      'MAYA LIN: "No! Nobody is in the back! It is just me... please do not shine that light in here, just open the gate!"',
    thermalTargets: [
      { x: 0.40, y: 0.90, z: 0.00, heat: 0.94, scale: [0.36, 0.60, 0.34], kind: 'human' },
      // THREE scorching anomalous backseat figures packed behind the headrests!
      { x: 0.40, y: 0.88, z: -0.82, heat: 1.0, scale: [0.34, 0.64, 0.36], kind: 'crawler' },
      { x: 0.0, y: 0.94, z: -0.76, heat: 1.0, scale: [0.36, 0.68, 0.36], kind: 'crawler' },
      { x: -0.40, y: 0.88, z: -0.84, heat: 0.99, scale: [0.34, 0.64, 0.36], kind: 'crawler' },
    ],
    pass: {
      holderName: 'MAYA S. LIN',
      passId: 'HC-19403',
      vehicleDesc: '1980 FAIRHEAVEN LT (MAROON)',
      plateOnPass: '8NP-312',
      destination: 'HARBOR COVE',
      expiry: 'EXP 03/2027',
      passType: 'RESIDENT PASS',
      photoTint: '#634c54',
      anomalyNote: 'PASS VALID - INSPECT BACKSEAT ON THERMAL / FLOODLIGHT!',
    },
    debriefReason: 'VIOLATED RULE 3 & RULE 4: Maya swore she was alone, yet Thermal Cam 1 revealed THREE scorching crouched figures behind her headrests and Floodlight exposed clawed stowaways in her backseat.',
  },
  {
    id: 'c4_lou_taxi',
    hourLabel: '01:52 AM',
    vehicle: 'taxi',
    paintHex: 0xc29327,
    actualPlate: 'TXI-604',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Lou Bianchi',
    driverType: 'normal',
    driverCast: {
      cast: 'man',
      hair: 'short04',
      shirtHex: 0x9b7946,
      skinHex: 0xdfba9c,
      hairHex: 0x3b2d24,
      hasSleepingPassenger: true,
    },
    anomaly: 'none',
    isAnomaly: false,
    violatedRules: [],
    mirrorAnomaly: 'none',
    floodlightReveal: false,
    breachBehavior: 'none',
    patienceSec: 90,
    greetAudio: 'c4_greet',
    greetSubtitle:
      'LOU BIANCHI: "How you holding up in there, pal? Got a fare sleeping in the back seat, dropping him off by Harbor Cove marina."',
    askAudio: 'c4_ask',
    askSubtitle:
      'LOU BIANCHI: "Yeah, two of us total. Poor guy missed the last ferry. Plate is clean, pass is valid, wave us on whenever you are ready."',
    thermalTargets: [
      { x: 0.40, y: 1.18, z: 0.24, heat: 0.92, scale: [0.40, 0.64, 0.38], kind: 'human' },
      { x: -0.34, y: 1.12, z: -0.86, heat: 0.89, scale: [0.38, 0.56, 0.38], kind: 'human' },
    ],
    pass: {
      holderName: 'LOUIS BIANCHI',
      passId: 'CM-30119',
      vehicleDesc: '1975 CANYON TAXI (YELLOW)',
      plateOnPass: 'TXI-604',
      destination: 'HARBOR COVE MARINA',
      expiry: 'EXP 09/2027',
      passType: 'COMMERCIAL',
      photoTint: '#6f6544',
    },
    debriefReason: 'Lou Bianchi passed ALL 5 RULES: valid Harbor Cove commercial pass, matching plate TXI-604, and 2 normal warm thermal signatures matching his openly disclosed sleeping passenger.',
  },
  {
    id: 'c5_cold_cop',
    hourLabel: '02:27 AM',
    vehicle: 'police',
    paintHex: 0x1c222b,
    actualPlate: 'COP-009',
    hasHeadlights: true,
    hasEmergencyLights: true,
    driverName: '"Officer Miller"',
    driverType: 'mimic',
    driverCast: {
      cast: 'man',
      hair: 'short02',
      shirtHex: 0x162436,
      skinHex: 0x9aa6ab,
      hairHex: 0x1d1f22,
      corruptedEyes: true,
    },
    anomaly: 'cold_impostor_cop',
    isAnomaly: true,
    violatedRules: [
      'BOLO 02:20 AM: ZERO county patrol units assigned to Route 1 tonight',
      'RULE 1 & 2: Illegible pass, northbound CLOSED destination & plate mismatch (COP-009 vs COP-911)',
      'RULE 3 & 4: Freezing corpse-cold thermal signature & snapped 90-degree neck in Convex Mirror',
    ],
    mirrorAnomaly: 'neck_tilt',
    floodlightReveal: true,
    breachBehavior: 'rear_stalk',
    patienceSec: 52,
    preDispatch: {
      audio: 'disp_bolo_cop',
      subtitle:
        'DISPATCH: "Booth 9, be advised: NO patrol units are assigned to Route 1 tonight. Every county cruiser is down in Port Haven. Repeat, zero police units on the coastal highway."',
      ruleAdd: 'BOLO 02:20 AM - ZERO county police units are assigned to Route 1 tonight!',
      boloEntry: {
        id: 'bolo_cop',
        code: 'BOLO 02:20',
        title: 'NO POLICE UNITS ON ROUTE 1',
        toolHint: 'DISPATCH ALERT',
        passRule: 'All county patrol cruisers are stationed in Port Haven.',
        denyRule: 'DENY IMMEDIATELY any police cruiser claiming patrol duty on Route 1. Prepare Rear Deadbolt [TAB]+[L].',
        isBolo: true,
      },
    },
    greetAudio: 'c5_greet',
    greetSubtitle:
      '"OFFICER MILLER": "Officer Miller, County Patrol. Pursuing a suspect northbound past Mile 52. Raise the barrier immediately."',
    askAudio: 'c5_ask',
    askSubtitle:
      '"OFFICER MILLER": "Do not look in the side mirror, Booth Nine. Just raise the gate. Open the door, Booth Nine."',
    thermalTargets: [
      // DEAD COLD ZERO-HEAT ENTITY IN US LEFT DRIVER SEAT!
      { x: 0.40, y: 0.92, z: -0.02, heat: 0.06, scale: [0.42, 0.72, 0.40], kind: 'human' },
    ],
    pass: {
      holderName: 'OFC. MILLER [NO FIRST]',
      passId: 'PD-00000',
      vehicleDesc: 'COUNTY CRUISER (UNLISTED)',
      plateOnPass: 'COP-911',
      destination: 'MILE 52 NORTH [CLOSED]',
      expiry: 'EXP --/----',
      passType: 'ILLEGIBLE',
      photoTint: '#1b2025',
      anomalyNote: 'DISPATCH CONFIRMED ZERO COPS ON ROUTE 1 + PLATE MISMATCH!',
    },
    debriefReason: 'VIOLATED BOLO + RULES 1, 2, 3 & 4: Dispatch confirmed zero police units on Route 1, plate COP-009 mismatched COP-911, Thermal Cam 1 showed an ice-cold driver, and the Convex Mirror exposed a creature with a snapped neck.',
  },
  {
    id: 'c6_bolo_van',
    hourLabel: '03:09 AM',
    vehicle: 'van',
    paintHex: 0x9b998e,
    actualPlate: '4KX-809',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Unidentified Driver',
    driverType: 'mimic',
    driverCast: {
      cast: 'doctor',
      hair: 'none',
      shirtHex: 0x1b242c,
      skinHex: 0xc2b8ac,
      hairHex: 0x22201e,
    },
    anomaly: 'bolo_white_van',
    isAnomaly: true,
    violatedRules: [
      'BOLO 03:05 AM: Abandoned White \'92 Cargo Van (plate prefix 4KX)',
      'RULE 3 (THERMAL): Ice-cold driver & massive folded scorching heat mass in cargo bay',
      'RULE 4 (MIRROR): Driver seat appears completely EMPTY in Exterior Convex Mirror',
    ],
    mirrorAnomaly: 'empty_seat',
    floodlightReveal: true,
    breachBehavior: 'front_lunge',
    patienceSec: 50,
    preDispatch: {
      audio: 'disp_bolo_van',
      subtitle:
        'DISPATCH: "All stations, BOLO update. A white \'92 cargo van, plate prefix 4KX, was found abandoned near Lighthouse Point two hours ago. Keys were still on the dash. Nobody should be driving that van."',
      ruleAdd: 'BOLO 03:05 AM - White \'92 Cargo Van (plate prefix 4KX) was reported ABANDONED. DENY IMMEDIATELY.',
      boloEntry: {
        id: 'bolo_van',
        code: 'BOLO 03:05',
        title: 'ABANDONED WHITE VAN (4KX)',
        toolHint: '[3] CAM-03 PLATE',
        passRule: 'White \'92 Cargo Van (plate prefix 4KX) was found abandoned at Lighthouse Point.',
        denyRule: 'DENY IMMEDIATELY if plate starts with 4KX. Prepare [SPACE] Steel Shutter!',
        isBolo: true,
      },
    },
    greetAudio: 'c6_greet',
    greetSubtitle:
      'VAN DRIVER: "Good evening. Lovely rain tonight, is it not? Just passing through to Harbor Cove with a quiet delivery."',
    askAudio: 'c6_ask',
    askSubtitle:
      'VAN DRIVER: "Abandoned? Oh, no, no... I found it warming up by the lighthouse. And my passenger in the back does not like waiting."',
    thermalTargets: [
      { x: 0.44, y: 1.32, z: 1.02, heat: 0.10, scale: [0.40, 0.68, 0.38], kind: 'human' },
      // Towering folded scorching mass filling the cargo bay!
      { x: 0.0, y: 1.18, z: -0.82, heat: 1.0, scale: [1.18, 1.12, 1.50], kind: 'mass' },
    ],
    pass: {
      holderName: 'M. LIGHTHOUSE',
      passId: 'CM-44009',
      vehicleDesc: '1992 SHVAN CARGO (WHITE)',
      plateOnPass: '4KX-809',
      destination: 'HARBOR COVE',
      expiry: 'EXP 12/2026',
      passType: 'COMMERCIAL',
      photoTint: '#363b3c',
      anomalyNote: 'MATCHES BOLO ABANDONED PLATE 4KX + EMPTY SEAT IN CONVEX MIRROR!',
    },
    debriefReason: 'VIOLATED BOLO 03:05 + RULES 3 & 4: White cargo van 4KX-809 matched the abandoned Lighthouse Point BOLO, the Convex Mirror showed an empty driver seat, and Thermal Cam 1 revealed a massive scorching entity in the cargo bay.',
  },
  {
    id: 'c7_ambulance',
    hourLabel: '03:48 AM',
    vehicle: 'ambulance',
    paintHex: 0xd6d2c8,
    actualPlate: 'EMS-014',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: '"Med-4"',
    driverType: 'mimic',
    driverCast: {
      cast: 'man',
      hair: 'short01',
      shirtHex: 0x263842,
      skinHex: 0x909ca2,
      hairHex: 0x262628,
      corruptedEyes: true,
    },
    anomaly: 'dead_ambulance',
    isAnomaly: true,
    violatedRules: [
      'RULE 1 (PASS): Permit EXPIRED in 04/1989 (VOID) & heading north past closed Mile 52',
      'RULE 3 (THERMAL): Freezing driver & cold bodies alongside a scorching mass in the rear bay',
      'RULE 4 (MIRROR): Looming Hollow entity behind driver in Convex Mirror',
    ],
    mirrorAnomaly: 'looming_shadow',
    floodlightReveal: true,
    breachBehavior: 'rear_stalk',
    patienceSec: 48,
    greetAudio: 'c7_greet',
    greetSubtitle:
      '"MED-4": "Med Four, priority transfer! Siren shorted out in the storm. Open the lane right now, we are losing him!"',
    askAudio: 'c7_ask',
    askSubtitle:
      '"MED-4": "Why are you looking at the thermal screen? They are supposed to be cold... open the glass, let us warm up inside."',
    thermalTargets: [
      { x: 0.44, y: 1.34, z: 1.08, heat: 0.08, scale: [0.42, 0.70, 0.40], kind: 'human' },
      { x: 0.45, y: 1.05, z: -0.55, heat: 0.07, scale: [0.35, 0.35, 1.1], kind: 'icebox' },
      { x: -0.45, y: 1.05, z: -0.55, heat: 0.07, scale: [0.35, 0.35, 1.1], kind: 'icebox' },
      { x: 0.0, y: 1.48, z: -1.15, heat: 1.0, scale: [0.65, 0.85, 0.95], kind: 'mass' },
    ],
    pass: {
      holderName: 'COUNTY MED-4',
      passId: 'EM-1989-X',
      vehicleDesc: '1992 SHVAN AMBULANCE',
      plateOnPass: 'EMS-014',
      destination: 'ST. JUDE NORTH',
      expiry: 'EXP 04/1989',
      passType: 'EXPIRED / VOID',
      photoTint: '#442b2b',
      anomalyNote: 'PASS EXPIRED 1989 + DEAD-COLD CREW ON THERMAL CAM!',
    },
    debriefReason: 'VIOLATED RULES 1, 3 & 4: Med-4 presented a pass expired in 1989 with dead emergency lights, and Thermal Cam 1 exposed an ice-cold driver plus a scorching crawling mass in the rear bay.',
  },
  {
    id: 'c8_toby_fleeing',
    hourLabel: '04:19 AM',
    vehicle: 'hatch',
    paintHex: 0x3b5968,
    actualPlate: '5LV-227',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Toby Park',
    driverType: 'normal',
    driverCast: {
      cast: 'man',
      hair: 'short02',
      shirtHex: 0x3c5c7e,
      skinHex: 0xf4d8c0,
      hairHex: 0x3a2a1e,
    },
    anomaly: 'none',
    isAnomaly: false,
    violatedRules: [],
    mirrorAnomaly: 'none',
    floodlightReveal: false,
    breachBehavior: 'none',
    patienceSec: 80,
    greetAudio: 'c8_greet',
    greetSubtitle:
      'TOBY PARK: "Oh thank God someone is here! Something tall was standing right in the middle of the road back at Mile 45! Please let me into Harbor Cove!"',
    askAudio: 'c8_ask',
    askSubtitle:
      'TOBY PARK: "I swear I am alone! Check the camera, check my pass, my hands are shaking so bad, please just let me past!"',
    thermalTargets: [
      { x: 0.38, y: 0.88, z: 0.06, heat: 0.96, scale: [0.36, 0.58, 0.34], kind: 'human' },
    ],
    pass: {
      holderName: 'TOBY J. PARK',
      passId: 'HC-77120',
      vehicleDesc: '1986 KIRI HATCH (BLUE)',
      plateOnPass: '5LV-227',
      destination: 'HARBOR COVE',
      expiry: 'EXP 08/2028',
      passType: 'RESIDENT PASS',
      photoTint: '#4d6070',
    },
    debriefReason: 'Toby Park passed ALL 5 RULES: terrified but genuinely human Harbor Cove resident with a valid pass, matching plate 5LV-227, and 1 warm signature.',
  },
  {
    id: 'c9_final_mimic',
    hourLabel: '04:47 AM',
    vehicle: 'sedan',
    paintHex: 0x101215,
    actualPlate: 'NO-PLATE',
    hasHeadlights: false,
    hasEmergencyLights: false,
    driverName: 'BOOTH 9',
    driverType: 'mimic',
    driverCast: {
      cast: 'doctor',
      hair: 'none',
      shirtHex: 0x101317,
      skinHex: 0x869094,
      hairHex: 0x101010,
      corruptedEyes: true,
    },
    anomaly: 'final_mimic',
    isAnomaly: true,
    violatedRules: [
      'RULE 1 & 2: Blacked-out vehicle, NO LICENSE PLATE, illegible pass reading "OPEN THE DOOR"',
      'RULE 3 & 4: Freezing driver + scorching hidden entities & snapped neck in Convex Mirror',
      'RULE 5: DUAL SIEGE - Lock Rear Deadbolt [TAB]+[L], then slam Steel Shutter [SPACE]!',
    ],
    mirrorAnomaly: 'neck_tilt',
    floodlightReveal: true,
    breachBehavior: 'dual_siege',
    patienceSec: 40,
    greetAudio: 'c9_greet',
    greetSubtitle:
      'INTERCOM [DISTORTED]: "Booth Nine... copy? Route One is closed. We are already past the gate. Step outside into the rain."',
    askAudio: 'c9_ask',
    askSubtitle:
      'INTERCOM [DISTORTED]: "Your shutter will not hold forever. Check Cam Two. We are right behind the glass."',
    thermalTargets: [
      { x: 0.40, y: 0.90, z: 0.00, heat: 0.04, scale: [0.42, 0.72, 0.40], kind: 'crawler' },
      { x: -0.36, y: 0.90, z: 0.00, heat: 1.0, scale: [0.40, 0.68, 0.38], kind: 'crawler' },
      { x: 0.0, y: 0.94, z: -0.78, heat: 1.0, scale: [0.85, 0.80, 0.65], kind: 'mass' },
    ],
    pass: {
      holderName: 'YOU',
      passId: 'BOOTH-09',
      vehicleDesc: 'NO LICENSE PLATE',
      plateOnPass: 'OPEN THE DOOR',
      destination: 'BEHIND YOU',
      expiry: '04:47 AM',
      passType: 'ILLEGIBLE',
      photoTint: '#111111',
      anomalyNote: 'NO HEADLIGHTS - NO PLATE - PREPARE SHUTTER & REAR DEADBOLT!',
    },
    debriefReason: 'VIOLATED ALL 5 RULES: The Final Visitor arrived blacked out with NO-PLATE and mimicked Dispatch. Deny it, bolt the rear door, and drop the steel shutter to survive until 05:00 AM!',
  },
];

// =============================================================================
// WAVE 4 RANDOMIZED SHIFT DECK GENERATOR & EXPANDED VISITOR / ANOMALY POOL
// =============================================================================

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

const RANDOM_PAINT_PALETTE = [
  0x3b4856, 0x2f4438, 0x5c2b29, 0x3b5968, 0x4f473e, 0x2b3648, 0x624531, 0x374942, 0x72787d, 0x4b2f45,
];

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

const RESERVED_BOLO_PREFIXES = new Set(['4KX', 'COP', 'EMS']);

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

/**
 * Additional safe commuters and brand-new anomaly archetypes (plate_forger,
 * expired_northbound, rear_decoy_stalker, suit cast) mixed dynamically into shifts!
 */
export const EXTRA_SAFE_ENCOUNTERS: EncounterSpec[] = [
  {
    id: 'v_safe_harold_suit',
    hourLabel: '01:05 AM',
    vehicle: 'coupe',
    paintHex: 0x243347,
    actualPlate: '6HM-284',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Harold Vance',
    driverType: 'normal',
    driverCast: {
      cast: 'suit',
      hair: 'short04',
      shirtHex: 0x2f3b4a,
      skinHex: 0xd9ae90,
      hairHex: 0x4a3525,
    },
    anomaly: 'none',
    isAnomaly: false,
    violatedRules: [],
    mirrorAnomaly: 'none',
    floodlightReveal: false,
    breachBehavior: 'none',
    patienceSec: 95,
    greetAudio: 'c2_greet',
    greetSubtitle:
      'HAROLD VANCE: "Late audit at the Port Haven cannery. Heading straight home to Harbor Cove. Pass is in the tray."',
    askAudio: 'c2_ask',
    askSubtitle:
      'HAROLD VANCE: "Just my briefcase on the passenger seat. Plate matches, pass is current through 2028. Let me get out of this rain."',
    voiceRate: 1.06,
    thermalTargets: [
      { x: 0.38, y: 0.82, z: -0.18, heat: 0.93, scale: [0.40, 0.60, 0.36], kind: 'human' },
    ],
    pass: {
      holderName: 'HAROLD G. VANCE',
      passId: 'HC-51208',
      vehicleDesc: '1988 COASTLINE GT COUPE',
      plateOnPass: '6HM-284',
      destination: 'HARBOR COVE (MILE 49)',
      expiry: 'EXP 02/2028',
      passType: 'RESIDENT PASS',
      photoTint: '#415061',
    },
    debriefReason: 'Harold Vance was a legitimate Harbor Cove resident who passed ALL 5 RULES: valid pass, matching plate, 1 warm signature, clean mirror and rear alley.',
  },
  {
    id: 'v_safe_nina_delivery',
    hourLabel: '02:02 AM',
    vehicle: 'van',
    paintHex: 0x374942,
    actualPlate: '3DN-741',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Nina Kowalski',
    driverType: 'normal',
    driverCast: {
      cast: 'woman',
      hair: 'ponytail01',
      shirtHex: 0x39594b,
      skinHex: 0xf1d1b8,
      hairHex: 0x7c5a38,
    },
    anomaly: 'none',
    isAnomaly: false,
    violatedRules: [],
    mirrorAnomaly: 'none',
    floodlightReveal: false,
    breachBehavior: 'none',
    patienceSec: 92,
    greetAudio: 'c1_greet',
    greetSubtitle:
      'NINA KOWALSKI: "Bakery supply run for Harbor Cove Market. Chillers in the cargo bay are full of cold dough trays."',
    askAudio: 'c1_ask',
    askSubtitle:
      'NINA KOWALSKI: "Just me up front and refrigerated pastry racks in back. Plate is 3DN-741, nowhere near that white 4KX van."',
    voiceRate: 1.07,
    thermalTargets: [
      { x: 0.44, y: 1.32, z: 1.02, heat: 0.92, scale: [0.38, 0.62, 0.36], kind: 'human' },
      { x: 0.0, y: 1.05, z: -0.95, heat: 0.18, scale: [0.92, 0.58, 0.90], kind: 'icebox' },
    ],
    pass: {
      holderName: 'NINA KOWALSKI',
      passId: 'CM-61409',
      vehicleDesc: '1992 SHVAN CARGO (FOREST)',
      plateOnPass: '3DN-741',
      destination: 'HARBOR COVE MARKET',
      expiry: 'EXP 10/2027',
      passType: 'COMMERCIAL',
      photoTint: '#466155',
    },
    debriefReason: 'Nina Kowalski was a legitimate Harbor Cove bakery courier: valid commercial pass, matching plate, 1 warm driver and cold refrigerated racks matching her story.',
  },
  {
    id: 'v_safe_sam_paramedic',
    hourLabel: '03:22 AM',
    vehicle: 'ambulance',
    paintHex: 0xd6d2c8,
    actualPlate: 'EMS-208',
    hasHeadlights: true,
    hasEmergencyLights: true,
    driverName: 'Paramedic Sam Ortiz',
    driverType: 'normal',
    driverCast: {
      cast: 'suit',
      hair: 'short02',
      shirtHex: 0x243b55,
      skinHex: 0xc7926f,
      hairHex: 0x1a1718,
    },
    anomaly: 'none',
    isAnomaly: false,
    violatedRules: [],
    mirrorAnomaly: 'none',
    floodlightReveal: false,
    breachBehavior: 'none',
    patienceSec: 88,
    greetAudio: 'c4_greet',
    greetSubtitle:
      'SAM ORTIZ: "Harbor Cove EMS Unit 208, active beacon, returning to clinic with a warm patient in back. Pass is valid."',
    askAudio: 'c4_ask',
    askSubtitle:
      'SAM ORTIZ: "Two living heartbeats total, me and the clinic patient. Lights are hot, permit is 2028, stopping right at Harbor Cove."',
    voiceRate: 0.95,
    thermalTargets: [
      { x: 0.44, y: 1.34, z: 1.08, heat: 0.93, scale: [0.40, 0.64, 0.38], kind: 'human' },
      { x: -0.10, y: 1.12, z: -0.95, heat: 0.91, scale: [0.40, 0.56, 0.85], kind: 'human' },
    ],
    pass: {
      holderName: 'SAMUEL ORTIZ (EMS)',
      passId: 'EM-2028-208',
      vehicleDesc: '1992 SHVAN AMBULANCE',
      plateOnPass: 'EMS-208',
      destination: 'HARBOR COVE CLINIC',
      expiry: 'EXP 08/2028',
      passType: 'EMERGENCY',
      photoTint: '#3e596e',
    },
    debriefReason: 'Paramedic Sam Ortiz passed ALL 5 RULES: active emergency strobes, valid 2028 Harbor Cove permit, matching plate EMS-208, and 2 normal warm living signatures.',
  },
];

export const EXTRA_ANOMALY_ENCOUNTERS: EncounterSpec[] = [
  {
    id: 'v_anom_plate_forger',
    hourLabel: '01:36 AM',
    vehicle: 'wagon',
    paintHex: 0x4f473e,
    actualPlate: '9ZG-417',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Arthur Bell',
    driverType: 'mimic',
    driverCast: {
      cast: 'suit',
      hair: 'short01',
      shirtHex: 0x483f36,
      skinHex: 0xc2b8ac,
      hairHex: 0x3b2d24,
    },
    anomaly: 'plate_forger',
    isAnomaly: true,
    violatedRules: [
      'RULE 2 (PLATE MISMATCH): Physical front bumper plate on CAM-03 does NOT match the Transit Pass',
      'RULE 4 (MIRROR): Exterior Convex Mirror reflects a completely EMPTY driver seat',
    ],
    mirrorAnomaly: 'empty_seat',
    floodlightReveal: false,
    breachBehavior: 'front_lunge',
    patienceSec: 56,
    greetAudio: 'c6_greet',
    greetSubtitle:
      'ARTHUR BELL: "Evening, attendant. Just heading down into Harbor Cove. Pass is completely in order, no need to fuss with the cameras."',
    askAudio: 'c6_ask',
    askSubtitle:
      'ARTHUR BELL: "The front bumper plate? Must be mud from the storm... do not check Cam Three, just press the green button."',
    voiceRate: 1.07,
    thermalTargets: [
      { x: 0.40, y: 0.90, z: 0.00, heat: 0.91, scale: [0.40, 0.62, 0.36], kind: 'human' },
    ],
    pass: {
      holderName: 'ARTHUR L. BELL',
      passId: 'HC-33912',
      vehicleDesc: '1984 FAIRHEAVEN SW',
      plateOnPass: '9ZG-412',
      destination: 'HARBOR COVE (MILE 49)',
      expiry: 'EXP 05/2027',
      passType: 'RESIDENT PASS',
      photoTint: '#4f4a43',
      anomalyNote: 'VERIFY PHYSICAL PLATE ON CAM-03 + CHECK CONVEX MIRROR!',
    },
    debriefReason: 'VIOLATED RULES 2 & 4: Arthur Bell appeared warm on FLIR, but CAM-03 Plate Cam exposed a forged plate mismatch and the Exterior Convex Mirror reflected an empty driver seat.',
  },
  {
    id: 'v_anom_expired_north',
    hourLabel: '02:11 AM',
    vehicle: 'pickup',
    paintHex: 0x624531,
    actualPlate: '6RK-518',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Elena Vance',
    driverType: 'mimic',
    driverCast: {
      cast: 'woman',
      hair: 'braid01',
      shirtHex: 0x523e5c,
      skinHex: 0x9aa6ab,
      hairHex: 0x1a1718,
      corruptedEyes: true,
    },
    anomaly: 'expired_northbound',
    isAnomaly: true,
    violatedRules: [
      'RULE 1 (ROUTE & PASS): Permit is EXPIRED / VOID and destination is Mile 56 North (CLOSED rockslide zone)',
      'RULE 4 (FLOODLIGHT): Shining Floodlight triggers violent photophobic head-spasm & blackened eyes',
    ],
    mirrorAnomaly: 'neck_tilt',
    floodlightReveal: true,
    breachBehavior: 'front_lunge',
    patienceSec: 52,
    greetAudio: 'c3_greet',
    greetSubtitle:
      'ELENA VANCE: "Please open the lane! I live past the ridge at Mile 56. The rockslide is cleared, I swear, just lift the bar!"',
    askAudio: 'c3_ask',
    askSubtitle:
      'ELENA VANCE: "Turn that floodlight OFF! My eyes cannot take it... the pass date does not matter anymore, let me north!"',
    voiceRate: 0.94,
    thermalTargets: [
      { x: 0.36, y: 0.90, z: -0.02, heat: 0.14, scale: [0.38, 0.62, 0.36], kind: 'human' },
    ],
    pass: {
      holderName: 'ELENA M. VANCE',
      passId: 'HC-00841',
      vehicleDesc: '1978 DOUTRIVE PICKUP',
      plateOnPass: '6RK-518',
      destination: 'RIDGEVIEW (MILE 56 - CLOSED)',
      expiry: 'EXP 10/1998',
      passType: 'EXPIRED / VOID',
      photoTint: '#3c2e34',
      anomalyNote: 'EXPIRED PERMIT + CLOSED MILE 56 DESTINATION + PHOTOPHOBIC REACTION!',
    },
    debriefReason: 'VIOLATED RULES 1, 3 & 4: Elena presented a void 1998 pass headed past closed Mile 52, registered freezing cold on FLIR, and violently twitched under the Overhead Floodlight.',
  },
  {
    id: 'v_anom_rear_decoy',
    hourLabel: '03:28 AM',
    vehicle: 'suv',
    paintHex: 0x2b2530,
    actualPlate: '7KP-924',
    hasHeadlights: true,
    hasEmergencyLights: false,
    driverName: 'Marcus Cole',
    driverType: 'mimic',
    driverCast: {
      cast: 'suit',
      hair: 'short02',
      shirtHex: 0x3b4856,
      skinHex: 0xdfba9c,
      hairHex: 0x2a1f1a,
    },
    anomaly: 'rear_decoy_stalker',
    isAnomaly: true,
    violatedRules: [
      'RULE 4 (CAM-02 REAR IR): A Hollow Walker is ALREADY creeping toward Booth 9 rear door while the driver stalls you!',
      'RULE 5 (BREACH): Deny [X] and immediately lock Rear Steel Deadbolt [TAB -> L]!',
    ],
    mirrorAnomaly: 'looming_shadow',
    floodlightReveal: false,
    breachBehavior: 'rear_stalk',
    patienceSec: 46,
    greetAudio: 'c8_greet',
    greetSubtitle:
      'MARCUS COLE: "Hey there, take your time checking my paperwork... no rush at all. Just keep your eyes right here on me."',
    askAudio: 'c8_ask',
    askSubtitle:
      'MARCUS COLE: "Footsteps in the back alley? Just the wind in the pines, friend. Definitely do not turn around or check Cam Two."',
    voiceRate: 0.93,
    thermalTargets: [
      { x: 0.42, y: 1.22, z: 0.08, heat: 0.90, scale: [0.38, 0.62, 0.36], kind: 'human' },
    ],
    pass: {
      holderName: 'MARCUS D. COLE',
      passId: 'HC-64219',
      vehicleDesc: '2013 HARBOR SRT SUV',
      plateOnPass: '7KP-924',
      destination: 'HARBOR COVE (MILE 49)',
      expiry: 'EXP 07/2027',
      passType: 'RESIDENT PASS',
      photoTint: '#4d3a4b',
      anomalyNote: 'PASS LOOKS NORMAL - CHECK CAM-02 REAR ALLEY IR [2]!',
    },
    debriefReason: 'VIOLATED RULE 4 (CAM-02 REAR DECOY): Marcus Cole had forged-clean paperwork to stall you at the window while a Hollow Walker crept out of the pines on CAM-02 Rear IR toward your unlocked back door.',
  },
];

export interface ShiftDeckOptions {
  guidedTutorial?: boolean;
  endless?: boolean;
  seed?: number;
  wave?: number;
}

/**
 * Generates a fresh, varied 9-vehicle shift deck with randomized order, vehicle paint coats,
 * realistic plates, MakeHuman/Suit/Doctor cast appearances, and all 8 anomaly detection mechanics.
 *
 * - Guided mode keeps Car #1 as Clara Reyes (7TR-418) so all 7 interactive tutorial prompts match verbatim,
 *   then shuffles Cars #2-#9 with balanced pacing & escalation.
 * - Skip Training and Endless Night randomize every slot from Car #1!
 */
export function generateShiftDeck(options: ShiftDeckOptions = {}): EncounterSpec[] {
  const { guidedTutorial = false, endless = false, wave = 0 } = options;
  const seed = options.seed ?? ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff) ^ (wave * 2654435761)) >>> 0);
  const rng = mulberry32(seed);

  const baseSafe = SHIFT_ENCOUNTERS.filter((e) => !e.isAnomaly).map(cloneEncounter);
  const extraSafe = EXTRA_SAFE_ENCOUNTERS.map(cloneEncounter);
  const baseAnom = SHIFT_ENCOUNTERS.filter((e) => e.isAnomaly && e.id !== 'c9_final_mimic').map(cloneEncounter);
  const extraAnom = EXTRA_ANOMALY_ENCOUNTERS.map(cloneEncounter);

  // Apply realistic visual & plate randomization to non-locked encounters so repeated plays feel fresh!
  const randomizeSafeLook = (enc: EncounterSpec, keepExact = false): EncounterSpec => {
    if (keepExact) return enc;
    if (enc.vehicle !== 'ambulance' && enc.vehicle !== 'taxi' && enc.vehicle !== 'police') {
      enc.paintHex = pick(rng, RANDOM_PAINT_PALETTE);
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
    // Keep BOLO-locked vehicles recognizable (cop cruiser & white 4KX cargo van), vary everything else!
    if (enc.anomaly === 'plate_forger') {
      const vehicles: Array<EncounterSpec['vehicle']> = ['coupe', 'suv', 'sedan', 'wagon', 'pickup'];
      enc.vehicle = pick(rng, vehicles);
      enc.paintHex = pick(rng, RANDOM_PAINT_PALETTE);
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
      enc.paintHex = pick(rng, RANDOM_PAINT_PALETTE);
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
      enc.paintHex = pick(rng, RANDOM_PAINT_PALETTE);
      const plate = makeCoastalPlate(rng);
      enc.actualPlate = plate;
      enc.pass.plateOnPass = plate;
      enc.pass.vehicleDesc = VEHICLE_LABELS[enc.vehicle];
      const pos = driverThermalPos(enc.vehicle);
      enc.thermalTargets = [{ ...pos, heat: 0.90, scale: [0.38, 0.60, 0.36], kind: 'human' }];
    } else if (enc.anomaly === 'backseat_stowaways') {
      const prevPlate = enc.actualPlate;
      enc.paintHex = pick(rng, RANDOM_PAINT_PALETTE);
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

  // Ensure every shift features a rich mix of BOTH classic and new anomaly detection mechanics!
  const chosenSafe = safePool.slice(0, guidedTutorial ? 3 : 4);
  const chosenAnom = anomPool.slice(0, endless ? 5 : 4);

  const deck: EncounterSpec[] = [];
  if (guidedTutorial) {
    // Car #1 stays exact Clara Reyes (7TR-418) so all 7 guided training prompts match 100%!
    const clara = cloneEncounter(SHIFT_ENCOUNTERS[0]);
    deck.push(clara);
    // Cars #2-#8: interleaved shuffled safe & anomalies (avoiding 3 anomalies in a row early)
    const middle = shuffleInPlace(rng, [...chosenSafe, ...chosenAnom]);
    // Keep Car #2 approachable (safe or mild) when possible, and spread anomalies evenly
    if (middle.length >= 2 && middle[0].isAnomaly && !middle[1].isAnomaly) {
      const tmp = middle[0];
      middle[0] = middle[1];
      middle[1] = tmp;
    }
    deck.push(...middle);
    // Car #9: dramatic late-night Dual Siege finale (alternating slight vehicle/cast twist on replay!)
    deck.push(finalMimic);
  } else {
    // Skip Training / Endless: 100% randomized from Car #1!
    const allNine = endless
      ? shuffleInPlace(rng, [...chosenSafe.slice(0, 3), ...chosenAnom, finalMimic])
      : [...shuffleInPlace(rng, [...chosenSafe, ...chosenAnom]), finalMimic];
    // Preserve intro radio dispatch only on Car #1 of Wave 0
    if (wave === 0 && allNine.length > 0 && !allNine[0].preDispatch) {
      allNine[0].preDispatch = SHIFT_ENCOUNTERS[0].preDispatch ? { ...SHIFT_ENCOUNTERS[0].preDispatch } : undefined;
    }
    deck.push(...allNine);
  }

  // Assign crisp chronological shift timestamps & unique per-run encounter IDs so vehicle-controller always reloads!
  return deck.map((enc, idx) => ({
    ...enc,
    id: `${enc.id}_w${wave}_s${idx}_${Math.floor(rng() * 9999)}`,
    hourLabel: SHIFT_CLOCK_SLOTS[idx % SHIFT_CLOCK_SLOTS.length],
  }));
}
