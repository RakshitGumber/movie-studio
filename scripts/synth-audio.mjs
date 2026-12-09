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
 * Generates a 48kHz 16-bit mono PCM spoken WAV stem using Windows System.Speech.
 */
function synthesizeWindowsTtsStem(text, outWavPath, sampleRate = 48000, rate = -2) {
  const safeText = text.replace(/'/g, "''");
  const safePath = outWavPath.replace(/'/g, "''");
  const psScript = [
    'Add-Type -AssemblyName System.Speech;',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
    '$voices = $s.GetInstalledVoices() | Where-Object { $_.Enabled };',
    "$chosen = $voices | Where-Object { $_.VoiceInfo.Name -match 'David|Mark|George|Daniel' -or $_.VoiceInfo.Gender -eq 'Male' } | Select-Object -First 1;",
    'if (-not $chosen) { $chosen = $voices | Select-Object -First 1; }',
    'if ($chosen) { $s.SelectVoice($chosen.VoiceInfo.Name); }',
    `$s.Rate = ${rate};`,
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
      }
    }
    mono[i] = sum / numChannels;
  }

  if (srcSr === targetSr) return mono;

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
 * Broadcast vocal compressor + peak normalization helper.
 */
function compressAndNormalize(input, sr, targetPeak) {
  let rawPeak = 0;
  for (let i = 0; i < input.length; i++) {
    const a = Math.abs(input[i]);
    if (a > rawPeak) rawPeak = a;
  }
  const preGain = rawPeak > 1e-5 ? 0.89 / rawPeak : 1.0;

  const thresh = dbToLinear(-18.0);
  const ratio = 3.2;
  const att = Math.exp(-1 / (0.006 * sr));
  const rel = Math.exp(-1 / (0.085 * sr));
  let env = 0;

  const out = new Float32Array(input.length);
  let compPeak = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i] * preGain;
    const ax = Math.abs(x);
    env = ax > env ? att * env + (1 - att) * ax : rel * env + (1 - rel) * ax;
    let g = 1.0;
    if (env > thresh) {
      const overDb = linearToDb(env / thresh);
      g = dbToLinear(-overDb * (1 - 1 / ratio));
    }
    const y = x * g;
    out[i] = y;
    const ay = Math.abs(y);
    if (ay > compPeak) compPeak = ay;
  }

  const normGain = compPeak > 1e-5 ? targetPeak / compPeak : 1.0;
  let postPeak = 0;
  let sumSq = 0;
  for (let i = 0; i < out.length; i++) {
    const s = out[i] * normGain;
    out[i] = s;
    if (Math.abs(s) > postPeak) postPeak = Math.abs(s);
    sumSq += s * s;
  }
  return {
    samples: out,
    durationSec: out.length / sr,
    peakDb: linearToDb(postPeak),
    rmsDb: linearToDb(Math.sqrt(sumSq / Math.max(1, out.length))),
  };
}

/**
 * Standard cinema vocal chain (legacy dawn-ambush compatibility).
 */
function processCinemaVocalStem(rawMono, sr, targetPeak = 0.84) {
  const trimmed = trimSpeechSilence(rawMono, sr);
  const hpf = new BiquadFilter(sr);
  const presence = new BiquadFilter(sr);
  const lpf = new BiquadFilter(sr);
  hpf.setHighpass(110, 0.707);
  presence.setPeaking(2800, 1.1, 3.0);
  lpf.setLowpass(11500, 0.707);
  const eq = new Float32Array(trimmed.length);
  for (let i = 0; i < trimmed.length; i++) {
    eq[i] = lpf.process(presence.process(hpf.process(trimmed[i])));
  }
  return compressAndNormalize(eq, sr, targetPeak);
}

/**
 * Distance-Modeled FAR Voice ("It's been a long time." from 18m down the misty stone avenue):
 * - High-pass 180 Hz (strips close-mic chest proximity)
 * - Low-pass ~2.2 kHz (authentic atmospheric air absorption over distance)
 * - Leveled cleanly before heavy canyon-street multi-tap reverb (applied in stereo mix)
 */
function processDistantVocalStem(rawMono, sr, targetPeak = 0.76) {
  const trimmed = trimSpeechSilence(rawMono, sr);
  const hpf = new BiquadFilter(sr);
  const lpf1 = new BiquadFilter(sr);
  const lpf2 = new BiquadFilter(sr);
  const midDip = new BiquadFilter(sr);

  hpf.setHighpass(180, 0.707);
  lpf1.setLowpass(2200, 0.707);
  lpf2.setLowpass(2600, 0.707);
  midDip.setPeaking(1450, 1.2, 1.5); // subtle hollow stone-avenue resonance

  const eq = new Float32Array(trimmed.length);
  for (let i = 0; i < trimmed.length; i++) {
    let s = hpf.process(trimmed[i]);
    s = lpf1.process(s);
    s = lpf2.process(s);
    s = midDip.process(s);
    eq[i] = s;
  }
  return compressAndNormalize(eq, sr, targetPeak);
}

/**
 * Distance-Modeled NEAR Voice ("Which one is real?" right in front of the warrior):
 * - High-pass 75 Hz (keeps full close-mic chest warmth without DC mud)
 * - Warm proximity bump (+2.5 dB @ 160 Hz)
 * - Crisp vocal presence (+3.5 dB @ 3.2 kHz)
 * - Clean air shelf (+1.5 dB @ 8 kHz)
 */
function processNearVocalStem(rawMono, sr, targetPeak = 0.88) {
  const trimmed = trimSpeechSilence(rawMono, sr);
  const hpf = new BiquadFilter(sr);
  const prox = new BiquadFilter(sr);
  const presence = new BiquadFilter(sr);
  const air = new BiquadFilter(sr);

  hpf.setHighpass(75, 0.707);
  prox.setPeaking(160, 0.9, 2.5);
  presence.setPeaking(3200, 1.05, 3.5);
  air.setHighShelf(8000, 1.5, 0.707);

  const eq = new Float32Array(trimmed.length);
  for (let i = 0; i < trimmed.length; i++) {
    let s = hpf.process(trimmed[i]);
    s = prox.process(s);
    s = presence.process(s);
    s = air.process(s);
    eq[i] = s;
  }
  return compressAndNormalize(eq, sr, targetPeak);
}

function masterStereoBus(left, right, sr, ceilingDb = -1.2) {
  const n = left.length;
  const ceiling = dbToLinear(ceilingDb);

  const dcL = new BiquadFilter(sr);
  const dcR = new BiquadFilter(sr);
  dcL.setHighpass(22, 0.707);
  dcR.setHighpass(22, 0.707);

  // Clean -2.2 dB pre-master trim so metallic clangs & shockwaves stay crisp without limiter pumping or AAC inter-sample overshoot
  const preTrim = dbToLinear(-2.2);
  for (let i = 0; i < n; i++) {
    left[i] = dcL.process(left[i]) * preTrim;
    right[i] = dcR.process(right[i]) * preTrim;
  }

  const attackCoeff = Math.exp(-1 / (0.0025 * sr));
  const releaseCoeff = Math.exp(-1 / (0.06 * sr));
  const softKneeStart = ceiling * 0.80;
  let env = 0;

  let peakBefore = 0;
  for (let i = 0; i < n; i++) {
    const absMax = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (absMax > peakBefore) peakBefore = absMax;
    env = absMax > env ? attackCoeff * env + (1 - attackCoeff) * absMax : releaseCoeff * env + (1 - releaseCoeff) * absMax;

    let gain = 1.0;
    if (env > softKneeStart) {
      const targetLevel =
        softKneeStart + (ceiling - softKneeStart) * Math.tanh((env - softKneeStart) / (ceiling - softKneeStart));
      gain = targetLevel / env;
    }

    let l = left[i] * gain;
    let r = right[i] * gain;
    if (Math.abs(l) > ceiling) l = Math.sign(l) * ceiling * Math.tanh(Math.abs(l) / ceiling);
    if (Math.abs(r) > ceiling) r = Math.sign(r) * ceiling * Math.tanh(Math.abs(r) / ceiling);
    left[i] = l;
    right[i] = r;
  }

  const fadeSamples = Math.floor(0.015 * sr);
  for (let i = 0; i < fadeSamples; i++) {
    const g = i / fadeSamples;
    left[i] *= g;
    right[i] *= g;
    const tail = n - 1 - i;
    left[tail] *= g;
    right[tail] *= g;
  }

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

function computeSidechainGain(tSec, ducks) {
  let gain = 1.0;
  for (const d of ducks) {
    const duckIn = smoothstep(d.startSec - 0.12, d.startSec + 0.04, tSec);
    const duckOut = 1 - smoothstep(d.endSec - 0.08, d.endSec + 0.14, tSec);
    const amt = duckIn * duckOut;
    const minG = dbToLinear(d.duckDb);
    gain = Math.min(gain, 1.0 - amt * (1.0 - minG));
  }
  return gain;
}

async function main() {
  const sceneArg = process.argv.find((a) => a.startsWith('--scene='));
  const sceneId = sceneArg ? sceneArg.split('=')[1] : 'dawn-duel';

  const cuePath = path.join(ROOT_DIR, 'src', 'scenes', sceneId, 'audio-cues.json');
  const cuesData = JSON.parse(await fs.readFile(cuePath, 'utf8'));

  const sr = cuesData.sampleRate || 48000;
  const fps = cuesData.fps || 24;
  const totalSamples = Math.round((cuesData.durationSec || 14.0) * sr);

  const outDir = path.join(ROOT_DIR, 'out');
  await fs.mkdir(outDir, { recursive: true });

  // === 0. SYNTHESIZE ALL REAL SPOKEN VOICE STEMS VIA WINDOWS SYSTEM.SPEECH ===
  const vocalStems = new Map();
  for (const cue of cuesData.cues) {
    if (
      cue.type === 'spoken_tts_vocal' ||
      cue.type === 'whispered_vocal' ||
      cue.type === 'spoken_tts_far' ||
      cue.type === 'spoken_tts_near'
    ) {
      const stemFile = cue.stemFile || 'voice_line.wav';
      const stemPath = path.join(outDir, stemFile);
      const speechRate = cue.type === 'spoken_tts_near' ? -1 : -2;
      const usedVoice = synthesizeWindowsTtsStem(cue.text, stemPath, sr, speechRate);
      const rawMono = await readMonoWav(stemPath, sr);

      let stem;
      if (cue.type === 'spoken_tts_far') {
        stem = processDistantVocalStem(rawMono, sr, 0.76);
      } else if (cue.type === 'spoken_tts_near') {
        stem = processNearVocalStem(rawMono, sr, 0.88);
      } else {
        stem = processCinemaVocalStem(rawMono, sr, 0.84);
      }

      vocalStems.set(cue.id, stem);
      console.log(
        `[Audio] TTS stem [${cue.type}] ("${cue.text}" via ${usedVoice}) -> ${stemPath} ` +
          `(${stem.durationSec.toFixed(2)}s, peak=${stem.peakDb.toFixed(1)} dBFS, rms=${stem.rmsDb.toFixed(1)} dBFS)`
      );
    }
  }

  const sidechainDucks = cuesData.beds.sidechainDucks || [{ startSec: 1.36, endSec: 3.35, duckDb: -12.0 }];

  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // === 1. DARK PULSING NOLAN SUB-BASS DRONE (< 95Hz) + COMBAT PULSE ===
  const drone = cuesData.beds.subDrone;
  const droneLp1L = new BiquadFilter(sr);
  const droneLp2L = new BiquadFilter(sr);
  const droneLp1R = new BiquadFilter(sr);
  const droneLp2R = new BiquadFilter(sr);
  droneLp1L.setLowpass(86, 0.707);
  droneLp2L.setLowpass(92, 0.707);
  droneLp1R.setLowpass(86, 0.707);
  droneLp2R.setLowpass(92, 0.707);

  const pulseLp = new BiquadFilter(sr);
  pulseLp.setLowpass(90, 0.85);

  const droneNominal = dbToLinear(-13.5);
  let phaseFund = 0;
  let phaseHarmL = 0;
  let phaseHarmR = 0;
  const pulseStartF = drone.combatPulseStartFrame ?? 9999;
  const beatHz = (drone.combatPulseBpm ?? 144) / 60;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const frame = t * fps;
    const scGain = computeSidechainGain(t, sidechainDucks);

    let env = droneNominal * (0.72 + 0.72 * Math.pow(Math.min(1, frame / drone.swellPeakFrame), 1.35));
    if (frame >= drone.duckAtFrame) {
      const duckGain = dbToLinear(drone.duckDb || -14);
      const bloomT = Math.max(0, Math.min(1, (frame - drone.bloomBackFrame) / 24));
      const smoothBloom = bloomT * bloomT * (3 - 2 * bloomT);
      env = droneNominal * 1.12 * (duckGain + (0.72 - duckGain) * smoothBloom);
    }

    // Fade cleanly on final 10 frames of sequence
    const endFade = 1 - smoothstep(cuesData.totalFrames - 10, cuesData.totalFrames, frame);
    env *= scGain * endFade;

    phaseFund = (phaseFund + drone.fundamentalHz / sr) % 1;
    phaseHarmL = (phaseHarmL + drone.harmonicHz / sr) % 1;
    phaseHarmR = (phaseHarmR + (drone.harmonicHz * 1.004) / sr) % 1;

    const sub = Math.sin(2 * Math.PI * phaseFund);
    const harmL = Math.sin(2 * Math.PI * phaseHarmL) * 0.44;
    const harmR = Math.sin(2 * Math.PI * phaseHarmR) * 0.44;

    // Tense rhythmic Nolan combat sub-pulse entering at Shot 2 (f72 -> f296)
    let pulse = 0;
    if (frame >= pulseStartF && frame < drone.swellPeakFrame) {
      const pulseMix = smoothstep(pulseStartF, pulseStartF + 8, frame);
      const beatPhase = (t * beatHz) % 1;
      const beatEnv = Math.exp(-beatPhase * 9.5);
      // Driving 16th-note ostinato throb strictly low-passed < 92Hz
      const throb = Math.sin(2 * Math.PI * (drone.fundamentalHz * 1.5 - 12 * beatPhase) * t) * beatEnv;
      pulse = pulseLp.process(throb) * pulseMix * 0.42 * scGain;
    }

    const rawL = sub * 0.78 + harmL;
    const rawR = sub * 0.78 + harmR;

    left[i] += droneLp2L.process(droneLp1L.process(rawL)) * env + pulse * droneNominal * 1.15;
    right[i] += droneLp2R.process(droneLp1R.process(rawR)) * env + pulse * droneNominal * 1.15;
  }

  // === 2. AIRY STEREO BROODING DAWN WIND BED ===
  const wind = cuesData.beds.dawnWind;
  const pinkL = new PinkNoise(1001);
  const pinkR = new PinkNoise(2002);
  const windHpL = new BiquadFilter(sr);
  const windHpR = new BiquadFilter(sr);
  const windAirL = new BiquadFilter(sr);
  const windAirR = new BiquadFilter(sr);
  const windShelfL = new BiquadFilter(sr);
  const windShelfR = new BiquadFilter(sr);

  windHpL.setHighpass(380, 0.707);
  windHpR.setHighpass(410, 0.707);
  windShelfL.setHighShelf(2400, 2.5, 0.707);
  windShelfR.setHighShelf(2600, 2.5, 0.707);

  const windNominal = dbToLinear(-21.0);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const frame = t * fps;
    const strength = interpKeyframes(wind.keyframes, frame);
    const scGain = computeSidechainGain(t, sidechainDucks);

    if (i % 64 === 0) {
      const mod = 1 + 0.12 * Math.sin(t * 1.4);
      windAirL.setBandpass(1080 * mod, 1.45);
      windAirR.setBandpass(1180 * (1 + 0.12 * Math.cos(t * 1.6)), 1.45);
    }

    const airyL = windShelfL.process(windAirL.process(windHpL.process(pinkL.next())));
    const airyR = windShelfR.process(windAirR.process(windHpR.process(pinkR.next())));

    const g = windNominal * strength * scGain * 1.55;
    left[i] += airyL * g;
    right[i] += airyR * g;
  }

  // === 3. DISTANCE-MODELED VOICES & FULL COMBAT FOLEY CUES ===
  const foleyRand = mulberry32(7777);

  for (const cue of cuesData.cues) {
    const startSec = typeof cue.timeSec === 'number' ? cue.timeSec : cue.frame / fps;
    const startIdx = Math.floor(startSec * sr);
    const durSamples = Math.floor((cue.durationFrames / fps) * sr);

    if (cue.type === 'spoken_tts_far') {
      // FAR VOICE ("It's been a long time."):
      // Reduced dry direct level (-9 dB), heavy canyon-street diffuse reverb/echo (58% wet, taps @ 110/210/340/510ms with progressive damping), narrower stereo!
      const stem = vocalStems.get(cue.id);
      if (!stem) continue;

      const dryLevel = dbToLinear(-9.0) * (cue.gain ?? 0.86); // ~0.355 * gain
      const wetScale = 0.58 * (cue.gain ?? 0.86);
      const [gL, gR] = panGains((cue.pan ?? 0) * 0.45); // narrower stereo image for distant sound!

      // Multi-tap canyon-street diffuse reflections with progressive damping LPFs
      const taps = [
        { delayMs: 110, gain: 0.54, lpfHz: 1850, pan: -0.28 },
        { delayMs: 158, gain: 0.42, lpfHz: 1650, pan: 0.32 },
        { delayMs: 210, gain: 0.44, lpfHz: 1450, pan: -0.24 },
        { delayMs: 278, gain: 0.34, lpfHz: 1250, pan: 0.26 },
        { delayMs: 340, gain: 0.32, lpfHz: 1080, pan: -0.18 },
        { delayMs: 425, gain: 0.24, lpfHz: 940, pan: 0.20 },
        { delayMs: 510, gain: 0.20, lpfHz: 820, pan: -0.12 },
        { delayMs: 640, gain: 0.13, lpfHz: 680, pan: 0.10 },
      ];

      const tapFilters = taps.map((tp) => {
        const f = new BiquadFilter(sr);
        f.setLowpass(tp.lpfHz, 0.707);
        const [tl, tr] = panGains(tp.pan);
        return {
          delaySamples: Math.floor((tp.delayMs / 1000) * sr),
          gain: tp.gain * wetScale,
          filter: f,
          gL: tl * Math.SQRT2,
          gR: tr * Math.SQRT2,
        };
      });

      // Diffuse wash buffer (adds smooth canyon tail smear)
      const tailExtra = Math.floor(0.9 * sr);
      for (let k = 0; k < stem.samples.length; k++) {
        const s = stem.samples[k];
        const idx = startIdx + k;
        if (idx < totalSamples) {
          left[idx] += s * dryLevel * gL * Math.SQRT2;
          right[idx] += s * dryLevel * gR * Math.SQRT2;
        }
        for (const tf of tapFilters) {
          const rIdx = idx + tf.delaySamples;
          if (rIdx < totalSamples) {
            const damped = tf.filter.process(s) * tf.gain;
            left[rIdx] += damped * tf.gL;
            right[rIdx] += damped * tf.gR;
          }
        }
      }
      void tailExtra;
    } else if (cue.type === 'spoken_tts_near') {
      // NEAR VOICE ("Which one is real?"):
      // Crystal-clear, intimate proximity audio: 92% bone-dry + 8% tiny 35ms early reflection!
      const stem = vocalStems.get(cue.id);
      if (!stem) continue;

      const [rawGL, rawGR] = panGains(cue.pan ?? -0.14);
      const gL = rawGL * Math.SQRT2;
      const gR = rawGR * Math.SQRT2;
      const earlyDelay = Math.floor(0.035 * sr); // tiny 35ms early reflection
      const earlyLp = new BiquadFilter(sr);
      earlyLp.setLowpass(3400, 0.707);

      const vocalGain = (cue.gain ?? 1.0) * 0.92;
      for (let k = 0; k < stem.samples.length; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const dry = stem.samples[k] * vocalGain;
        left[idx] += dry * gL;
        right[idx] += dry * gR;

        const rIdx = idx + earlyDelay;
        if (rIdx < totalSamples) {
          const refl = earlyLp.process(dry) * 0.08;
          left[rIdx] += refl * gR;
          right[rIdx] += refl * gL;
        }
      }
    } else if (cue.type === 'spoken_tts_vocal' || cue.type === 'whispered_vocal') {
      // Legacy dawn-ambush voice handler
      const stem = vocalStems.get(cue.id);
      if (!stem) continue;
      const [rawGL, rawGR] = panGains(cue.pan ?? -0.06);
      const gL = rawGL * Math.SQRT2;
      const gR = rawGR * Math.SQRT2;
      const slapDelay = Math.floor(0.055 * sr);
      const slapLp = new BiquadFilter(sr);
      slapLp.setLowpass(3200, 0.707);
      const vocalGain = cue.gain ?? 0.92;
      for (let k = 0; k < stem.samples.length; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const dry = stem.samples[k] * vocalGain;
        left[idx] += dry * gL;
        right[idx] += dry * gR;
        const reflIdx = idx + slapDelay;
        if (reflIdx < totalSamples) {
          const refl = slapLp.process(dry) * 0.12;
          left[reflIdx] += refl * gR;
          right[reflIdx] += refl * gL;
        }
      }
    } else if (cue.type === 'arcane_rune_shimmer') {
      // Crystalline rotating arcane rune circle harmonic bloom (ethereal spectral fifths + shimmer)
      const [gL, gR] = panGains(cue.pan ?? 0);
      const freqs = [587.3, 880.0, 1174.6, 1760.0, 2349.3];
      const airBp = new BiquadFilter(sr);
      airBp.setBandpass(3600, 2.4);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const u = k / durSamples;
        const env = smoothstep(0, 0.22, u) * (1 - smoothstep(0.62, 1.0, u));
        let chimeL = 0;
        let chimeR = 0;
        for (let m = 0; m < freqs.length; m++) {
          const fm = freqs[m] * (1 + 0.008 * Math.sin(lt * (5 + m * 2.1)));
          const w = 0.28 / (m + 1);
          chimeL += Math.sin(2 * Math.PI * fm * lt) * w;
          chimeR += Math.sin(2 * Math.PI * (fm * 1.003) * lt + 0.7) * w;
        }
        const hiss = airBp.process(foleyRand() * 2 - 1) * 0.28;
        const g = env * (cue.gain ?? 0.78) * 0.42;
        left[idx] += (chimeL + hiss) * g * gL * Math.SQRT2;
        right[idx] += (chimeR + hiss) * g * gR * Math.SQRT2;
      }
    } else if (cue.type === 'arcane_bolt_whoosh') {
      // High-velocity spectral cyan lance laser-whoosh with Doppler stereo sweep!
      const bp = new BiquadFilter(sr);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const u = k / durSamples;
        const pan = (cue.panStart ?? -0.5) + ((cue.panEnd ?? 0.5) - (cue.panStart ?? -0.5)) * u;
        const [gL, gR] = panGains(pan);

        const env = Math.min(1, lt * 90) * Math.exp(-u * 2.4);
        const fSweep = 1650 * Math.exp(-u * 1.9) + 320;
        if (k % 32 === 0) bp.setBandpass(fSweep * 1.4, 2.2);

        const zap =
          Math.sin(2 * Math.PI * fSweep * lt) * 0.42 +
          Math.sin(2 * Math.PI * (fSweep * 2.02) * lt) * 0.22;
        const whoosh = bp.process(foleyRand() * 2 - 1) * 0.75;
        const g = env * (cue.gain ?? 0.85) * 0.54;
        left[idx] += (zap + whoosh) * g * gL * Math.SQRT2;
        right[idx] += (zap + whoosh) * g * gR * Math.SQRT2;
      }
    } else if (cue.type === 'sword_parry_clang') {
      // Heavy metallic greatsword parry clang + crackling molten spark burst!
      const [gL, gR] = panGains(cue.pan ?? 0.2);
      const modes = [685, 1340, 2290, 3610, 5140, 7280];
      const sparkHp = new BiquadFilter(sr);
      sparkHp.setHighpass(3400, 0.8);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        let steel = 0;
        for (let m = 0; m < modes.length; m++) {
          const decay = 8.5 + m * 6.5;
          steel += Math.sin(2 * Math.PI * modes[m] * lt) * Math.exp(-lt * decay) * (0.48 / (1 + m * 0.55));
        }
        // Heavy kinetic steel-impact transient thump
        const thump = Math.sin(2 * Math.PI * (140 * Math.exp(-lt * 18) + 52) * lt) * Math.exp(-lt * 22) * 0.65;
        // Crackling molten steel spark sizzle!
        const r = foleyRand();
        const crackleImpulse = r > 0.965 ? (foleyRand() * 2 - 1) * 2.4 : (foleyRand() * 2 - 1) * 0.25;
        const sparks = sparkHp.process(crackleImpulse) * Math.exp(-lt * 4.8) * 0.62;

        const sig = (steel + thump + sparks) * (cue.gain ?? 0.95) * 0.72;
        left[idx] += sig * gL * Math.SQRT2;
        right[idx] += sig * gR * Math.SQRT2;
      }
    } else if (cue.type === 'cleave_shatter_burst') {
      // Brutal heavy steel cleave + crystalline spectral duplicate shatter burst!
      const [gL, gR] = panGains(cue.pan ?? -0.2);
      const slashBp = new BiquadFilter(sr);
      const shatterHp = new BiquadFilter(sr);
      shatterHp.setHighpass(2600, 0.8);
      const glassModes = [2420, 3180, 4290, 5620, 6940, 8420];
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const u = k / durSamples;
        if (k % 32 === 0) slashBp.setBandpass(2200 * Math.exp(-lt * 5) + 380, 1.4);

        // Brutal steel cleave impact + deep sub drop
        const subPunch = Math.sin(2 * Math.PI * (96 * Math.exp(-lt * 9) + 36) * lt) * Math.exp(-lt * 6.5) * 0.92;
        const cleaveAir = slashBp.process(foleyRand() * 2 - 1) * Math.exp(-lt * 9.0) * 0.75;

        // Crystalline phantom shatter (staggered glass pings + shimmering mist scatter)
        let crystal = 0;
        for (let m = 0; m < glassModes.length; m++) {
          const onset = Math.max(0, lt - m * 0.018);
          if (onset > 0) {
            crystal += Math.sin(2 * Math.PI * glassModes[m] * onset) * Math.exp(-onset * (7 + m * 2.2)) * 0.22;
          }
        }
        const burst = foleyRand() > 0.92 ? (foleyRand() * 2 - 1) * 1.9 : (foleyRand() * 2 - 1) * 0.32;
        const mist = shatterHp.process(burst) * Math.exp(-u * 2.4) * 0.58;

        const g = (cue.gain ?? 1.0) * 0.76;
        left[idx] += (subPunch + cleaveAir + crystal * 1.1 + mist) * g * gL * Math.SQRT2;
        right[idx] += (subPunch + cleaveAir + crystal * 0.95 + mist) * g * gR * Math.SQRT2;
      }
    } else if (cue.type === 'climax_shockwave_impact') {
      // Massive polar-opposite climax shockwave impact: Nolan sub-drop + blade-lock steel ring + opposing energy roar!
      const lpBrass = new BiquadFilter(sr);
      const sparkHp = new BiquadFilter(sr);
      sparkHp.setHighpass(3000, 0.8);
      const lockModes = [520, 1045, 1980, 3120, 4680];

      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const env = Math.min(1, lt * 180) * Math.exp(-lt * 1.35);

        if (k % 32 === 0) {
          lpBrass.setLowpass(180 + 780 * Math.exp(-lt * 2.5), 0.95);
        }

        // Earth-shaking shockwave sub boom
        const subBoom = Math.sin(2 * Math.PI * (78 * Math.exp(-lt * 4.5) + 32) * lt) * Math.exp(-lt * 2.6) * 0.95;

        // Dark Nolan low brass fifth chord
        const saw = (f) => 2 * ((lt * f) % 1) - 1;
        const brass = lpBrass.process((saw(38) + saw(57.1) * 0.7 + saw(76.2) * 0.5) * 0.34);

        // Resonant locked steel-vs-arcane ringing harmonics
        let ring = 0;
        for (let m = 0; m < lockModes.length; m++) {
          ring += Math.sin(2 * Math.PI * lockModes[m] * lt) * Math.exp(-lt * (2.8 + m * 1.8)) * (0.28 / (1 + m * 0.45));
        }

        // Crackling opposing molten-vs-arcane shockwave spray
        const n = foleyRand() > 0.93 ? (foleyRand() * 2 - 1) * 2.2 : (foleyRand() * 2 - 1) * 0.4;
        const spray = sparkHp.process(n) * Math.exp(-lt * 2.2) * 0.52;

        const g = env * (cue.gain ?? 1.0) * 0.78;
        left[idx] += (subBoom + brass + ring + spray) * g;
        right[idx] += (subBoom + brass * 0.98 + ring * 1.04 + spray) * g;
      }
    } else if (cue.type === 'doppler_lr_whoosh') {
      const bpL = new BiquadFilter(sr);
      const bpR = new BiquadFilter(sr);
      const silkBp = new BiquadFilter(sr);
      silkBp.setBandpass(3600, 2.2);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const u = k / durSamples;
        const pan = (cue.panStart ?? -0.92) + ((cue.panEnd ?? 0.92) - (cue.panStart ?? -0.92)) * u;
        const [gL, gR] = panGains(pan);

        const bell = Math.exp(-Math.pow((u - 0.44) / 0.24, 2));
        if (k % 32 === 0) {
          const dopplerFreq = 380 + 2100 * bell;
          bpL.setBandpass(dopplerFreq, 1.7);
          bpR.setBandpass(dopplerFreq * 1.05, 1.7);
        }

        const n = foleyRand() * 2 - 1;
        const airL = bpL.process(n) * bell * 0.92;
        const airR = bpR.process(n) * bell * 0.92;
        const subWhoosh = Math.sin(2 * Math.PI * (102 * (1.2 - 0.56 * u)) * (k / sr)) * bell * 0.26;
        const snapDist = Math.abs(u - 0.38);
        const snapEnv = snapDist < 0.035 ? Math.exp(-snapDist * 110) : 0;
        const silkSnap = silkBp.process(foleyRand() * 2 - 1) * snapEnv * 0.82;

        const gain = (cue.gain ?? 0.85) * 0.60;
        left[idx] += (airL + subWhoosh + silkSnap) * gain * gL;
        right[idx] += (airR + subWhoosh + silkSnap) * gain * gR;
      }
    } else if (cue.type === 'armor_grip_clink') {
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
      const bp = new BiquadFilter(sr);
      const lpSub = new BiquadFilter(sr);
      lpSub.setLowpass(110, 0.707);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const u = k / durSamples;
        const env = Math.pow(u, 1.8) * Math.sin((1 - u) * Math.PI * 0.5 + 0.12);
        if (k % 32 === 0) bp.setBandpass(380 + (1 - u) * 1850, 2.2);
        const subPull = lpSub.process(Math.sin(2 * Math.PI * (88 - 46 * u) * (k / sr))) * 0.36;
        const air = bp.process(foleyRand() * 2 - 1) * 0.52;
        const sig = (subPull + air) * env * (cue.gain ?? 0.78) * 0.45;
        left[idx] += sig;
        right[idx] += sig;
      }
    } else if (cue.type === 'armor_cobble_turn') {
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
    } else if (cue.type === 'jolt_heartbeat') {
      const hpSnap = new BiquadFilter(sr);
      hpSnap.setBandpass(2100, 2.0);
      for (let k = 0; k < durSamples; k++) {
        const idx = startIdx + k;
        if (idx >= totalSamples) break;
        const lt = k / sr;
        const snap = hpSnap.process(foleyRand() * 2 - 1) * Math.exp(-lt * 42) * 0.72;
        const lubT = Math.max(0, lt - 0.03);
        const lub = lt >= 0.03 ? Math.sin(2 * Math.PI * (60 - 20 * Math.min(1, lubT * 6)) * lubT) * Math.exp(-lubT * 20) : 0;
        const dubT = Math.max(0, lt - 0.24);
        const dub = lt >= 0.24 ? Math.sin(2 * Math.PI * (50 - 16 * Math.min(1, dubT * 6)) * dubT) * Math.exp(-dubT * 22) * 0.72 : 0;
        const sig = (snap + (lub + dub) * 0.72) * (cue.gain ?? 0.85) * 0.78;
        left[idx] += sig;
        right[idx] += sig;
      }
    } else if (cue.type === 'smash_brass_sub') {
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

  // === 4. CLEAN MASTERING BUS (22Hz DC block + -2.0 dBFS smooth peak limiting for AAC inter-sample headroom) ===
  const masterStats = masterStereoBus(left, right, sr, -2.0);

  const outPath = path.join(outDir, 'audio.wav');
  await writeStereoWav(left, right, sr, outPath);

  console.log(
    `[Audio] Mastered 48kHz stereo WAV [${sceneId}] (${cuesData.durationSec.toFixed(1)}s, ${cuesData.cues.length} cues) -> ${outPath}`
  );
  console.log(
    `[Audio] Levels: pre-limit peak=${masterStats.peakBeforeDb.toFixed(2)} dBFS | ` +
      `master peak=${masterStats.peakAfterDb.toFixed(2)} dBFS (ceiling -2.1 dBFS) | ` +
      `master RMS=${masterStats.rmsAfterDb.toFixed(2)} dBFS`
  );
}

main().catch((err) => {
  console.error('[Audio] Failed:', err);
  process.exit(1);
});
