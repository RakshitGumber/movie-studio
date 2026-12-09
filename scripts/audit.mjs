import fs from 'node:fs/promises';
import path from 'node:path';
import { launchStudioSession, ROOT_DIR, SCOPE_HEIGHT, SCOPE_WIDTH } from './browser.mjs';

const AUDIT_FRAMES = [
  { frame: 0, pct: '0%', note: 'Shot 1 — Standoff Open' },
  { frame: 48, pct: '20%', note: 'Shot 1 — Subtitle & Chin Tilt' },
  { frame: 96, pct: '40%', note: 'Shot 1 — Wind & Anticipation Coil' },
  { frame: 144, pct: '60%', note: 'Shot 2 — L->R Apparition & Wake' },
  { frame: 192, pct: '80%', note: 'Shot 4 — Smash-Cut Cloak Settle' },
  { frame: 239, pct: '100%', note: 'Shot 4 — Final Tension Hold' },
];

// Bonus Shot 3 check (saved in .audit/ for director verification, not altering the 2x3 contact sheet)
const EXTRA_AUDIT_FRAMES = [{ frame: 168, pct: '70%', note: 'Shot 3 — Empty Street Jolt' }];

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
    // Capture 6 primary audit frames + bonus Shot 3 verification frame
    for (const item of [...AUDIT_FRAMES, ...EXTRA_AUDIT_FRAMES]) {
      await session.setFrame(item.frame);
      const metrics = await session.getMetrics();
      maxTriangles = Math.max(maxTriangles, metrics.triangles);
      maxCalls = Math.max(maxCalls, metrics.calls);

      const fileName = `audit_f${String(item.frame).padStart(3, '0')}.png`;
      const outPath = path.join(auditDir, fileName);
      await session.page.screenshot({ path: outPath, type: 'png' });

      console.log(
        `[Audit] Frame ${String(item.frame).padStart(3, '0')} (${item.pct}) | ${formatTimecode(item.frame)} | ` +
          `${metrics.shotName} | tris=${metrics.triangles} calls=${metrics.calls} -> ${fileName}`
      );

      if (AUDIT_FRAMES.some((a) => a.frame === item.frame)) {
        const b64 = (await fs.readFile(outPath)).toString('base64');
        captured.push({
          ...item,
          shotName: metrics.shotName,
          timecode: formatTimecode(item.frame),
          triangles: metrics.triangles,
          calls: metrics.calls,
          dataUrl: `data:image/png;base64,${b64}`,
        });
      }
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

    await sheetPage.setContent(`<!doctype html>
      <html>
        <head>
          <style>
            * { box-sizing: border-box; margin: 0; padding: 0; }
            body {
              width: ${sheetW}px;
              height: ${sheetH}px;
              background: #0d0f17;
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
              border-bottom: 1px solid rgba(255, 227, 179, 0.18);
              background: #131622;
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
              color: #c8bca9;
            }
            .grid {
              display: grid;
              grid-template-columns: repeat(3, ${tileW}px);
              gap: ${pad}px;
              padding: ${pad}px;
            }
            .card {
              background: #171a26;
              border: 1px solid rgba(255, 227, 179, 0.22);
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
              color: #ffd08a;
            }
            .title {
              color: #f3ece1;
              font-weight: 500;
            }
            .stats {
              font-family: ui-monospace, Consolas, monospace;
              color: #9ea5bc;
              font-size: 11px;
            }
          </style>
        </head>
        <body>
          <header>
            <h1>Pesto Cinema Studio — Dawn Street Ambush (Director Audit Contact Sheet)</h1>
            <div class="sub">2.39:1 Scope (1920×803) · 24 fps · 240 frames (10.0s) · Peak ${maxTriangles.toLocaleString()} tris / ${maxCalls} draws</div>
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
