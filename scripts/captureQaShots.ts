import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from 'playwright-core';

interface CliOptions {
  seed: string;
  corp: string;
  mode: 'city' | 'showcase';
  outDir: string;
  url?: string;
  saveIndividual: boolean;
  panelW: number;
  panelH: number;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    seed: 'qa-visual-01',
    corp: 'KUROGANE',
    mode: 'city',
    outDir: 'qa-output',
    saveIndividual: false,
    panelW: 640,
    panelH: 400,
  };
  for (const arg of argv) {
    if (arg.startsWith('--seed=')) opts.seed = arg.slice(7);
    else if (arg.startsWith('--corp=')) opts.corp = arg.slice(7).toUpperCase();
    else if (arg.startsWith('--mode=')) {
      const m = arg.slice(7).toLowerCase();
      if (m === 'city' || m === 'showcase') opts.mode = m;
    } else if (arg.startsWith('--out=')) opts.outDir = arg.slice(6);
    else if (arg.startsWith('--url=')) opts.url = arg.slice(6).replace(/\/$/, '');
    else if (arg === '--save-individual') opts.saveIndividual = true;
    else if (arg.startsWith('--width=')) {
      const n = Number(arg.slice(8));
      if (Number.isFinite(n) && n >= 320) opts.panelW = Math.round(n / 2);
    } else if (arg.startsWith('--height=')) {
      const n = Number(arg.slice(9));
      if (Number.isFinite(n) && n >= 240) opts.panelH = Math.round(n / 2);
    }
  }
  return opts;
}

function startViteDevServer(port: number): Promise<{ proc: ChildProcess; url: string }> {
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    const cmd = isWin ? 'cmd.exe' : 'npx';
    const args = isWin
      ? ['/d', '/s', '/c', `npm.cmd --workspace=@neon-extract/client exec -- vite --host 127.0.0.1 --port ${port} --strictPort`]
      : ['--workspace=@neon-extract/client', 'vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'];

    const proc = spawn(cmd, args, {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let settled = false;
    let output = '';
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        proc.kill();
        reject(new Error(`Timed out waiting for Vite on port ${port}.\n${output}`));
      }
    }, 20000);

    const onChunk = (chunk: Buffer): void => {
      const text = chunk.toString('utf8');
      output += text;
      if (!settled && (text.includes(`:${port}`) || text.includes('ready in'))) {
        settled = true;
        clearTimeout(timer);
        setTimeout(() => resolve({ proc, url: `http://127.0.0.1:${port}` }), 250);
      }
    };

    proc.stdout?.on('data', onChunk);
    proc.stderr?.on('data', onChunk);
    proc.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Vite exited early with code ${code}.\n${output}`));
      }
    });
  });
}

function stopProcessTree(proc: ChildProcess | null): void {
  if (!proc || proc.pid === undefined) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(proc.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
  } else {
    proc.kill('SIGTERM');
  }
}

async function launchBrowser(): Promise<Browser> {
  const baseArgs = ['--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'];
  const attempts: Array<Parameters<typeof chromium.launch>[0]> = [];
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    attempts.push({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      args: baseArgs,
    });
  }
  attempts.push(
    { headless: true, channel: 'chrome', args: baseArgs },
    { headless: true, channel: 'msedge', args: baseArgs },
    { headless: true, args: baseArgs }
  );

  let lastErr: unknown;
  for (const cfg of attempts) {
    try {
      return await chromium.launch(cfg);
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Failed to launch Chromium/Chrome/Edge via playwright-core: ${String(lastErr)}`);
}

interface CapturedShot {
  id: string;
  label: string;
  pngBase64: string;
  telemetry: Record<string, unknown>;
}

async function main(): Promise<void> {
  const tStart = performance.now();
  const opts = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(process.cwd(), opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });

  let viteProc: ChildProcess | null = null;
  let baseUrl = opts.url;
  if (!baseUrl) {
    const port = 5180 + Math.floor(Math.random() * 60);
    const started = await startViteDevServer(port);
    viteProc = started.proc;
    baseUrl = started.url;
  }

  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({
      viewport: { width: opts.panelW, height: opts.panelH },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    const targetUrl =
      opts.mode === 'showcase'
        ? `${baseUrl}/?dev=1&showcase=1&hud=0`
        : `${baseUrl}/?dev=1&seed=${encodeURIComponent(opts.seed)}&corp=${encodeURIComponent(opts.corp)}&hud=0`;

    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForFunction(() => Boolean((window as unknown as { __neonDebug?: unknown }).__neonDebug), {
      timeout: 20000,
    });

    // Clear initial offline API fetch console.error noise when running client standalone
    await page.evaluate(async () => {
      const dbg = (window as unknown as { __neonDebug: any }).__neonDebug;
      dbg.setHudVisible(false);
      dbg.setFullBright(true);
      await dbg.waitFrames(4);
      dbg.clearErrors();
    });

    const landmarks = await page.evaluate(() => {
      return (window as unknown as { __neonDebug: any }).__neonDebug.listLandmarks();
    });

    interface ShotPlan {
      id: string;
      label: string;
      action: { kind: 'camera'; x: number; z: number; height: number; yawDeg: number } | { kind: 'teleport'; x: number; z: number; floor: number };
    }

    const plans: ShotPlan[] = [];
    if (opts.mode === 'showcase') {
      plans.push(
        { id: '01_showcase_towers', label: '1. SHOWCASE: TOWERS & SHELLS', action: { kind: 'camera', x: -160, z: -240, height: 115, yawDeg: 25 } },
        { id: '02_showcase_street', label: '2. SHOWCASE: PROPS & COVER', action: { kind: 'camera', x: -120, z: -80, height: 68, yawDeg: 0 } },
        { id: '03_showcase_utilities', label: '3. SHOWCASE: UTILITIES & PITS', action: { kind: 'camera', x: 185, z: -278, height: 110, yawDeg: 15 } },
        { id: '04_showcase_enterables', label: '4. SHOWCASE: ENTERABLES', action: { kind: 'camera', x: 150, z: 40, height: 105, yawDeg: 25 } }
      );
    } else {
      const plaza = landmarks.plazas?.[0];
      const hq = landmarks.enterableBuildings?.find((b: any) => b.role === 'COMPOUND_HQ') ?? landmarks.enterableBuildings?.[0];
      const f0 = hq?.floors?.find((f: any) => f.floor === 0);
      const lobbyRoom =
        f0?.rooms?.find((r: any) => r.kind === 'ATRIUM' || r.kind === 'CORE_RING' || r.kind === 'LOBBY') ??
        f0?.rooms?.[0];
      const walkSb = landmarks.walkableSkybridges?.[0];
      const expFloor = hq?.floors?.find((f: any) => f.floor >= 14);
      const expRoom =
        expFloor?.rooms?.find((r: any) => r.kind === 'VAULT_HALL' || r.kind === 'LAB' || r.kind === 'CORE_RING') ??
        expFloor?.rooms?.[0];

      plans.push({
        id: '01_overview',
        label: `1. AERIAL OVERVIEW (${opts.corp})`,
        action: { kind: 'camera', x: 0, z: -40, height: 170, yawDeg: 35 },
      });
      plans.push({
        id: '02_street_plaza',
        label: plaza ? `2. STREET / PLAZA (${plaza.id})` : '2. STREET LEVEL',
        action: {
          kind: 'camera',
          x: plaza ? plaza.x : 0,
          z: plaza ? plaza.z : 60,
          height: 52,
          yawDeg: 25,
        },
      });
      plans.push({
        id: '03_interior_0f',
        label: hq ? `3. 0F INTERIOR (${hq.id})` : '3. 0F GROUND WALK',
        action: lobbyRoom
          ? { kind: 'teleport', x: lobbyRoom.x, z: lobbyRoom.z, floor: 0 }
          : { kind: 'teleport', x: 0, z: 0, floor: 0 },
      });
      if (walkSb) {
        plans.push({
          id: '04_skybridge',
          label: `4. ${walkSb.floor}F WALKABLE SKYBRIDGE (y=${walkSb.elevationY}m)`,
          action: { kind: 'teleport', x: walkSb.x, z: walkSb.z, floor: walkSb.floor },
        });
      } else if (expFloor && expRoom) {
        plans.push({
          id: '04_express_floor',
          label: `4. ${expFloor.floor}F EXPRESS (${expFloor.variant ?? 'UPPER'})`,
          action: { kind: 'teleport', x: expRoom.x, z: expRoom.z, floor: expFloor.floor },
        });
      } else {
        plans.push({
          id: '04_utility',
          label: '4. CITY UTILITY SITE',
          action: {
            kind: 'camera',
            x: landmarks.utilities?.[0]?.x ?? 0,
            z: landmarks.utilities?.[0]?.z ?? 0,
            height: 68,
            yawDeg: 0,
          },
        });
      }
    }

    const shots: CapturedShot[] = [];
    for (const plan of plans) {
      const telemetry = await page.evaluate(async (act) => {
        const dbg = (window as unknown as { __neonDebug: any }).__neonDebug;
        if (act.kind === 'camera') {
          await dbg.setLocalWalk(true);
          dbg.setCamera({ x: act.x, z: act.z, height: act.height, yawDeg: act.yawDeg, freeCam: true });
        } else {
          dbg.setCamera({ yawDeg: 0, freeCam: false });
          await dbg.teleport(act.x, act.z, act.floor);
        }
        dbg.setHudVisible(false);
        await new Promise((r) => setTimeout(r, 180));
        return dbg.waitFrames(4);
      }, plan.action);

      const pngBuf = await page.screenshot({ type: 'png' });
      if (opts.saveIndividual) {
        fs.writeFileSync(path.join(outDir, `${plan.id}.png`), pngBuf);
      }
      shots.push({
        id: plan.id,
        label: plan.label,
        pngBase64: pngBuf.toString('base64'),
        telemetry,
      });
    }

    // Stitch all 4 shots into 1 compact 2x2 contact sheet using browser canvas (zero extra npm deps!)
    const footerH = 34;
    const sheetW = opts.panelW * 2;
    const sheetH = opts.panelH * 2 + footerH;
    const lastTel: any = shots[shots.length - 1]?.telemetry ?? {};
    const totalErrors = (lastTel.errors ?? []).length;
    const footerText =
      `NEON EXTRACT QA | mode=${opts.mode} seed=${lastTel.map?.seed ?? opts.seed} corp=${lastTel.map?.corpTheme ?? opts.corp}` +
      ` | bldgs/blks=${lastTel.map?.blocks ?? 0} ent=${lastTel.map?.enterables ?? 0} doors=${lastTel.map?.doors ?? 0}` +
      ` | errors=${totalErrors}`;

    const stitchedDataUrl = await page.evaluate(
      async ({ panels, panelW, panelH, sheetW, sheetH, footerH, footerText }) => {
        const canvas = document.createElement('canvas');
        canvas.width = sheetW;
        canvas.height = sheetH;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#0a0f16';
        ctx.fillRect(0, 0, sheetW, sheetH);

        for (let i = 0; i < panels.length; i++) {
          const p = panels[i];
          const img = await new Promise<HTMLImageElement>((res, rej) => {
            const el = new Image();
            el.onload = () => res(el);
            el.onerror = rej;
            el.src = `data:image/png;base64,${p.pngBase64}`;
          });
          const ox = (i % 2) * panelW;
          const oy = Math.floor(i / 2) * panelH;
          ctx.drawImage(img, ox, oy, panelW, panelH);

          // Crisp border + top-left caption banner with per-panel drawCalls / triangles / FPS
          ctx.strokeStyle = '#334155';
          ctx.lineWidth = 2;
          ctx.strokeRect(ox + 1, oy + 1, panelW - 2, panelH - 2);

          ctx.fillStyle = 'rgba(10, 15, 22, 0.82)';
          ctx.fillRect(ox + 6, oy + 6, panelW - 12, 24);
          ctx.font = 'bold 12px monospace';
          ctx.fillStyle = '#38bdf8';
          ctx.fillText(p.label, ox + 12, oy + 22);

          const statsStr = `dc:${p.drawCalls} tri:${Math.round(p.triangles / 1000)}k ${Math.round(p.fps)}fps`;
          ctx.fillStyle = '#e2e8f0';
          const tw = ctx.measureText(statsStr).width;
          ctx.fillText(statsStr, ox + panelW - tw - 12, oy + 22);
        }

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, sheetH - footerH, sheetW, footerH);
        ctx.font = '13px monospace';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(footerText, 12, sheetH - 12);

        return canvas.toDataURL('image/png');
      },
      {
        panels: shots.map((s) => ({
          label: s.label,
          pngBase64: s.pngBase64,
          drawCalls: (s.telemetry as any)?.render?.drawCalls ?? 0,
          triangles: (s.telemetry as any)?.render?.triangles ?? 0,
          fps: (s.telemetry as any)?.fps ?? 0,
        })),
        panelW: opts.panelW,
        panelH: opts.panelH,
        sheetW,
        sheetH,
        footerH,
        footerText,
      }
    );

    const sheetPath = path.join(outDir, 'contact-sheet.png');
    const reportPath = path.join(outDir, 'qa-report.json');
    const sheetBuf = Buffer.from(stitchedDataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
    fs.writeFileSync(sheetPath, sheetBuf);

    const report = {
      capturedAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - tStart),
      options: { seed: opts.seed, corp: opts.corp, mode: opts.mode },
      contactSheet: sheetPath,
      map: lastTel.map ?? null,
      errors: lastTel.errors ?? [],
      shots: shots.map((s) => ({
        id: s.id,
        label: s.label,
        fps: (s.telemetry as any)?.fps,
        player: (s.telemetry as any)?.player,
        camera: (s.telemetry as any)?.camera,
        render: (s.telemetry as any)?.render,
      })),
    };
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

    console.log(
      JSON.stringify(
        {
          ok: report.errors.length === 0,
          durationMs: report.durationMs,
          contactSheet: sheetPath,
          reportPath,
          shots: report.shots.map((s) => ({
            id: s.id,
            fps: s.fps,
            drawCalls: s.render?.drawCalls,
            triangles: s.render?.triangles,
          })),
          errors: report.errors,
        },
        null,
        2
      )
    );

    if (report.errors.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close();
    stopProcessTree(viteProc);
  }
}

main().catch((err) => {
  console.error('[qa:capture] Failed:', err);
  process.exit(1);
});
