import { execFileSync } from 'node:child_process';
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

function dbToLinear(db) {
  return Math.pow(10, db / 20);
}

function linearToDb(lin) {
  return 20 * Math.log10(Math.max(1e-9, lin));
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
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
    const f = Math.max(20, Math.min(this.sr * 0.45, freq));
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
    const f = Math.max(20, Math.min(this.sr * 0.45, freq));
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

  setHighpass(freq, q = 0.707) {
    const f = Math.max(15, Math.min(this.sr * 0.45, freq));
    const w0 = (2 * Math.PI * f) / this.sr;
    const alpha = Math.sin(w0) / (2 * Math.max(0.25, q));
    const cosw0 = Math.cos(w0);
    const a0 = 1 + alpha;
    this.b0 = ((1 + cosw0) / 2) / a0;
    this.b1 = -(1 + cosw0) / a0;
    this.b2 = ((1 + cosw0) / 2) / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setPeaking(freq, q, gainDb) {
    const f = Math.max(20, Math.min(this.sr * 0.45, freq));
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * f) / this.sr;
    const alpha = Math.sin(w0) / (2 * Math.max(0.25, q));
    const cosw0 = Math.cos(w0);
    const a0 = 1 + alpha / A;
    this.b0 = (1 + alpha * A) / a0;
    this.b1 = (-2 * cosw0) / a0;
    this.b2 = (1 - alpha * A) / a0;
    this.a1 = (-2 * cosw0) / a0;
    this.a2 = (1 - alpha / A) / a0;
  }

  setHighShelf(freq, gainDb, slope = 0.707) {
    const f = Math.max(20, Math.min(this.sr * 0.45, freq));
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * f) / this.sr;
    const cosw0 = Math.cos(w0);
    const sinw0 = Math.sin(w0);
    const alpha = (sinw0 / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;

    const a0 = A + 1 - (A - 1) * cosw0 + twoSqrtAAlpha;
    this.b0 = (A * (A + 1 + (A - 1) * cosw0 + twoSqrtAAlpha)) / a0;
    this.b1 = (-2 * A * (A - 1 + (A + 1) * cosw0)) / a0;
    this.b2 = (A * (A + 1 + (A - 1) * cosw0 - twoSqrtAAlpha)) / a0;
    this.a1 = (2 * (A - 1 - (A + 1) * cosw0)) / a0;
    this.a2 = (A + 1 - (A - 1) * cosw0 - twoSqrtAAlpha) / a0;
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
    this.b2 = 0.969 * this.b2 + white * 0.153852;
    this.b3 = 0.8665 * this.b3 + white * 0.3104856;
    this.b4 = 0.55 * this.b4 + white * 0.5329522;
    this.b5 = -0.7616 * this.b5 - white * 0.016898;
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
  const angle = (p + 1) * 0.25 * Math.PI;
  return [Math.cos(angle), Math.sin(angle)];
}

/**
 * Generates a crystal-clear 48kHz 16-bit mono PCM spoken WAV stem using Windows System.Speech.
 */
function synthesizeWindowsTtsStem(text, outWavPath, sampleRate = 48000) {
  const safeText = text.replace(/'/g, "''");
  const safePath = outWavPath.replace(/'/g, "''");
  const psScript = [
    'Add-Type -AssemblyName System.Speech;',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
    '$voices = $s.GetInstalledVoices() | Where-Object { $_.Enabled };',
    "$chosen = $voices | Where-Object { $_.VoiceInfo.Name -match 'David|Mark|George|Daniel' -or $_.VoiceInfo.Gender -eq 'Male' } | Select-Object -First 1;",
    'if (-not $chosen) { $chosen = $voices | Select-Object -First 1; }',
    'if ($chosen) { $s.SelectVoice($chosen.VoiceInfo.Name); }',
    '$s.Rate = -2;',
    '$s.Volume = 100;',
    `$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(${sampleRate}, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono);`,
    `$s.SetOutputToWaveFile('${safePath}', $fmt);`,
    `$s.Speak('${safeText}');`,
    '$s.Dispose();',
    'if ($chosen) { Write-Output $chosen.VoiceInfo.Name }',
  ].join(' ');

  const voiceName = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    encoding: 'utf8',
  }).trim();
  return voiceName || 'System.Speech Default';
}

/**
 * Parses a PCM WAV file (16-bit or 32-bit float, mono or stereo) and resamples cleanly to targetSr.
 */
async function readMonoWav(wavPath, targetSr) {
  const buf = await fs.readFile(wavPath);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`Invalid WAV file: ${wavPath}`);
  }

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let srcSr = targetSr;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ') {
      audioFormat = buf.readUInt16LE(bodyStart);
      numChannels = buf.readUInt16LE(bodyStart + 2);
      srcSr = buf.readUInt32LE(bodyStart + 4);
      bitsPerSample = buf.readUInt16LE(bodyStart + 14);
    } else if (chunkId === 'data') {
      dataStart = bodyStart;
      dataSize = Math.min(chunkSize, buf.length - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (dataStart < 0 || dataSize <= 0) {
    throw new Error(`Missing data chunk in WAV file: ${wavPath}`);
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameStride = bytesPerSample * numChannels;
  const srcFrames = Math.floor(dataSize / frameStride);
  const mono = new Float32Array(srcFrames);

  for (let i = 0; i < srcFrames; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const p = dataStart + i * frameStride + ch * bytesPerSample;
      if (audioFormat === 3 && bitsPerSample === 32) {
        sum += buf.readFloatLE(p);
      } else if (bitsPerSample === 16) {
        sum += buf.readInt16LE(p) / 32768;
      } else if (bitsPerSample === 24) {
        const b0 = buf[p];
        const b1 = buf[p + 1];
        const b2 = buf[p + 2];
        let val = b0 | (b1 << 8) | (b2 << 16);
        if (val & 0x800000) val |= ~0xffffff;
        sum += val / 8388608;
      }
    }
    mono[i] = sum / numChannels;
  }

  if (srcSr === targetSr) return mono;

  // High-precision linear interpolation resample if source sample rate differs
  const outLen = Math.max(1, Math.round((srcFrames * targetSr) / srcSr));
  const resampled = new Float32Array(outLen);
  const ratio = srcSr / targetSr;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = mono[Math.min(srcFrames - 1, idx)];
    const b = mono[Math.min(srcFrames - 1, idx + 1)];
    resampled[i] = a + (b - a) * frac;
  }
  return resampled;
}

/**
 * Trims dead leading/trailing silence from a speech stem while preserving natural breath pads.
 */
function trimSpeechSilence(samples, sr, threshLinear = 0.008) {
  let first = 0;
  while (first < samples.length && Math.abs(samples[first]) < threshLinear) first++;
  let last = samples.length - 1;
  while (last > first && Math.abs(samples[last]) < threshLinear) last--;

  if (first >= last) return samples;
  const prePad = Math.floor(0.02 * sr);
  const postPad = Math.floor(0.08 * sr);
  const s0 = Math.max(0, first - prePad);
  const s1 = Math.min(samples.length, last + postPad);
  const out = samples.slice(s0, s1);

  const fadeN = Math.min(Math.floor(0.012 * sr), Math.floor(out.length / 4));
  for (let i = 0; i < fadeN; i++) {
    const g = i / fadeN;
    out[i] *= g;
    out[out.length - 1 - i] *= g;
  }
  return out;
}

/**
 * Cinema vocal processing chain:
 * - High-pass 110Hz (removes rumble/DC so sub-bass stays 100% separate)
 * - Presence EQ +3.0dB @ 2.8kHz (Q=1.1) for crisp syllable intelligibility
 * - Gentle air-smoothing LPF @ 11.5kHz
 * - Transparent broadcast vocal leveling (3:1 soft compression above -18 dBFS) so quiet vowels & consonants stay effortlessly clear
 * - Clean peak normalization to targetPeak (-1.6 dBFS dry)
 */
function processCinemaVocalStem(rawMono, sr, targetPeak = 0.83) {
  const trimmed = trimSpeechSilence(rawMono, sr);
  const hpf = new BiquadFilter(sr);
  const presence = new BiquadFilter(sr);
  const deHarsh = new BiquadFilter(sr);

  hpf.setHighpass(110, 0.707);
  presence.setPeaking(2800, 1.1, 3.0);
  deHarsh.setLowpass(11500, 0.707);

  const eqBuf = new Float32Array(trimmed.length);
  let rawPeak = 0;
  for (let i = 0; i < trimmed.length; i++) {
    let s = hpf.process(trimmed[i]);
    s = presence.process(s);
    s = deHarsh.process(s);
    eqBuf[i] = s;
    const a = Math.abs(s);
    if (a > rawPeak) rawPeak = a;
  }

  // Pre-normalize to -1 dBFS before smooth broadcast leveling
  const preGain = rawPeak > 1e-5 ? 0.89 / rawPeak : 1.0;

  // Transparent vocal compressor (threshold -18 dBFS, ratio 3.2:1, attack 6ms, release 85ms)
  const thresh = dbToLinear(-18.0);
  const ratio = 3.2;
  const att = Math.exp(-1 / (0.006 * sr));
  const rel = Math.exp(-1 / (0.085 * sr));
  let env = 0;

  const processed = new Float32Array(trimmed.length);
  let compPeak = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const x = eqBuf[i] * preGain;
    const ax = Math.abs(x);
    env = ax > env ? att * env + (1 - att) * ax : rel * env + (1 - rel) * ax;
    let g = 1.0;
    if (env > thresh) {
      const overDb = linearToDb(env / thresh);
      const reducedDb = overDb * (1 - 1 / ratio);
      g = dbToLinear(-reducedDb);
    }
    const y = x * g;
    processed[i] = y;
    const ay = Math.abs(y);
    if (ay > compPeak) compPeak = ay;
  }

  const normGain = compPeak > 1e-5 ? targetPeak / compPeak : 1.0;
  let postPeak = 0;
  let sumSq = 0;
  for (let i = 0; i < processed.length; i++) {
    const s = processed[i] * normGain;
    processed[i] = s;
    const a = Math.abs(s);
    if (a > postPeak) postPeak = a;
    sumSq += s * s;
  }

  const rms = Math.sqrt(sumSq / Math.max(1, processed.length));
  return {
    samples: processed,
    durationSec: processed.length / sr,
    peakDb: linearToDb(postPeak),
    rmsDb: linearToDb(rms),
  };
}

/**
 * Smooth lookahead-style stereo peak limiter & DC blocker targeting strict -1.0 dBFS ceiling (0.89125)
 * with zero hard clipping and transparent dynamics.
 */
function masterStereoBus(left, right, sr, ceilingDb = -1.0) {
  const n = left.length;
  const ceiling = dbToLinear(ceilingDb); // 0.89125

  // 1. Clean 22Hz DC/infrasonic high-pass on master bus
  const dcL = new BiquadFilter(sr);
  const dcR = new BiquadFilter(sr);
  dcL.setHighpass(22, 0.707);
  dcR.setHighpass(22, 0.707);

  for (let i = 0; i < n; i++) {
    left[i] = dcL.process(left[i]);
    right[i] = dcR.process(right[i]);
  }

  // 2. Smooth stereo-linked gain-reduction envelope limiter (3ms attack / 65ms release)
  const attackCoeff = Math.exp(-1 / (0.003 * sr));
  const releaseCoeff = Math.exp(-1 / (0.065 * sr));
  const softKneeStart = ceiling * 0.82;
  let env = 0;

  let peakBefore = 0;
  for (let i = 0; i < n; i++) {
    const absMax = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (absMax > peakBefore) peakBefore = absMax;
    if (absMax > env) {
      env = attackCoeff * env + (1 - attackCoeff) * absMax;
    } else {
      env = releaseCoeff * env + (1 - releaseCoeff) * absMax;
    }

    let gain = 1.0;
    if (env > softKneeStart) {
      const targetLevel =
        softKneeStart + (ceiling - softKneeStart) * Math.tanh((env - softKneeStart) / (ceiling - softKneeStart));
      gain = targetLevel / env;
    }

    let l = left[i] * gain;
    let r = right[i] * gain;

    // Final safety soft-ceiling clamp strictly <= ceiling (-1.0 dBFS), zero harsh clip
    if (Math.abs(l) > ceiling) {
      l = Math.sign(l) * ceiling * Math.tanh(Math.abs(l) / ceiling);
    }
    if (Math.abs(r) > ceiling) {
      r = Math.sign(r) * ceiling * Math.tanh(Math.abs(r) / ceiling);
    }
    left[i] = l;
    right[i] = r;
  }

  // 3. Clean 15ms head & tail anti-click fade
  const fadeSamples = Math.floor(0.015 * sr);
  for (let i = 0; i < fadeSamples; i++) {
    const g = i / fadeSamples;
    left[i] *= g;
    right[i] *= g;
    const tail = n - 1 - i;
    left[tail] *= g;
    right[tail] *= g;
  }

  // Compute post-master stats
  let peakAfter = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    peakAfter = Math.max(peakAfter, Math.abs(left[i]), Math.abs(right[i]));
    sumSq += 0.5 * (left[i] * left[i] + right[i] * right[i]);
  }
  const rmsAfter = Math.sqrt(sumSq / Math.max(1, n));

  return {
    peakBeforeDb: linearToDb(peakBefore),
    peakAfterDb: linearToDb(peakAfter),
    rmsAfterDb: linearToDb(rmsAfter),
  };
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
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
  buf.writeUInt16LE(numChannels * bytesPerSample, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    buf.writeInt16LE(Math.round(l * 32767), offset);
    buf.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }

  return fs.writeFile(outPath, buf);
}

/**
 * Sidechain duck envelope: ducks drone & wind beds by -12 dB during spoken line (1.4s - 3.4s)
 * with smooth 140ms attack/release ramps so every syllable is crystal clear.
 */
function speechSidechainGain(tSec) {
  const duckIn = smoothstep(1.36, 1.5, tSec);
  const duckOut = 1 - smoothstep(3.26, 3.42, tSec);
  const duckAmount = duckIn * duckOut;
  const duckMin = dbToLinear(-12.0); // 0.2512
  return 1.0 - duckAmount * (1.0 - duckMin);
}

async function main() {
  const cuePath = path.join(ROOT_DIR, 'src', 'scenes', 'dawn-ambush', 'audio-cues.json');
  const cuesData = JSON.parse(await fs.readFile(cuePath, 'utf8'));

  const sr = cuesData.sampleRate || 48000;
  const fps = cuesData.fps || 24;
  const totalSamples = Math.round((cuesData.durationSec || 10.0) * sr);

  const outDir = path.join(ROOT_DIR, 'out');
  await fs.mkdir(outDir, { recursive: true });

  // === 0. GENERATE REAL SPOKEN VOICE STEM VIA WINDOWS SYSTEM.SPEECH ===
  const voiceCue = cuesData.cues.find((c) => c.type === 'spoken_tts_vocal' || c.type === 'whispered_vocal');
  const voiceLineText = voiceCue?.text || "It's been a long time.";
  const voiceWavPath = path.join(outDir, 'voice_line.wav');
  const usedVoice = synthesizeWindowsTtsStem(voiceLineText, voiceWavPath, sr);
  const rawVoiceMono = await readMonoWav(voiceWavPath, sr);
  const vocalStem = processCinemaVocalStem(rawVoiceMono, sr, 0.84);

  console.log(
    `[Audio] TTS voice stem ("${voiceLineText}" via ${usedVoice}) -> ${voiceWavPath} ` +
      `(${vocalStem.durationSec.toFixed(2)}s, peak=${vocalStem.peakDb.toFixed(1)} dBFS, rms=${vocalStem.rmsDb.toFixed(1)} dBFS)`
  );

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // === 1. CLEAN NOLAN SUB-BASS TENSION DRONE (Strictly Low-Passed < 95Hz, -14 dB nominal) ===
  const drone = cuesData.beds.subDrone;
  const droneLp1L = new BiquadFilter(sr);
  const droneLp2L = new BiquadFilter(sr);
  const droneLp1R = new BiquadFilter(sr);
  const droneLp2R = new BiquadFilter(sr);
  // Cascaded 24dB/oct lowpass strictly below 95Hz so midrange stays 100% mud-free
  droneLp1L.setLowpass(88, 0.707);
  droneLp2L.setLowpass(92, 0.707);
  droneLp1R.setLowpass(88, 0.707);
  droneLp2R.setLowpass(92, 0.707);

  const droneNominal = dbToLinear(-14.0); // ~0.200
  let phase42 = 0;
  let phase84L = 0;
  let phase84R = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const frame = t * fps;
    const scGain = speechSidechainGain(t);

    // Smooth cinema tension swell from -14 dB nominal toward f180 smash-cut
    let env = droneNominal * (0.72 + 0.78 * Math.pow(Math.min(1, frame / drone.swellPeakFrame), 1.4));
    if (frame >= 72 && frame <= 76) {
      // Sixth-sense hollow stillness beat
      env *= 0.55;
    }
    if (frame >= drone.duckAtFrame) {
      const duckGain = dbToLinear(drone.duckDb || -18);
      const bloomT = Math.max(0, Math.min(1, (frame - drone.bloomBackFrame) / 28));
      const smoothBloom = bloomT * bloomT * (3 - 2 * bloomT);
      env = droneNominal * 1.15 * (duckGain + (0.85 - duckGain) * smoothBloom);
    }

    env *= scGain;

    phase42 = (phase42 + drone.fundamentalHz / sr) % 1;
    phase84L = (phase84L + drone.harmonicHz / sr) % 1;
    phase84R = (phase84R + (drone.harmonicHz * 1.004) / sr) % 1;

    const sub42 = Math.sin(2 * Math.PI * phase42);
    // Smooth warm sub harmonic (sine + subtle soft-saturated 2nd harmonic, strictly < 95Hz)
    const harmL = Math.sin(2 * Math.PI * phase84L) * 0.42;
    const harmR = Math.sin(2 * Math.PI * phase84R) * 0.42;

    const rawL = sub42 * 0.78 + harmL;
    const rawR = sub42 * 0.78 + harmR;

    left[i] += droneLp2L.process(droneLp1L.process(rawL)) * env;
    right[i] += droneLp2R.process(droneLp1R.process(rawR)) * env;
  }

  // === 2. AIRY, SUBTLE STEREO DAWN WIND BED (-20 dB nominal, high-shelf breeze, swells on f110 pass) ===
  const wind = cuesData.beds.dawnWind;
  const pinkL = new PinkNoise(1001);
  const pinkR = new PinkNoise(2002);
  const windHpL = new BiquadFilter(sr);
  const windHpR = new BiquadFilter(sr);
  const windAirL = new BiquadFilter(sr);
  const windAirR = new BiquadFilter(sr);
  const windShelfL = new BiquadFilter(sr);
  const windShelfR = new BiquadFilter(sr);

  // Keep wind airy & completely clear of low-mid mud (HPF 380Hz + airy stereo high-shelf)
  windHpL.setHighpass(380, 0.707);
  windHpR.setHighpass(410, 0.707);
  windShelfL.setHighShelf(2400, 3.0, 0.707);
  windShelfR.setHighShelf(2600, 3.0, 0.707);

  const windNominal = dbToLinear(-20.0); // 0.100

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const frame = t * fps;
    const strength = interpKeyframes(wind.keyframes, frame);
    const scGain = speechSidechainGain(t);

    // Extra clean swell specifically around the f110 super-speed pass
    const speedPassSwell = 1.0 + 0.85 * smoothstep(106, 122, frame) * (1 - smoothstep(138, 152, frame));

    if (i % 64 === 0) {
      const mod = 1 + 0.12 * Math.sin(t * 1.4);
      windAirL.setBandpass(1150 * mod, 1.4);
      windAirR.setBandpass(1240 * (1 + 0.12 * Math.cos(t * 1.6)), 1.4);
    }

    const nL = pinkL.next();
    const nR = pinkR.next();
    const airyL = windShelfL.process(windAirL.process(windHpL.process(nL)));
    const airyR = windShelfR.process(windAirR.process(windHpR.process(nR)));

    const g = windNominal * strength * speedPassSwell * scGain * 1.65;
    left[i] += airyL * g;
    right[i] += airyR * g;
  }

  // === 3. TIMESTAMPED INTELLIGIBLE VOICE & CRISP FOLEY CUES ===
  const foleyRand = mulberry32(7777);

  for (const cue of cuesData.cues) {
    const startSec = typeof cue.timeSec === 'number' ? cue.timeSec : cue.frame / fps;
    const startIdx = Math.floor(startSec * sr);
    const durSamples = Math.floor((cue.durationFrames / fps) * sr);

    if (cue.type === 'spoken_tts_vocal' || cue.type === 'whispered_vocal') {
      // Crystal-clear real TTS vocal stem @ t=1.65s + light 12% wet, 55ms dawn-alley early reflection
      // Compensate equal-power pan law by sqrt(2) so center dialogue keeps full presence!
      const [rawGL, rawGR] = panGains(cue.pan ?? -0.06);
      const gL = rawGL * Math.SQRT2;
      const gR = rawGR * Math.SQRT2;
      const slapDelay = Math.floor(0.055 * sr); // 55ms early reflection
      const slapWet = 0.12; // 12% wet — NO heavy reverb wash!
      const slapLp = new BiquadFilter(sr);
      slapLp.setLowpass(3200, 0.707);

      const vocalGain = cue.gain ?? 0.92;
      for (let k = 0; k < vocalStem.samples.length; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const dry = vocalStem.samples[k] * vocalGain;
        left[idx] += dry * gL;
        right[idx] += dry * gR;

        const reflIdx = idx + slapDelay;
        if (reflIdx < totalSamples) {
          const refl = slapLp.process(dry) * slapWet;
          // Cross-panned subtle alley reflection
          left[reflIdx] += refl * gR;
          right[reflIdx] += refl * gL;
        }
      }
    } else if (cue.type === 'armor_grip_clink') {
      // Crisp, clean metallic sword/gauntlet clink (HPF > 450Hz, zero mud)
      const [gL, gR] = panGains(cue.pan ?? 0.42);
      const modes = [1640, 3120, 4880, 6720];
      const bpLeather = new BiquadFilter(sr);
      bpLeather.setBandpass(1250, 2.2);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        let metal = 0;
        for (let m = 0; m < modes.length; m++) {
          metal += Math.sin(2 * Math.PI * modes[m] * lt) * Math.exp(-lt * (28 + m * 16)) * (0.42 / (m + 1));
        }
        const leather = bpLeather.process(foleyRand() * 2 - 1) * Math.exp(-lt * 24) * 0.24;
        const sig = (metal + leather) * (cue.gain ?? 0.48) * 0.9;
        left[idx] += sig * gL;
        right[idx] += sig * gR;
      }
    } else if (cue.type === 'suction_sweep') {
      // Clean sixth-sense pressure drop & airy reverse pull
      const bp = new BiquadFilter(sr);
      const lpSub = new BiquadFilter(sr);
      lpSub.setLowpass(110, 0.707);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const u = k / durSamples;
        const env = Math.pow(u, 1.8) * Math.sin((1 - u) * Math.PI * 0.5 + 0.12);
        if (k % 32 === 0) {
          bp.setBandpass(380 + (1 - u) * 1850, 2.2);
        }
        const subPull = lpSub.process(Math.sin(2 * Math.PI * (88 - 46 * u) * (k / sr))) * 0.36;
        const air = bp.process(foleyRand() * 2 - 1) * 0.52;
        const sig = (subPull + air) * env * (cue.gain ?? 0.78) * 0.45;
        left[idx] += sig;
        right[idx] += sig;
      }
    } else if (cue.type === 'armor_cobble_turn') {
      // Crisp armored pivot on flagstones: tight heel thump + stone grit + steel plate chink
      const [gL, gR] = panGains(cue.pan ?? -0.25);
      const bpStone = new BiquadFilter(sr);
      const bpPlate = new BiquadFilter(sr);
      bpStone.setBandpass(920, 1.8);
      bpPlate.setBandpass(2850, 3.6);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const u = k / durSamples;
        const env = Math.sin(u * Math.PI) * Math.exp(-lt * 3.4);
        const raw = foleyRand() * 2 - 1;
        const stone = bpStone.process(raw) * 0.55;
        const plate = bpPlate.process(raw) * 0.45 + Math.sin(2 * Math.PI * 1480 * lt) * Math.exp(-lt * 24) * 0.25;
        const thud = Math.sin(2 * Math.PI * (76 - 28 * u) * lt) * Math.exp(-lt * 16) * 0.42;
        const sig = (stone + plate + thud) * env * (cue.gain ?? 0.82) * 0.65;
        left[idx] += sig * gL;
        right[idx] += sig * gR;
      }
    } else if (cue.type === 'doppler_lr_whoosh') {
      // Tight stereo L -> R Doppler whoosh without harsh clipping + crisp silk snap
      const bpL = new BiquadFilter(sr);
      const bpR = new BiquadFilter(sr);
      const silkBp = new BiquadFilter(sr);
      silkBp.setBandpass(3800, 2.4);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const u = k / durSamples;
        const pan = (cue.panStart ?? -0.94) + ((cue.panEnd ?? 0.94) - (cue.panStart ?? -0.94)) * u;
        const [gL, gR] = panGains(pan);

        const bell = Math.exp(-Math.pow((u - 0.44) / 0.24, 2));
        if (k % 32 === 0) {
          const dopplerFreq = 360 + 2100 * bell;
          bpL.setBandpass(dopplerFreq, 1.7);
          bpR.setBandpass(dopplerFreq * 1.05, 1.7);
        }

        const n = foleyRand() * 2 - 1;
        const airL = bpL.process(n) * bell * 0.95;
        const airR = bpR.process(n) * bell * 0.95;
        const subWhoosh = Math.sin(2 * Math.PI * (105 * (1.2 - 0.58 * u)) * (k / sr)) * bell * 0.28;

        const snapDist = Math.abs(u - 0.38);
        const snapEnv = snapDist < 0.035 ? Math.exp(-snapDist * 110) : 0;
        const silkSnap = silkBp.process(foleyRand() * 2 - 1) * snapEnv * 0.85;

        const gain = (cue.gain ?? 0.92) * 0.62;
        left[idx] += (airL + subWhoosh + silkSnap) * gain * gL;
        right[idx] += (airR + subWhoosh + silkSnap) * gain * gR;
      }
    } else if (cue.type === 'jolt_heartbeat') {
      // Sharp dry neck-jolt snap + clean, distinct visceral double heartbeat
      const hpSnap = new BiquadFilter(sr);
      hpSnap.setBandpass(2100, 2.0);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        // Dry crisp head-whip snap right at t=0
        const snap = hpSnap.process(foleyRand() * 2 - 1) * Math.exp(-lt * 42) * 0.72;
        // Clean damped sub heartbeat (lub @ 0.03s, dub @ 0.24s)
        const lubT = Math.max(0, lt - 0.03);
        const lub =
          lt >= 0.03
            ? Math.sin(2 * Math.PI * (60 - 20 * Math.min(1, lubT * 6)) * lubT) * Math.exp(-lubT * 20)
            : 0;
        const dubT = Math.max(0, lt - 0.24);
        const dub =
          lt >= 0.24
            ? Math.sin(2 * Math.PI * (50 - 16 * Math.min(1, dubT * 6)) * dubT) * Math.exp(-dubT * 22) * 0.72
            : 0;
        const sig = (snap + (lub + dub) * 0.72) * (cue.gain ?? 0.85) * 0.78;
        left[idx] += sig;
        right[idx] += sig;
      }
    } else if (cue.type === 'smash_brass_sub') {
      // Clean deep smash-cut impact punch + refined low-passed dark cinema horn fifth (zero harsh fizz)
      const lpL = new BiquadFilter(sr);
      const lpR = new BiquadFilter(sr);
      const crackBp = new BiquadFilter(sr);
      crackBp.setBandpass(2600, 1.5);

      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const env = Math.min(1, lt * 140) * Math.exp(-lt * 2.2);

        if (k % 32 === 0) {
          const cut = 140 + 520 * Math.exp(-lt * 3.6);
          lpL.setLowpass(cut, 0.9);
          lpR.setLowpass(cut * 1.04, 0.9);
        }

        const subHit = Math.sin(2 * Math.PI * (56 * Math.exp(-lt * 3.4) + 34) * lt) * Math.exp(-lt * 3.8) * 0.85;
        const saw = (f) => 2 * ((lt * f) % 1) - 1;
        const brassL = (saw(42) + saw(63.05) * 0.65 + saw(84.2) * 0.5) * 0.26;
        const brassR = (saw(42.1) + saw(62.9) * 0.65 + saw(83.85) * 0.5) * 0.26;
        const crack = crackBp.process(foleyRand() * 2 - 1) * Math.exp(-lt * 55) * 0.55;

        const g = env * (cue.gain ?? 0.98) * 0.72;
        left[idx] += (subHit + lpL.process(brassL) + crack) * g;
        right[idx] += (subHit + lpR.process(brassR) + crack) * g;
      }
    } else if (cue.type === 'cloak_silk_settle') {
      // Soft, crisp left-ear white cloak silk settle right beside the warrior's shoulder
      const [gL, gR] = panGains(cue.pan ?? -0.78);
      const bp1 = new BiquadFilter(sr);
      const bp2 = new BiquadFilter(sr);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const u = k / durSamples;
        const flutter = 0.6 + 0.4 * Math.sin(lt * 19) * Math.exp(-lt * 2.8);
        const env = Math.sin(Math.min(1, u * 4.5) * Math.PI * 0.5) * Math.exp(-lt * 3.0) * flutter;
        if (k % 32 === 0) {
          bp1.setBandpass(2300 - 700 * u, 2.0);
          bp2.setBandpass(4800 - 1400 * u, 2.4);
        }
        const n = foleyRand() * 2 - 1;
        const silk = (bp1.process(n) * 0.72 + bp2.process(n) * 0.46) * env * (cue.gain ?? 0.65) * 0.72;
        left[idx] += silk * gL;
        right[idx] += silk * gR;
      }
    }
  }

  // === 4. CLEAN MASTERING BUS (22Hz DC block + -1.0 dBFS smooth peak limiting) ===
  const masterStats = masterStereoBus(left, right, sr, -1.0);

  const outPath = path.join(outDir, 'audio.wav');
  await writeStereoWav(left, right, sr, outPath);

  console.log(
    `[Audio] Mastered 48kHz stereo WAV (${cuesData.durationSec.toFixed(1)}s, ${cuesData.cues.length} cues) -> ${outPath}`
  );
  console.log(
    `[Audio] Levels: pre-limit peak=${masterStats.peakBeforeDb.toFixed(2)} dBFS | ` +
      `master peak=${masterStats.peakAfterDb.toFixed(2)} dBFS (ceiling -1.0 dBFS) | ` +
      `master RMS=${masterStats.rmsAfterDb.toFixed(2)} dBFS`
  );
}

main().catch((err) => {
  console.error('[Audio] Failed:', err);
  process.exit(1);
});
