import fs from 'node:fs/promises';
import path from 'node:path';
import { launchStudioSession, ROOT_DIR, SCOPE_HEIGHT, SCOPE_WIDTH } from './browser.mjs';

const AUDIT_FRAMES = [
  { frame: 0, pct: '0%', note: 'Shot 1 — Dark Tight Right-Cheek OTS Standoff' },
  { frame: 96, pct: '29%', note: 'Shot 2 — Dup #1 Casting + Dup #2 Super-Speed Trail' },
  { frame: 156, pct: '46%', note: 'Shot 3 — Warrior Deflecting Cyan Bolts + Molten Sparks' },
  { frame: 180, pct: '54%', note: 'Shot 3 — Greatsword Cleave Through Dup #1 (Shatter)' },
  { frame: 240, pct: '71%', note: 'Shot 4 — Dup #2 Onion-Skin Barrage & Warrior Parry' },
  { frame: 298, pct: '89%', note: 'Shot 5 — Polar-Opposite Climax Clash (Blade vs. Ward)' },
];

function formatTimecode(frame, fps = 24) {
  const secs = Math.floor(frame / fps);
  const mins = Math.floor(secs / 60);
  const remS = secs % 60;
  const remF = frame % fps;
  return `${String(mins).padStart(2, '0')}:${String(remS).padStart(2, '0')}:${String(remF).padStart(2, '0')}`;
}

async function main() {
  const auditDir = path.join(ROOT_DIR, '.audit');
  const outDir = path.join(ROOT_DIR, 'out');
  await fs.mkdir(auditDir, { recursive: true });
  await fs.mkdir(outDir, { recursive: true });

  const session = await launchStudioSession();
  const captured = [];
  let maxTriangles = 0;
  let maxCalls = 0;

  try {
    const studioMeta = await session.page.evaluate(() => ({
      title: document.title,
      fps: window.__PESTO_STUDIO__.fps,
      totalFrames: window.__PESTO_STUDIO__.totalFrames,
    }));

    for (const item of AUDIT_FRAMES) {
      await session.setFrame(item.frame);
      const metrics = await session.getMetrics();
      maxTriangles = Math.max(maxTriangles, metrics.triangles);
      maxCalls = Math.max(maxCalls, metrics.calls);

      const fileName = `audit_f${String(item.frame).padStart(3, '0')}.png`;
      const outPath = path.join(auditDir, fileName);
      await session.page.screenshot({ path: outPath, type: 'png' });

      console.log(
        `[Audit] Frame ${String(item.frame).padStart(3, '0')} (${item.pct}) | ${formatTimecode(item.frame, studioMeta.fps)} | ` +
          `${metrics.shotName} | tris=${metrics.triangles} calls=${metrics.calls} -> ${fileName}`
      );

      const b64 = (await fs.readFile(outPath)).toString('base64');
      captured.push({
        ...item,
        shotName: metrics.shotName,
        timecode: formatTimecode(item.frame, studioMeta.fps),
        triangles: metrics.triangles,
        calls: metrics.calls,
        dataUrl: `data:image/png;base64,${b64}`,
      });
    }

    // Build labeled 2x3 cinema contact sheet via Playwright canvas/HTML
    const tileW = 960;
    const tileH = Math.round((SCOPE_HEIGHT / SCOPE_WIDTH) * tileW); // 402
    const pad = 20;
    const labelH = 38;
    const headerH = 68;
    const cols = 3;
    const rows = 2;
    const sheetW = cols * tileW + (cols + 1) * pad;
    const sheetH = headerH + rows * (tileH + labelH) + (rows + 1) * pad;

    const sheetPage = await session.browser.newPage({
      viewport: { width: sheetW, height: sheetH },
      deviceScaleFactor: 1,
    });

    const cardsHtml = captured
      .map(
        (c) => `
        <div class="card">
          <div class="img-wrap">
            <img src="${c.dataUrl}" width="${tileW}" height="${tileH}" />
          </div>
          <div class="meta">
            <span class="badge">F${String(c.frame).padStart(3, '0')} (${c.pct}) · ${c.timecode}</span>
            <span class="title">${c.shotName}</span>
            <span class="stats">${c.triangles.toLocaleString()} tris · ${c.calls} draws</span>
          </div>
        </div>`
      )
      .join('\n');

    const durSec = (studioMeta.totalFrames / studioMeta.fps).toFixed(1);

    await sheetPage.setContent(`<!doctype html>
      <html>
        <head>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body {
              width: ${sheetW}px;
              height: ${sheetH}px;
              background: #0a0c14;
              color: #f4eee4;
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              overflow: hidden;
            }
            header {
              height: ${headerH}px;
              padding: 0 ${pad}px;
              display: flex;
              align-items: center;
              justify-content: space-between;
              border-bottom: 1px solid rgba(124, 232, 255, 0.22);
              background: #101420;
            }
            header h1 {
              font-size: 22px;
              font-weight: 600;
              letter-spacing: 0.06em;
              color: #ffe3b3;
              text-transform: uppercase;
            }
            header .sub {
              font-size: 13px;
              font-family: ui-monospace, Consolas, monospace;
              color: #b4c2d8;
            }
            .grid {
              display: grid;
              grid-template-columns: repeat(3, ${tileW}px);
              gap: ${pad}px;
              padding: ${pad}px;
            }
            .card {
              background: #141826;
              border: 1px solid rgba(255, 198, 134, 0.24);
              border-radius: 4px;
              overflow: hidden;
            }
            .img-wrap {
              width: ${tileW}px;
              height: ${tileH}px;
              background: #000;
            }
            .img-wrap img {
              display: block;
              width: 100%;
              height: 100%;
              object-fit: cover;
            }
            .meta {
              height: ${labelH}px;
              padding: 0 12px;
              display: flex;
              align-items: center;
              justify-content: space-between;
              font-size: 12px;
              border-top: 1px solid rgba(255, 227, 179, 0.12);
            }
            .badge {
              font-family: ui-monospace, Consolas, monospace;
              font-weight: 700;
              color: #ffba6b;
            }
            .title {
              color: #f3ece1;
              font-weight: 500;
            }
            .stats {
              font-family: ui-monospace, Consolas, monospace;
              color: #93a4be;
              font-size: 11px;
            }
          </style>
        </head>
        <body>
          <header>
            <h1>${studioMeta.title} — Director Audit Contact Sheet</h1>
            <div class="sub">2.39:1 Scope (1920×803) · ${studioMeta.fps} fps · ${studioMeta.totalFrames} frames (${durSec}s) · Peak ${maxTriangles.toLocaleString()} tris / ${maxCalls} draws</div>
          </header>
          <div class="grid">${cardsHtml}</div>
        </body>
      </html>`);

    const sheetPath = path.join(outDir, 'audit_contact_sheet.png');
    await sheetPage.screenshot({ path: sheetPath, type: 'png' });
    await sheetPage.close();

    console.log(`[Audit] Saved 2x3 contact sheet -> ${sheetPath}`);
    console.log(`[Audit] Budget check: Peak triangles = ${maxTriangles.toLocaleString()} (budget < 250,000), Peak draw calls = ${maxCalls}`);
  } finally {
    await session.close();
  }
}

main().catch((err) => {
  console.error('[Audit] Failed:', err);
  process.exit(1);
});
