import { createServer } from 'vite';
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

export const SCOPE_WIDTH = 1920;
export const SCOPE_HEIGHT = 803;

/**
 * Starts an isolated Vite dev server on an ephemeral port and launches headless Chromium
 * configured for deterministic WebGL cinema capture at 1920x803.
 */
export async function launchStudioSession() {
  const server = await createServer({
    root: ROOT_DIR,
    logLevel: 'warn',
    server: {
      host: '127.0.0.1',
      port: 0,
      strictPort: false,
    },
  });

  await server.listen();
  const address = server.httpServer.address();
  const port = typeof address === 'object' && address ? address.port : 5173;
  const url = `http://127.0.0.1:${port}/?export=1`;

  const launchCandidates = [
    {
      label: 'chrome (ANGLE D3D11 hardware WebGL)',
      opts: {
        channel: 'chrome',
        headless: true,
        args: [
          '--enable-webgl',
          '--ignore-gpu-blocklist',
          '--use-gl=angle',
          '--use-angle=d3d11',
          '--enable-unsafe-swiftshader',
          '--no-sandbox',
        ],
      },
    },
    {
      label: 'chrome (SwiftShader WebGL fallback)',
      opts: {
        channel: 'chrome',
        headless: true,
        args: [
          '--enable-webgl',
          '--ignore-gpu-blocklist',
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--no-sandbox',
        ],
      },
    },
    {
      label: 'msedge (ANGLE fallback)',
      opts: {
        channel: 'msedge',
        headless: true,
        args: [
          '--enable-webgl',
          '--ignore-gpu-blocklist',
          '--use-gl=angle',
          '--enable-unsafe-swiftshader',
          '--no-sandbox',
        ],
      },
    },
    {
      label: 'bundled chromium',
      opts: {
        headless: true,
        args: [
          '--enable-webgl',
          '--ignore-gpu-blocklist',
          '--enable-unsafe-swiftshader',
          '--no-sandbox',
        ],
      },
    },
  ];

  let browser = null;
  let page = null;
  let lastError = null;

  for (const candidate of launchCandidates) {
    try {
      browser = await chromium.launch(candidate.opts);
      const context = await browser.newContext({
        viewport: { width: SCOPE_WIDTH, height: SCOPE_HEIGHT },
        deviceScaleFactor: 1,
      });
      page = await context.newPage();

      const pageErrors = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          pageErrors.push(msg.text());
        }
      });

      await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForFunction(() => Boolean(window.__PESTO_STUDIO__ && window.__PESTO_STUDIO__.ready), {
        timeout: 20000,
      });

      const webglInfo = await page.evaluate(() => {
        const c = document.getElementById('cinema-canvas');
        const gl = c ? c.getContext('webgl2') || c.getContext('webgl') : null;
        if (!gl) return { ok: false, renderer: 'none' };
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        return {
          ok: true,
          renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        };
      });

      if (!webglInfo.ok) {
        throw new Error(`WebGL context unavailable with ${candidate.label}`);
      }

      console.log(`[StudioBrowser] Launched ${candidate.label} | WebGL: ${webglInfo.renderer}`);
      if (pageErrors.length > 0) {
        console.warn('[StudioBrowser] Console/page errors:', pageErrors);
      }

      return {
        server,
        browser,
        page,
        pageErrors,
        async setFrame(frameIndex) {
          await page.evaluate(
            (f) =>
              new Promise((resolve) => {
                window.__PESTO_SET_FRAME__(f);
                requestAnimationFrame(() => {
                  // Re-render once on next rAF tick to guarantee compositor buffer sync on Windows D3D11
                  window.__PESTO_SET_FRAME__(f);
                  requestAnimationFrame(() => resolve());
                });
              }),
            frameIndex
          );
        },
        async getMetrics() {
          return page.evaluate(() => window.__PESTO_STUDIO__.getMetrics());
        },
        async close() {
          await browser.close();
          await server.close();
        },
      };
    } catch (err) {
      lastError = err;
      console.warn(`[StudioBrowser] Candidate "${candidate.label}" failed: ${err.message}`);
      if (browser) {
        await browser.close().catch(() => {});
        browser = null;
      }
    }
  }

  await server.close();
  throw lastError || new Error('Failed to launch headless Chromium with WebGL.');
}
