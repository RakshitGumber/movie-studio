import * as THREE from 'three';
import { createPainterlyMaterial } from '../../shaders/PainterlyMaterial';
import { createFoliageMaterial } from '../../shaders/FoliageShader';
import { SkyDome } from '../../shaders/SkyDome';
import { VolumetricShafts } from '../../shaders/VolumetricShafts';
import type { WindField } from '../../engine/WindField';
import { DUEL_PALETTE, DUEL_RIM_DIR, DUEL_SUN_DIR } from './palette';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Wet dark basalt flagstone texture with rain-slick specular puddles for reflecting
 * both cold cyan spell-glow and warm molten steel sparks.
 */
function createWetBasaltTexture(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 512;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const ctx = colCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  // Deep wet mortar seams
  ctx.fillStyle = '#090B12';
  ctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#808080';
  rctx.fillRect(0, 0, size, size);

  const rand = mulberry32(9051);
  const rows = 10;
  const rowH = size / rows;

  for (let r = 0; r < rows; r++) {
    const cols = 6 + Math.floor(rand() * 2);
    const offset = (r % 2) * (size / cols) * 0.5;
    const colW = size / cols;

    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset;
      const y = r * rowH;
      const pad = 4.2;

      const base = 28 + Math.floor((rand() - 0.5) * 18);
      const blue = 10 + Math.floor(rand() * 14);
      ctx.fillStyle = `rgb(${base}, ${base + 4}, ${base + blue})`;
      ctx.fillRect(x + pad, y + pad, colW - pad * 2, rowH - pad * 2);

      // Subtle glossy bevel rim catching cold dawn & spell bounce
      ctx.fillStyle = `rgba(175, 200, 232, ${0.1 + rand() * 0.12})`;
      ctx.fillRect(x + pad, y + pad, colW - pad * 2, 3);

      // Wet basalt roughness variation (dark = mirror wet puddle, lighter = damp stone)
      const isPuddle = rand() > 0.56;
      const rVal = isPuddle ? 16 + Math.floor(rand() * 24) : 64 + Math.floor(rand() * 48);
      rctx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
      rctx.fillRect(x + pad, y + pad, colW - pad * 2, rowH - pad * 2);
    }
  }

  // Broad rain-slick puddle gloss streaks across the stone road
  for (let p = 0; p < 14; p++) {
    const px = rand() * size;
    const py = rand() * size;
    const rx = 26 + rand() * 72;
    const ry = 18 + rand() * 54;
    const grad = rctx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    grad.addColorStop(0, 'rgba(14, 14, 14, 0.85)');
    grad.addColorStop(1, 'rgba(90, 90, 90, 0.0)');
    rctx.fillStyle = grad;
    rctx.fillRect(px - rx, py - ry, rx * 2, ry * 2);
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3.4, 28);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3.4, 28);
  roughnessMap.anisotropy = 4;

  return { map, roughnessMap };
}

function createDarkPlasterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(6133);

  ctx.fillStyle = '#5c5560';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 10 + rand() * 42;
    const h = 4 + rand() * 14;
    const dark = rand() > 0.35;
    ctx.fillStyle = dark
      ? `rgba(18, 22, 36, ${0.08 + rand() * 0.14})`
      : `rgba(195, 160, 128, ${0.04 + rand() * 0.06})`;
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGrassBladeGeometry(): THREE.BufferGeometry {
  const segments = 4;
  const widthBase = 0.042;
  const height = 0.4;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const w = widthBase * (1 - t * 0.88);
    const y = t * height;
    const zCurve = t * t * 0.09;
    positions.push(-w * 0.5, y, zCurve, w * 0.5, y, zCurve);
    normals.push(0, 0.25, 0.96, 0, 0.25, 0.96);
    uvs.push(0, t, 1, t);
    if (i < segments) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

export interface DawnDuelEnvironment {
  root: THREE.Group;
  skyDome: SkyDome;
  sunShafts: VolumetricShafts;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  cyanSpellLightA: THREE.PointLight;
  cyanSpellLightB: THREE.PointLight;
  warmSparkLight: THREE.PointLight;
  update: (timeSec: number, cameraPos: THREE.Vector3, dustFreezeFactor: number, wakeSurge: number) => void;
  dispose: () => void;
}

/**
 * Darkened Eclipse-Dawn Medieval Street Environment for "Dawn Street Duel":
 * - Brooding 7:1 shadow contrast (#0D101B fill, #161B2E street shadows)
 * - Wet dark basalt flagstones with puddle roughness map reflecting cyan spells & molten sparks
 * - Thicker moody FogExp2('#2A2F42', 0.028) + low slashing cold-amber dawn shafts (#E8B27A)
 * - Dynamic combat point lights (2 cyan spell-spill lights + 1 warm molten spark-flash light)
 * - 1024x1024 tight-frustum PCFSoft shadow map & GPU-instanced curb grass + backlit dust/ash motes
 */
export function buildDawnDuelEnvironment(scene: THREE.Scene, windField: WindField): DawnDuelEnvironment {
  const root = new THREE.Group();
  root.name = 'DawnDuelStreetEnvironment';
  scene.add(root);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // === ATMOSPHERE: Brooding FogExp2 & Eclipse-Dawn Horizon Slit SkyDome ===
  scene.fog = new THREE.FogExp2(DUEL_PALETTE.fogHex, DUEL_PALETTE.fogDensity);
  scene.background = new THREE.Color(DUEL_PALETTE.skyZenith);

  const skyDome = new SkyDome({
    zenithColor: DUEL_PALETTE.skyZenith,
    midSkyColor: DUEL_PALETTE.skyMid,
    horizonColor: DUEL_PALETTE.skyHorizon,
    sunColor: DUEL_PALETTE.sunGlow,
    sunDirection: DUEL_SUN_DIR,
    radius: 175,
  });
  scene.add(skyDome.mesh);

  // === 7:1 HIGH-CONTRAST LIGHTING RIG ===
  const keyLight = new THREE.DirectionalLight(DUEL_PALETTE.keyLightHex, 2.35);
  keyLight.position.copy(DUEL_SUN_DIR).multiplyScalar(32);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 6;
  keyLight.shadow.camera.far = 75;
  keyLight.shadow.camera.left = -15;
  keyLight.shadow.camera.right = 15;
  keyLight.shadow.camera.top = 16;
  keyLight.shadow.camera.bottom = -16;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.03;
  scene.add(keyLight);
  scene.add(keyLight.target);
  keyLight.target.position.set(0, 0.5, -4);

  // Crisp cold-amber silhouette rim light separating matte obsidian armor & alabaster cloak
  const rimLight = new THREE.DirectionalLight(DUEL_PALETTE.rimLightHex, 1.35);
  rimLight.position.copy(DUEL_RIM_DIR).multiplyScalar(28);
  scene.add(rimLight);

  // Subtle frontal cool-slate fill so dark armor bevels still read cleanly in Shot 1/2/3 without washing shadows
  const hemiLight = new THREE.HemisphereLight(DUEL_PALETTE.hemiSkyHex, DUEL_PALETTE.hemiGroundHex, 0.48);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(DUEL_PALETTE.ambientFillHex, 0.42);
  scene.add(ambientLight);

  // === DYNAMIC COMBAT POINT LIGHTS (Zero shadow maps, super cheap, huge wet-cobble & armor impact!) ===
  const cyanSpellLightA = new THREE.PointLight('#7CE8FF', 0, 14, 1.5);
  cyanSpellLightA.position.set(0, 1.5, -5);
  scene.add(cyanSpellLightA);

  const cyanSpellLightB = new THREE.PointLight('#9CF2FF', 0, 12, 1.5);
  cyanSpellLightB.position.set(0, 1.5, -10);
  scene.add(cyanSpellLightB);

  const warmSparkLight = new THREE.PointLight('#FF9A3C', 0, 15, 1.4);
  warmSparkLight.position.set(0, 1.4, -1.5);
  scene.add(warmSparkLight);

  // === SHARED DARK PAINTERLY MATERIALS ===
  const basalt = createWetBasaltTexture();
  const plasterTex = createDarkPlasterTexture();
  textures.push(basalt.map, basalt.roughnessMap, plasterTex);

  const cobbleMat = trackMat(
    createPainterlyMaterial({
      color: DUEL_PALETTE.cobbleLit,
      litColor: '#665E66',
      penumbraColor: '#1E2438',
      shadowColor: DUEL_PALETTE.cobbleShadow,
      rimColor: '#9AB2D4',
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      rimIntensity: 0.25,
      rimPower: 4.0,
      painterlyWeight: 0.24, // crisp dark basalt flags + strong wet specular reflections of cyan spells & warm sparks!
      roughness: 0.18,
      metalness: 0.35,
      map: basalt.map,
      brushScale: 1.4,
      brushStrength: 0.08,
    })
  );
  cobbleMat.roughnessMap = basalt.roughnessMap;

  const stoneTrimMat = trackMat(
    createPainterlyMaterial({
      color: '#343848',
      litColor: '#9C826E',
      penumbraColor: '#353A52',
      shadowColor: '#0F1322',
      rimColor: DUEL_PALETTE.rimLightHex,
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      rimIntensity: 0.45,
      painterlyWeight: 0.48,
      roughness: 0.58,
      metalness: 0.12,
    })
  );

  const plasterMat = trackMat(
    createPainterlyMaterial({
      color: DUEL_PALETTE.facadePlasterLit,
      litColor: '#A88770',
      penumbraColor: '#3E4158',
      shadowColor: DUEL_PALETTE.facadePlasterShadow,
      rimColor: DUEL_PALETTE.rimLightHex,
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      rimIntensity: 0.35,
      painterlyWeight: 0.52,
      roughness: 0.86,
      metalness: 0.04,
      map: plasterTex,
      brushScale: 1.2,
      brushStrength: 0.14,
    })
  );

  const plasterCoolMat = trackMat(
    createPainterlyMaterial({
      color: '#434656',
      litColor: '#8E786E',
      penumbraColor: '#33384F',
      shadowColor: '#111524',
      rimColor: DUEL_PALETTE.rimLightHex,
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      rimIntensity: 0.35,
      painterlyWeight: 0.52,
      roughness: 0.88,
      metalness: 0.04,
      map: plasterTex,
    })
  );

  const timberMat = trackMat(
    createPainterlyMaterial({
      color: DUEL_PALETTE.facadeTimberLit,
      litColor: '#7A5E4E',
      penumbraColor: '#2B283A',
      shadowColor: DUEL_PALETTE.facadeTimberShadow,
      rimColor: DUEL_PALETTE.rimLightHex,
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      rimIntensity: 0.32,
      painterlyWeight: 0.52,
      roughness: 0.84,
      metalness: 0.06,
    })
  );

  const roofMat = trackMat(
    createPainterlyMaterial({
      color: DUEL_PALETTE.roofSlateLit,
      litColor: '#7C6968',
      penumbraColor: '#2C3146',
      shadowColor: DUEL_PALETTE.roofSlateShadow,
      rimColor: DUEL_PALETTE.rimLightHex,
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      rimIntensity: 0.45,
      painterlyWeight: 0.5,
      roughness: 0.62,
      metalness: 0.16,
    })
  );

  const ironMat = trackMat(
    createPainterlyMaterial({
      color: DUEL_PALETTE.ironLit,
      litColor: '#8C7A6B',
      penumbraColor: '#2D3244',
      shadowColor: DUEL_PALETTE.ironShadow,
      rimColor: DUEL_PALETTE.rimLightHex,
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      rimIntensity: 0.78,
      roughness: 0.38,
      metalness: 0.82,
    })
  );

  const windowDarkMat = trackMat(
    createPainterlyMaterial({
      color: '#171C2E',
      litColor: '#8E6D5A',
      penumbraColor: '#242A40',
      shadowColor: '#0C0F1C',
      rimColor: '#9AC8E8',
      keyLightDir: DUEL_SUN_DIR,
      rimLightDir: DUEL_RIM_DIR,
      rimIntensity: 0.72,
      roughness: 0.14,
      metalness: 0.68,
    })
  );

  const lanternGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#F2B26B',
    })
  );

  // === WET DARK BASALT FLAGSTONE STREET & CURBS ===
  const streetGeom = trackGeom(new THREE.PlaneGeometry(11.6, 118, 1, 1));
  const streetMesh = new THREE.Mesh(streetGeom, cobbleMat);
  streetMesh.rotation.x = -Math.PI / 2;
  streetMesh.position.set(0, 0, -10);
  streetMesh.receiveShadow = true;
  root.add(streetMesh);

  const sidewalkGeom = trackGeom(new THREE.BoxGeometry(2.2, 0.16, 118));
  const curbLipGeom = trackGeom(new THREE.BoxGeometry(0.24, 0.19, 118));
  for (const side of [-1, 1] as const) {
    const sidewalk = new THREE.Mesh(sidewalkGeom, stoneTrimMat);
    sidewalk.position.set(side * 5.25, 0.08, -10);
    sidewalk.receiveShadow = true;
    root.add(sidewalk);

    const curb = new THREE.Mesh(curbLipGeom, stoneTrimMat);
    curb.position.set(side * 4.18, 0.095, -10);
    curb.receiveShadow = true;
    curb.castShadow = true;
    root.add(curb);
  }

  // === BROODING OVERHANGING MEDIEVAL FACADES ===
  const rand = mulberry32(4049);
  const beamGeom = trackGeom(new THREE.BoxGeometry(1, 1, 1));
  const winGeom = trackGeom(new THREE.BoxGeometry(0.14, 1.25, 0.92));
  const doorGeom = trackGeom(new THREE.BoxGeometry(0.18, 2.25, 1.15));

  const buildFacadeBlock = (side: -1 | 1, zCenter: number, depth: number, height: number, coolPlaster: boolean) => {
    const bGroup = new THREE.Group();
    const xBase = side * 6.55;
    bGroup.position.set(xBase, 0, zCenter);
    root.add(bGroup);

    const wallMat = coolPlaster ? plasterCoolMat : plasterMat;
    const inward = -side;

    const groundH = 3.2;
    const groundMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(3.4, groundH, depth - 0.08)), stoneTrimMat);
    groundMesh.position.set(0, groundH * 0.5, 0);
    groundMesh.castShadow = true;
    groundMesh.receiveShadow = true;
    bGroup.add(groundMesh);

    const upperH = height - groundH;
    const upperMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(3.85, upperH, depth - 0.06)), wallMat);
    upperMesh.position.set(inward * 0.28, groundH + upperH * 0.5, 0);
    upperMesh.castShadow = true;
    upperMesh.receiveShadow = true;
    bGroup.add(upperMesh);

    const numCorbels = Math.max(2, Math.floor(depth / 2.2));
    for (let c = 0; c < numCorbels; c++) {
      const zOff = -depth * 0.42 + (c / Math.max(1, numCorbels - 1)) * depth * 0.84;
      const corbel = new THREE.Mesh(beamGeom, timberMat);
      corbel.scale.set(0.62, 0.24, 0.22);
      corbel.position.set(inward * 1.9, groundH - 0.14, zOff);
      corbel.rotation.z = side * 0.35;
      corbel.castShadow = true;
      bGroup.add(corbel);
    }

    const streetFaceX = inward * (0.28 + 3.85 * 0.5 + 0.04);
    const floors = Math.max(1, Math.round(upperH / 2.8));
    for (let fl = 0; fl <= floors; fl++) {
      const yBeam = groundH + (fl / floors) * upperH;
      const hBeam = new THREE.Mesh(beamGeom, timberMat);
      hBeam.scale.set(0.14, 0.18, depth - 0.04);
      hBeam.position.set(streetFaceX, yBeam, 0);
      bGroup.add(hBeam);
    }

    const vBeams = Math.max(3, Math.floor(depth / 1.9));
    for (let vb = 0; vb < vBeams; vb++) {
      const zOff = -depth * 0.46 + (vb / Math.max(1, vBeams - 1)) * depth * 0.92;
      const vBeam = new THREE.Mesh(beamGeom, timberMat);
      vBeam.scale.set(0.14, upperH, 0.18);
      vBeam.position.set(streetFaceX, groundH + upperH * 0.5, zOff);
      bGroup.add(vBeam);
    }

    const door = new THREE.Mesh(doorGeom, timberMat);
    door.position.set(inward * 1.72, 1.15, (rand() - 0.5) * depth * 0.35);
    bGroup.add(door);

    const winCount = Math.max(1, Math.floor(depth / 2.7));
    for (let w = 0; w < winCount; w++) {
      const zOff = -depth * 0.32 + (winCount === 1 ? 0 : (w / (winCount - 1)) * depth * 0.64);
      const win = new THREE.Mesh(winGeom, windowDarkMat);
      win.position.set(streetFaceX, groundH + 1.55, zOff);
      bGroup.add(win);

      const sill = new THREE.Mesh(beamGeom, timberMat);
      sill.scale.set(0.24, 0.12, 1.08);
      sill.position.set(streetFaceX + inward * 0.04, groundH + 0.9, zOff);
      bGroup.add(sill);
    }

    const roofH = 2.2 + rand() * 1.2;
    const roofMesh = new THREE.Mesh(trackGeom(new THREE.ConeGeometry(depth * 0.62, roofH, 4)), roofMat);
    roofMesh.rotation.y = Math.PI * 0.25;
    roofMesh.scale.set(4.5 / (depth * 0.85), 1, 1.12);
    roofMesh.position.set(inward * 0.25, height + roofH * 0.46, 0);
    roofMesh.castShadow = true;
    bGroup.add(roofMesh);
  };

  for (const side of [-1, 1] as const) {
    let zCursor = -44;
    let idx = 0;
    while (zCursor < 26) {
      const depth = 5.4 + rand() * 2.8;
      const height = 8.2 + rand() * 3.8; // taller brooding gothic silhouette framing dawn slit!
      buildFacadeBlock(side, zCursor + depth * 0.5, depth, height, (idx + (side > 0 ? 1 : 0)) % 2 === 0);
      zCursor += depth;
      idx++;
    }
  }

  // === DISTANT ARCHED STONE VIADUCT framing the blazing warm dawn horizon slit at -Z ===
  const buildViaduct = (zPos: number) => {
    const vGroup = new THREE.Group();
    vGroup.position.set(0, 0, zPos);
    root.add(vGroup);

    const pierGeom = trackGeom(new THREE.BoxGeometry(2.6, 11.2, 2.8));
    for (const side of [-1, 1] as const) {
      const pier = new THREE.Mesh(pierGeom, stoneTrimMat);
      pier.position.set(side * 4.8, 5.6, 0);
      pier.castShadow = true;
      pier.receiveShadow = true;
      vGroup.add(pier);
    }

    const deck = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(15.5, 2.3, 3.0)), stoneTrimMat);
    deck.position.set(0, 10.2, 0);
    deck.castShadow = true;
    vGroup.add(deck);

    for (let i = -5; i <= 5; i++) {
      const merlon = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.95, 0.75, 3.1)), stoneTrimMat);
      merlon.position.set(i * 1.35, 11.6, 0);
      vGroup.add(merlon);
    }

    const archSegments = 14;
    const archRadius = 3.9;
    const voussoirGeom = trackGeom(new THREE.BoxGeometry(0.92, 0.85, 2.85));
    for (let s = 0; s <= archSegments; s++) {
      const angle = (s / archSegments) * Math.PI;
      const v = new THREE.Mesh(voussoirGeom, stoneTrimMat);
      v.position.set(Math.cos(angle) * archRadius, 5.3 + Math.sin(angle) * archRadius, 0);
      v.rotation.z = angle - Math.PI * 0.5;
      v.castShadow = true;
      vGroup.add(v);
    }
  };

  buildViaduct(-34);
  buildViaduct(22);

  // === WROUGHT-IRON STREET LANTERNS & STONE BOLLARDS ===
  const postGeom = trackGeom(new THREE.CylinderGeometry(0.055, 0.085, 3.35, 8));
  const armGeom = trackGeom(new THREE.BoxGeometry(0.75, 0.06, 0.06));
  const capGeom = trackGeom(new THREE.ConeGeometry(0.2, 0.24, 6));
  const glassGeom = trackGeom(new THREE.CylinderGeometry(0.11, 0.08, 0.28, 6));
  const bollardGeom = trackGeom(new THREE.CylinderGeometry(0.14, 0.19, 0.78, 8));
  const bollardCapGeom = trackGeom(new THREE.SphereGeometry(0.145, 8, 6));

  const lanternZs = [-28, -19, -10.5, -1.5, 7.5];
  for (const lz of lanternZs) {
    for (const side of [-1, 1] as const) {
      const lGroup = new THREE.Group();
      lGroup.position.set(side * 4.08, 0.16, lz + (side > 0 ? 2.1 : 0));
      root.add(lGroup);

      const post = new THREE.Mesh(postGeom, ironMat);
      post.position.y = 1.675;
      post.castShadow = true;
      lGroup.add(post);

      const arm = new THREE.Mesh(armGeom, ironMat);
      arm.position.set(-side * 0.34, 3.26, 0);
      lGroup.add(arm);

      const cap = new THREE.Mesh(capGeom, ironMat);
      cap.position.set(-side * 0.66, 3.16, 0);
      lGroup.add(cap);

      const glass = new THREE.Mesh(glassGeom, lanternGlowMat);
      glass.position.set(-side * 0.66, 2.94, 0);
      lGroup.add(glass);

      const bollard = new THREE.Mesh(bollardGeom, stoneTrimMat);
      bollard.position.set(-side * 0.12, 0.38, 1.45);
      bollard.castShadow = true;
      bollard.receiveShadow = true;
      lGroup.add(bollard);

      const bCap = new THREE.Mesh(bollardCapGeom, stoneTrimMat);
      bCap.position.set(-side * 0.12, 0.77, 1.45);
      lGroup.add(bCap);
    }
  }

  // === SINGLE-DRAW-CALL INSTANCED CURB GRASS ===
  const bladeGeom = trackGeom(createGrassBladeGeometry());
  const foliageMat = trackMat(
    createFoliageMaterial({
      baseColor: DUEL_PALETTE.grassBase,
      tipColor: DUEL_PALETTE.grassTip,
      rimColor: DUEL_PALETTE.rimLightHex,
      keyLightDir: DUEL_SUN_DIR,
      windField,
    })
  );

  const BLADE_COUNT = 2200;
  const grassMesh = new THREE.InstancedMesh(bladeGeom, foliageMat, BLADE_COUNT);
  grassMesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const grassRand = mulberry32(3141);
  let idx = 0;
  const clumpCount = 220;
  const bladesPerClump = Math.floor(BLADE_COUNT / clumpCount);
  for (let c = 0; c < clumpCount; c++) {
    const side = c % 2 === 0 ? -1 : 1;
    const cz = -32 + grassRand() * 42;
    const cx = side * (3.58 + grassRand() * 0.52);

    for (let b = 0; b < bladesPerClump && idx < BLADE_COUNT; b++) {
      const bx = cx + (grassRand() - 0.5) * 0.34;
      const bz = cz + (grassRand() - 0.5) * 0.42;
      const scaleH = 0.62 + grassRand() * 1.1;
      const scaleW = 0.8 + grassRand() * 0.52;

      dummy.position.set(bx, -0.005, bz);
      dummy.rotation.set(
        (grassRand() - 0.5) * 0.22,
        grassRand() * Math.PI * 2,
        (grassRand() - 0.5) * 0.22
      );
      dummy.scale.set(scaleW, scaleH, 1.0);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(idx++, dummy.matrix);
    }
  }
  grassMesh.instanceMatrix.needsUpdate = true;
  root.add(grassMesh);

  // === 950 MOODY ECLIPSE-DAWN DUST MOTES, EMBER ASH & PETALS ===
  const MOTE_COUNT = 950;
  const motePositions = new Float32Array(MOTE_COUNT * 3);
  const moteSeeds = new Float32Array(MOTE_COUNT * 3);
  const moteSizes = new Float32Array(MOTE_COUNT);
  const moteRand = mulberry32(5519);

  for (let i = 0; i < MOTE_COUNT; i++) {
    motePositions[i * 3 + 0] = (moteRand() - 0.5) * 8.4;
    motePositions[i * 3 + 1] = 0.15 + moteRand() * 4.4;
    motePositions[i * 3 + 2] = -28 + moteRand() * 34;

    moteSeeds[i * 3 + 0] = moteRand() * 6.283;
    moteSeeds[i * 3 + 1] = 0.7 + moteRand() * 1.4;
    moteSeeds[i * 3 + 2] = moteRand();
    moteSizes[i] = moteSeeds[i * 3 + 2] > 0.82 ? 15.0 + moteRand() * 12.0 : 7.0 + moteRand() * 9.5;
  }

  const moteGeom = trackGeom(new THREE.BufferGeometry());
  moteGeom.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  moteGeom.setAttribute('aSeed', new THREE.BufferAttribute(moteSeeds, 3));
  moteGeom.setAttribute('aSize', new THREE.BufferAttribute(moteSizes, 1));

  const wf = windField.uniforms;
  const moteMat = trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: wf.uTime,
        uWindDir: wf.uWindDir,
        uWindStrength: wf.uWindStrength,
        uWakePos: wf.uWakePos,
        uWakeDir: wf.uWakeDir,
        uWakeStrength: wf.uWakeStrength,
        uWakeRadius: wf.uWakeRadius,
        uFreezeTime: { value: 0 },
        uFreezeFactor: { value: 0 },
        uWakeSurge: { value: 0 },
        uColor: { value: new THREE.Color(DUEL_PALETTE.dustMoteHex) },
        uCoolMoteColor: { value: new THREE.Color('#9AE8FF') },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        attribute float aSize;

        uniform float uTime;
        uniform vec3 uWindDir;
        uniform float uWindStrength;
        uniform vec3 uWakePos;
        uniform vec3 uWakeDir;
        uniform float uWakeStrength;
        uniform float uWakeRadius;
        uniform float uFreezeTime;
        uniform float uFreezeFactor;
        uniform float uWakeSurge;

        varying float vAlpha;
        varying float vCoolMix;

        void main() {
          float effTime = mix(uTime, uFreezeTime, uFreezeFactor);
          vec3 p = position;

          float phase = aSeed.x + effTime * aSeed.y;
          p.x += sin(phase * 0.9) * 0.32 + uWindDir.x * effTime * (0.25 + uWindStrength * 0.32);
          p.y += sin(phase * 1.2 + 1.4) * 0.2 + cos(phase * 0.5) * 0.12;
          p.z += cos(phase * 0.7) * 0.32 + uWindDir.z * effTime * (0.35 + uWindStrength * 0.42);

          p.x = mod(p.x + 4.2, 8.4) - 4.2;
          p.z = mod(p.z + 28.0, 34.0) - 28.0;

          vec3 toMote = p - uWakePos;
          float d2 = dot(toMote.xz, toMote.xz);
          float g = exp(-d2 / max(0.3, 2.0 * uWakeRadius * uWakeRadius));
          if (uWakeStrength > 0.01) {
            p += normalize(uWakeDir + vec3(0.0001)) * g * uWakeStrength * 1.9;
            p.y += g * uWakeStrength * (0.48 + 0.52 * sin(aSeed.x * 4.0 + effTime * 9.0));
          }

          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPos;

          float dist = max(1.2, -mvPos.z);
          gl_PointSize = clamp((aSize * (1.0 + g * uWakeSurge * 0.45)) * (4.8 / dist), 1.2, 9.0);

          float twinkle = 0.55 + 0.45 * sin(effTime * 2.6 + aSeed.x * 3.0);
          float nearFade = smoothstep(0.8, 2.5, dist);
          float farFade = 1.0 - smoothstep(18.0, 34.0, dist);
          vAlpha = twinkle * nearFade * farFade * (0.34 + g * uWakeSurge * 0.45);
          vCoolMix = clamp(step(0.76, aSeed.z) * 0.65 + g * uWakeSurge * 0.55, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uCoolMoteColor;
        varying float vAlpha;
        varying float vCoolMix;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float r = length(c);
          if (r > 0.5) discard;
          float soft = pow(1.0 - r * 2.0, 1.8);
          vec3 col = mix(uColor, uCoolMoteColor, vCoolMix);
          gl_FragColor = vec4(col * soft * 1.15, soft * vAlpha);
        }
      `,
    })
  );

  const motes = new THREE.Points(moteGeom, moteMat);
  motes.frustumCulled = false;
  motes.renderOrder = 6;
  root.add(motes);

  // === LOW SLASHING COLD-AMBER DAWN LIGHT SHAFTS cutting between dark facades ===
  const sunShafts = new VolumetricShafts(
    [
      { position: new THREE.Vector3(-1.6, 4.2, -23), width: 3.1, length: 16, opacity: 0.085, yawOffset: 0.14 },
      { position: new THREE.Vector3(1.8, 4.4, -15.5), width: 2.8, length: 15, opacity: 0.09, yawOffset: -0.18 },
      { position: new THREE.Vector3(-1.3, 4.1, -8.5), width: 2.6, length: 14, opacity: 0.08, yawOffset: 0.22 },
      { position: new THREE.Vector3(1.5, 4.3, -2.5), width: 2.8, length: 14, opacity: 0.085, yawOffset: -0.14 },
      { position: new THREE.Vector3(-1.4, 4.4, 4.5), width: 2.9, length: 15, opacity: 0.075, yawOffset: 0.18 },
    ],
    DUEL_SUN_DIR,
    DUEL_PALETTE.sunbeamHex
  );
  root.add(sunShafts.group);

  let lastUnfrozenTime = 0;

  return {
    root,
    skyDome,
    sunShafts,
    keyLight,
    rimLight,
    cyanSpellLightA,
    cyanSpellLightB,
    warmSparkLight,
    update(timeSec: number, cameraPos: THREE.Vector3, dustFreezeFactor: number, wakeSurge: number) {
      skyDome.update(timeSec, cameraPos);
      sunShafts.update(timeSec);

      if (dustFreezeFactor < 0.5) {
        lastUnfrozenTime = timeSec;
      }
      moteMat.uniforms.uFreezeTime.value = lastUnfrozenTime;
      moteMat.uniforms.uFreezeFactor.value = dustFreezeFactor;
      moteMat.uniforms.uWakeSurge.value = wakeSurge;
    },
    dispose() {
      skyDome.dispose();
      sunShafts.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
