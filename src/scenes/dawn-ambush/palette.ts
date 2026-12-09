import * as THREE from 'three';

/**
 * Approved Phase 1 Color Script for "Dawn Street Ambush".
 * Bright, luminous golden-rose dawn with rich cool slate shadows (never pure #000000).
 */
export const DAWN_PALETTE = {
  // Sky dome vertical gradient
  skyZenith: '#1B2A4A',
  skyMid: '#C97B63',
  skyHorizon: '#FFE3B3',
  sunGlow: '#FFF4DA',

  // Atmospheric depth fog & light shafts
  fogHex: '#E9C7A8',
  fogDensity: 0.022,
  sunbeamHex: '#FFE8C2',
  dustMoteHex: '#FFF5E0',

  // Lighting rig
  keyLightHex: '#FFF1D6',
  rimLightHex: '#FFD08A',
  ambientFillHex: '#1E2235',
  hemiSkyHex: '#F3C79E',
  hemiGroundHex: '#282C3E',

  // Street & Architecture
  cobbleLit: '#7A6E67',
  cobblePenumbra: '#574E56',
  cobbleShadow: '#2A2C38',
  facadePlasterLit: '#B89C84',
  facadePlasterPenumbra: '#8D6E68',
  facadePlasterShadow: '#3D3746',
  facadeTimberLit: '#5A443A',
  facadeTimberPenumbra: '#4A3931',
  facadeTimberShadow: '#262230',
  roofSlateLit: '#464A5E',
  roofSlateShadow: '#222638',
  ironLit: '#3B3F4C',
  ironShadow: '#1D202C',
  lanternGlow: '#FFBE6B',

  // Curb Foliage
  grassBase: '#2D3B2C',
  grassTip: '#9DB06B',

  // Protagonist (Heavy Black Armored Warrior + Greatsword)
  armorBase: '#1F222D',
  armorLit: '#D4B89A',
  armorPenumbra: '#5B5970',
  armorShadow: '#181C2C',
  armorTrim: '#4E4B54',
  scarfBase: '#2B242B',
  scarfShadow: '#1A1826',
  bladeBase: '#6E7482',
  bladeEdge: '#C7CCD6',
  hiltGold: '#8F7249',
  leatherGrip: '#3B2822',

  // Antagonist (Slim Flowing White-Cloaked Figure)
  cloakBase: '#EAE5DC',
  cloakLit: '#FFF6E8',
  cloakPenumbra: '#C4B3B2',
  cloakShadow: '#4C526E',
  hoodInterior: '#232638',
  paleSkin: '#DECBBF',
  afterimageBase: '#F2EFEA',
  afterimageRim: '#FFE6BF',
} as const;

/**
 * Over-camera dawn sun vector: shines from slightly above and behind the Shot 1 camera
 * (+Z, +Y, slight +X angle) down the street toward -Z, creating golden-hour glow,
 * bright front-lit street facades, and crisp anamorphic rim separation on both heroes.
 */
export const DAWN_SUN_DIR = new THREE.Vector3(0.32, 0.36, 0.88).normalize();
export const DAWN_RIM_DIR = new THREE.Vector3(-0.38, 0.48, 0.79).normalize();
