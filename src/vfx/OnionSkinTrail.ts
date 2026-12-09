import * as THREE from 'three';
import { createSmearAfterimageMaterial } from '../shaders/SmearShader';

export interface OnionSkinSample {
  visible: boolean;
  position: THREE.Vector3;
  yaw: number;
  leanForward: number;
  leanSide: number;
  smearDir: THREE.Vector3;
  smearStretch: number;
  opacity?: number;
}

export interface OnionSkinTrailOptions {
  layerCount?: number; // 4-5 posed fading shells
  opacities?: number[];
  baseColor?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  streakColor?: THREE.ColorRepresentation;
}

/**
 * Reusable Sakuga Onion-Skin Afterimage Trail System:
 * Renders 4-5 posed translucent white-cloaked ghost shells trailing any super-speed mover
 * at staggered frame offsets (opacity: 0.60 -> 0.38 -> 0.22 -> 0.12 -> 0.06), with
 * directional anisotropic smear, cyan-white Fresnel rim glow, and speed-streak wake ribbons.
 */
export class OnionSkinTrail {
  public readonly group = new THREE.Group();
  public readonly layerCount: number;

  private readonly shells: Array<{
    root: THREE.Group;
    body: THREE.Group;
    material: THREE.ShaderMaterial;
    defaultOpacity: number;
  }> = [];

  private readonly ribbonMesh: THREE.Mesh;
  private readonly ribbonMat: THREE.ShaderMaterial;
  private readonly ribbonSegments = 24;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(opts: OnionSkinTrailOptions = {}) {
    this.layerCount = opts.layerCount ?? 5;
    const defaultOpacities = opts.opacities ?? [0.60, 0.38, 0.22, 0.12, 0.06];
    this.group.name = 'OnionSkinTrail';

    const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geometries.push(g);
      return g;
    };

    // Shared sleek white-cloaked phantom silhouette geometries (cloak + mantle + hood + casting arm)
    const cloakGeom = trackGeom(new THREE.CylinderGeometry(0.145, 0.44, 1.48, 18, 4, true));
    cloakGeom.translate(0, 0.78, 0);

    const mantleGeom = trackGeom(new THREE.CylinderGeometry(0.15, 0.31, 0.50, 16, 2, true));
    mantleGeom.translate(0, 1.30, 0);

    const hoodGeom = trackGeom(new THREE.SphereGeometry(0.172, 14, 12));
    hoodGeom.scale(0.92, 1.15, 1.22);
    hoodGeom.translate(0, 1.68, 0);

    const sleeveGeom = trackGeom(new THREE.CylinderGeometry(0.055, 0.088, 0.52, 10, 1, true));
    sleeveGeom.rotateX(Math.PI * 0.45);
    sleeveGeom.translate(0.16, 1.26, 0.24);

    for (let i = 0; i < this.layerCount; i++) {
      const defOp = defaultOpacities[Math.min(i, defaultOpacities.length - 1)];
      const mat = createSmearAfterimageMaterial({
        baseColor: opts.baseColor ?? '#EEF6FF',
        rimColor: opts.rimColor ?? '#7CE8FF',
        opacity: defOp,
        smearStretch: 0.32 + i * 0.18,
        rimPower: 1.9 + i * 0.15,
      });
      this.materials.push(mat);

      const shellRoot = new THREE.Group();
      const shellBody = new THREE.Group();
      shellRoot.add(shellBody);
      shellRoot.visible = false;

      const mCloak = new THREE.Mesh(cloakGeom, mat);
      const mMantle = new THREE.Mesh(mantleGeom, mat);
      const mHood = new THREE.Mesh(hoodGeom, mat);
      const mSleeve = new THREE.Mesh(sleeveGeom, mat);
      mCloak.renderOrder = 5 + i;
      mMantle.renderOrder = 5 + i;
      mHood.renderOrder = 5 + i;
      mSleeve.renderOrder = 5 + i;

      shellBody.add(mCloak, mMantle, mHood, mSleeve);
      this.group.add(shellRoot);

      this.shells.push({
        root: shellRoot,
        body: shellBody,
        material: mat,
        defaultOpacity: defOp,
      });
    }

    // Continuous spectral speed-streak wake ribbon connecting all onion-skin positions
    const ribbonGeom = trackGeom(new THREE.BufferGeometry());
    const vertCount = (this.ribbonSegments + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i <= this.ribbonSegments; i++) {
      const u = i / this.ribbonSegments;
      uvs[i * 4 + 0] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
      if (i < this.ribbonSegments) {
        const b = i * 2;
        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    ribbonGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    ribbonGeom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    ribbonGeom.setIndex(indices);

    this.ribbonMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(opts.streakColor ?? '#7CE8FF') },
        uCoreColor: { value: new THREE.Color('#F2FBFF') },
        uOpacity: { value: 0.42 },
        uTime: { value: 0 },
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
        uniform vec3 uCoreColor;
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          // vUv.x = 0 at leading mover, 1 at trailing tail (strictly NaN-safe!)
          float invU = max(1.0 - vUv.x, 0.0001);
          float along = invU * sqrt(invU) * smoothstep(0.0, 0.08, vUv.x);
          float d1 = (vUv.y - 0.25) * 9.0;
          float d2 = (vUv.y - 0.55) * 8.0;
          float d3 = (vUv.y - 0.80) * 10.0;
          float band1 = exp(-(d1 * d1));
          float band2 = exp(-(d2 * d2));
          float band3 = exp(-(d3 * d3));
          float bands = clamp(band1 * 0.75 + band2 * 1.0 + band3 * 0.7, 0.0, 1.0);
          float shimmer = 0.8 + 0.2 * sin(vUv.x * 22.0 - uTime * 20.0);
          vec3 col = mix(uColor, uCoreColor, band2 * 0.65) * 1.55;
          float a = clamp(along * bands * shimmer * uOpacity, 0.0, 0.95);
          if (a < 0.005) discard;
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    this.materials.push(this.ribbonMat);

    this.ribbonMesh = new THREE.Mesh(ribbonGeom, this.ribbonMat);
    this.ribbonMesh.frustumCulled = false;
    this.ribbonMesh.visible = false;
    this.ribbonMesh.renderOrder = 4;
    this.group.add(this.ribbonMesh);
  }

  public update(
    samples: OnionSkinSample[],
    timeSec: number,
    ribbonOpacity = 0.48,
    headPosition?: THREE.Vector3
  ): void {
    const activePts: THREE.Vector3[] = [];
    if (headPosition) {
      activePts.push(headPosition.clone());
    }

    for (let i = 0; i < this.shells.length; i++) {
      const shell = this.shells[i];
      const s = samples[i];
      if (!s || !s.visible) {
        shell.root.visible = false;
        continue;
      }

      shell.root.visible = true;
      shell.root.position.copy(s.position);
      shell.root.rotation.set(0, s.yaw, 0);
      shell.body.rotation.set(s.leanForward, 0, s.leanSide);

      shell.material.uniforms.uOpacity.value = s.opacity ?? shell.defaultOpacity;
      if (s.smearDir.lengthSq() > 1e-6) {
        shell.material.uniforms.uSmearDir.value.copy(s.smearDir).normalize();
      }
      shell.material.uniforms.uSmearStretch.value = s.smearStretch;
      shell.material.uniforms.uTime.value = timeSec;

      activePts.push(s.position.clone());
    }

    // Update continuous vertical spectral ribbon along the trajectory points
    if (activePts.length >= 2 && ribbonOpacity > 0.01) {
      this.ribbonMesh.visible = true;
      this.ribbonMat.uniforms.uOpacity.value = ribbonOpacity;
      this.ribbonMat.uniforms.uTime.value = timeSec;

      const curve = new THREE.CatmullRomCurve3(activePts);
      const posAttr = this.ribbonMesh.geometry.attributes.position as THREE.BufferAttribute;
      const p = new THREE.Vector3();

      for (let i = 0; i <= this.ribbonSegments; i++) {
        const u = i / this.ribbonSegments;
        curve.getPoint(u, p);
        const yBottom = p.y + 0.32 + u * 0.22;
        const yTop = p.y + 1.58 - u * 0.26;
        posAttr.setXYZ(i * 2 + 0, p.x, yBottom, p.z);
        posAttr.setXYZ(i * 2 + 1, p.x, yTop, p.z);
      }
      posAttr.needsUpdate = true;
    } else {
      this.ribbonMesh.visible = false;
    }
  }

  public hide(): void {
    for (const s of this.shells) s.root.visible = false;
    this.ribbonMesh.visible = false;
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
