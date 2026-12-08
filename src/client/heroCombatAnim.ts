import type { HeroClassId } from '../shared/types.ts';
import { DEFAULT_WEAPON_BY_CLASS, resolveEquippedWeaponForClass } from '../shared/armaments.ts';
import type { DirectionalPose } from './directionalFacing.ts';

export type HeroSwingKind = 'primary' | 'tactical' | 'ult';

export type WeaponAnimStyle =
  | 'greatsword'
  | 'war_axe'
  | 'flail'
  | 'recurve_bow'
  | 'twinbow'
  | 'siege_longbow'
  | 'spire_staff'
  | 'cinder_rod'
  | 'chrono_scepter'
  | 'dawn_mace'
  | 'solaris_censer'
  | 'seraphim_crozier'
  | 'unarmed_vanguard'
  | 'unarmed_ranger'
  | 'unarmed_arcanist'
  | 'unarmed_cleric';

export type HeroSlashStyle =
  | 'wide_arc'
  | 'heavy_chop'
  | 'whip_arc'
  | 'overhead_slam'
  | 'punch_jab'
  | 'arrow_release'
  | 'cast_burst'
  | 'censer_arc'
  | 'crook_plant'
  | 'dawn_smite'
  | 'crook_halo'
  | 'holy_palm';

export interface HeroCombatPoseInput {
  heroClass: HeroClassId;
  weaponId: string | null | undefined;
  isAttacking: boolean;
  atkProgress: number;
  comboStep: number;
  swingKind: HeroSwingKind;
  swingAmp: number;
  eclipseChargeRatio: number;
  localAim: number;
  moving: boolean;
  isDashing: boolean;
  strideA: number;
  strideB: number;
  liftA: number;
  liftB: number;
  walkPhase: number;
  idleWave: number;
  bodyBob: number;
  headBob: number;
  now: number;
  pose: DirectionalPose;
  hitStopActive?: boolean;
  impactJitter?: number;
}

export interface HeroCombatPose {
  style: WeaponAnimStyle;
  comboStep: number;
  isCharging: boolean;
  chargeRatio: number;
  hitStopActive?: boolean;
  footwork: {
    leadX: number;
    leadY: number;
    leadLift: number;
    trailX: number;
    trailY: number;
    trailLift: number;
  };
  torso: {
    x: number;
    y: number;
    lean: number;
    twistYaw: number;
    shoulderShiftX: number;
  };
  head: {
    x: number;
    y: number;
    tilt: number;
  };
  mainArm: {
    shoulderX: number;
    shoulderY: number;
    handX: number;
    handY: number;
    elbowBias: number;
  };
  offArm: {
    shoulderX: number;
    shoulderY: number;
    handX: number;
    handY: number;
    angle: number;
    elbowBias: number;
  };
  weapon: {
    offX: number;
    offY: number;
    angle: number;
    drawPull: number;
    bowFlex: number;
    releaseTwang: number;
    showNockedArrow: boolean;
    chainSway: number;
    chainExtend: number;
    flareIntensity: number;
  };
  slash: {
    progress: number;
    reverse: boolean;
    style: HeroSlashStyle;
    radiusScale: number;
    arcSpan: number;
    isFinisher: boolean;
    slamOffsetX: number;
    slamOffsetY: number;
  };
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c;
}

function windupCoilCurve(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  // Smooth pull into brief coiled tension near the end of windup
  return c < 0.72
    ? easeOutCubic(c / 0.72) * 0.92
    : 0.92 + ((c - 0.72) / 0.28) * 0.08;
}

function whipStrikeCurve(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  // Progressive whip acceleration out of coil so early swing frames stay legible
  const quadInOut = c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2.2) * 0.5;
  return quadInOut * 0.55 + easeOutCubic(c) * 0.45;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function resolveWeaponAnimStyle(
  heroClass: HeroClassId,
  rawWeaponId: string | null | undefined
): WeaponAnimStyle {
  const resolvedId =
    rawWeaponId === undefined
      ? DEFAULT_WEAPON_BY_CLASS[heroClass]
      : rawWeaponId === null
        ? null
        : resolveEquippedWeaponForClass(heroClass, rawWeaponId)?.id ?? null;

  if (resolvedId === null) {
    if (heroClass === 'vanguard') return 'unarmed_vanguard';
    if (heroClass === 'ranger') return 'unarmed_ranger';
    if (heroClass === 'arcanist') return 'unarmed_arcanist';
    return 'unarmed_cleric';
  }

  switch (resolvedId) {
    case 'vanguard_sunforged_claymore':
      return 'greatsword';
    case 'vanguard_crimson_halberd':
      return 'war_axe';
    case 'vanguard_stormbreaker_flail':
      return 'flail';
    case 'ranger_ashwood_recurve':
      return 'recurve_bow';
    case 'ranger_galewind_twinbow':
      return 'twinbow';
    case 'ranger_eclipse_longbow':
      return 'siege_longbow';
    case 'arcanist_runebound_spire':
      return 'spire_staff';
    case 'arcanist_cinderflare_rod':
      return 'cinder_rod';
    case 'arcanist_chronostar_scepter':
      return 'chrono_scepter';
    case 'cleric_dawnstar_mace':
      return 'dawn_mace';
    case 'cleric_solaris_censer':
      return 'solaris_censer';
    case 'cleric_seraphim_crozier':
      return 'seraphim_crozier';
    default:
      return heroClass === 'vanguard'
        ? 'greatsword'
        : heroClass === 'ranger'
          ? 'recurve_bow'
          : heroClass === 'arcanist'
            ? 'spire_staff'
            : 'dawn_mace';
  }
}

interface SwingCurveSpec {
  windEnd: number;
  strikeEnd: number;
  windAngleDelta: number;
  strikeAngleDelta: number;
  windBackDist: number;
  strikeFwdDist: number;
  windUpLift: number;
  strikeDrop: number;
  windPerp: number;
  strikePerp: number;
  windTorsoLean: number;
  strikeTorsoLean: number;
  windTwist: number;
  strikeTwist: number;
  lungeStep: number;
  braceRecoil: number;
  offHandFwd: number;
  offHandPerp: number;
  slashStyle: HeroSlashStyle;
  reverseArc: boolean;
  radiusScale: number;
  arcSpan: number;
}

function getMeleeCurveSpec(
  style: WeaponAnimStyle,
  step: number,
  swingKind: HeroSwingKind,
  swingAmp: number
): SwingCurveSpec {
  const isTactical = swingKind === 'tactical';
  const isUlt = swingKind === 'ult';

  // Bastion Counter / Tactical / Ult amplifications
  if (style === 'greatsword') {
    if (isTactical || isUlt) {
      return {
        windEnd: 0.22,
        strikeEnd: 0.65,
        windAngleDelta: -2.28 * swingAmp,
        strikeAngleDelta: 1.98 * swingAmp,
        windBackDist: 6.0,
        strikeFwdDist: 17.5,
        windUpLift: 5.5,
        strikeDrop: 1.5,
        windPerp: -8.0,
        strikePerp: 8.5,
        windTorsoLean: -0.22,
        strikeTorsoLean: 0.32,
        windTwist: -0.98,
        strikeTwist: 1.08,
        lungeStep: 9.5,
        braceRecoil: 3.2,
        offHandFwd: 9.5,
        offHandPerp: -6.5,
        slashStyle: 'wide_arc',
        reverseArc: false,
        radiusScale: 1.58,
        arcSpan: 3.15,
      };
    }
    if (step === 0) {
      // Beat 1: Wide Sweeping Forehand Great-Cleave
      return {
        windEnd: 0.22,
        strikeEnd: 0.64,
        windAngleDelta: -2.05,
        strikeAngleDelta: 1.82,
        windBackDist: 4.5,
        strikeFwdDist: 15.5,
        windUpLift: 2.5,
        strikeDrop: 1.0,
        windPerp: -8.0,
        strikePerp: 8.5,
        windTorsoLean: -0.18,
        strikeTorsoLean: 0.26,
        windTwist: -0.92,
        strikeTwist: 0.98,
        lungeStep: 7.2,
        braceRecoil: 2.4,
        offHandFwd: 6.0,
        offHandPerp: -5.5,
        slashStyle: 'wide_arc',
        reverseArc: false,
        radiusScale: 1.36,
        arcSpan: 2.95,
      };
    }
    if (step === 1) {
      // Beat 2: Ferocious Backhand Reverse Cross-Cleave
      return {
        windEnd: 0.19,
        strikeEnd: 0.62,
        windAngleDelta: 1.98,
        strikeAngleDelta: -1.86,
        windBackDist: 3.5,
        strikeFwdDist: 16.0,
        windUpLift: 1.5,
        strikeDrop: -0.5,
        windPerp: 8.5,
        strikePerp: -9.0,
        windTorsoLean: -0.14,
        strikeTorsoLean: 0.28,
        windTwist: 0.94,
        strikeTwist: -1.02,
        lungeStep: 8.0,
        braceRecoil: 2.2,
        offHandFwd: 7.0,
        offHandPerp: -5.0,
        slashStyle: 'wide_arc',
        reverseArc: true,
        radiusScale: 1.42,
        arcSpan: 3.05,
      };
    }
    // Beat 3 Finisher: Full-Body Sunforged Great-Crusher Cleave
    return {
      windEnd: 0.28,
      strikeEnd: 0.68,
      windAngleDelta: -2.35,
      strikeAngleDelta: 2.02,
      windBackDist: 6.5,
      strikeFwdDist: 18.0,
      windUpLift: 9.5,
      strikeDrop: 3.5,
      windPerp: -4.0,
      strikePerp: 5.5,
      windTorsoLean: -0.24,
      strikeTorsoLean: 0.34,
      windTwist: -0.85,
      strikeTwist: 1.1,
      lungeStep: 9.5,
      braceRecoil: 3.2,
      offHandFwd: 8.5,
      offHandPerp: -6.0,
      slashStyle: 'wide_arc',
      reverseArc: false,
      radiusScale: 1.6,
      arcSpan: 3.25,
    };
  }

  if (style === 'war_axe') {
    if (step === 0) {
      // Beat 1: Savage Diagonal Great-Chop
      return {
        windEnd: 0.21,
        strikeEnd: 0.6,
        windAngleDelta: -1.88 * swingAmp,
        strikeAngleDelta: 1.65 * swingAmp,
        windBackDist: 5.5,
        strikeFwdDist: 17.0,
        windUpLift: 8.0,
        strikeDrop: 3.0,
        windPerp: -6.0,
        strikePerp: 6.5,
        windTorsoLean: -0.21,
        strikeTorsoLean: 0.31,
        windTwist: -0.88,
        strikeTwist: 1.02,
        lungeStep: 7.8,
        braceRecoil: 2.8,
        offHandFwd: -4.0,
        offHandPerp: 4.5,
        slashStyle: 'heavy_chop',
        reverseArc: false,
        radiusScale: 1.42,
        arcSpan: 2.65,
      };
    }
    if (step === 1) {
      // Beat 2: Sweeping Reverse Executioner Hook
      return {
        windEnd: 0.19,
        strikeEnd: 0.58,
        windAngleDelta: 1.85 * swingAmp,
        strikeAngleDelta: -1.72 * swingAmp,
        windBackDist: 4.0,
        strikeFwdDist: 17.5,
        windUpLift: 1.5,
        strikeDrop: -1.5,
        windPerp: 8.5,
        strikePerp: -8.0,
        windTorsoLean: -0.15,
        strikeTorsoLean: 0.29,
        windTwist: 0.94,
        strikeTwist: -1.04,
        lungeStep: 8.4,
        braceRecoil: 2.6,
        offHandFwd: 8.0,
        offHandPerp: -6.5,
        slashStyle: 'heavy_chop',
        reverseArc: true,
        radiusScale: 1.46,
        arcSpan: 2.75,
      };
    }
    // Beat 3 Finisher: Leaping Executioner Wide Cleaver
    return {
      windEnd: 0.28,
      strikeEnd: 0.66,
      windAngleDelta: -2.28 * swingAmp,
      strikeAngleDelta: 1.86 * swingAmp,
      windBackDist: 7.0,
      strikeFwdDist: 19.0,
      windUpLift: 11.0,
      strikeDrop: 4.5,
      windPerp: -3.5,
      strikePerp: 4.5,
      windTorsoLean: -0.26,
      strikeTorsoLean: 0.36,
      windTwist: -0.78,
      strikeTwist: 1.12,
      lungeStep: 10.2,
      braceRecoil: 3.4,
      offHandFwd: 9.0,
      offHandPerp: 2.5,
      slashStyle: 'heavy_chop',
      reverseArc: false,
      radiusScale: 1.62,
      arcSpan: 2.95,
    };
  }

  if (style === 'flail') {
    if (step === 0) {
      // Beat 1: Centrifugal Momentum Forehand Whip-Swing
      return {
        windEnd: 0.21,
        strikeEnd: 0.62,
        windAngleDelta: -2.1 * swingAmp,
        strikeAngleDelta: 1.92 * swingAmp,
        windBackDist: 5.0,
        strikeFwdDist: 15.5,
        windUpLift: 4.0,
        strikeDrop: 1.5,
        windPerp: -8.0,
        strikePerp: 8.5,
        windTorsoLean: -0.18,
        strikeTorsoLean: 0.28,
        windTwist: -0.98,
        strikeTwist: 1.04,
        lungeStep: 7.2,
        braceRecoil: 2.5,
        offHandFwd: 6.0,
        offHandPerp: -5.5,
        slashStyle: 'whip_arc',
        reverseArc: false,
        radiusScale: 1.38,
        arcSpan: 2.9,
      };
    }
    if (step === 1) {
      // Beat 2: Momentum Reverse Back-Whip Swing
      return {
        windEnd: 0.19,
        strikeEnd: 0.6,
        windAngleDelta: 2.05 * swingAmp,
        strikeAngleDelta: -1.92 * swingAmp,
        windBackDist: 3.5,
        strikeFwdDist: 16.0,
        windUpLift: 3.0,
        strikeDrop: 1.0,
        windPerp: 8.5,
        strikePerp: -8.5,
        windTorsoLean: -0.15,
        strikeTorsoLean: 0.29,
        windTwist: 0.98,
        strikeTwist: -1.04,
        lungeStep: 7.8,
        braceRecoil: 2.4,
        offHandFwd: 7.0,
        offHandPerp: -4.5,
        slashStyle: 'whip_arc',
        reverseArc: true,
        radiusScale: 1.42,
        arcSpan: 2.95,
      };
    }
    // Beat 3 Finisher: Overhead Centrifugal Whirl into Downward Stormbreaker Slam
    return {
      windEnd: 0.28,
      strikeEnd: 0.68,
      windAngleDelta: -2.3 * swingAmp,
      strikeAngleDelta: 0.32 * swingAmp,
      windBackDist: 5.5,
      strikeFwdDist: 18.0,
      windUpLift: 11.0,
      strikeDrop: 5.0,
      windPerp: -3.0,
      strikePerp: 0,
      windTorsoLean: -0.25,
      strikeTorsoLean: 0.34,
      windTwist: -0.75,
      strikeTwist: 0.95,
      lungeStep: 9.2,
      braceRecoil: 3.0,
      offHandFwd: 8.5,
      offHandPerp: -6.5,
      slashStyle: 'overhead_slam',
      reverseArc: false,
      radiusScale: 1.54,
      arcSpan: 2.8,
    };
  }

  if (style === 'dawn_mace') {
    if (step === 0) {
      // Beat 1: Focused Consecrated Mace Smite (compact forward holy crush, not sword slash)
      return {
        windEnd: 0.24,
        strikeEnd: 0.63,
        windAngleDelta: -1.68 * swingAmp,
        strikeAngleDelta: 0.68 * swingAmp,
        windBackDist: 5.5,
        strikeFwdDist: 16.5,
        windUpLift: 9.0,
        strikeDrop: 3.0,
        windPerp: -3.5,
        strikePerp: 3.0,
        windTorsoLean: -0.18,
        strikeTorsoLean: 0.28,
        windTwist: -0.68,
        strikeTwist: 0.85,
        lungeStep: 6.8,
        braceRecoil: 2.4,
        offHandFwd: 6.5,
        offHandPerp: -5.5,
        slashStyle: 'dawn_smite',
        reverseArc: false,
        radiusScale: 1.32,
        arcSpan: 2.15,
      };
    }
    if (step === 1) {
      // Beat 2: Shield-Reliquary Brace into Backhand Sun-Cross Strike
      return {
        windEnd: 0.21,
        strikeEnd: 0.61,
        windAngleDelta: 1.55 * swingAmp,
        strikeAngleDelta: -1.12 * swingAmp,
        windBackDist: 4.0,
        strikeFwdDist: 16.0,
        windUpLift: 3.5,
        strikeDrop: 0.5,
        windPerp: 6.0,
        strikePerp: -4.5,
        windTorsoLean: -0.14,
        strikeTorsoLean: 0.27,
        windTwist: 0.78,
        strikeTwist: -0.84,
        lungeStep: 7.4,
        braceRecoil: 2.2,
        offHandFwd: 10.5,
        offHandPerp: -4.0,
        slashStyle: 'dawn_smite',
        reverseArc: true,
        radiusScale: 1.36,
        arcSpan: 2.25,
      };
    }
    // Beat 3 Finisher: Soaring Vertical Sanctuary Hammer Drop
    return {
      windEnd: 0.26,
      strikeEnd: 0.67,
      windAngleDelta: -2.22 * swingAmp,
      strikeAngleDelta: 0.26 * swingAmp,
      windBackDist: 5.0,
      strikeFwdDist: 18.0,
      windUpLift: 11.5,
      strikeDrop: 4.5,
      windPerp: -2.5,
      strikePerp: 0,
      windTorsoLean: -0.24,
      strikeTorsoLean: 0.34,
      windTwist: -0.64,
      strikeTwist: 0.88,
      lungeStep: 8.8,
      braceRecoil: 2.9,
      offHandFwd: 8.5,
      offHandPerp: -4.5,
      slashStyle: 'dawn_smite',
      reverseArc: false,
      radiusScale: 1.56,
      arcSpan: 2.45,
    };
  }

  if (style === 'solaris_censer') {
    if (step === 0) {
      // Beat 1: Pendulum Thurible Wide Forehand Incense Arc
      return {
        windEnd: 0.22,
        strikeEnd: 0.64,
        windAngleDelta: -1.98 * swingAmp,
        strikeAngleDelta: 1.82 * swingAmp,
        windBackDist: 4.5,
        strikeFwdDist: 15.5,
        windUpLift: 3.0,
        strikeDrop: 1.0,
        windPerp: -7.5,
        strikePerp: 7.5,
        windTorsoLean: -0.16,
        strikeTorsoLean: 0.25,
        windTwist: -0.9,
        strikeTwist: 0.96,
        lungeStep: 6.8,
        braceRecoil: 2.2,
        offHandFwd: 6.0,
        offHandPerp: -5.5,
        slashStyle: 'censer_arc',
        reverseArc: false,
        radiusScale: 1.38,
        arcSpan: 2.85,
      };
    }
    if (step === 1) {
      // Beat 2: Reverse Incense Return Whip
      return {
        windEnd: 0.2,
        strikeEnd: 0.62,
        windAngleDelta: 1.92 * swingAmp,
        strikeAngleDelta: -1.85 * swingAmp,
        windBackDist: 3.5,
        strikeFwdDist: 15.5,
        windUpLift: 2.5,
        strikeDrop: 0.5,
        windPerp: 8.0,
        strikePerp: -8.0,
        windTorsoLean: -0.14,
        strikeTorsoLean: 0.26,
        windTwist: 0.92,
        strikeTwist: -0.98,
        lungeStep: 7.2,
        braceRecoil: 2.1,
        offHandFwd: 7.0,
        offHandPerp: -4.5,
        slashStyle: 'censer_arc',
        reverseArc: true,
        radiusScale: 1.42,
        arcSpan: 2.9,
      };
    }
    // Beat 3 Finisher: Overhead Censer Benediction Arc
    return {
      windEnd: 0.27,
      strikeEnd: 0.67,
      windAngleDelta: -2.25 * swingAmp,
      strikeAngleDelta: 1.75 * swingAmp,
      windBackDist: 5.5,
      strikeFwdDist: 17.0,
      windUpLift: 9.5,
      strikeDrop: 3.0,
      windPerp: -4.0,
      strikePerp: 4.5,
      windTorsoLean: -0.22,
      strikeTorsoLean: 0.31,
      windTwist: -0.78,
      strikeTwist: 1.02,
      lungeStep: 8.6,
      braceRecoil: 2.8,
      offHandFwd: 8.5,
      offHandPerp: -4.5,
      slashStyle: 'censer_arc',
      reverseArc: false,
      radiusScale: 1.54,
      arcSpan: 3.15,
    };
  }

  if (style === 'seraphim_crozier') {
    if (step === 0) {
      // Beat 1: Ceremonial Choir Crook Halo Cast
      return {
        windEnd: 0.22,
        strikeEnd: 0.63,
        windAngleDelta: -1.45 * swingAmp,
        strikeAngleDelta: 0.88 * swingAmp,
        windBackDist: 4.5,
        strikeFwdDist: 16.0,
        windUpLift: 5.5,
        strikeDrop: 1.0,
        windPerp: -5.0,
        strikePerp: 4.5,
        windTorsoLean: -0.16,
        strikeTorsoLean: 0.26,
        windTwist: -0.76,
        strikeTwist: 0.84,
        lungeStep: 7.0,
        braceRecoil: 2.2,
        offHandFwd: 7.5,
        offHandPerp: -5.0,
        slashStyle: 'crook_halo',
        reverseArc: false,
        radiusScale: 1.4,
        arcSpan: 2.35,
      };
    }
    if (step === 1) {
      // Beat 2: Reverse Golden Halo Wing Sweep
      return {
        windEnd: 0.2,
        strikeEnd: 0.61,
        windAngleDelta: 1.42 * swingAmp,
        strikeAngleDelta: -0.92 * swingAmp,
        windBackDist: 4.0,
        strikeFwdDist: 16.0,
        windUpLift: 4.5,
        strikeDrop: 0,
        windPerp: 5.5,
        strikePerp: -5.0,
        windTorsoLean: -0.14,
        strikeTorsoLean: 0.27,
        windTwist: 0.78,
        strikeTwist: -0.84,
        lungeStep: 7.4,
        braceRecoil: 2.2,
        offHandFwd: 8.5,
        offHandPerp: -4.5,
        slashStyle: 'crook_halo',
        reverseArc: true,
        radiusScale: 1.42,
        arcSpan: 2.4,
      };
    }
    // Beat 3 Finisher: Raised Seraphic Crook Vertical Judgment Thrust/Plant
    return {
      windEnd: 0.27,
      strikeEnd: 0.66,
      windAngleDelta: -0.82 * swingAmp,
      strikeAngleDelta: 0.22 * swingAmp,
      windBackDist: 3.5,
      strikeFwdDist: 17.5,
      windUpLift: 10.5,
      strikeDrop: 2.5,
      windPerp: -1.5,
      strikePerp: 0,
      windTorsoLean: -0.2,
      strikeTorsoLean: 0.28,
      windTwist: -0.58,
      strikeTwist: 0.78,
      lungeStep: 8.6,
      braceRecoil: 2.8,
      offHandFwd: 9.0,
      offHandPerp: -4.5,
      slashStyle: 'crook_plant',
      reverseArc: false,
      radiusScale: 1.54,
      arcSpan: 3.1,
    };
  }

  const isHolyPalm = style === 'unarmed_cleric';
  const unarmedSlashStyle: HeroSlashStyle = isHolyPalm ? 'holy_palm' : 'punch_jab';

  // Unarmed combos (Vanguard / Ranger punch_jab vs Cleric holy_palm)
  if (step === 0) {
    return {
      windEnd: 0.19,
      strikeEnd: 0.58,
      windAngleDelta: (isHolyPalm ? -0.85 : -1.05) * swingAmp,
      strikeAngleDelta: (isHolyPalm ? 0.22 : 0.42) * swingAmp,
      windBackDist: 6.5,
      strikeFwdDist: 18.0,
      windUpLift: isHolyPalm ? 3.0 : 1.5,
      strikeDrop: 0,
      windPerp: -5.5,
      strikePerp: isHolyPalm ? 2.5 : 4.0,
      windTorsoLean: -0.16,
      strikeTorsoLean: 0.27,
      windTwist: -0.88,
      strikeTwist: 1.0,
      lungeStep: 7.5,
      braceRecoil: 2.2,
      offHandFwd: isHolyPalm ? 4.0 : -4.0,
      offHandPerp: -5.0,
      slashStyle: unarmedSlashStyle,
      reverseArc: false,
      radiusScale: 1.24,
      arcSpan: isHolyPalm ? 1.9 : 2.35,
    };
  }
  if (step === 1) {
    return {
      windEnd: 0.19,
      strikeEnd: 0.58,
      windAngleDelta: (isHolyPalm ? 1.15 : 1.65) * swingAmp,
      strikeAngleDelta: (isHolyPalm ? -0.95 : -1.52) * swingAmp,
      windBackDist: 4.5,
      strikeFwdDist: 17.5,
      windUpLift: 2.0,
      strikeDrop: 0,
      windPerp: 7.0,
      strikePerp: -6.5,
      windTorsoLean: -0.14,
      strikeTorsoLean: 0.28,
      windTwist: 0.88,
      strikeTwist: -1.0,
      lungeStep: 8.2,
      braceRecoil: 2.2,
      offHandFwd: 11.5,
      offHandPerp: -3.0,
      slashStyle: unarmedSlashStyle,
      reverseArc: true,
      radiusScale: 1.28,
      arcSpan: isHolyPalm ? 2.05 : 2.55,
    };
  }
  return {
    windEnd: 0.25,
    strikeEnd: 0.64,
    windAngleDelta: (isHolyPalm ? -1.4 : -1.92) * swingAmp,
    strikeAngleDelta: (isHolyPalm ? 0.45 : 1.12) * swingAmp,
    windBackDist: 6.8,
    strikeFwdDist: 19.0,
    windUpLift: isHolyPalm ? 8.0 : 6.0,
    strikeDrop: isHolyPalm ? -1.0 : -2.0,
    windPerp: -5.0,
    strikePerp: isHolyPalm ? 2.0 : 5.0,
    windTorsoLean: -0.22,
    strikeTorsoLean: 0.32,
    windTwist: -0.82,
    strikeTwist: 1.06,
    lungeStep: 9.6,
    braceRecoil: 2.8,
    offHandFwd: 10.0,
    offHandPerp: -4.0,
    slashStyle: unarmedSlashStyle,
    reverseArc: false,
    radiusScale: 1.44,
    arcSpan: isHolyPalm ? 2.3 : 2.8,
  };
}

function computeShoulderWorld(
  torsoX: number,
  torsoY: number,
  torsoLean: number,
  localX: number,
  localY: number
): { x: number; y: number } {
  const c = Math.cos(torsoLean);
  const s = Math.sin(torsoLean);
  return {
    x: torsoX + localX * c - localY * s,
    y: torsoY + localX * s + localY * c,
  };
}

function clampHandToReach(
  shoulderX: number,
  shoulderY: number,
  handX: number,
  handY: number,
  maxReach: number
): { x: number; y: number; dx: number; dy: number } {
  const vx = handX - shoulderX;
  const vy = handY - shoulderY;
  const dist = Math.hypot(vx, vy);
  if (dist <= maxReach || dist < 0.001) {
    return { x: handX, y: handY, dx: 0, dy: 0 };
  }
  const scale = maxReach / dist;
  const nx = shoulderX + vx * scale;
  const ny = shoulderY + vy * scale;
  return { x: nx, y: ny, dx: nx - handX, dy: ny - handY };
}

function computeHeroCombatPoseInternal(input: HeroCombatPoseInput): HeroCombatPose {
  const {
    heroClass,
    weaponId,
    isAttacking,
    atkProgress,
    comboStep: rawComboStep,
    swingKind,
    swingAmp,
    eclipseChargeRatio,
    localAim,
    moving,
    isDashing,
    strideA,
    strideB,
    liftA,
    liftB,
    walkPhase,
    idleWave,
    bodyBob,
    headBob,
    now,
    pose,
  } = input;

  const style = resolveWeaponAnimStyle(heroClass, weaponId);
  const comboStep = ((rawComboStep % 3) + 3) % 3;
  const aimCos = Math.cos(localAim);
  const aimSin = Math.sin(localAim);
  // Keep vertical poses (N/S) immune to aimCos crossing 0.0 so limbs never snap/X-cross across the back;
  // lungeDirX fades smoothly to aimCos on N/S so heroes lunge along their aim rather than sideways.
  const aimDirX = pose.isPureVertical && Math.abs(aimCos) < 0.4 ? 1 : aimCos >= 0 ? 1 : -1;
  const lungeDirX = pose.isPureVertical ? aimCos : aimDirX;
  const lungeDirY = pose.isPureVertical ? aimSin : 0;
  // Smooth continuous orthogonal side basis relative to aim direction
  const perpX = -aimSin;
  const perpY = aimCos;

  const baseLegs = pose.isPureVertical
    ? {
        leadX: 1,
        leadY: 6 + strideA * 1.5,
        leadLift: liftA * 0.75,
        trailX: -5.5,
        trailY: 6 + strideB * 1.5,
        trailLift: liftB * 0.75,
      }
    : pose.isDiagonal
      ? {
          leadX: 1 + strideA * 2.2,
          leadY: 6 + strideA * 1.0,
          leadLift: liftA,
          trailX: -5.5 + strideB * 2.2,
          trailY: 6 + strideB * 1.0,
          trailLift: liftB,
        }
      : {
          leadX: 1 + strideA * 3.5,
          leadY: 6,
          leadLift: liftA,
          trailX: -6 + strideB * 3.5,
          trailY: 6,
          trailLift: liftB,
        };

  const moveLeanFactor = pose.isPureVertical ? 0 : pose.isDiagonal ? 0.55 : 1.0;
  let torsoLean = moving ? (isDashing ? 0.13 : 0.055) * moveLeanFactor : 0;
  let torsoX = 0;
  let torsoY = bodyBob;
  let twistYaw = moving ? strideA * 0.18 : idleWave * 0.04;
  let headX = 0;
  let headY = headBob;
  let headTilt = 0;

  let leadFootDX = 0;
  let leadFootDY = 0;
  let leadFootLift = 0;
  let trailFootDX = 0;
  let trailFootDY = 0;
  let trailFootLift = 0;
  const footStanceBlend = moving ? 0.36 : 1.0;
  const bodyLungeBlend = moving ? 0.65 : 1.0;
  const footLiftBlend = moving ? 0.55 : 1.0;

  // ============================================================================
  // 1. RANGER BOWS (Recurve / Galewind Twinbow / Eclipse Siege Longbow)
  // ============================================================================
  if (style === 'recurve_bow' || style === 'twinbow' || style === 'siege_longbow') {
    const isEclipse = style === 'siege_longbow';
    const isTwin = style === 'twinbow';
    const isCharging = isEclipse && eclipseChargeRatio > 0.01 && !isAttacking;
    const chargeRatio = isEclipse ? Math.max(0, Math.min(1, eclipseChargeRatio)) : 0;
    const isBack = pose.verticalPlane === 'back';

    const northLateralOffset = isBack && Math.abs(aimCos) < 0.45 ? 6.8 : 0;
    const baseBowX =
      northLateralOffset +
      aimCos * (isEclipse ? 8.4 : 7.6) +
      (moving && !pose.isPureVertical ? strideA * 0.8 : 0);
    const baseBowY = -1 + bodyBob + aimSin * 5.8;

    // Distinct idle / aiming bow cant per bow archetype & combo step
    const idleTiltOffset = isTwin
      ? (comboStep === 1 ? -0.22 : comboStep === 2 ? 0.14 : -0.1)
      : isEclipse
        ? 0.04
        : 0;
    const baseBowTilt =
      localAim + idleTiltOffset + (moving ? Math.sin(walkPhase) * 0.06 : idleWave * 0.03);

    let bowOffX = baseBowX;
    let bowOffY = baseBowY;
    let bowTilt = baseBowTilt;
    let drawPull = moving ? 0.4 : 0.15;
    let bowFlex = 0;
    let releaseTwang = 0;
    let showNockedArrow = true;
    let slashProg = -1;

    if (isCharging) {
      // Live hold-to-charge stance: anchor back foot, brace front knee, lean torso back & pull bowstring!
      const tension = easeOutCubic(chargeRatio);
      const braceStep = 3.8 * tension;
      leadFootDX = lungeDirX * braceStep;
      leadFootDY = 0.8 * tension + lungeDirY * 1.5 * tension;
      trailFootDX = -lungeDirX * 3.2 * tension;
      torsoX = -lungeDirX * 2.2 * tension;
      torsoY += 1.6 * tension - lungeDirY * 1.2 * tension;
      torsoLean -= lungeDirX * 0.11 * tension;
      twistYaw = -0.55 * tension;
      headX = lungeDirX * 0.8 * tension;
      headY += 1.2 * tension;
      headTilt = lungeDirX * 0.06 * tension;

      drawPull = 1.5 + tension * 6.2;
      bowFlex = tension * 1.35;
      const microTremor = tension > 0.85 ? Math.sin(now * 0.06) * 0.55 : 0;
      bowOffX = baseBowX + aimCos * (2.2 * tension) + microTremor * 0.4;
      bowOffY = baseBowY + aimSin * (2.0 * tension) - 0.8 * tension + microTremor * 0.3;
      bowTilt = localAim - 0.05 * tension;
    } else if (isAttacking) {
      // Weapon- and combo-step-specific bow draw -> snap release -> follow-through
      const isHeavyBow = isEclipse || swingKind !== 'primary';
      const drawPhaseEnd = isTwin ? 0.28 : isHeavyBow ? 0.36 : 0.33;
      const releasePhaseEnd = isTwin ? 0.62 : isHeavyBow ? 0.68 : 0.64;

      const cantStep =
        isTwin && swingKind === 'primary'
          ? comboStep === 0
            ? -0.24
            : comboStep === 1
              ? 0.26
              : -0.08
          : style === 'recurve_bow' && swingKind === 'primary'
            ? comboStep === 1
              ? 0.16
              : comboStep === 2
                ? -0.14
                : 0
            : 0;

      const drawReach = isEclipse ? 5.2 * swingAmp : isTwin ? 3.4 * swingAmp : 4.2 * swingAmp;
      const kickBack = isEclipse ? 4.8 * swingAmp : isTwin ? 2.6 * swingAmp : 3.4 * swingAmp;
      const stepBack = isTwin && comboStep === 1 ? -4.5 : isEclipse ? 5.4 : 3.8;

      const drawBowX = baseBowX + aimCos * drawReach;
      const drawBowY = baseBowY + aimSin * drawReach * 0.85 - (comboStep === 2 ? 1.8 : 0);
      const recoilBowX = baseBowX - aimCos * kickBack;
      const recoilBowY = baseBowY - aimSin * kickBack * 0.85 - (isEclipse ? 2.2 : 1.0);
      const drawTilt = localAim + cantStep - 0.08 * swingAmp;
      const recoilTilt = localAim + cantStep + (isEclipse ? 0.28 : 0.17) * swingAmp;

      const releaseTailEnd = Math.min(0.92, releasePhaseEnd + 0.24);
      if (atkProgress < drawPhaseEnd) {
        const t = windupCoilCurve(atkProgress / drawPhaseEnd);
        drawPull = t * (isEclipse ? 8.2 : isTwin ? 5.6 : 6.8);
        bowFlex = t * (isEclipse ? 1.4 : isTwin ? 0.9 : 1.05);
        bowTilt = lerp(baseBowTilt, drawTilt, t);
        bowOffX = lerp(baseBowX, drawBowX, t);
        bowOffY = lerp(baseBowY, drawBowY, t);

        torsoX = -lungeDirX * 2.6 * t;
        torsoY += (comboStep === 2 ? 1.9 : 1.1) * t - lungeDirY * 1.3 * t;
        torsoLean -= lungeDirX * 0.12 * swingAmp * t;
        twistYaw = -0.72 * t;
        leadFootDX = lungeDirX * stepBack * t;
        trailFootDX = -lungeDirX * 3.0 * t;
      } else if (atkProgress < releasePhaseEnd) {
        const rawT = (atkProgress - drawPhaseEnd) / (releasePhaseEnd - drawPhaseEnd);
        const t = whipStrikeCurve(rawT);
        const kick = Math.sin(rawT * Math.PI);
        slashProg = t * 0.72;
        drawPull = lerp(1.8, -2.0, easeOutCubic(Math.min(1, rawT * 1.5)));
        bowFlex = Math.max(0, 1 - rawT * 2.2) * 0.55;
        releaseTwang = Math.sin(rawT * Math.PI * 6) * (1 - rawT * 0.7) * (isEclipse ? 3.1 : 2.5);
        showNockedArrow = false;
        bowTilt = lerp(drawTilt, recoilTilt, easeOutCubic(Math.min(1, rawT * 1.35)));
        bowOffX = lerp(drawBowX, recoilBowX, kick);
        bowOffY = lerp(drawBowY, recoilBowY, kick);

        // Body snaps upright/back from recoil while front shoulder & foot absorb kick
        torsoX = lerp(-lungeDirX * 2.6, lungeDirX * (isTwin && comboStep === 1 ? -2.5 : 2.3), kick);
        torsoY += lungeDirY * 1.6 * kick;
        torsoLean += lungeDirX * (isEclipse ? -0.19 : 0.11) * kick;
        twistYaw = lerp(-0.72, 0.44, easeOutCubic(Math.min(1, rawT * 1.25)));
        headX = -lungeDirX * (isEclipse ? 1.9 : 1.0) * kick;
        leadFootDX = lungeDirX * (stepBack + (comboStep === 2 ? 2.1 : 0.6));
        leadFootLift = comboStep === 2 ? kick * 2.9 : 0;
        trailFootDX = -lungeDirX * (3.0 + kick * 1.7);
      } else {
        const rawFollow = (atkProgress - releasePhaseEnd) / (1 - releasePhaseEnd);
        const t = easeOutCubic(rawFollow);
        const settle = Math.sin(rawFollow * Math.PI) * (1 - rawFollow);
        if (atkProgress < releaseTailEnd) {
          slashProg = 0.72 + ((atkProgress - releasePhaseEnd) / (releaseTailEnd - releasePhaseEnd)) * 0.28;
        }
        drawPull = lerp(-0.4, 0.4, t);
        releaseTwang = Math.sin(rawFollow * Math.PI * 4) * Math.pow(1 - rawFollow, 1.8) * 1.1;
        bowTilt = lerp(recoilTilt, baseBowTilt, t) + settle * 0.08;
        bowOffX = lerp(recoilBowX, baseBowX, t);
        bowOffY = lerp(recoilBowY, baseBowY, t) - settle * 1.0;
        torsoX = lerp(lungeDirX * 1.5, 0, t);
        twistYaw = lerp(0.38, 0, t);
        leadFootDX = lerp(lungeDirX * stepBack, 0, t);
        trailFootDX = lerp(-lungeDirX * 2.6, 0, t);
      }
    }

    const blendedTorsoX = torsoX * bodyLungeBlend;
    const bowGripX = bowOffX + Math.cos(bowTilt) * 4.2;
    const bowGripY = bowOffY + Math.sin(bowTilt) * 4.2;
    const stringWorldX = bowOffX + Math.cos(bowTilt) * (1.2 - drawPull);
    const stringWorldY = bowOffY + Math.sin(bowTilt) * (1.2 - drawPull);
    const mainShoulder = computeShoulderWorld(
      blendedTorsoX,
      torsoY,
      torsoLean,
      5.4 + twistYaw * 1.6,
      -3.5
    );
    const offShoulder = computeShoulderWorld(
      blendedTorsoX,
      torsoY,
      torsoLean,
      -5.4 - twistYaw * 1.4,
      -3.5
    );

    const activelyDrawing = isCharging || isAttacking;
    const offRestX = -9.0 + (moving ? strideB * 1.3 : idleWave * 0.4);
    const offRestY = (isBack ? -1.2 : 1.2) + bodyBob;
    const rawBowHandX = bowOffX - aimCos * 5.2;
    const rawBowHandY = bowOffY - aimSin * 4.2 - 1.5;
    const bowReleaseBlend =
      isAttacking && atkProgress >= (isTwin ? 0.62 : isEclipse || swingKind !== 'primary' ? 0.68 : 0.64)
        ? easeOutCubic(
            (atkProgress - (isTwin ? 0.62 : isEclipse || swingKind !== 'primary' ? 0.68 : 0.64)) /
              (1 - (isTwin ? 0.62 : isEclipse || swingKind !== 'primary' ? 0.68 : 0.64))
          )
        : 0;
    const rawOffHandX = activelyDrawing
      ? showNockedArrow || isCharging
        ? stringWorldX
        : lerp(rawBowHandX, offRestX, bowReleaseBlend)
      : offRestX;
    const rawOffHandY = activelyDrawing
      ? showNockedArrow || isCharging
        ? stringWorldY
        : lerp(rawBowHandY, offRestY, bowReleaseBlend)
      : offRestY;

    const clampedMain = clampHandToReach(mainShoulder.x, mainShoulder.y, bowGripX, bowGripY, 14.5);
    const clampedOff = clampHandToReach(offShoulder.x, offShoulder.y, rawOffHandX, rawOffHandY, 14.5);

    return {
      style,
      comboStep,
      isCharging,
      chargeRatio,
      footwork: {
        leadX: baseLegs.leadX + leadFootDX * footStanceBlend,
        leadY: baseLegs.leadY + leadFootDY * footStanceBlend,
        leadLift: baseLegs.leadLift + leadFootLift * footLiftBlend,
        trailX: baseLegs.trailX + trailFootDX * footStanceBlend,
        trailY: baseLegs.trailY + trailFootDY * footStanceBlend,
        trailLift: baseLegs.trailLift + trailFootLift * footLiftBlend,
      },
      torso: {
        x: blendedTorsoX,
        y: torsoY,
        lean: torsoLean,
        twistYaw,
        shoulderShiftX: twistYaw * 3.0,
      },
      head: {
        x: headX + blendedTorsoX * 0.65,
        y: headY + (torsoY - bodyBob) * 0.75,
        tilt: headTilt,
      },
      mainArm: {
        shoulderX: mainShoulder.x,
        shoulderY: mainShoulder.y,
        handX: clampedMain.x,
        handY: clampedMain.y,
        elbowBias: 1,
      },
      offArm: {
        shoulderX: offShoulder.x,
        shoulderY: offShoulder.y,
        handX: clampedOff.x,
        handY: clampedOff.y,
        angle: bowTilt,
        elbowBias: -1,
      },
      weapon: {
        offX: bowOffX + clampedMain.dx,
        offY: bowOffY + clampedMain.dy,
        angle: bowTilt,
        drawPull,
        bowFlex,
        releaseTwang,
        showNockedArrow,
        chainSway: 0,
        chainExtend: 1,
        flareIntensity: isCharging ? 0.35 + chargeRatio * 0.85 : isAttacking ? 0.75 : 0,
      },
      slash: {
        progress: slashProg,
        reverse: comboStep === 1,
        style: 'arrow_release',
        radiusScale: (isEclipse ? 1.55 : isTwin ? 1.28 : 1.32) * (comboStep === 2 ? 1.15 : 1.0),
        arcSpan: 1.9,
        isFinisher: comboStep === 2 || swingKind !== 'primary',
        slamOffsetX: 0,
        slamOffsetY: 0,
      },
    };
  }

  // ============================================================================
  // 2. ARCANIST STAVES & SCEPTERS (Runebound Spire / Cinderflare / Chronostar)
  // ============================================================================
  if (
    style === 'spire_staff' ||
    style === 'cinder_rod' ||
    style === 'chrono_scepter' ||
    style === 'unarmed_arcanist'
  ) {
    const floatBob = moving ? bodyBob * 0.75 - 1 : idleWave * 1.4 - 0.8;
    torsoY = floatBob;
    headY = headBob * 0.9;
    const isBack = pose.verticalPlane === 'back';

    const staffSide = pose.isPureVertical
      ? aimCos < -0.4
        ? -12.2
        : 12.2
      : aimCos < -0.35
        ? -11.8
        : 11.8;

    const baseStaffAngle =
      (staffSide < 0 ? -0.22 : 0.22) +
      Math.sin(localAim) * 0.16 +
      (moving ? Math.sin(walkPhase) * 0.08 : Math.sin(now * 0.004) * 0.06);
    const baseStaffX = staffSide + (moving && !pose.isPureVertical ? strideA * 1.2 : 0);
    const baseStaffY = (isBack ? -1.8 : -0.6) + floatBob + (pose.isPureVertical ? aimSin * 1.2 : 0);

    let staffAngle = baseStaffAngle;
    let staffOffX = baseStaffX;
    let staffOffY = baseStaffY;
    let flareIntensity = 0;
    let offHandX = (staffSide >= 0 ? -1 : 1) * 11;
    let offHandY = (isBack ? -1.5 : -0.5) + floatBob + Math.sin(now * 0.007) * 1.5;
    let slashProg = -1;

    if (isAttacking) {
      const castDirAngle = localAim + Math.PI / 2;
      const angleDelta = Math.atan2(
        Math.sin(castDirAngle - baseStaffAngle),
        Math.cos(castDirAngle - baseStaffAngle)
      );

      // Unique spellcaster aiming & rune-weaving curves per catalyst & combo beat (points forward along aim, not melee clubs!)
      let windAngle = baseStaffAngle - (angleDelta >= 0 ? 0.28 : -0.28) * swingAmp;
      let castAngle = castDirAngle;
      let windX = baseStaffX - aimCos * 5.8 * swingAmp;
      let windY = baseStaffY - 3.6 - aimSin * 2.8;
      let castX = baseStaffX + aimCos * 12.2 * swingAmp;
      let castY = baseStaffY + aimSin * 9.8 * swingAmp;
      let stepFwd = 3.8;

      if (style === 'cinder_rod') {
        // Pyromancy catalyst: Beat 0 crisp wand flick point, Beat 1 low ember scoop -> aim point, Beat 2 overhead brazier convergence
        if (comboStep === 0) {
          windAngle = baseStaffAngle + 0.36;
          castAngle = castDirAngle - 0.14;
          windY = baseStaffY + 3.2;
          castY = baseStaffY + aimSin * 8.5 - 2.4;
        } else if (comboStep === 1) {
          windAngle = castDirAngle - 0.48;
          castAngle = castDirAngle + 0.22;
          windX = baseStaffX + perpX * -4.2 - aimCos * 4.5;
          castX = baseStaffX + aimCos * 11.5 + perpX * 4.0;
        } else {
          windAngle = -0.32 * aimDirX;
          castAngle = castDirAngle;
          windY = baseStaffY - 9.8;
          castX = baseStaffX + aimCos * 13.8 * swingAmp;
          castY = baseStaffY + aimSin * 10 + 1.0;
          stepFwd = 5.4;
        }
      } else if (style === 'chrono_scepter') {
        // Chronostar Scepter: Beat 0 precise astrolabe aim-thrust, Beat 1 dial rotation & double cast, Beat 2 elevated star convergence
        if (comboStep === 0) {
          windAngle = baseStaffAngle - 0.28;
          castAngle = castDirAngle;
          windX = baseStaffX - aimCos * 6.2;
          castX = baseStaffX + aimCos * 13.2 * swingAmp;
          castY = baseStaffY + aimSin * 10.5 * swingAmp;
        } else if (comboStep === 1) {
          windAngle = castDirAngle + 0.45;
          castAngle = castDirAngle - 0.24;
          windX = baseStaffX + perpX * 4.4;
          castX = baseStaffX + aimCos * 11.2 - perpX * 4.5;
        } else {
          windAngle = -0.22 * aimDirX;
          castAngle = castDirAngle + 0.08;
          windY = baseStaffY - 10.5;
          castY = baseStaffY + aimSin * 8.8 - 2.2;
          stepFwd = 5.0;
        }
      } else {
        // Runebound Spire & Unarmed: Beat 0 focused rune-point, Beat 1 off-hand seal weave cast, Beat 2 two-handed astral surge
        if (comboStep === 0) {
          windAngle = baseStaffAngle - 0.34 * aimDirX;
          castAngle = castDirAngle;
        } else if (comboStep === 1) {
          windAngle = castDirAngle + 0.42 * aimDirX;
          castAngle = castDirAngle - 0.18 * aimDirX;
          windX = baseStaffX + perpX * 4.0;
          castX = baseStaffX + aimCos * 11.5 - perpX * 4.0;
        } else {
          windAngle = -0.28 * aimDirX;
          castAngle = castDirAngle;
          windY = baseStaffY - 9.2;
          castX = baseStaffX + aimCos * 13.6 * swingAmp;
          stepFwd = 5.4;
        }
      }

      const baseOffSide = staffSide >= 0 ? -1 : 1;
      const baseOffX = baseOffSide * 11;
      const baseOffY = (isBack ? -1.5 : -0.5) + floatBob;

      const castTailEnd = 0.90;
      if (atkProgress < 0.26) {
        const t = windupCoilCurve(atkProgress / 0.26);
        staffAngle = lerp(baseStaffAngle, windAngle, t);
        staffOffX = lerp(baseStaffX, windX, t);
        staffOffY = lerp(baseStaffY, windY, t);
        flareIntensity = 0.85 * t;
        torsoX = -lungeDirX * 2.5 * t;
        torsoY -= lungeDirY * 1.5 * t;
        torsoLean -= lungeDirX * 0.13 * t;
        twistYaw = (comboStep === 1 ? 0.72 : -0.72) * t;
        leadFootDX = -lungeDirX * 2.2 * t;
        offHandX = lerp(baseOffX, aimCos * 3.0 + baseOffSide * 7.2, t);
        offHandY = lerp(baseOffY, -5.0 + floatBob, t);
      } else if (atkProgress < 0.64) {
        const rawT = (atkProgress - 0.26) / 0.38;
        const t = whipStrikeCurve(rawT);
        const thrustArc = Math.sin(rawT * Math.PI);
        slashProg = t * 0.72;
        staffAngle = lerp(windAngle, castAngle, t);
        staffOffX = lerp(windX, castX, t) + aimCos * thrustArc * 4.2;
        staffOffY = lerp(windY, castY, t) + aimSin * thrustArc * 3.2;
        flareIntensity = 0.85 + 0.7 * thrustArc;
        torsoX = lerp(-lungeDirX * 2.5, lungeDirX * 4.1, t);
        torsoY += lungeDirY * 2.5 * t;
        torsoLean += lungeDirX * 0.21 * swingAmp * thrustArc;
        twistYaw = lerp(comboStep === 1 ? 0.72 : -0.72, comboStep === 1 ? -0.82 : 0.82, t);
        leadFootDX = lungeDirX * stepFwd * Math.sin(t * Math.PI * 0.85);
        leadFootDY = lungeDirY * stepFwd * 0.65 * Math.sin(t * Math.PI * 0.85);
        leadFootLift = comboStep === 2 ? thrustArc * 3.3 : thrustArc * 1.9;
        trailFootDX = -lungeDirX * 2.5 * t;
        // Double-hand convergence on Beat 2 finisher, off-hand rune projection on Beats 0/1
        offHandX =
          comboStep === 2
            ? lerp(baseOffSide * 7.2, aimCos * 10.8, t)
            : lerp(baseOffSide * 7.2, aimCos * 9.0 + baseOffSide * 4.5, thrustArc);
        offHandY =
          comboStep === 2
            ? lerp(-5.0 + floatBob, aimSin * 5.8 + floatBob, t)
            : lerp(-5.0 + floatBob, -6.5 + floatBob + aimSin * 3.8, thrustArc);
      } else {
        const rawFollow = (atkProgress - 0.64) / 0.36;
        const t = easeOutCubic(rawFollow);
        const settle = Math.sin(rawFollow * Math.PI) * (1 - rawFollow);
        if (atkProgress < castTailEnd) {
          slashProg = 0.72 + ((atkProgress - 0.64) / (castTailEnd - 0.64)) * 0.28;
        }
        staffAngle = lerp(castAngle, baseStaffAngle, t) + settle * 0.1 * aimDirX;
        staffOffX = lerp(castX, baseStaffX, t) + aimCos * settle * 1.6;
        staffOffY = lerp(castY, baseStaffY, t) - settle * 1.4;
        flareIntensity = Math.max(0, 0.82 * Math.pow(1 - rawFollow, 1.4));
        torsoX = lerp(lungeDirX * 2.1, 0, t);
        twistYaw = lerp(comboStep === 1 ? -0.52 : 0.52, 0, t);
        leadFootDX = lerp(lungeDirX * stepFwd * 0.65, 0, t);
        offHandX = lerp(aimCos * 7.2 + baseOffSide * 4, baseOffX, t);
        offHandY = lerp(-3.2 + floatBob, baseOffY, t);
      }
    }

    const blendedTorsoX = torsoX * bodyLungeBlend;
    const mainSideSign = staffSide >= 0 ? 1 : -1;
    const mainShoulder = computeShoulderWorld(
      blendedTorsoX,
      torsoY,
      torsoLean,
      mainSideSign * (5.2 + twistYaw * 1.4),
      -3.8
    );
    const offShoulder = computeShoulderWorld(
      blendedTorsoX,
      torsoY,
      torsoLean,
      -mainSideSign * (5.2 + twistYaw * 1.4),
      -3.8
    );

    const clampedMain = clampHandToReach(mainShoulder.x, mainShoulder.y, staffOffX, staffOffY, 14.5);
    const clampedOff = clampHandToReach(offShoulder.x, offShoulder.y, offHandX, offHandY, 14.5);

    return {
      style,
      comboStep,
      isCharging: false,
      chargeRatio: 0,
      footwork: {
        leadX: baseLegs.leadX + leadFootDX * footStanceBlend,
        leadY: baseLegs.leadY + floatBob - bodyBob + leadFootDY * footStanceBlend,
        leadLift: baseLegs.leadLift * 0.6 + leadFootLift * footLiftBlend,
        trailX: baseLegs.trailX + trailFootDX * footStanceBlend,
        trailY: baseLegs.trailY + floatBob - bodyBob + trailFootDY * footStanceBlend,
        trailLift: baseLegs.trailLift * 0.6 + trailFootLift * footLiftBlend,
      },
      torso: {
        x: blendedTorsoX,
        y: torsoY,
        lean: torsoLean,
        twistYaw,
        shoulderShiftX: twistYaw * 2.6,
      },
      head: {
        x: blendedTorsoX * 0.55,
        y: headY,
        tilt: -torsoLean * 0.35,
      },
      mainArm: {
        shoulderX: mainShoulder.x,
        shoulderY: mainShoulder.y,
        handX: clampedMain.x,
        handY: clampedMain.y,
        elbowBias: mainSideSign,
      },
      offArm: {
        shoulderX: offShoulder.x,
        shoulderY: offShoulder.y,
        handX: clampedOff.x,
        handY: clampedOff.y,
        angle: 0,
        elbowBias: -mainSideSign,
      },
      weapon: {
        offX: clampedMain.x,
        offY: clampedMain.y,
        angle: staffAngle,
        drawPull: 0,
        bowFlex: 0,
        releaseTwang: 0,
        showNockedArrow: false,
        chainSway: 0,
        chainExtend: 1,
        flareIntensity,
      },
      slash: {
        progress: slashProg,
        reverse: comboStep === 1,
        style: 'cast_burst',
        radiusScale: comboStep === 2 ? 1.56 : 1.32,
        arcSpan: 2.55,
        isFinisher: comboStep === 2 || swingKind !== 'primary',
        slamOffsetX: 0,
        slamOffsetY: 0,
      },
    };
  }

  // ============================================================================
  // 3. MELEE / HYBRID WEAPONS (Vanguard & Cleric & Ranger Unarmed)
  // ============================================================================
  const isBack = pose.verticalPlane === 'back';
  const aimingStronglyBack = !pose.isPureVertical && aimCos < -0.35;

  const baseWeaponAngle = aimingStronglyBack
    ? localAim + Math.PI / 2 + 0.3
    : moving
      ? 0.4 + aimSin * 0.2 + Math.sin(walkPhase) * 0.14
      : 0.34 + aimSin * 0.2 + idleWave * 0.06;
  const baseWeaponX = pose.isPureVertical
    ? (isBack ? 11.6 : 10.8) + (moving ? strideA * 0.9 : 0)
    : aimingStronglyBack
      ? aimCos * 10.5
      : moving
        ? 9.8 + strideA * 1.4
        : 10.5;
  const baseWeaponY =
    (isBack ? -1.4 : 1.0) + bodyBob + (pose.isPureVertical ? aimSin * 1.2 : aimSin * 2.2);

  let weaponAngle = baseWeaponAngle;
  let weaponOffX = baseWeaponX;
  let weaponOffY = baseWeaponY;
  let offHandX = pose.isPureVertical
    ? (isBack ? -11.4 : -10.5) + (moving ? strideB * 0.9 : 0)
    : -10.2 + (moving ? strideB * 1.4 : idleWave * 0.5);
  let offHandY = (isBack ? -1.4 : 1.0) + bodyBob;
  let offAngle = moving ? strideB * 0.08 : 0;
  let chainSway = 0.14 + Math.sin(now * 0.008) * 0.2;
  let chainExtend = 1;
  let slashProg = -1;

  const curve = getMeleeCurveSpec(style, comboStep, swingKind, swingAmp);
  const targetRot = localAim + Math.PI / 2;

  if (isAttacking) {
    const windAngle = targetRot + curve.windAngleDelta;
    const strikeAngle = targetRot + curve.strikeAngleDelta;

    const windX = aimCos * (4.5 - curve.windBackDist) + perpX * curve.windPerp;
    const windY = aimSin * (3.5 - curve.windBackDist) + perpY * curve.windPerp - curve.windUpLift + bodyBob;

    const strikeX = aimCos * (curve.strikeFwdDist + (swingAmp - 1) * 3.5) + perpX * curve.strikePerp;
    const strikeY =
      aimSin * (curve.strikeFwdDist * 0.8 + (swingAmp - 1) * 2.5) +
      perpY * curve.strikePerp +
      curve.strikeDrop +
      bodyBob;

    const offBaseX = offHandX;
    const offBaseY = offHandY;
    // Keep off-arm windup on the left/off-hand (-X) side so it never flips across the spine
    const offWindX = -9.2 - Math.max(0, aimCos) * 1.8;
    const offWindY = (isBack ? -2.8 : -1.5) + bodyBob;
    const rawOffStrikeX = aimCos * curve.offHandFwd + perpX * curve.offHandPerp;
    // Prevent shield/off-arm from crossing awkwardly over the front chest in pure-South unless unarmed combo jab
    const offStrikeX =
      pose.isPureVertical && pose.verticalPlane === 'front' && style !== 'unarmed_vanguard' && style !== 'unarmed_ranger' && style !== 'unarmed_cleric'
        ? Math.min(-3.0, rawOffStrikeX)
        : rawOffStrikeX;
    const offStrikeY = aimSin * (curve.offHandFwd * 0.7) + perpY * curve.offHandPerp + bodyBob - 1.5;

    const slashFadeEnd = Math.min(0.92, curve.strikeEnd + 0.24);
    if (atkProgress < curve.windEnd) {
      const t = windupCoilCurve(atkProgress / curve.windEnd);
      weaponAngle = lerp(baseWeaponAngle, windAngle, t);
      weaponOffX = lerp(baseWeaponX, windX, t);
      weaponOffY = lerp(baseWeaponY, windY, t);

      torsoX = -lungeDirX * 3.2 * t;
      torsoY = bodyBob + 1.6 * t - lungeDirY * 1.7 * t;
      torsoLean += curve.windTorsoLean * lungeDirX * t;
      twistYaw = curve.windTwist * t;
      headX = lungeDirX * 0.9 * t;
      headY = headBob + 1.3 * t;
      headTilt = -curve.windTorsoLean * 0.5 * lungeDirX * t;

      leadFootDX = -lungeDirX * 2.5 * t;
      leadFootDY = -lungeDirY * 1.7 * t;
      leadFootLift = comboStep === 2 ? 3.0 * t : 1.3 * t;
      trailFootDX = -lungeDirX * curve.braceRecoil * 0.68 * t;

      offHandX = lerp(offBaseX, offWindX, t);
      offHandY = lerp(offBaseY, offWindY, t);
      offAngle = -0.27 * t;
      chainSway = (curve.reverseArc ? -0.62 : 0.62) * t;
      chainExtend = 1 + 0.28 * t;
    } else if (atkProgress < curve.strikeEnd) {
      const rawT = (atkProgress - curve.windEnd) / (curve.strikeEnd - curve.windEnd);
      const t = whipStrikeCurve(rawT);
      const peakImpulse = Math.sin(rawT * Math.PI);
      const arcSweepDir = curve.reverseArc ? -1 : 1;
      slashProg = t * 0.72;

      weaponAngle = lerp(windAngle, strikeAngle, t);
      // Push weapon hand out along a curved forward arc rather than a vertical up-down chop
      weaponOffX =
        lerp(windX, strikeX, t) +
        aimCos * peakImpulse * 6.5 * swingAmp +
        perpX * peakImpulse * arcSweepDir * 2.8;
      weaponOffY =
        lerp(windY, strikeY, t) +
        aimSin * peakImpulse * 5.2 * swingAmp +
        perpY * peakImpulse * arcSweepDir * 2.2 -
        (curve.slashStyle === 'overhead_slam' ? peakImpulse * 6.4 : 0);

      torsoX = lerp(-lungeDirX * 3.2, lungeDirX * 5.4 * swingAmp, t);
      torsoY =
        bodyBob +
        (curve.slashStyle === 'overhead_slam' ? easeInQuad(rawT) * 3.1 : -peakImpulse * 1.5) +
        lungeDirY * 3.1 * t;
      torsoLean += lerp(curve.windTorsoLean, curve.strikeTorsoLean, t) * lungeDirX;
      twistYaw = lerp(curve.windTwist, curve.strikeTwist, t);
      headX = lungeDirX * 2.5 * t;
      headY = headBob + (torsoY - bodyBob) * 0.8;
      headTilt = -lerp(curve.windTorsoLean, curve.strikeTorsoLean, t) * 0.46 * lungeDirX;

      leadFootDX = lungeDirX * curve.lungeStep * t;
      leadFootDY = 1.25 * peakImpulse + lungeDirY * curve.lungeStep * 0.65 * t;
      leadFootLift = peakImpulse * (comboStep === 2 ? 4.0 : 2.1);
      trailFootDX = -lungeDirX * curve.braceRecoil * t;
      trailFootLift = t > 0.45 ? (t - 0.45) * 2.9 : 0;

      offHandX = lerp(offWindX, offStrikeX, t);
      offHandY = lerp(offWindY, offStrikeY, t);
      offAngle = (swingKind === 'tactical' ? -0.44 : -0.32) * peakImpulse;
      chainSway = (curve.reverseArc ? 0.9 : -0.9) * peakImpulse + 0.36;
      chainExtend = 1 + 0.76 * peakImpulse;
    } else {
      const rawFollow = (atkProgress - curve.strikeEnd) / (1 - curve.strikeEnd);
      const t = easeOutCubic(rawFollow);
      const settle = Math.sin(rawFollow * Math.PI) * (1 - rawFollow);
      const overshootDir = curve.reverseArc ? -1 : 1;
      if (atkProgress < slashFadeEnd) {
        slashProg = 0.72 + ((atkProgress - curve.strikeEnd) / (slashFadeEnd - curve.strikeEnd)) * 0.28;
      }

      weaponAngle = lerp(strikeAngle, baseWeaponAngle, t) + overshootDir * settle * 0.19;
      weaponOffX = lerp(strikeX, baseWeaponX, t) + perpX * overshootDir * settle * 1.8;
      weaponOffY = lerp(strikeY, baseWeaponY, t) + perpY * overshootDir * settle * 1.4;

      torsoX = lerp(lungeDirX * 4.6, 0, t);
      torsoY = bodyBob + lerp(1.3 + lungeDirY * 2.5, 0, t);
      torsoLean += lerp(curve.strikeTorsoLean * 0.78, 0, t) * lungeDirX;
      twistYaw = lerp(curve.strikeTwist, 0, t);
      headX = lerp(lungeDirX * 2.0, 0, t);
      headY = headBob;

      leadFootDX = lerp(lungeDirX * curve.lungeStep, 0, t);
      leadFootDY = lerp(lungeDirY * curve.lungeStep * 0.55, 0, t);
      trailFootDX = lerp(-lungeDirX * curve.braceRecoil, 0, t);

      offHandX = lerp(offStrikeX, offBaseX, t);
      offHandY = lerp(offStrikeY, offBaseY, t);
      offAngle = lerp(-0.16, 0, t);
      chainSway = lerp(0.36, 0.14, t) + overshootDir * settle * 0.28;
      chainExtend = lerp(1.3, 1, t);
    }
  }

  // Keep shoulders anchored to torso translation & lean so arms never detach or X-cross!
  const blendedTorsoX = torsoX * bodyLungeBlend;
  const clampedShoulderTwist = Math.max(-2.1, Math.min(2.1, twistYaw * 1.35));
  const mainShoulder = computeShoulderWorld(
    blendedTorsoX,
    torsoY,
    torsoLean,
    5.8 + clampedShoulderTwist,
    -3.5
  );
  const offShoulder = computeShoulderWorld(
    blendedTorsoX,
    torsoY,
    torsoLean,
    -5.8 - clampedShoulderTwist * 0.9,
    -3.5
  );

  const clampedMain = clampHandToReach(mainShoulder.x, mainShoulder.y, weaponOffX, weaponOffY, 14.5);
  const clampedOff = clampHandToReach(offShoulder.x, offShoulder.y, offHandX, offHandY, 14.5);

  return {
    style,
    comboStep,
    isCharging: false,
    chargeRatio: 0,
    footwork: {
      leadX: baseLegs.leadX + leadFootDX * footStanceBlend,
      leadY: baseLegs.leadY + leadFootDY * footStanceBlend,
      leadLift: baseLegs.leadLift + leadFootLift * footLiftBlend,
      trailX: baseLegs.trailX + trailFootDX * footStanceBlend,
      trailY: baseLegs.trailY + trailFootDY * footStanceBlend,
      trailLift: baseLegs.trailLift + trailFootLift * footLiftBlend,
    },
    torso: {
      x: blendedTorsoX,
      y: torsoY,
      lean: torsoLean,
      twistYaw,
      shoulderShiftX: twistYaw * 3.2,
    },
    head: {
      x: headX + blendedTorsoX * 0.6,
      y: headY + (torsoY - bodyBob) * 0.75,
      tilt: headTilt,
    },
    mainArm: {
      shoulderX: mainShoulder.x,
      shoulderY: mainShoulder.y,
      handX: clampedMain.x,
      handY: clampedMain.y,
      elbowBias: curve.reverseArc ? -1 : 1,
    },
    offArm: {
      shoulderX: offShoulder.x,
      shoulderY: offShoulder.y,
      handX: clampedOff.x,
      handY: clampedOff.y,
      angle: offAngle,
      elbowBias: -1,
    },
    weapon: {
      offX: clampedMain.x,
      offY: clampedMain.y,
      angle: weaponAngle,
      drawPull: 0,
      bowFlex: 0,
      releaseTwang: 0,
      showNockedArrow: false,
      chainSway,
      chainExtend,
      flareIntensity: slashProg >= 0 ? Math.sin(slashProg * Math.PI) : 0,
    },
    slash: {
      progress: slashProg,
      reverse: curve.reverseArc,
      style: curve.slashStyle,
      radiusScale: curve.radiusScale,
      arcSpan: curve.arcSpan,
      isFinisher: comboStep === 2 || swingKind !== 'primary',
      slamOffsetX: aimCos * 18,
      slamOffsetY: aimSin * 15 + 3 + bodyBob,
    },
  };
}

export function computeHeroCombatPose(input: HeroCombatPoseInput): HeroCombatPose {
  const result = computeHeroCombatPoseInternal(input);
  if (!input.hitStopActive) {
    return result;
  }
  const jit = input.impactJitter ?? 0;
  const aimCos = Math.cos(input.localAim);
  const aimSin = Math.sin(input.localAim);
  const step = ((input.comboStep % 3) + 3) % 3;
  const amp = (step === 2 ? 1.55 : 1.05) * jit;

  result.hitStopActive = true;
  result.weapon.offX += aimCos * amp * 0.85 - aimSin * amp * 0.45;
  result.weapon.offY += aimSin * amp * 0.85 + aimCos * amp * 0.45;
  result.mainArm.handX += aimCos * amp * 0.8 - aimSin * amp * 0.35;
  result.mainArm.handY += aimSin * amp * 0.8 + aimCos * amp * 0.35;
  result.torso.x += aimCos * amp * 0.45;
  result.weapon.flareIntensity = Math.max(result.weapon.flareIntensity, 1.0);
  return result;
}
