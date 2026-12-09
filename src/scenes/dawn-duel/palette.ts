import * as THREE from 'three';

/**
 * Phase 2 Color Script for "Dawn Street Duel":
 * Shadier, darker eclipse-dawn polar-opposite cinematography (7:1 contrast ratio).
 * - Deep brooding shadow fill (#0D101B / #161B2E) & thick moody fog (#2A2F42, density 0.028)
 * - Low slashing cold-amber dawn horizon slit (#D98A54 -> #121626 zenith)
 * - Mortal Warrior: matte obsidian armor (#101218 / #2B3242 / #E8B27A rim) + molten sparks (#FF9A3C / #FFE4A0)
 * - Phantom Antagonist: blinding alabaster white cloak (#F6F8FF / #B8CCE6 / #FFFFFF) + spectral cyan magic (#7CE8FF)
 */
export const DUEL_PALETTE = {
  // Brooding eclipse-dawn sky dome vertical gradient
  skyZenith: '#121626',
  skyMid: '#242A3E',
  skyHorizon: '#D98A54',
  sunGlow: '#F2B880',

  // Thick atmospheric depth fog & low slashing cold-amber shafts
  fogHex: '#181E30',
  fogDensity: 0.022,
  sunbeamHex: '#E8B27A',
  dustMoteHex: '#E8C59E',

  // High-contrast 7:1 lighting rig
  keyLightHex: '#E8B27A',
  rimLightHex: '#F0C088',
  ambientFillHex: '#0D101B',
  hemiSkyHex: '#353F5C',
  hemiGroundHex: '#0B0E18',

  // Wet dark basalt flagstones & moody shadowed architecture
  cobbleLit: '#222634',
  cobblePenumbra: '#151928',
  cobbleShadow: '#0A0D18',
  facadePlasterLit: '#46424B',
  facadePlasterPenumbra: '#26293B',
  facadePlasterShadow: '#0F1322',
  facadeTimberLit: '#241E24',
  facadeTimberShadow: '#0B0E18',
  roofSlateLit: '#1F2333',
  roofSlateShadow: '#0B0E18',
  ironLit: '#222632',
  ironShadow: '#0A0D16',
  lanternGlow: '#E89B54',

  // Damp curb foliage
  grassBase: '#101616',
  grassTip: '#344238',

  // Protagonist — Heavy Matte Obsidian Warrior (NO magic, pure mortal kinetic steel)
  armorBase: '#0E1017',
  armorLit: '#383C4C',
  armorPenumbra: '#1E2332',
  armorShadow: '#0A0D16',
  armorTrim: '#262D3E',
  armorRim: '#E8B27A',
  capeBase: '#0B0D15',
  capeShadow: '#080A12',
  sparkHot: '#FFE4A0',
  sparkMid: '#FF9A3C',
  sparkCool: '#D94B16',

  // Antagonist — Blinding Alabaster White Phantom & Cold Spectral Cyan Magic
  cloakBase: '#F6F8FF',
  cloakLit: '#FFFFFF',
  cloakPenumbra: '#D6E4F8',
  cloakShadow: '#9CB2D4',
  cloakRim: '#FFFFFF',
  hoodInterior: '#0E1222',
  magicCyan: '#6BE8FF',
  magicCore: '#E8FAFF',
} as const;

/**
 * Low slashing eclipse-dawn sun vector coming from the distant horizon slit down the street (-Z),
 * carving dramatic 7:1 silhouettes, wet flagstone specular streaks, and low golden-amber shafts.
 */
export const DUEL_SUN_DIR = new THREE.Vector3(0.28, 0.24, -0.93).normalize();
export const DUEL_RIM_DIR = new THREE.Vector3(-0.32, 0.38, -0.87).normalize();
