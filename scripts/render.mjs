import fs from 'node:fs/promises';
import path from 'node:path';
import { launchStudioSession, ROOT_DIR } from './browser.mjs';

async function main() {
  const framesDir = path.join(ROOT_DIR, 'out', 'frames');
  await fs.mkdir(framesDir, { recursive: true });

  const session = await launchStudioSession();
  const startTime = Date.now();
  let peakTriangles = 0;
  let peakCalls = 0;

  try {
    const totalFrames = await session.page.evaluate(() => window.__PESTO_STUDIO__.totalFrames);
    console.log(`[Render] Exporting ${totalFrames} deterministic 24fps frames (1920x803) -> ${framesDir}`);

    for (let f = 0; f < totalFrames; f++) {
      await session.setFrame(f);

      if (f % 24 === 0 || f === totalFrames - 1) {
        const m = await session.getMetrics();
        peakTriangles = Math.max(peakTriangles, m.triangles);
        peakCalls = Math.max(peakCalls, m.calls);
      }

      const filePath = path.join(framesDir, `frame_${String(f).padStart(4, '0')}.png`);
      await session.page.screenshot({ path: filePath, type: 'png' });

      if ((f + 1) % 24 === 0 || f === totalFrames - 1) {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(
          `[Render] ${String(f + 1).padStart(3, '0')}/${totalFrames} (${Math.round(((f + 1) / totalFrames) * 100)}%) | elapsed ${elapsed}s`
        );
      }
    }

    const totalSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(
      `[Render] Complete in ${totalSec}s | Peak triangles=${peakTriangles.toLocaleString()}, Peak draw calls=${peakCalls}`
    );
  } finally {
    await session.close();
  }
}

main().catch((err) => {
  console.error('[Render] Failed:', err);
  process.exit(1);
});
