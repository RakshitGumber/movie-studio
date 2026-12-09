import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class BiquadFilter {
  constructor(sr) {
    this.sr = sr;
    this.b0 = 1;
    this.b1 = 0;
    this.b2 = 0;
    this.a1 = 0;
    this.a2 = 0;
    this.x1 = 0;
    this.x2 = 0;
    this.y1 = 0;
    this.y2 = 0;
  }

  setBandpass(freq, q) {
    const f = Math.max(25, Math.min(this.sr * 0.44, freq));
    const w0 = (2 * Math.PI * f) / this.sr;
    const alpha = Math.sin(w0) / (2 * Math.max(0.25, q));
    const cosw0 = Math.cos(w0);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b1 = 0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setLowpass(freq, q = 0.707) {
    const f = Math.max(25, Math.min(this.sr * 0.44, freq));
    const w0 = (2 * Math.PI * f) / this.sr;
    const alpha = Math.sin(w0) / (2 * Math.max(0.25, q));
    const cosw0 = Math.cos(w0);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cosw0) / 2) / a0;
    this.b1 = (1 - cosw0) / a0;
    this.b2 = ((1 - cosw0) / 2) / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

class PinkNoise {
  constructor(seed) {
    this.rand = mulberry32(seed);
    this.b0 = 0;
    this.b1 = 0;
    this.b2 = 0;
    this.b3 = 0;
    this.b4 = 0;
    this.b5 = 0;
    this.b6 = 0;
  }

  next() {
    const white = this.rand() * 2 - 1;
    this.b0 = 0.99886 * this.b0 + white * 0.0555179;
    this.b1 = 0.99332 * this.b1 + white * 0.0750759;
    this.b2 = 0.96900 * this.b2 + white * 0.1538520;
    this.b3 = 0.86650 * this.b3 + white * 0.3104856;
    this.b4 = 0.55000 * this.b4 + white * 0.5329522;
    this.b5 = -0.7616 * this.b5 - white * 0.0168980;
    const out = this.b0 + this.b1 + this.b2 + this.b3 + this.b4 + this.b5 + this.b6 + white * 0.5362;
    this.b6 = white * 0.115926;
    return out * 0.12;
  }
}

function interpKeyframes(keyframes, frame) {
  if (frame <= keyframes[0].frame) return keyframes[0].strength;
  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      const u = (frame - a.frame) / Math.max(1e-5, b.frame - a.frame);
      const s = u * u * (3 - 2 * u);
      return a.strength + (b.strength - a.strength) * s;
    }
  }
  return keyframes[keyframes.length - 1].strength;
}

function panGains(pan) {
  const p = Math.max(-1, Math.min(1, pan));
  const angle = ((p + 1) * 0.25) * Math.PI;
  return [Math.cos(angle), Math.sin(angle)];
}

function writeStereoWav(left, right, sampleRate, outPath) {
  const numSamples = left.length;
  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = numSamples * numChannels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
  buf.writeUInt16LE(numChannels * bytesPerSample, 32);
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-1, Math.min(1, Math.tanh(left[i] * 0.92)));
    const r = Math.max(-1, Math.min(1, Math.tanh(right[i] * 0.92)));
    buf.writeInt16LE(Math.round(l * 32767), offset);
    buf.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }

  return fs.writeFile(outPath, buf);
}

async function main() {
  const cuePath = path.join(ROOT_DIR, 'src', 'scenes', 'dawn-ambush', 'audio-cues.json');
  const cuesData = JSON.parse(await fs.readFile(cuePath, 'utf8'));

  const sr = cuesData.sampleRate || 48000;
  const fps = cuesData.fps || 24;
  const totalSamples = Math.round((cuesData.durationSec || 10.0) * sr);

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // === 1. NOLAN 42Hz + 84Hz FILTERED SAW/SINE SUB-BASS TENSION DRONE ===
  const drone = cuesData.beds.subDrone;
  const droneLpL = new BiquadFilter(sr);
  const droneLpR = new BiquadFilter(sr);
  let phase42 = 0;
  let phase84 = 0;
  let phaseDetune = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const frame = t * fps;
    const lfo = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.31 * t);

    // Tension swells steadily to f180, hard-ducks -18dB on smash-cut (f180), blooms back f192..240
    let env = 0.16 + 0.44 * Math.pow(Math.min(1, frame / drone.swellPeakFrame), 1.45);
    if (frame >= 72 && frame <= 76) {
      // Subtle sixth-sense hollow breath
      env *= 0.65;
    }
    if (frame >= drone.duckAtFrame) {
      const duckGain = Math.pow(10, (drone.duckDb || -18) / 20); // ~0.126
      const bloomT = Math.max(0, Math.min(1, (frame - drone.bloomBackFrame) / 28));
      const smoothBloom = bloomT * bloomT * (3 - 2 * bloomT);
      env = 0.55 * (duckGain + (0.78 - duckGain) * smoothBloom);
    }

    phase42 = (phase42 + drone.fundamentalHz / sr) % 1;
    phase84 = (phase84 + drone.harmonicHz / sr) % 1;
    phaseDetune = (phaseDetune + (drone.harmonicHz * 1.006) / sr) % 1;

    const sineSub = Math.sin(2 * Math.PI * phase42);
    const saw84L = (2 * phase84 - 1) * 0.55;
    const saw84R = (2 * phaseDetune - 1) * 0.55;

    if (i % 64 === 0) {
      const cutoff = 95 + 150 * Math.min(1, frame / 180) + lfo * 45;
      droneLpL.setLowpass(cutoff, 1.35);
      droneLpR.setLowpass(cutoff * 1.04, 1.35);
    }

    const sL = (sineSub * 0.72 + droneLpL.process(saw84L) * 0.68) * env;
    const sR = (sineSub * 0.72 + droneLpR.process(saw84R) * 0.68) * env;
    left[i] += sL;
    right[i] += sR;
  }

  // === 2. ZELVA STEREO PINK-NOISE DAWN WIND BED (320Hz & 920Hz dual bandpass) ===
  const wind = cuesData.beds.dawnWind;
  const pinkL = new PinkNoise(1001);
  const pinkR = new PinkNoise(2002);
  const bpLowL = new BiquadFilter(sr);
  const bpLowR = new BiquadFilter(sr);
  const bpHighL = new BiquadFilter(sr);
  const bpHighR = new BiquadFilter(sr);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const frame = t * fps;
    const strength = interpKeyframes(wind.keyframes, frame);

    if (i % 64 === 0) {
      const mod = 1 + 0.14 * Math.sin(t * 1.7);
      bpLowL.setBandpass(wind.bandpassLowHz * mod, 2.2);
      bpLowR.setBandpass(wind.bandpassLowHz * (mod * 1.05), 2.2);
      bpHighL.setBandpass(wind.bandpassHighHz * (0.94 + 0.12 * Math.cos(t * 2.3)), 3.2);
      bpHighR.setBandpass(wind.bandpassHighHz * (1.02 + 0.12 * Math.sin(t * 1.9)), 3.2);
    }

    const nL = pinkL.next();
    const nR = pinkR.next();
    const wL = (bpLowL.process(nL) * 0.95 + bpHighL.process(nL) * 0.45) * strength * 0.42;
    const wR = (bpLowR.process(nR) * 0.95 + bpHighR.process(nR) * 0.45) * strength * 0.42;
    left[i] += wL;
    right[i] += wR;
  }

  // === 3. TIMESTAMPED FOLEY & SYNTHESIZED WHISPERED VOCAL CUES ===
  const foleyRand = mulberry32(7777);

  for (const cue of cuesData.cues) {
    const startIdx = Math.floor((cue.frame / fps) * sr);
    const durSamples = Math.floor((cue.durationFrames / fps) * sr);

    if (cue.type === 'whispered_vocal') {
      // "It's - been - a - long - time." 5-syllable airy formant whisper + cold reverb tail
      const syllables = [
        { t0: 0.0, len: 0.14, f1: 420, f2: 1950, f3: 2700, amp: 0.72 }, // It's
        { t0: 0.18, len: 0.16, f1: 450, f2: 1820, f3: 2550, amp: 0.78 }, // been
        { t0: 0.36, len: 0.11, f1: 620, f2: 1220, f3: 2420, amp: 0.55 }, // a
        { t0: 0.52, len: 0.34, f1: 540, f2: 920, f3: 2350, amp: 0.95 }, // long
        { t0: 0.92, len: 0.42, f1: 660, f2: 1580, f3: 2620, amp: 1.0 }, // time
      ];
      const f1Filt = new BiquadFilter(sr);
      const f2Filt = new BiquadFilter(sr);
      const f3Filt = new BiquadFilter(sr);
      const [gL, gR] = panGains(cue.pan || 0);
      const tailSamples = Math.floor(0.45 * sr);

      for (let k = 0; k < durSamples + tailSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const localSec = k / sr;

        let active = null;
        let sylEnv = 0;
        for (const s of syllables) {
          if (localSec >= s.t0 && localSec <= s.t0 + s.len) {
            active = s;
            const u = (localSec - s.t0) / s.len;
            sylEnv = Math.sin(u * Math.PI) * s.amp;
            break;
          }
        }

        if (active && k % 32 === 0) {
          f1Filt.setBandpass(active.f1, 4.5);
          f2Filt.setBandpass(active.f2, 5.5);
          f3Filt.setBandpass(active.f3, 6.0);
        }

        const breathNoise = (foleyRand() * 2 - 1) * 0.75;
        // Faint eerie glottal whisper undertone (148Hz falling gently to 124Hz)
        const pitchHz = 148 - 22 * Math.min(1, localSec / 1.4);
        const vocalCore = Math.sin(2 * Math.PI * pitchHz * localSec) * 0.22;
        const src = (breathNoise + vocalCore) * sylEnv;

        const formantOut = (f1Filt.process(src) * 1.1 + f2Filt.process(src) * 0.9 + f3Filt.process(src) * 0.55) * cue.gain * 0.55;
        left[idx] += formantOut * gL;
        right[idx] += formantOut * gR;
        // Simple eerie dawn street slapback echo (+115ms)
        const echoIdx = idx + Math.floor(0.115 * sr);
        if (echoIdx < totalSamples) {
          left[echoIdx] += formantOut * 0.24 * gR;
          right[echoIdx] += formantOut * 0.24 * gL;
        }
      }
    } else if (cue.type === 'armor_grip_clink') {
      const [gL, gR] = panGains(cue.pan || -0.3);
      const modes = [1180, 2410, 3890, 5120];
      const bp = new BiquadFilter(sr);
      bp.setBandpass(950, 2.0);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        let metal = 0;
        for (let m = 0; m < modes.length; m++) {
          metal += Math.sin(2 * Math.PI * modes[m] * lt) * Math.exp(-lt * (22 + m * 14)) * (0.4 / (m + 1));
        }
        const leather = bp.process(foleyRand() * 2 - 1) * Math.exp(-lt * 18) * 0.35;
        const sig = (metal + leather) * cue.gain;
        left[idx] += sig * gL;
        right[idx] += sig * gR;
      }
    } else if (cue.type === 'suction_sweep') {
      const bp = new BiquadFilter(sr);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const u = k / durSamples;
        const env = Math.pow(u, 1.8) * Math.sin((1 - u) * Math.PI * 0.5 + 0.15);
        if (k % 32 === 0) {
          bp.setBandpass(220 + (1 - u) * 1650, 2.4);
        }
        const subPull = Math.sin(2 * Math.PI * (96 - 62 * u) * (k / sr)) * 0.45;
        const air = bp.process(foleyRand() * 2 - 1) * 0.8;
        const sig = (subPull + air) * env * cue.gain * 0.6;
        left[idx] += sig;
        right[idx] += sig;
      }
    } else if (cue.type === 'armor_cobble_turn') {
      const [gL, gR] = panGains(cue.pan || -0.2);
      const bpStone = new BiquadFilter(sr);
      const bpPlate = new BiquadFilter(sr);
      bpStone.setBandpass(620, 1.4);
      bpPlate.setBandpass(2100, 3.8);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const u = k / durSamples;
        const env = Math.sin(u * Math.PI) * Math.exp(-lt * 2.8);
        const raw = foleyRand() * 2 - 1;
        const stone = bpStone.process(raw) * 0.9;
        const plate = bpPlate.process(raw) * 0.5 + Math.sin(2 * Math.PI * 740 * lt) * Math.exp(-lt * 16) * 0.35;
        const thud = Math.sin(2 * Math.PI * (78 - 32 * u) * lt) * Math.exp(-lt * 12) * 0.55;
        const sig = (stone + plate + thud) * env * cue.gain * 0.85;
        left[idx] += sig * gL;
        right[idx] += sig * gR;
      }
    } else if (cue.type === 'doppler_lr_whoosh') {
      // Stereo Left -> Right Doppler speed-whoosh + crisp silk cloak snap!
      const bpL = new BiquadFilter(sr);
      const bpR = new BiquadFilter(sr);
      const silkBp = new BiquadFilter(sr);
      silkBp.setBandpass(3400, 2.5);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const u = k / durSamples;
        const pan = (cue.panStart ?? -0.92) + ((cue.panEnd ?? 0.92) - (cue.panStart ?? -0.92)) * u;
        const [gL, gR] = panGains(pan);

        // Peak Doppler intensity right across center sweep
        const bell = Math.exp(-Math.pow((u - 0.45) / 0.26, 2));
        if (k % 32 === 0) {
          const dopplerFreq = 240 + 2250 * bell;
          bpL.setBandpass(dopplerFreq, 1.8);
          bpR.setBandpass(dopplerFreq * 1.06, 1.8);
        }

        const n = foleyRand() * 2 - 1;
        const airL = bpL.process(n) * bell * 1.3;
        const airR = bpR.process(n) * bell * 1.3;
        const subWhoosh = Math.sin(2 * Math.PI * (120 * (1.25 - 0.65 * u)) * (k / sr)) * bell * 0.45;

        // Sharp silk-cloak snap transient near center pass (u ~ 0.38)
        const snapDist = Math.abs(u - 0.38);
        const snapEnv = snapDist < 0.04 ? Math.exp(-snapDist * 90) : 0;
        const silkSnap = silkBp.process(foleyRand() * 2 - 1) * snapEnv * 1.65;

        left[idx] += (airL + subWhoosh + silkSnap) * cue.gain * gL;
        right[idx] += (airR + subWhoosh + silkSnap) * cue.gain * gR;
      }
    } else if (cue.type === 'jolt_heartbeat') {
      const bp = new BiquadFilter(sr);
      bp.setBandpass(1450, 2.2);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        // Sharp head-whip whoosh at t=0
        const whip = bp.process(foleyRand() * 2 - 1) * Math.exp(-lt * 26) * 0.65;
        // Visceral double heartbeat thump (lub at 0.03s, dub at 0.24s)
        const lubT = Math.max(0, lt - 0.03);
        const lub = lt >= 0.03 ? Math.sin(2 * Math.PI * (62 - 22 * Math.min(1, lubT * 6)) * lubT) * Math.exp(-lubT * 18) : 0;
        const dubT = Math.max(0, lt - 0.24);
        const dub = lt >= 0.24 ? Math.sin(2 * Math.PI * (52 - 18 * Math.min(1, dubT * 6)) * dubT) * Math.exp(-dubT * 20) * 0.78 : 0;
        const sig = (whip + (lub + dub) * 0.95) * cue.gain;
        left[idx] += sig;
        right[idx] += sig;
      }
    } else if (cue.type === 'smash_brass_sub') {
      // Nolan smash-cut dark brass + sub impact punch
      const lpL = new BiquadFilter(sr);
      const lpR = new BiquadFilter(sr);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const env = Math.min(1, lt * 120) * Math.exp(-lt * 2.1);
        if (k % 32 === 0) {
          const cut = 180 + 1850 * Math.exp(-lt * 3.8);
          lpL.setLowpass(cut, 1.4);
          lpR.setLowpass(cut * 1.05, 1.4);
        }
        const subHit = Math.sin(2 * Math.PI * (58 * Math.exp(-lt * 3.2) + 34) * lt) * Math.exp(-lt * 4.2) * 1.15;
        // Detuned dark brass fifth stack (42Hz, 63Hz, 84Hz, 126Hz)
        const saw = (f) => 2 * ((lt * f) % 1) - 1;
        const brassL = (saw(42) + saw(63.1) * 0.7 + saw(84.4) * 0.65 + saw(125.6) * 0.4) * 0.32;
        const brassR = (saw(42.2) + saw(62.8) * 0.7 + saw(83.7) * 0.65 + saw(126.4) * 0.4) * 0.32;
        const crack = (foleyRand() * 2 - 1) * Math.exp(-lt * 48) * 0.85;

        left[idx] += (subHit + lpL.process(brassL) + crack) * env * cue.gain * 0.82;
        right[idx] += (subHit + lpR.process(brassR) + crack) * env * cue.gain * 0.82;
      }
    } else if (cue.type === 'cloak_silk_settle') {
      // Intimate left-ear white cloak silk settle right next to the warrior's shoulder!
      const [gL, gR] = panGains(cue.pan ?? -0.78);
      const bp1 = new BiquadFilter(sr);
      const bp2 = new BiquadFilter(sr);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const u = k / durSamples;
        const flutter = 0.55 + 0.45 * Math.sin(lt * 22) * Math.exp(-lt * 2.5);
        const env = Math.sin(Math.min(1, u * 4) * Math.PI * 0.5) * Math.exp(-lt * 2.8) * flutter;
        if (k % 32 === 0) {
          bp1.setBandpass(1900 - 800 * u, 2.2);
          bp2.setBandpass(4200 - 1500 * u, 2.6);
        }
        const n = foleyRand() * 2 - 1;
        const silk = (bp1.process(n) * 0.85 + bp2.process(n) * 0.55) * env * cue.gain * 0.9;
        left[idx] += silk * gL;
        right[idx] += silk * gR;
      }
    }
  }

  // Clean 15ms head & tail anti-click fade
  const fadeSamples = Math.floor(0.015 * sr);
  for (let i = 0; i < fadeSamples; i++) {
    const g = i / fadeSamples;
    left[i] *= g;
    right[i] *= g;
    const tail = totalSamples - 1 - i;
    left[tail] *= g;
    right[tail] *= g;
  }

  const outDir = path.join(ROOT_DIR, 'out');
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, 'audio.wav');
  await writeStereoWav(left, right, sr, outPath);

  console.log(
    `[Audio] Synthesized deterministic 48kHz stereo WAV (${cuesData.durationSec.toFixed(1)}s, ${cuesData.cues.length} Foley cues) -> ${outPath}`
  );
}

main().catch((err) => {
  console.error('[Audio] Failed:', err);
  process.exit(1);
});
