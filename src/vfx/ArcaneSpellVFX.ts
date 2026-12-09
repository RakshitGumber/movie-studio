import * as THREE from 'three';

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
 * Procedural rotating Arcane Rune Circle (strictly D3D11 NaN-safe!):
 * Crisp cyan multi-ring sigil lines, inscribed rotating hexagram, tick notches, and spectral glow.
 */
export class RuneCircle {
  public readonly mesh: THREE.Mesh;
  public readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.BufferGeometry;

  constructor(radius = 0.85, primaryColor = '#66E4FF', coreColor = '#E6FBFF') {
    this.geometry = new THREE.PlaneGeometry(radius * 2, radius * 2, 1, 1);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(primaryColor) },
        uCoreColor: { value: new THREE.Color(coreColor) },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uSpinSpeed: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uCoreColor;
        uniform float uTime;
        uniform float uOpacity;
        uniform float uSpinSpeed;

        varying vec2 vUv;

        float gauss(float x, float w) {
          float d = x / w;
          return exp(-(d * d));
        }

        mat2 rot2(float a) {
          float s = sin(a), c = cos(a);
          return mat2(c, -s, s, c);
        }

        float sdPolygonEdge(vec2 p, int n, float r) {
          float an = 3.14159265 / float(n);
          float a = atan(p.y, p.x);
          float sector = mod(a + an, 2.0 * an) - an;
          vec2 q = length(p) * vec2(cos(sector), abs(sin(sector)));
          return abs(q.x - r * cos(an));
        }

        void main() {
          vec2 p = vUv;
          float r = length(p);
          if (r > 1.0) discard;

          float t = uTime * uSpinSpeed;
          vec2 pOuter = rot2(t * 0.85) * p;
          vec2 pInner = rot2(-t * 1.35) * p;
          vec2 pCore  = rot2(t * 2.1) * p;

          float aOuter = atan(pOuter.y, pOuter.x);
          float aInner = atan(pInner.y, pInner.x);

          // Razor-sharp concentric sigil rings
          float ring1 = gauss(r - 0.90, 0.015);
          float ring2 = gauss(r - 0.80, 0.011);
          float ring3 = gauss(r - 0.56, 0.013);
          float ring4 = gauss(r - 0.28, 0.012);

          // Rotating glyph dashes between outer rings
          float glyphBand = smoothstep(0.80, 0.82, r) * (1.0 - smoothstep(0.88, 0.90, r));
          float glyphPattern = smoothstep(0.18, 0.55, sin(aOuter * 18.0) * sin(aOuter * 6.0 + 1.1));
          float outerNotches = smoothstep(0.90, 0.92, r) * (1.0 - smoothstep(0.96, 0.98, r)) *
            smoothstep(0.68, 0.92, cos(aOuter * 24.0));

          // Counter-rotating inscribed hexagram
          float tri1 = gauss(sdPolygonEdge(pInner, 3, 0.78), 0.014) * step(r, 0.80);
          float tri2 = gauss(sdPolygonEdge(rot2(3.14159265) * pInner, 3, 0.78), 0.014) * step(r, 0.80);

          // Inner square sigil + radial spokes
          float sq = gauss(sdPolygonEdge(pCore, 4, 0.52), 0.013) * step(r, 0.55);
          float spokes = smoothstep(0.95, 0.995, abs(cos(aInner * 6.0))) *
            smoothstep(0.28, 0.30, r) * (1.0 - smoothstep(0.55, 0.57, r)) * 0.55;

          float centerGlow = exp(-r * r * 22.0) * 0.65;
          float halo = gauss(r - 0.84, 0.12) * 0.22;

          float lines = ring1 * 1.05 + ring2 * 0.8 + ring3 * 0.9 + ring4 * 0.85 +
                        glyphBand * glyphPattern * 0.75 + outerNotches * 0.8 +
                        (tri1 + tri2) * 0.85 + sq * 0.75 + spokes;

          float intensity = (lines + centerGlow + halo) * uOpacity;
          vec3 col = mix(uColor, uCoreColor, clamp(lines * 0.35 + centerGlow * 0.65, 0.0, 1.0)) * (1.25 + lines * 0.45);
          col = min(col, vec3(3.2));

          float alpha = clamp(intensity, 0.0, 0.95);
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  public setTransform(
    position: THREE.Vector3,
    lookAtTarget: THREE.Vector3,
    scale: number,
    opacity: number,
    timeSec: number,
    spinSpeed = 1.0
  ): void {
    this.mesh.visible = opacity > 0.005 && scale > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(position);
    this.mesh.lookAt(lookAtTarget);
    this.mesh.scale.setScalar(scale);
    this.material.uniforms.uOpacity.value = opacity;
    this.material.uniforms.uTime.value = timeSec;
    this.material.uniforms.uSpinSpeed.value = spinSpeed;
  }

  public hide(): void {
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Razor-sharp Spectral Lance Projectile (strictly D3D11 NaN-safe!):
 * Luminous cyan-white energy bolt with core needle, plasma sheath, and volumetric ribbon wake.
 */
export class ArcaneProjectile {
  public readonly group = new THREE.Group();
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly sheathMat: THREE.ShaderMaterial;
  private readonly wakeMat: THREE.ShaderMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private readonly tmpDir = new THREE.Vector3();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly alignQuat = new THREE.Quaternion();

  constructor(length = 2.5, color = '#66E4FF') {
    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };

    this.coreMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.sheathMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uCoreColor: { value: new THREE.Color('#E8FBFF') },
        uOpacity: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormal = normalize(mat3(modelMatrix) * normal + vec3(0.00001));
          vViewDir = normalize(cameraPosition - wp.xyz + vec3(0.00001));
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uCoreColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float ndotv = clamp(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0001, 1.0);
          float edge = pow(ndotv, 0.7);
          float axial = smoothstep(0.0, 0.65, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
          vec3 col = min(mix(uColor, uCoreColor, edge * 0.65) * 2.1, vec3(4.0));
          float a = clamp(edge * axial * uOpacity, 0.0, 1.0);
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });

    this.wakeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: 0.85 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float s = max(0.0001, sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265));
          float radial = s * s;
          float vy = max(0.0001, vUv.y);
          float along = vy * sqrt(vy) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
          float a = clamp(radial * along * uOpacity, 0.0, 1.0);
          if (a < 0.005) discard;
          vec3 col = min(uColor * 1.85, vec3(3.5));
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });

    this.materials.push(this.coreMat, this.sheathMat, this.wakeMat);

    const needleGeom = track(new THREE.CylinderGeometry(0.015, 0.048, length * 0.58, 8, 1));
    needleGeom.translate(0, -length * 0.22, 0);
    const needle = new THREE.Mesh(needleGeom, this.coreMat);

    const spearTipGeom = track(new THREE.ConeGeometry(0.048, 0.38, 8));
    spearTipGeom.translate(0, 0.24, 0);
    const spearTip = new THREE.Mesh(spearTipGeom, this.coreMat);

    const sheathGeom = track(new THREE.CylinderGeometry(0.028, 0.135, length * 0.88, 10, 1, true));
    sheathGeom.translate(0, -length * 0.32, 0);
    const sheath = new THREE.Mesh(sheathGeom, this.sheathMat);

    const wakeGeom = track(new THREE.PlaneGeometry(0.54, length * 1.38, 1, 1));
    wakeGeom.translate(0, -length * 0.62, 0);
    const wakeA = new THREE.Mesh(wakeGeom, this.wakeMat);
    const wakeB = new THREE.Mesh(wakeGeom, this.wakeMat);
    wakeB.rotation.y = Math.PI * 0.5;

    const flareGeom = track(new THREE.SphereGeometry(0.11, 10, 8));
    flareGeom.scale(1.0, 1.6, 1.0);
    flareGeom.translate(0, 0.08, 0);
    const flare = new THREE.Mesh(flareGeom, this.coreMat);

    this.group.add(needle, spearTip, sheath, wakeA, wakeB, flare);
    this.group.visible = false;
    this.group.renderOrder = 8;
  }

  public setState(
    position: THREE.Vector3,
    direction: THREE.Vector3,
    opacity = 1.0,
    scale = 1.0
  ): void {
    this.group.visible = opacity > 0.01;
    if (!this.group.visible) return;
    this.group.position.copy(position);
    if (direction.lengthSq() > 1e-6) {
      this.tmpDir.copy(direction).normalize();
      this.alignQuat.setFromUnitVectors(this.upAxis, this.tmpDir);
      this.group.quaternion.copy(this.alignQuat);
    }
    this.group.scale.setScalar(scale);

    this.coreMat.opacity = opacity;
    this.sheathMat.uniforms.uOpacity.value = opacity;
    this.wakeMat.uniforms.uOpacity.value = opacity * 0.82;
  }

  public hide(): void {
    this.group.visible = false;
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

export interface SparkBurstEvent {
  startFrame: number;
  durationFrames: number;
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  spread: number;
  speedMin: number;
  speedMax: number;
  count: number;
  seed: number;
  gravity?: number;
  lengthScale?: number;
  colorHot: THREE.Color;
  colorCool: THREE.Color;
}

export interface ShatterBurstEvent {
  startFrame: number;
  durationFrames: number;
  origin: THREE.Vector3;
  cutNormal: THREE.Vector3;
  count: number;
  seed: number;
}

/**
 * Deterministic GPU-instanced Combat Particle & Shockwave Engine (strictly D3D11 NaN-safe!):
 * - Warm molten steel sparks (#FF9A3C / #FFF0B8) spraying from sword deflections & clash
 * - Spectral white/cyan glass-mist shards & dissolving cloth ribbons on duplicate cleave
 * - Expanding shockwave energy ring + clash arcane ward for Shot 5 polar-opposite climax
 */
export class CombatParticles {
  public readonly group = new THREE.Group();

  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly maxSparks = 340;
  private readonly sparkMat: THREE.MeshBasicMaterial;

  private readonly shardMesh: THREE.InstancedMesh;
  private readonly maxShards = 220;
  private readonly shardMat: THREE.MeshBasicMaterial;

  private readonly shockwaveMesh: THREE.Mesh;
  private readonly shockwaveMat: THREE.ShaderMaterial;

  private readonly clashWardGroup = new THREE.Group();
  private readonly clashWardMat: THREE.ShaderMaterial;
  private readonly clashFlashMesh: THREE.Mesh;
  private readonly clashFlashMat: THREE.ShaderMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpCol = new THREE.Color();

  constructor() {
    this.group.name = 'CombatParticlesVFX';
    const track = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };

    // 1. Velocity-aligned molten spark streak geometry (fine razor streaks, never giant sticks!)
    const sparkGeom = track(new THREE.OctahedronGeometry(0.016, 0));
    sparkGeom.scale(0.55, 7.5, 0.55);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.materials.push(this.sparkMat);

    this.sparkMesh = new THREE.InstancedMesh(sparkGeom, this.sparkMat, this.maxSparks);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 9;
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparkMesh.setColorAt(i, this.tmpCol.set('#FF9A3C'));
    }
    this.group.add(this.sparkMesh);

    // 2. Spectral glass-mist shards & dissolving white-cyan cloth ribbons
    const shardGeom = track(new THREE.PlaneGeometry(0.095, 0.22));
    this.shardMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.materials.push(this.shardMat);

    this.shardMesh = new THREE.InstancedMesh(shardGeom, this.shardMat, this.maxShards);
    this.shardMesh.frustumCulled = false;
    this.shardMesh.renderOrder = 8;
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < this.maxShards; i++) {
      this.shardMesh.setColorAt(i, this.tmpCol.set('#9CEEFF'));
    }
    this.group.add(this.shardMesh);

    // 3. Expanding shockwave ring (sized & world-height faded so it never clips sharply into y=0 street!)
    const ringGeom = track(new THREE.PlaneGeometry(6.2, 6.2, 1, 1));
    this.shockwaveMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uProgress: { value: 0 },
        uOpacity: { value: 0 },
        uWarmColor: { value: new THREE.Color('#FF9A3C') },
        uCoolColor: { value: new THREE.Color('#7CE8FF') },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vWorldY;
        void main() {
          vUv = uv * 2.0 - 1.0;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldY = wp.y;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uProgress;
        uniform float uOpacity;
        uniform vec3 uWarmColor;
        uniform vec3 uCoolColor;
        varying vec2 vUv;
        varying float vWorldY;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float groundFade = smoothstep(0.02, 0.35, vWorldY);
          float targetR = 0.18 + uProgress * 0.76;
          float width = 0.036 + uProgress * 0.028;
          float d1 = (r - targetR) / width;
          float d2 = (r - targetR * 0.74) / (width * 0.7);
          float ring = exp(-(d1 * d1));
          float innerEcho = exp(-(d2 * d2)) * 0.32;
          float sideMix = smoothstep(-0.32, 0.32, vUv.x);
          vec3 baseCol = mix(uWarmColor, uCoolColor, sideMix);
          vec3 col = min(mix(baseCol, vec3(1.0), ring * 0.35) * 1.45, vec3(2.8));
          float alpha = clamp((ring + innerEcho) * uOpacity * 0.72 * groundFade * (1.0 - smoothstep(0.85, 1.0, r)), 0.0, 0.85);
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(col * alpha, alpha);
        }
      `,
    });
    this.materials.push(this.shockwaveMat);

    this.shockwaveMesh = new THREE.Mesh(ringGeom, this.shockwaveMat);
    this.shockwaveMesh.visible = false;
    this.shockwaveMesh.renderOrder = 9;
    this.group.add(this.shockwaveMesh);

    // 4. Shot 5 Climax Arcane Ward Shield (strictly NaN-safe!)
    const wardGeom = track(new THREE.SphereGeometry(0.95, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55));
    this.clashWardMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#6BE6FF') },
        uCoreColor: { value: new THREE.Color('#FFFFFF') },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormal = normalize(mat3(modelMatrix) * normal + vec3(0.00001));
          vViewDir = normalize(cameraPosition - wp.xyz + vec3(0.00001));
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uCoreColor;
        uniform float uOpacity;
        uniform float uTime;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec2 vUv;
        void main() {
          float ndotv = clamp(abs(dot(normalize(vNormal), normalize(vViewDir))), 0.0, 1.0);
          float fresnel = pow(max(1.0 - ndotv, 0.0001), 2.5);
          float hex = 0.68 + 0.32 * sin(vUv.x * 42.0 + uTime * 8.0) * cos(vUv.y * 28.0 - uTime * 6.0);
          float rimFade = smoothstep(0.0, 0.25, vUv.y);
          vec3 col = min(mix(uColor, uCoreColor, fresnel * 0.55) * (1.15 + fresnel * 0.95) * hex, vec3(2.4));
          float a = clamp((0.14 + 0.68 * fresnel) * rimFade * uOpacity, 0.0, 0.85);
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    this.materials.push(this.clashWardMat);

    const wardShell = new THREE.Mesh(wardGeom, this.clashWardMat);
    wardShell.rotation.z = Math.PI * 0.5;
    this.clashWardGroup.add(wardShell);
    this.clashWardGroup.visible = false;
    this.clashWardGroup.renderOrder = 8;
    this.group.add(this.clashWardGroup);

    // 5. Central anamorphic polar-opposite starburst flash
    const flashGeom = track(new THREE.PlaneGeometry(3.2, 3.2));
    this.clashFlashMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uOpacity: { value: 0 },
        uWarmColor: { value: new THREE.Color('#FF9E38') },
        uCoolColor: { value: new THREE.Color('#7CE8FF') },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform vec3 uWarmColor;
        uniform vec3 uCoolColor;
        varying vec2 vUv;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float core = exp(-r * r * 48.0);
          float anamorphic = exp(-abs(vUv.y) * 44.0) * exp(-abs(vUv.x) * 2.8) * 0.85;
          float diagA = exp(-abs(vUv.x + vUv.y) * 34.0) * exp(-r * 5.2) * 0.42;
          float diagB = exp(-abs(vUv.x - vUv.y) * 34.0) * exp(-r * 5.2) * 0.42;
          float glow = (core * 1.15 + anamorphic + diagA + diagB) * uOpacity;
          vec3 tint = mix(uWarmColor, uCoolColor, smoothstep(-0.24, 0.24, vUv.x));
          vec3 col = min(mix(tint, vec3(1.0), clamp(core * 0.72, 0.0, 1.0)) * 1.65, vec3(2.8));
          float a = clamp(glow, 0.0, 0.95);
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    this.materials.push(this.clashFlashMat);

    this.clashFlashMesh = new THREE.Mesh(flashGeom, this.clashFlashMat);
    this.clashFlashMesh.visible = false;
    this.clashFlashMesh.renderOrder = 10;
    this.group.add(this.clashFlashMesh);
  }

  public updateSparks(frame: number, fps: number, events: SparkBurstEvent[]): void {
    let idx = 0;

    for (const ev of events) {
      const df = frame - ev.startFrame;
      if (df < 0 || df > ev.durationFrames) continue;

      const tSec = df / fps;
      const life = df / Math.max(1, ev.durationFrames);
      const rand = mulberry32(ev.seed);
      const gravity = ev.gravity ?? 8.5;
      const baseDir = this.tmpDir.copy(ev.direction).normalize();

      for (let i = 0; i < ev.count && idx < this.maxSparks; i++) {
        const rx = (rand() - 0.5) * 2.0;
        const ry = (rand() - 0.38) * 2.0;
        const rz = (rand() - 0.5) * 2.0;
        const speed = ev.speedMin + rand() * (ev.speedMax - ev.speedMin);
        const pLifeOffset = rand() * 0.28;
        const localLife = Math.min(1, life / Math.max(0.25, 1.0 - pLifeOffset));
        if (localLife >= 1.0) continue;

        this.tmpVel.set(
          baseDir.x + rx * ev.spread,
          baseDir.y + ry * ev.spread,
          baseDir.z + rz * ev.spread
        );
        if (this.tmpVel.lengthSq() < 1e-5) this.tmpVel.set(0, 1, 0);
        this.tmpVel.normalize().multiplyScalar(speed);

        const drag = 1.0 - 0.35 * Math.min(1, tSec * 1.4);
        let px = ev.origin.x + this.tmpVel.x * tSec * drag;
        let py = ev.origin.y + this.tmpVel.y * tSec - 0.5 * gravity * tSec * tSec;
        let pz = ev.origin.z + this.tmpVel.z * tSec * drag;

        let vy = this.tmpVel.y - gravity * tSec;
        if (py < 0.03) {
          py = 0.03 + Math.abs(py - 0.03) * 0.35;
          vy = Math.abs(vy) * 0.4;
        }

        this.tmpPos.set(px, py, pz);
        this.tmpVel.y = vy;

        const velLen = Math.max(0.2, this.tmpVel.length());
        this.tmpVel.divideScalar(velLen);
        this.tmpQuat.setFromUnitVectors(this.upAxis, this.tmpVel);

        const fade = Math.pow(Math.max(0.001, 1.0 - localLife), 0.8);
        const lenScale = (ev.lengthScale ?? 1.0) * (0.4 + Math.min(1.4, velLen * 0.12)) * (0.4 + 0.6 * fade);
        const widthScale = (0.48 + rand() * 0.65) * fade;

        this.dummy.position.copy(this.tmpPos);
        this.dummy.quaternion.copy(this.tmpQuat);
        this.dummy.scale.set(widthScale, lenScale, widthScale);
        this.dummy.updateMatrix();

        this.sparkMesh.setMatrixAt(idx, this.dummy.matrix);
        this.tmpCol.copy(ev.colorHot).lerp(ev.colorCool, Math.min(1, localLife * 1.25));
        this.tmpCol.multiplyScalar(1.25 + (1 - localLife) * 1.15);
        this.sparkMesh.setColorAt(idx, this.tmpCol);
        idx++;
      }
    }

    this.sparkMesh.count = idx;
    this.sparkMesh.visible = idx > 0;
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }

  public updateShatter(frame: number, fps: number, events: ShatterBurstEvent[]): void {
    let idx = 0;

    for (const ev of events) {
      const df = frame - ev.startFrame;
      if (df < 0 || df > ev.durationFrames) continue;

      const tSec = df / fps;
      const life = df / Math.max(1, ev.durationFrames);
      const rand = mulberry32(ev.seed);

      for (let i = 0; i < ev.count && idx < this.maxShards; i++) {
        const ox = (rand() - 0.5) * 0.55;
        const oy = (rand() - 0.45) * 1.3;
        const oz = (rand() - 0.5) * 0.42;
        const isRibbon = rand() > 0.6;

        const outSpeed = 1.4 + rand() * 5.0;
        const swirl = (rand() - 0.5) * 3.6;
        const vx = ev.cutNormal.x * outSpeed + (rand() - 0.5) * 2.6 + Math.sin(tSec * 4.5 + i) * swirl * 0.24;
        const vy = ev.cutNormal.y * outSpeed * 0.6 + (rand() - 0.25) * 2.1;
        const vz = ev.cutNormal.z * outSpeed + (rand() - 0.5) * 2.6;

        const px = ev.origin.x + ox + vx * tSec;
        const py = Math.max(0.06, ev.origin.y + oy + vy * tSec - 1.0 * tSec * tSec);
        const pz = ev.origin.z + oz + vz * tSec;

        const fade = Math.pow(Math.max(0.001, 1.0 - life), 1.1);
        const sx = (isRibbon ? 0.52 : 0.72 + rand() * 0.85) * fade;
        const sy = (isRibbon ? 2.2 + rand() * 1.5 : 0.62 + rand() * 0.78) * fade;

        this.dummy.position.set(px, py, pz);
        this.dummy.rotation.set(
          rand() * 6.28 + tSec * (2.5 + rand() * 5.0),
          rand() * 6.28 + tSec * (3.0 + rand() * 4.0),
          rand() * 6.28
        );
        this.dummy.scale.set(sx, sy, 1);
        this.dummy.updateMatrix();

        this.shardMesh.setMatrixAt(idx, this.dummy.matrix);
        this.tmpCol.set(isRibbon ? '#EAF6FF' : '#7CE8FF').multiplyScalar(1.1 + (1 - life) * 0.95);
        this.shardMesh.setColorAt(idx, this.tmpCol);
        idx++;
      }
    }

    this.shardMesh.count = idx;
    this.shardMesh.visible = idx > 0;
    this.shardMesh.instanceMatrix.needsUpdate = true;
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
  }

  public updateClimaxClash(
    active: boolean,
    impactPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    progress: number,
    flashIntensity: number,
    wardOpacity: number,
    timeSec: number
  ): void {
    if (!active) {
      this.shockwaveMesh.visible = false;
      this.clashWardGroup.visible = false;
      this.clashFlashMesh.visible = false;
      return;
    }

    const swOpacity = Math.max(0, 1.0 - progress * 0.88) * 0.95;
    this.shockwaveMesh.visible = swOpacity > 0.01;
    if (this.shockwaveMesh.visible) {
      this.shockwaveMesh.position.copy(impactPos);
      this.shockwaveMesh.lookAt(cameraPos);
      this.shockwaveMat.uniforms.uProgress.value = Math.min(1, progress);
      this.shockwaveMat.uniforms.uOpacity.value = swOpacity;
    }

    this.clashWardGroup.visible = wardOpacity > 0.01;
    if (this.clashWardGroup.visible) {
      this.clashWardGroup.position.copy(impactPos).add(new THREE.Vector3(0.42, 0.0, 0));
      this.clashWardMat.uniforms.uOpacity.value = wardOpacity;
      this.clashWardMat.uniforms.uTime.value = timeSec;
    }

    this.clashFlashMesh.visible = flashIntensity > 0.01;
    if (this.clashFlashMesh.visible) {
      this.clashFlashMesh.position.copy(impactPos);
      this.clashFlashMesh.lookAt(cameraPos);
      const s = 0.82 + flashIntensity * 0.65;
      this.clashFlashMesh.scale.set(s * 1.45, s, 1);
      this.clashFlashMat.uniforms.uOpacity.value = flashIntensity;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
