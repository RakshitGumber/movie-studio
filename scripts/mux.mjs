import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function main() {
  const framesPattern = path.join(ROOT_DIR, 'out', 'frames', 'frame_%04d.png');
  const firstFrame = path.join(ROOT_DIR, 'out', 'frames', 'frame_0000.png');
  const audioPath = path.join(ROOT_DIR, 'out', 'audio.wav');
  const outMp4 = path.join(ROOT_DIR, 'out', 'final_cut.mp4');

  if (!fs.existsSync(firstFrame)) {
    throw new Error(`Missing rendered frames (expected ${firstFrame}). Run "npm run render" first.`);
  }
  if (!fs.existsSync(audioPath)) {
    throw new Error(`Missing synthesized audio (expected ${audioPath}). Run "npm run audio" first.`);
  }

  // Note: libx264 yuv420p requires even height; 1920x803 -> pad 1px bottom matte (1920x804)
  // OR scale/pad seamlessly with pad=ceil(iw/2)*2:ceil(ih/2)*2 so FFmpeg never errors on odd 803 height!
  const args = [
    '-y',
    '-framerate',
    '24',
    '-i',
    framesPattern,
    '-i',
    audioPath,
    '-vf',
    'pad=ceil(iw/2)*2:ceil(ih/2)*2:0:0:black',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '16',
    '-preset',
    'slow',
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-b:a',
    '320k',
    '-movflags',
    '+faststart',
    '-shortest',
    outMp4,
  ];

  console.log(`[Mux] Running ffmpeg -> ${outMp4}`);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });

  console.log('[Mux] Verifying final_cut.mp4 via ffprobe...');
  try {
    const probeOut = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration,size,bit_rate:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels',
        '-of',
        'default=noprint_wrappers=1',
        outMp4,
      ],
      { encoding: 'utf8' }
    );
    console.log(probeOut.trim());
  } catch (err) {
    console.warn('[Mux] ffprobe unavailable:', err.message);
  }
}

main();
