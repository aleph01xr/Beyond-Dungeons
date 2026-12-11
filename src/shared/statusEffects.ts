import type { EnemyState, PlayerState, PlayerStatusType } from './types.ts';

export type StatusCategory = 'guardian' | 'combat';

export interface StatusEffectMeta {
  id: string;
  name: string;
  category: StatusCategory;
  boss?: string;
  floor?: number;
  badge: string;
  color: string;
  bgColor: string;
  borderColor: string;
  summary: string;
  detailedEffect: string;
  resistanceMitigation?: string;
  iconSlotId: string;
  iconAssetPath?: string;
}

export const GUARDIAN_STATUS_EFFECTS: Record<PlayerStatusType, StatusEffectMeta> = {
  guard_broken: {
    id: 'guard_broken',
    name: 'Guard Broken',
    category: 'guardian',
    boss: 'Warden Malakor',
    floor: 1,
    badge: 'BRK',
    color: '#60A5FA',
    bgColor: 'bg-blue-950/80',
    borderColor: 'border-blue-500',
    summary: '+30% damage taken and halved shield efficiency.',
    detailedEffect: 'Inflicted by Warden Malakor\'s Bastion Ground Slam and heavy shield smashes. The hero\'s poise is broken, causing all incoming damage to be amplified by +30% for 4.0 seconds while shield absorption is severely impaired.',
    resistanceMitigation: 'Physical Armor & Vanguard Iron Will',
    iconSlotId: 'icon_status_guard_broken',
    iconAssetPath: '/assets/icons/status/guard_broken.png',
  },
  frostbite: {
    id: 'frostbite',
    name: 'Frostbite',
    category: 'guardian',
    boss: 'Archlich Vaelor',
    floor: 2,
    badge: 'FRZ',
    color: '#38BDF8',
    bgColor: 'bg-sky-950/80',
    borderColor: 'border-sky-400',
    summary: '-45% Move Speed and -25% Attack Speed.',
    detailedEffect: 'Inflicted by Archlich Vaelor\'s Glacial Frost Nova and Soul Hail. Deep necrotic frost numbs the hero\'s muscles, slashing movement speed by 45% and increasing attack recovery delays by 25%.',
    resistanceMitigation: 'Frost Resistance (reduces duration up to 80%)',
    iconSlotId: 'icon_status_frostbite',
    iconAssetPath: '/assets/icons/status/frostbite.png',
  },
  scorched: {
    id: 'scorched',
    name: 'Scorched',
    category: 'guardian',
    boss: 'Ignis, Cinder Sovereign',
    floor: 3,
    badge: 'BRN',
    color: '#EF4444',
    bgColor: 'bg-orange-950/80',
    borderColor: 'border-orange-500',
    summary: 'Periodic Fire damage every 0.65s.',
    detailedEffect: 'Inflicted by Ignis\'s Magma Eruptions, Molten Fissures, and Cinder Spirals. Superheated embers adhere to armor, ticking fire damage over time that scales with dungeon floor.',
    resistanceMitigation: 'Fire Resistance (reduces duration up to 80%)',
    iconSlotId: 'icon_status_scorched',
    iconAssetPath: '/assets/icons/status/scorched.png',
  },
  voidmarked: {
    id: 'voidmarked',
    name: 'Voidmarked',
    category: 'guardian',
    boss: 'Void-Eater Malice',
    floor: 4,
    badge: 'VOID',
    color: '#A855F7',
    bgColor: 'bg-purple-950/80',
    borderColor: 'border-purple-500',
    summary: 'Detonates after 3s for heavy Arcane AoE (75% ally splash).',
    detailedEffect: 'Inflicted by Void-Eater Malice\'s Gravitational Singularity and Abyssal Nova. Imprints a collapsing void rune on the adventurer. After 3.0 seconds, the mark implodes, dealing heavy Arcane burst damage to the target and splashing 75% damage to teammates within 95px.',
    resistanceMitigation: 'Arcane Resistance & Spatial Distance',
    iconSlotId: 'icon_status_voidmarked',
    iconAssetPath: '/assets/icons/status/voidmarked.png',
  },
  disoriented: {
    id: 'disoriented',
    name: 'Disoriented',
    category: 'guardian',
    boss: 'Archon of Nothingness',
    floor: 5,
    badge: 'DIS',
    color: '#818CF8',
    bgColor: 'bg-indigo-950/80',
    borderColor: 'border-indigo-400',
    summary: 'Drifts movement and aim angle continuously.',
    detailedEffect: 'Inflicted by the Archon of Nothingness\'s Celestial Supernova Ring and Cosmic Shards. Cosmic radiation warps equilibrium, introducing cyclical directional drift to movement and aim cursor trajectory.',
    resistanceMitigation: 'Faith Spiritual Tenacity (reduces duration up to 40%)',
    iconSlotId: 'icon_status_disoriented',
    iconAssetPath: '/assets/icons/status/disoriented.png',
  },
  charmed: {
    id: 'charmed',
    name: 'Charmed',
    category: 'guardian',
    boss: 'Elyndor, Keeper of the Last Hymn',
    floor: 6,
    badge: 'CHM',
    color: '#FDE68A',
    bgColor: 'bg-amber-950/80',
    borderColor: 'border-amber-300',
    summary: 'Pulls hero toward Elyndor; -35% outgoing damage.',
    detailedEffect: 'Inflicted by Elyndor\'s Lament of the Forgotten and Divine Chorus. An enchanting resonant melody clouds the hero\'s mind, gently pulling them toward Elyndor even while stationary, and dulling attack conviction (-35% outgoing damage). Taking heavy damage (>= 20 HP) or 3.0s duration breaks the spell.',
    resistanceMitigation: 'Taking Heavy Damage or Faith Tenacity',
    iconSlotId: 'icon_status_charmed',
    iconAssetPath: '/assets/icons/status/charmed.png',
  },
  ashen_curse: {
    id: 'ashen_curse',
    name: 'Ashen Curse',
    category: 'guardian',
    boss: 'Zadkiel, Keeper of the Ashen Reliquary',
    floor: 7,
    badge: 'CRS',
    color: '#D9AA52',
    bgColor: 'bg-stone-900/90',
    borderColor: 'border-[#D9AA52]',
    summary: '-45% healing received and blocks Haste bursts.',
    detailedEffect: 'Inflicted by Zadkiel\'s Ashen Procession and Censer Sweeps. Ancient mortuary censer ashes choke vitality, slashing all healing received (potions, Cleric Radiant Aura, and Solar Beacon) by 45% while extinguishing haste effects.',
    resistanceMitigation: 'Poison Resistance & Faith Tenacity',
    iconSlotId: 'icon_status_ashen_curse',
    iconAssetPath: '/assets/icons/status/ashen_curse.png',
  },
  silenced: {
    id: 'silenced',
    name: 'Silenced',
    category: 'guardian',
    boss: 'Sariel, Warden of the Veiled Scripture',
    floor: 8,
    badge: 'SIL',
    color: '#E879F9',
    bgColor: 'bg-fuchsia-950/80',
    borderColor: 'border-fuchsia-500',
    summary: 'Locks Skill [1] and Ultimate [2] abilities.',
    detailedEffect: 'Inflicted by Sariel\'s Seal of Silence and Forbidden Verses. Binding divine runes seal all spellcasting and class abilities. Tactical and Ultimate skills cannot be activated; energy and cooldowns are preserved. Basic attacks, movement, and evasion dash remain fully functional.',
    resistanceMitigation: 'Faith Spiritual Tenacity (reduces duration up to 40%)',
    iconSlotId: 'icon_status_silenced',
    iconAssetPath: '/assets/icons/status/silenced.png',
  },
  impaled: {
    id: 'impaled',
    name: 'Impaled',
    category: 'guardian',
    boss: 'Seraphel, Sentinel of the Final Seal',
    floor: 9,
    badge: 'IMP',
    color: '#FBBF24',
    bgColor: 'bg-yellow-950/80',
    borderColor: 'border-yellow-400',
    summary: '-25% Move Speed and +45% Divine damage taken.',
    detailedEffect: 'Inflicted by Seraphel\'s Heaven\'s Piercing Line and Lancefall Sequence. Radiant celestial spears pin the hero, slowing movement by 25% and exposing sacred soul wounds that amplify subsequent Divine damage by +45%.',
    resistanceMitigation: 'Divine Resistance & Faith Tenacity',
    iconSlotId: 'icon_status_impaled',
    iconAssetPath: '/assets/icons/status/impaled.png',
  },
  condemned: {
    id: 'condemned',
    name: 'Condemned',
    category: 'guardian',
    boss: 'Oriphiel, The Last Warden',
    floor: 10,
    badge: 'CON',
    color: '#FDE047',
    bgColor: 'bg-amber-950/80',
    borderColor: 'border-amber-400',
    summary: '+20% damage taken, then heavy Divine burst after 3s.',
    detailedEffect: 'Inflicted by Oriphiel\'s Warden\'s Edict and The Final Verdict Combo. The adventurer is sentenced by the Sanctuary\'s grand warden, taking +20% damage from all attacks before Divine Judgment strikes for massive Divine burst damage after 3.0 seconds.',
    resistanceMitigation: 'Physical & Divine Resistance',
    iconSlotId: 'icon_status_condemned',
    iconAssetPath: '/assets/icons/status/condemned.png',
  },
};

export const COMBAT_STATUS_EFFECTS: Record<string, StatusEffectMeta> = {
  burn: {
    id: 'burn',
    name: 'Burn (Ignite)',
    category: 'combat',
    badge: 'BRN',
    color: '#F97316',
    bgColor: 'bg-orange-950/80',
    borderColor: 'border-orange-500',
    summary: 'Fire DoT every 0.65s for 4.5s (scales with Level & Stat).',
    detailedEffect: 'Inflicted by Cinder Heart and incendiary skills for 4.5 seconds (reapplying refreshes duration without stacking). Deals periodic fire damage every 0.65s using hybrid Level + Primary Attribute scaling, mitigated by enemy Fire Resistance. Vanguard strikes against burning foes restore +3 Shield.',
    resistanceMitigation: 'Fire Resistance (reduces damage & duration)',
    iconSlotId: 'icon_status_burn',
    iconAssetPath: '/assets/icons/status/burn.png',
  },
  freeze: {
    id: 'freeze',
    name: 'Freeze & Shatter',
    category: 'combat',
    badge: 'FRZ',
    color: '#38BDF8',
    bgColor: 'bg-sky-950/80',
    borderColor: 'border-sky-400',
    summary: 'Immobilizes foe (1.8s base). Next hit Shatters (1.4x + 35% frost AoE).',
    detailedEffect: 'Inflicted by Rimefrost Shard on chilled targets (1.8s base duration, subject to hard-CC diminishing returns with an 8s reset). Striking a frozen target shatters the ice, dealing 1.4x hit damage and launching a 35% AoE frost splash that chills adjacent foes.',
    resistanceMitigation: 'Enemy-Type CC Reduction & Diminishing Returns',
    iconSlotId: 'icon_status_freeze',
    iconAssetPath: '/assets/icons/status/freeze.png',
  },
  shock: {
    id: 'shock',
    name: 'Shock & Chain Lightning',
    category: 'combat',
    badge: 'SHK',
    color: '#FBBF24',
    bgColor: 'bg-amber-950/80',
    borderColor: 'border-amber-400',
    summary: 'Hits on Shocked foes arc lightning to 3 nearby enemies.',
    detailedEffect: 'Inflicted by Stormcaller Lodestone on every 3rd attack. Conducts high-voltage electrical charges through the target for 5.0 seconds. Every subsequent strike on the shocked target unleashes fork-lightning arcs jumping to up to 3 nearby foes within 130px for 45% damage.',
    resistanceMitigation: 'Lightning Resistance',
    iconSlotId: 'icon_status_shock',
    iconAssetPath: '/assets/icons/status/shock.png',
  },
  poison: {
    id: 'poison',
    name: 'Acid Poison & Weaken',
    category: 'combat',
    badge: 'PSN',
    color: '#22C55E',
    bgColor: 'bg-emerald-950/80',
    borderColor: 'border-emerald-500',
    summary: 'Poison DoT every 0.65s; -30% enemy damage dealt.',
    detailedEffect: 'Inflicted by Viper Crucible and poisonous attacks for 6.0 seconds (reapplying refreshes duration without stacking). Ticks periodic poison damage every 0.65s scaling with Level & Primary Attribute while reducing all enemy outgoing damage by 30%.',
    resistanceMitigation: 'Poison Resistance',
    iconSlotId: 'icon_status_poison',
    iconAssetPath: '/assets/icons/status/poison.png',
  },
  bleed: {
    id: 'bleed',
    name: 'Lacerate Bleed',
    category: 'combat',
    badge: 'BLD',
    color: '#DC2626',
    bgColor: 'bg-red-950/80',
    borderColor: 'border-red-600',
    summary: 'Bleed DoT for 5s; damage doubles while moving.',
    detailedEffect: 'Inflicted by Bloodletter Talisman for 5.0 seconds (reapplying refreshes duration without stacking). Hemorrhages health every 0.65s using hybrid Level & Primary Attribute scaling; moving enemies take increased base bleed damage (14 + floor vs 7 + floor).',
    resistanceMitigation: 'Bleed Resistance',
    iconSlotId: 'icon_status_bleed',
    iconAssetPath: '/assets/icons/status/bleed.png',
  },
  stun: {
    id: 'stun',
    name: 'Concussive Stun',
    category: 'combat',
    badge: 'STN',
    color: '#EAB308',
    bgColor: 'bg-yellow-950/80',
    borderColor: 'border-yellow-500',
    summary: 'Incapacitates foes and interrupts charges (8s DR reset).',
    detailedEffect: 'Inflicted by Vanguard Bulwark Dash (1.7s) and Thorned Aegis (1.8s). Halts attacks and interrupts boss charges. Shares diminishing returns with Freeze (resets after 8s); Elites reduce hard CC by 25% and Bosses by 70% while retaining a ~480ms initial interrupt window.',
    resistanceMitigation: 'Tenacity Resistance',
    iconSlotId: 'icon_status_stun',
    iconAssetPath: '/assets/icons/status/stun.png',
  },
  slow: {
    id: 'slow',
    name: 'Chill & Slow',
    category: 'combat',
    badge: 'SLW',
    color: '#7DD3FC',
    bgColor: 'bg-sky-950/80',
    borderColor: 'border-sky-300',
    summary: 'Cuts enemy Move Speed by 45% (enables Freeze).',
    detailedEffect: 'Inflicted by Ranger Frost Volley and frost relics. Chills the target with freezing mist, slowing movement speed by 45% for the duration. Targets already slowed become eligible to be frozen solid.',
    resistanceMitigation: 'Frost Resistance & Tenacity',
    iconSlotId: 'icon_status_slow',
    iconAssetPath: '/assets/icons/status/slow.png',
  },
  silence: {
    id: 'silence',
    name: 'Silence',
    category: 'combat',
    badge: 'SIL',
    color: '#C084FC',
    bgColor: 'bg-purple-950/80',
    borderColor: 'border-purple-400',
    summary: 'Blocks spells, special skills, and boss casts.',
    detailedEffect: 'Inflicted by sacred glyphs and seal abilities. When applied to enemies or bosses, suppresses their spellcasting, ranged magic volleys, and signature ability windups. When applied to heroes, locks Tactical and Ultimate abilities while keeping basic attacks and movement active.',
    resistanceMitigation: 'Faith Spiritual Tenacity (Players) & Tenacity (Enemies)',
    iconSlotId: 'icon_status_silence',
    iconAssetPath: '/assets/icons/status/silence.png',
  },
  marked: {
    id: 'marked',
    name: 'Hunter Quarry (Marked)',
    category: 'combat',
    badge: 'MRK',
    color: '#FBBF24',
    bgColor: 'bg-amber-950/80',
    borderColor: 'border-amber-400',
    summary: 'Target takes +35% damage from all party members.',
    detailedEffect: 'Inflicted by Ranger Ultimate (Hunter Quarry). Marks priority targets with glowing amber crosshairs for 6.5 seconds. All attacks from all party members deal +35% amplified damage to marked targets.',
    resistanceMitigation: 'Cannot be resisted (unavoidable scouting quarry)',
    iconSlotId: 'icon_status_marked',
    iconAssetPath: '/assets/icons/status/marked.png',
  },
};

export const ALL_STATUS_EFFECTS: StatusEffectMeta[] = [
  ...Object.values(GUARDIAN_STATUS_EFFECTS),
  ...Object.values(COMBAT_STATUS_EFFECTS),
];

export function getStatusEffectMeta(id: string): StatusEffectMeta {
  if (GUARDIAN_STATUS_EFFECTS[id as PlayerStatusType]) {
    return GUARDIAN_STATUS_EFFECTS[id as PlayerStatusType];
  }
  if (COMBAT_STATUS_EFFECTS[id]) {
    return COMBAT_STATUS_EFFECTS[id];
  }
  return {
    id,
    name: id.toUpperCase().replace('_', ' '),
    category: 'combat',
    badge: id.slice(0, 3).toUpperCase(),
    color: '#CBD5E1',
    bgColor: 'bg-slate-900',
    borderColor: 'border-slate-500',
    summary: 'Status affliction affecting combat performance.',
    detailedEffect: 'Combat modifier active on target entity.',
    iconSlotId: `icon_status_${id}`,
  };
}

export interface ActiveStatusEntry {
  id: string;
  durationMs: number;
  maxDurationMs: number;
  meta: StatusEffectMeta;
}

export function collectEnemyActiveStatuses(
  en: Pick<
    EnemyState,
    | 'burnedMs'
    | 'frozenMs'
    | 'shockedMs'
    | 'poisonedMs'
    | 'bleedingMs'
    | 'stunnedMs'
    | 'slowedMs'
    | 'silencedMs'
    | 'markedMs'
  >
): ActiveStatusEntry[] {
  const out: ActiveStatusEntry[] = [];
  if ((en.burnedMs ?? 0) > 0) out.push({ id: 'burn', durationMs: en.burnedMs, maxDurationMs: 4500, meta: getStatusEffectMeta('burn') });
  if ((en.frozenMs ?? 0) > 0) out.push({ id: 'freeze', durationMs: en.frozenMs, maxDurationMs: 2500, meta: getStatusEffectMeta('freeze') });
  if ((en.shockedMs ?? 0) > 0) out.push({ id: 'shock', durationMs: en.shockedMs, maxDurationMs: 5000, meta: getStatusEffectMeta('shock') });
  if ((en.poisonedMs ?? 0) > 0) out.push({ id: 'poison', durationMs: en.poisonedMs, maxDurationMs: 6000, meta: getStatusEffectMeta('poison') });
  if ((en.bleedingMs ?? 0) > 0) out.push({ id: 'bleed', durationMs: en.bleedingMs, maxDurationMs: 5000, meta: getStatusEffectMeta('bleed') });
  if ((en.stunnedMs ?? 0) > 0) out.push({ id: 'stun', durationMs: en.stunnedMs, maxDurationMs: 2000, meta: getStatusEffectMeta('stun') });
  if ((en.slowedMs ?? 0) > 0) out.push({ id: 'slow', durationMs: en.slowedMs, maxDurationMs: 3500, meta: getStatusEffectMeta('slow') });
  if ((en.silencedMs ?? 0) > 0) out.push({ id: 'silence', durationMs: en.silencedMs, maxDurationMs: 3500, meta: getStatusEffectMeta('silence') });
  if ((en.markedMs ?? 0) > 0) out.push({ id: 'marked', durationMs: en.markedMs, maxDurationMs: 6500, meta: getStatusEffectMeta('marked') });
  return out;
}

export function collectPlayerActiveStatuses(
  p: Pick<
    PlayerState,
    | 'statuses'
    | 'burnedMs'
    | 'frozenMs'
    | 'shockedMs'
    | 'poisonedMs'
    | 'bleedingMs'
    | 'stunnedMs'
    | 'slowedMs'
    | 'silencedMs'
  >
): ActiveStatusEntry[] {
  const out: ActiveStatusEntry[] = [];
  const seenIds = new Set<string>();

  if (p.statuses && p.statuses.length > 0) {
    for (const s of p.statuses) {
      if (s.durationMs <= 0) continue;
      seenIds.add(s.type);
      out.push({
        id: s.type,
        durationMs: s.durationMs,
        maxDurationMs: Math.max(1, s.maxDurationMs || s.durationMs),
        meta: getStatusEffectMeta(s.type),
      });
    }
  }

  if ((p.burnedMs ?? 0) > 0 && !seenIds.has('scorched') && !seenIds.has('burn')) {
    out.push({ id: 'burn', durationMs: p.burnedMs, maxDurationMs: 4500, meta: getStatusEffectMeta('burn') });
  }
  if ((p.frozenMs ?? 0) > 0 && !seenIds.has('frostbite') && !seenIds.has('freeze')) {
    out.push({ id: 'freeze', durationMs: p.frozenMs, maxDurationMs: 2500, meta: getStatusEffectMeta('freeze') });
  }
  if ((p.shockedMs ?? 0) > 0 && !seenIds.has('shock')) {
    out.push({ id: 'shock', durationMs: p.shockedMs, maxDurationMs: 5000, meta: getStatusEffectMeta('shock') });
  }
  if ((p.poisonedMs ?? 0) > 0 && !seenIds.has('poison')) {
    out.push({ id: 'poison', durationMs: p.poisonedMs, maxDurationMs: 6000, meta: getStatusEffectMeta('poison') });
  }
  if ((p.bleedingMs ?? 0) > 0 && !seenIds.has('bleed')) {
    out.push({ id: 'bleed', durationMs: p.bleedingMs, maxDurationMs: 5000, meta: getStatusEffectMeta('bleed') });
  }
  if ((p.stunnedMs ?? 0) > 0 && !seenIds.has('stun')) {
    out.push({ id: 'stun', durationMs: p.stunnedMs, maxDurationMs: 2000, meta: getStatusEffectMeta('stun') });
  }
  if ((p.slowedMs ?? 0) > 0 && !seenIds.has('frostbite') && !seenIds.has('impaled') && !seenIds.has('slow')) {
    out.push({ id: 'slow', durationMs: p.slowedMs, maxDurationMs: 3000, meta: getStatusEffectMeta('slow') });
  }
  if ((p.silencedMs ?? 0) > 0 && !seenIds.has('silenced') && !seenIds.has('silence')) {
    out.push({ id: 'silence', durationMs: p.silencedMs, maxDurationMs: 3500, meta: getStatusEffectMeta('silence') });
  }

  return out;
}

