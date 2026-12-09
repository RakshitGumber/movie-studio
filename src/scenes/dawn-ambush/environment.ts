import * as THREE from 'three';
import { createPainterlyMaterial } from '../../shaders/PainterlyMaterial';
import { createFoliageMaterial } from '../../shaders/FoliageShader';
import { SkyDome } from '../../shaders/SkyDome';
import { VolumetricShafts } from '../../shaders/VolumetricShafts';
import type { WindField } from '../../engine/WindField';
import { DAWN_PALETTE, DAWN_RIM_DIR, DAWN_SUN_DIR } from './palette';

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
 * Generates a deterministic procedural basalt flagstone texture for the dew-slicked dawn street.
 */
function createFlagstoneTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Dark mortar base
  ctx.fillStyle = '#3b373d';
  ctx.fillRect(0, 0, size, size);

  const rand = mulberry32(4217);
  const rows = 10;
  const rowH = size / rows;

  for (let r = 0; r < rows; r++) {
    const cols = 6 + Math.floor(rand() * 2);
    const offset = (r % 2) * (size / cols) * 0.5;
    const colW = size / cols;

    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset;
      const y = r * rowH;
      const pad = 3.2;

      const tone = 112 + Math.floor((rand() - 0.5) * 34);
      const warm = Math.floor((rand() - 0.3) * 14);
      const blue = Math.floor((rand() - 0.5) * 12);

      // Stone slab
      ctx.fillStyle = `rgb(${tone + warm}, ${tone}, ${tone + blue})`;
      ctx.fillRect(x + pad, y + pad, colW - pad * 2, rowH - pad * 2);

      // Subtle dew-slick top edge highlight
      ctx.fillStyle = `rgba(255, 236, 208, ${0.08 + rand() * 0.12})`;
      ctx.fillRect(x + pad, y + pad, colW - pad * 2, 4);

      // Subtle weathered surface blotch
      ctx.fillStyle = `rgba(38, 40, 56, ${0.06 + rand() * 0.14})`;
      ctx.fillRect(
        x + pad + rand() * (colW * 0.35),
        y + pad + rand() * (rowH * 0.35),
        colW * (0.25 + rand() * 0.35),
        rowH * (0.25 + rand() * 0.35)
      );
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 28);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates subtle painterly plaster texture for overhanging medieval street facades.
 */
function createPlasterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(9913);

  ctx.fillStyle = '#c4ab93';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 12 + rand() * 44;
    const h = 4 + rand() * 16;
    const bright = rand() > 0.45;
    ctx.fillStyle = bright
      ? `rgba(255, 234, 205, ${0.04 + rand() * 0.08})`
      : `rgba(74, 57, 49, ${0.05 + rand() * 0.09})`;
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates a tapered curved grass blade geometry with uv.y = 0 anchored strictly at y = 0.
 */
function createGrassBladeGeometry(): THREE.BufferGeometry {
  const segments = 4;
  const widthBase = 0.042;
  const height = 0.42;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const w = widthBase * (1 - t * 0.88);
    const y = t * height;
    const zCurve = t * t * 0.09; // gentle organic arch

    positions.push(-w * 0.5, y, zCurve);
    positions.push(w * 0.5, y, zCurve);

    normals.push(0, 0.25, 0.96);
    normals.push(0, 0.25, 0.96);

    uvs.push(0, t);
    uvs.push(1, t);

    if (i < segments) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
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

export interface DawnEnvironment {
  root: THREE.Group;
  skyDome: SkyDome;
  sunShafts: VolumetricShafts;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  update: (timeSec: number, cameraPos: THREE.Vector3, dustFreezeFactor: number, wakeSurge: number) => void;
  dispose: () => void;
}

/**
 * Builds the complete bright-lit Dawn Street Ambush environment:
 * - Dew-slicked basalt flagstone street + raised stone curbs
 * - Overhanging timber-and-plaster medieval facades (both front -Z and rear +Z corridors)
 * - Wrought-iron lanterns, stone bollards, distant arched viaducts
 * - Single-draw-call InstancedMesh curb grass/weeds (roots anchored at y=0)
 * - 900 THREE.Points backlit dawn dust motes & floating petals
 * - 6 volumetric dawn sunbeams + SkyDome + FogExp2 + 1024x1024 tight-frustum shadows
 */
export function buildDawnEnvironment(scene: THREE.Scene, windField: WindField): DawnEnvironment {
  const root = new THREE.Group();
  root.name = 'DawnStreetEnvironment';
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

  // === ATMOSPHERE: FogExp2 & Custom Dawn SkyDome ===
  scene.fog = new THREE.FogExp2(DAWN_PALETTE.fogHex, DAWN_PALETTE.fogDensity);
  scene.background = new THREE.Color(DAWN_PALETTE.skyHorizon);

  const skyDome = new SkyDome({
    zenithColor: DAWN_PALETTE.skyZenith,
    midSkyColor: DAWN_PALETTE.skyMid,
    horizonColor: DAWN_PALETTE.skyHorizon,
    sunColor: DAWN_PALETTE.sunGlow,
    sunDirection: DAWN_SUN_DIR,
    radius: 175,
  });
  scene.add(skyDome.mesh);

  // === LIGHTING RIG (Over-camera dawn key + rim + cool indigo ambient fill) ===
  const keyLight = new THREE.DirectionalLight(DAWN_PALETTE.keyLightHex, 2.75);
  keyLight.position.copy(DAWN_SUN_DIR).multiplyScalar(32);
  keyLight.castShadow = true;
  // Strict 1024x1024 tight-frustum shadow map per Living Atmosphere budget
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
  keyLight.target.position.set(0, 0.5, -2);

  const rimLight = new THREE.DirectionalLight(DAWN_PALETTE.rimLightHex, 1.25);
  rimLight.position.copy(DAWN_RIM_DIR).multiplyScalar(28);
  scene.add(rimLight);

  const hemiLight = new THREE.HemisphereLight(DAWN_PALETTE.hemiSkyHex, DAWN_PALETTE.hemiGroundHex, 1.05);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(DAWN_PALETTE.ambientFillHex, 0.55);
  scene.add(ambientLight);

  // === SHARED PAINTERLY MATERIALS ===
  const flagstoneTex = createFlagstoneTexture();
  const plasterTex = createPlasterTexture();
  textures.push(flagstoneTex, plasterTex);

  const cobbleMat = trackMat(
    createPainterlyMaterial({
      color: DAWN_PALETTE.cobbleLit,
      litColor: '#FFE8C7',
      penumbraColor: '#8B7982',
      shadowColor: DAWN_PALETTE.cobbleShadow,
      rimColor: DAWN_PALETTE.rimLightHex,
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 0.55,
      rimPower: 4.0,
      painterlyWeight: 0.46,
      roughness: 0.34, // morning dew sheen!
      metalness: 0.14,
      map: flagstoneTex,
      brushScale: 1.4,
      brushStrength: 0.1,
    })
  );

  const stoneTrimMat = trackMat(
    createPainterlyMaterial({
      color: '#736A68',
      litColor: '#FFE5C4',
      penumbraColor: '#857379',
      shadowColor: '#2E3142',
      rimColor: DAWN_PALETTE.rimLightHex,
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 0.65,
      painterlyWeight: 0.54,
      roughness: 0.72,
      metalness: 0.06,
    })
  );

  const plasterMat = trackMat(
    createPainterlyMaterial({
      color: DAWN_PALETTE.facadePlasterLit,
      litColor: '#FFF0D6',
      penumbraColor: '#B5897F',
      shadowColor: DAWN_PALETTE.facadePlasterShadow,
      rimColor: DAWN_PALETTE.rimLightHex,
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 0.58,
      painterlyWeight: 0.58,
      roughness: 0.84,
      metalness: 0.02,
      map: plasterTex,
      brushScale: 1.2,
      brushStrength: 0.14,
    })
  );

  const plasterWarmMat = trackMat(
    createPainterlyMaterial({
      color: '#C5A287',
      litColor: '#FFF2DA',
      penumbraColor: '#BA8574',
      shadowColor: '#453A4A',
      rimColor: DAWN_PALETTE.rimLightHex,
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 0.55,
      painterlyWeight: 0.58,
      roughness: 0.86,
      metalness: 0.02,
      map: plasterTex,
    })
  );

  const timberMat = trackMat(
    createPainterlyMaterial({
      color: DAWN_PALETTE.facadeTimberLit,
      litColor: '#C49576',
      penumbraColor: '#694C49',
      shadowColor: DAWN_PALETTE.facadeTimberShadow,
      rimColor: DAWN_PALETTE.rimLightHex,
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 0.5,
      painterlyWeight: 0.56,
      roughness: 0.82,
      metalness: 0.04,
    })
  );

  const roofMat = trackMat(
    createPainterlyMaterial({
      color: DAWN_PALETTE.roofSlateLit,
      litColor: '#C79F89',
      penumbraColor: '#5B5972',
      shadowColor: DAWN_PALETTE.roofSlateShadow,
      rimColor: DAWN_PALETTE.rimLightHex,
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 0.72,
      painterlyWeight: 0.55,
      roughness: 0.68,
      metalness: 0.12,
    })
  );

  const ironMat = trackMat(
    createPainterlyMaterial({
      color: DAWN_PALETTE.ironLit,
      litColor: '#D6B99A',
      penumbraColor: '#53576E',
      shadowColor: DAWN_PALETTE.ironShadow,
      rimColor: DAWN_PALETTE.rimLightHex,
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 1.0,
      roughness: 0.42,
      metalness: 0.78,
    })
  );

  const windowDarkMat = trackMat(
    createPainterlyMaterial({
      color: '#2B3045',
      litColor: '#C9987A',
      penumbraColor: '#484D6B',
      shadowColor: '#1B1F30',
      rimColor: '#FFE0AE',
      keyLightDir: DAWN_SUN_DIR,
      rimLightDir: DAWN_RIM_DIR,
      rimIntensity: 0.85,
      roughness: 0.18,
      metalness: 0.55,
    })
  );

  const lanternGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#FFD79A',
    })
  );

  // === DEW-SLICKED BASALT FLAGSTONE STREET & CURBS ===
  const streetGeom = trackGeom(new THREE.PlaneGeometry(11.6, 118, 1, 1));
  const streetMesh = new THREE.Mesh(streetGeom, cobbleMat);
  streetMesh.rotation.x = -Math.PI / 2;
  streetMesh.position.set(0, 0, -10);
  streetMesh.receiveShadow = true;
  root.add(streetMesh);

  // Raised stone sidewalks & curbs on both sides (z = -62..+44)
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

  // === OVERHANGING TIMBER-AND-PLASTER FACADES (both -Z forward & +Z rear corridors) ===
  const rand = mulberry32(2026);
  const beamGeom = trackGeom(new THREE.BoxGeometry(1, 1, 1));
  const winGeom = trackGeom(new THREE.BoxGeometry(0.14, 1.25, 0.92));
  const doorGeom = trackGeom(new THREE.BoxGeometry(0.18, 2.25, 1.15));

  const buildFacadeBlock = (side: -1 | 1, zCenter: number, depth: number, height: number, warmPlaster: boolean) => {
    const bGroup = new THREE.Group();
    const xBase = side * 6.55;
    bGroup.position.set(xBase, 0, zCenter);
    root.add(bGroup);

    const wallMat = warmPlaster ? plasterWarmMat : plasterMat;
    const inward = -side; // points toward street center

    // Ground floor stone plinth
    const groundH = 3.2;
    const groundMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(3.4, groundH, depth - 0.08)), stoneTrimMat);
    groundMesh.position.set(0, groundH * 0.5, 0);
    groundMesh.castShadow = true;
    groundMesh.receiveShadow = true;
    bGroup.add(groundMesh);

    // Overhanging upper timber-and-plaster jetty (extends 0.52m closer over the street!)
    const upperH = height - groundH;
    const upperMesh = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(3.85, upperH, depth - 0.06)), wallMat);
    upperMesh.position.set(inward * 0.28, groundH + upperH * 0.5, 0);
    upperMesh.castShadow = true;
    upperMesh.receiveShadow = true;
    bGroup.add(upperMesh);

    // Support timber corbels beneath overhang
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

    // Half-timber horizontal & vertical beams on street-facing plaster wall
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

    // Street-level timber door
    const door = new THREE.Mesh(doorGeom, timberMat);
    door.position.set(inward * 1.72, 1.15, (rand() - 0.5) * depth * 0.35);
    bGroup.add(door);

    // Upper floor recessed mullioned windows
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

    // Pitched dark slate roof & eaves overhang
    const roofH = 2.1 + rand() * 1.1;
    const roofMesh = new THREE.Mesh(
      trackGeom(new THREE.ConeGeometry(depth * 0.62, roofH, 4)),
      roofMat
    );
    roofMesh.rotation.y = Math.PI * 0.25;
    roofMesh.scale.set(4.5 / (depth * 0.85), 1, 1.12);
    roofMesh.position.set(inward * 0.25, height + roofH * 0.46, 0);
    roofMesh.castShadow = true;
    bGroup.add(roofMesh);
  };

  // Populate left and right street walls continuously from z = -44 to z = +34
  for (const side of [-1, 1] as const) {
    let zCursor = -44;
    let idx = 0;
    while (zCursor < 34) {
      const depth = 5.4 + rand() * 2.8;
      const height = 7.4 + rand() * 3.6;
      buildFacadeBlock(side, zCursor + depth * 0.5, depth, height, (idx + (side > 0 ? 1 : 0)) % 2 === 0);
      zCursor += depth;
      idx++;
    }
  }

  // === DISTANT ARCHED STONE VIADUCTS (framing both Shot 1/3 -Z and Shot 2/4 +Z skylines) ===
  const buildViaduct = (zPos: number) => {
    const vGroup = new THREE.Group();
    vGroup.position.set(0, 0, zPos);
    root.add(vGroup);

    // Side piers
    const pierGeom = trackGeom(new THREE.BoxGeometry(2.6, 10.5, 2.8));
    for (const side of [-1, 1] as const) {
      const pier = new THREE.Mesh(pierGeom, stoneTrimMat);
      pier.position.set(side * 4.8, 5.25, 0);
      pier.castShadow = true;
      pier.receiveShadow = true;
      vGroup.add(pier);
    }

    // Upper viaduct bridge deck
    const deck = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(15.5, 2.2, 3.0)), stoneTrimMat);
    deck.position.set(0, 9.6, 0);
    deck.castShadow = true;
    vGroup.add(deck);

    // Battlement parapet coping stones
    for (let i = -5; i <= 5; i++) {
      const merlon = new THREE.Mesh(trackGeom(new THREE.BoxGeometry(0.95, 0.72, 3.1)), stoneTrimMat);
      merlon.position.set(i * 1.35, 11.0, 0);
      vGroup.add(merlon);
    }

    // Graceful semicircular stone arch ring spanning the street
    const archSegments = 14;
    const archRadius = 3.9;
    const voussoirGeom = trackGeom(new THREE.BoxGeometry(0.92, 0.85, 2.85));
    for (let s = 0; s <= archSegments; s++) {
      const angle = (s / archSegments) * Math.PI;
      const v = new THREE.Mesh(voussoirGeom, stoneTrimMat);
      v.position.set(Math.cos(angle) * archRadius, 4.9 + Math.sin(angle) * archRadius, 0);
      v.rotation.z = angle - Math.PI * 0.5;
      v.castShadow = true;
      vGroup.add(v);
    }
  };

  buildViaduct(-36);
  buildViaduct(25);

  // === WROUGHT-IRON STREET LANTERNS & STONE BOLLARDS ===
  const postGeom = trackGeom(new THREE.CylinderGeometry(0.055, 0.085, 3.35, 8));
  const armGeom = trackGeom(new THREE.BoxGeometry(0.75, 0.06, 0.06));
  const capGeom = trackGeom(new THREE.ConeGeometry(0.2, 0.24, 6));
  const glassGeom = trackGeom(new THREE.CylinderGeometry(0.11, 0.08, 0.28, 6));
  const bollardGeom = trackGeom(new THREE.CylinderGeometry(0.14, 0.19, 0.78, 8));
  const bollardCapGeom = trackGeom(new THREE.SphereGeometry(0.145, 8, 6));

  const lanternZs = [-30, -21, -12, -3, 6, 15, 22];
  for (const lz of lanternZs) {
    for (const side of [-1, 1] as const) {
      const lGroup = new THREE.Group();
      lGroup.position.set(side * 4.08, 0.16, lz + (side > 0 ? 2.2 : 0));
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

      // Stone bollard beside lantern curb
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

  // === SINGLE-DRAW-CALL INSTANCED CURB GRASS & WEEDS (y = 0 roots anchored!) ===
  const bladeGeom = trackGeom(createGrassBladeGeometry());
  const foliageMat = trackMat(
    createFoliageMaterial({
      baseColor: DAWN_PALETTE.grassBase,
      tipColor: DAWN_PALETTE.grassTip,
      rimColor: DAWN_PALETTE.rimLightHex,
      keyLightDir: DAWN_SUN_DIR,
      windField,
    })
  );

  const BLADE_COUNT = 2600;
  const grassMesh = new THREE.InstancedMesh(bladeGeom, foliageMat, BLADE_COUNT);
  grassMesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const grassRand = mulberry32(8842);
  let idx = 0;

  // Dense organic curb-crack tufts along both street curbs from z = -34 to z = +22
  const clumpCount = 260;
  const bladesPerClump = Math.floor(BLADE_COUNT / clumpCount);
  for (let c = 0; c < clumpCount; c++) {
    const side = c % 2 === 0 ? -1 : 1;
    // Concentrate extra lush clumps in hero foreground & Shot 2 rear corridor (z = +5..+14)
    const inRearWakeZone = c < 70;
    const cz = inRearWakeZone ? 4.5 + grassRand() * 10.5 : -33 + grassRand() * 55;
    const cx = side * (3.58 + grassRand() * 0.52);

    for (let b = 0; b < bladesPerClump && idx < BLADE_COUNT; b++) {
      const bx = cx + (grassRand() - 0.5) * 0.34;
      const bz = cz + (grassRand() - 0.5) * 0.42;
      const scaleH = 0.65 + grassRand() * 1.15;
      const scaleW = 0.8 + grassRand() * 0.55;

      // Root strictly planted at y = -0.005 (zero floating roots!)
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

  // === 900 BACKLIT DAWN DUST MOTES & PETALS (THREE.Points, deterministic GPU advection) ===
  const MOTE_COUNT = 900;
  const motePositions = new Float32Array(MOTE_COUNT * 3);
  const moteSeeds = new Float32Array(MOTE_COUNT * 3);
  const moteSizes = new Float32Array(MOTE_COUNT);
  const moteRand = mulberry32(7331);

  for (let i = 0; i < MOTE_COUNT; i++) {
    // Spread across front standoff corridor (-28..+2) and rear corridor (+2..+18)
    const x = (moteRand() - 0.5) * 8.6;
    const y = 0.2 + moteRand() * 4.6;
    const z = -28 + moteRand() * 46;
    motePositions[i * 3 + 0] = x;
    motePositions[i * 3 + 1] = y;
    motePositions[i * 3 + 2] = z;

    moteSeeds[i * 3 + 0] = moteRand() * 6.283;
    moteSeeds[i * 3 + 1] = 0.6 + moteRand() * 1.4;
    moteSeeds[i * 3 + 2] = moteRand(); // > 0.82 -> larger golden petal/leaf flake
    moteSizes[i] = moteSeeds[i * 3 + 2] > 0.82 ? 18.0 + moteRand() * 14.0 : 8.0 + moteRand() * 11.0;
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
        uColor: { value: new THREE.Color(DAWN_PALETTE.dustMoteHex) },
        uPetalColor: { value: new THREE.Color('#FFD9B8') },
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
        varying float vIsPetal;

        void main() {
          float effTime = mix(uTime, uFreezeTime, uFreezeFactor);
          vec3 p = position;

          // Deterministic gentle swirling dawn drift + wind advection
          float phase = aSeed.x + effTime * aSeed.y;
          p.x += sin(phase * 0.9) * 0.35 + uWindDir.x * effTime * (0.28 + uWindStrength * 0.32);
          p.y += sin(phase * 1.2 + 1.4) * 0.22 + cos(phase * 0.5) * 0.12;
          p.z += cos(phase * 0.7) * 0.35 + uWindDir.z * effTime * (0.35 + uWindStrength * 0.45);

          // Wrap smoothly inside street volume so density never depletes
          p.x = mod(p.x + 4.3, 8.6) - 4.3;
          p.z = mod(p.z + 28.0, 46.0) - 28.0;

          // Traveling Gaussian speed-wake vortex swirl (Shot 2 apparition!)
          vec3 toMote = p - uWakePos;
          float d2 = dot(toMote.xz, toMote.xz);
          float g = exp(-d2 / max(0.3, 2.0 * uWakeRadius * uWakeRadius));
          if (uWakeStrength > 0.01) {
            p += normalize(uWakeDir + vec3(0.0001)) * g * uWakeStrength * 1.85;
            p.y += g * uWakeStrength * (0.45 + 0.55 * sin(aSeed.x * 4.0 + effTime * 9.0));
          }

          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPos;

          float dist = max(1.2, -mvPos.z);
          gl_PointSize = clamp((aSize * (1.0 + g * uWakeSurge * 0.55)) * (9.5 / dist), 1.5, 22.0);

          float twinkle = 0.58 + 0.42 * sin(effTime * 2.4 + aSeed.x * 3.0);
          float nearFade = smoothstep(0.6, 2.2, dist);
          float farFade = 1.0 - smoothstep(18.0, 36.0, dist);
          vAlpha = twinkle * nearFade * farFade * (0.58 + g * uWakeSurge * 0.55);
          vIsPetal = step(0.82, aSeed.z);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uPetalColor;

        varying float vAlpha;
        varying float vIsPetal;

        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float r = length(c);
          if (r > 0.5) discard;

          // Soft circular bokeh dust mote / subtle oval dawn petal
          float soft = pow(1.0 - r * 2.0, 1.75);
          vec3 col = mix(uColor, uPetalColor, vIsPetal);
          gl_FragColor = vec4(col * soft * 1.25, soft * vAlpha);
        }
      `,
    })
  );

  const motes = new THREE.Points(moteGeom, moteMat);
  motes.frustumCulled = false;
  motes.renderOrder = 6;
  root.add(motes);

  // === 6 VOLUMETRIC DAWN SUNBEAMS slanting down the street ===
  const sunShafts = new VolumetricShafts(
    [
      { position: new THREE.Vector3(-1.8, 4.8, -22), width: 3.4, length: 16, opacity: 0.11, yawOffset: 0.15 },
      { position: new THREE.Vector3(1.9, 5.1, -14), width: 3.1, length: 16, opacity: 0.12, yawOffset: -0.2 },
      { position: new THREE.Vector3(-1.4, 4.7, -6.5), width: 2.9, length: 15, opacity: 0.10, yawOffset: 0.25 },
      { position: new THREE.Vector3(1.5, 4.9, 2.5), width: 3.0, length: 15, opacity: 0.10, yawOffset: -0.1 },
      { position: new THREE.Vector3(-1.2, 4.8, 10.0), width: 3.5, length: 16, opacity: 0.13, yawOffset: 0.18 },
      { position: new THREE.Vector3(1.6, 5.2, 17.5), width: 3.6, length: 16, opacity: 0.12, yawOffset: -0.15 },
    ],
    DAWN_SUN_DIR,
    DAWN_PALETTE.sunbeamHex
  );
  root.add(sunShafts.group);

  return {
    root,
    skyDome,
    sunShafts,
    keyLight,
    rimLight,
    update(timeSec: number, cameraPos: THREE.Vector3, dustFreezeFactor: number, wakeSurge: number) {
      skyDome.update(timeSec, cameraPos);
      sunShafts.update(timeSec);
      moteMat.uniforms.uFreezeFactor.value = dustFreezeFactor;
      moteMat.uniforms.uFreezeTime.value = 72 / 24; // exact f72 sixth-sense freeze anchor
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
