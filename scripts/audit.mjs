import fs from 'node:fs/promises';
import path from 'node:path';
import { launchStudioSession, ROOT_DIR, SCOPE_HEIGHT, SCOPE_WIDTH } from './browser.mjs';

// One frame per beat of the clone-fight cut (beat 5 gets contact + shatter)
const AUDIT_FRAMES = [
  { frame: 48, pct: 'Beat 1', note: 'Beat 1 — "Long time no see."' },
  { frame: 130, pct: 'Beat 2', note: 'Beat 2 — Turned around: copy behind him' },
  { frame: 192, pct: 'Beat 3', note: 'Beat 3 — Turned back: original still there' },
  { frame: 222, pct: 'Beat 4', note: 'Beat 4 — Copy sprints in from the side' },
  { frame: 247, pct: 'Beat 5', note: 'Beat 5 — Blade through the copy' },
  { frame: 254, pct: 'Beat 5', note: 'Beat 5 — Copy shatters' },
];

// Extra footwork / timing checks (saved in .audit/, not on the 2x3 contact sheet)
const EXTRA_AUDIT_FRAMES = [
  { frame: 74, pct: 'Beat 2', note: 'Sixth-sense freeze' },
  { frame: 112, pct: 'Beat 2', note: 'Turn-around pivot step' },
  { frame: 173, pct: 'Beat 3', note: 'Turn-back step' },
  { frame: 240, pct: 'Beat 5', note: 'Greatsword raised' },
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
  const totalFrames = await session.page.evaluate(() => window.__PESTO_STUDIO__.totalFrames);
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
            <h1>Pesto Cinema Studio — Dawn Street Ambush — Clone Fight (Director Audit Contact Sheet)</h1>
            <div class="sub">2.39:1 Scope (1920×803) · 24 fps · ${totalFrames} frames (${(totalFrames / 24).toFixed(1)}s) · Peak ${maxTriangles.toLocaleString()} tris / ${maxCalls} draws</div>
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
