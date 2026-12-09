/**
 * Automated End-to-End Browser Benchmark & UI Functional Verification (Sprint 4)
 *
 * Launches offline Next.js production server + headless Chrome over CDP (WebSocket):
 *  1. Verifies 4 UI functional requirements + captures nominal & hazard screenshots.
 *  2. Injects all 500 scenarios from `benchmark_suite_500.json` via `window.__TERRACORTEX_INJECT__`
 *     with nominal isolation resets, waiting for real `requestAnimationFrame` paint per scenario.
 *  3. Saves 500-row raw logs to `research/results/scores/benchmark_results_500.{json,csv}`
 *     and UI verification report to `research/results/metrics/ui_functional_verification.json`.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..", "..");
const SUITE_PATH = path.join(
  PROJECT_ROOT,
  "research",
  "data",
  "processed",
  "benchmark_suite_500.json"
);
const SCORES_DIR = path.join(PROJECT_ROOT, "research", "results", "scores");
const METRICS_DIR = path.join(PROJECT_ROOT, "research", "results", "metrics");
const FIGURES_DIR = path.join(PROJECT_ROOT, "research", "results", "figures");

const SERVER_PORT = 3099;
const CDP_PORT = 9229;
const BASE_URL = `http://127.0.0.1:${SERVER_PORT}`;

const CHROME_PATH =
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHttp(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });

    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Browser JS error: ${
          res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text
        }`
      );
    }
    return res.result?.value;
  }

  async capturePng(outPath) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(outPath, Buffer.from(res.data, "base64"));
  }

  close() {
    this.ws.close();
  }
}

function toCsv(rows) {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(",")];
  for (const r of rows) {
    lines.push(
      headers
        .map((h) => {
          const val = r[h] ?? "";
          const s = String(val);
          return s.includes(",") ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(",")
    );
  }
  return lines.join("\n");
}

async function main() {
  fs.mkdirSync(SCORES_DIR, { recursive: true });
  fs.mkdirSync(METRICS_DIR, { recursive: true });
  fs.mkdirSync(FIGURES_DIR, { recursive: true });

  const suite = JSON.parse(fs.readFileSync(SUITE_PATH, "utf-8"));
  const scenarios = suite.scenarios;
  if (scenarios.length !== 500) {
    throw new Error(`Expected 500 scenarios, found ${scenarios.length}`);
  }

  const nextBin = path.join(
    PROJECT_ROOT,
    "node_modules",
    "next",
    "dist",
    "bin",
    "next"
  );
  const serverProc = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(SERVER_PORT)],
    { cwd: PROJECT_ROOT, stdio: "pipe" }
  );

  const chromeProfileDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "terracortex-cdp-")
  );
  const chromeProc = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--window-size=1280,800",
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${chromeProfileDir}`,
      "--autoplay-policy=no-user-gesture-required",
      "about:blank",
    ],
    { stdio: "pipe" }
  );

  let cdp = null;

  try {
    await waitForHttp(BASE_URL, 25000);
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`, 15000);

    const targetsRes = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === "page") || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error("No Chrome CDP page target found");
    }

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send("Page.navigate", { url: BASE_URL });

    // Wait for page hydration & test hook
    for (let i = 0; i < 60; i++) {
      const ready = await cdp.evaluate(
        "typeof window.__TERRACORTEX_INJECT__ === 'function'"
      );
      if (ready) break;
      await sleep(150);
    }

    // Dismiss startup overlay with click to initialize AudioContext
    await cdp.evaluate(`(() => {
      const overlay = document.querySelector('div.fixed.inset-0');
      if (overlay) overlay.click();
    })()`);
    await sleep(150);

    // =========================================================================
    // PART C: UI FUNCTIONAL VERIFICATION & SCREENSHOTS
    // =========================================================================
    await cdp.evaluate(`(() => { window.__HML_CLEAR__(); })()`);

    // 1. Nominal state check (<= 34.8 bar)
    await cdp.evaluate(`(async () => {
      window.__TERRACORTEX_INJECT__({
        scenario_id: "ui_test_nominal",
        p_hyd: 21.5,
        theta_bkt: 42.0,
        rpm: 1520,
        soil_resistance: 0.30,
        oil_temp: 55.0,
        terrain_inclination: 4.0,
        cortex_inference: { soil_strata: "NORMAL_SOFT", is_anomaly: false, cmsi_score: 45, cavitation_hz: 20 }
      });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    await sleep(220);

    const nominalCheck = await cdp.evaluate(`({
      ghostExists: !!document.querySelector('[data-testid="target-ghost-needle"]'),
      actualExists: !!document.querySelector('[data-testid="actual-bucket-needle"]'),
      rpmBadgeExists: !!document.querySelector('[data-testid="rpm-target-badge"]'),
      chimeCount: (window.__CHIME_EVENTS__ || []).length
    })`);
    await cdp.capturePng(path.join(FIGURES_DIR, "ui_nominal.png"));

    // 2. Hazard state check (> 34.8 bar)
    await cdp.evaluate(`(async () => {
      window.__TERRACORTEX_INJECT__({
        scenario_id: "ui_test_hazard_1",
        p_hyd: 38.5,
        theta_bkt: 72.0,
        rpm: 1880,
        soil_resistance: 0.92,
        oil_temp: 76.5,
        terrain_inclination: 12.0,
        cortex_inference: { soil_strata: "HARD_ROCK", is_anomaly: true, cmsi_score: 88, cavitation_hz: 128 }
      });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    await sleep(260);

    const hazardCheck = await cdp.evaluate(`(() => {
      const ghost = document.querySelector('[data-testid="target-ghost-needle"]');
      const ghostLine = ghost?.querySelector('line');
      const rpmBadge = document.querySelector('[data-testid="rpm-target-badge"]');
      const statusPill = document.querySelector('[data-testid="status-target-pill"]');
      return {
        ghostExists: !!ghost,
        ghostStroke: ghostLine?.getAttribute('stroke') || null,
        rpmBadgeText: rpmBadge?.textContent?.trim() || null,
        statusPillText: statusPill?.textContent?.trim() || null,
        chimeEvents: (window.__CHIME_EVENTS__ || []).map(e => e.type),
      };
    })()`);
    await cdp.capturePng(path.join(FIGURES_DIR, "ui_hazard.png"));

    // 3. Repeat hazard payload: chime must NOT re-trigger continuously
    await cdp.evaluate(`(async () => {
      window.__TERRACORTEX_INJECT__({
        scenario_id: "ui_test_hazard_repeat",
        p_hyd: 39.8,
        theta_bkt: 74.0,
        rpm: 1910,
        soil_resistance: 0.94,
        oil_temp: 77.0,
        terrain_inclination: 13.0
      });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    const repeatHazardChimes = await cdp.evaluate(
      `(window.__CHIME_EVENTS__ || []).map(e => e.type)`
    );

    // 4. Safe recovery (<= 28.0 bar): Target Ghost Needle must return dormant & play 'safe' chime once
    await cdp.evaluate(`(async () => {
      window.__TERRACORTEX_INJECT__({
        scenario_id: "ui_test_recovery",
        p_hyd: 22.0,
        theta_bkt: 45.0,
        rpm: 1550,
        soil_resistance: 0.32,
        oil_temp: 56.0,
        terrain_inclination: 4.0,
        cortex_inference: { soil_strata: "NORMAL_SOFT", is_anomaly: false, cmsi_score: 46, cavitation_hz: 22 }
      });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    await sleep(220);

    const recoveryCheck = await cdp.evaluate(`({
      ghostExists: !!document.querySelector('[data-testid="target-ghost-needle"]'),
      rpmBadgeExists: !!document.querySelector('[data-testid="rpm-target-badge"]'),
      chimeEvents: (window.__CHIME_EVENTS__ || []).map(e => e.type),
    })`);

    // 5. Mute Soft Chime toggle test
    await cdp.evaluate(`(() => {
      const btn = document.querySelector('[data-testid="mute-chime-button"]');
      btn?.click();
    })()`);
    await sleep(80);
    const muteLabelAfterClick = await cdp.evaluate(
      `document.querySelector('[data-testid="mute-chime-button"]')?.textContent?.trim()`
    );
    await cdp.evaluate(`(async () => {
      window.__TERRACORTEX_INJECT__({
        scenario_id: "ui_test_muted_hazard",
        p_hyd: 38.5,
        theta_bkt: 72.0,
        rpm: 1880,
        soil_resistance: 0.92,
        oil_temp: 76.5,
        terrain_inclination: 12.0
      });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    const mutedChimeEvents = await cdp.evaluate(
      `(window.__CHIME_EVENTS__ || []).map(e => e.type)`
    );
    // Unmute & reset to nominal
    await cdp.evaluate(`(() => {
      document.querySelector('[data-testid="mute-chime-button"]')?.click();
    })()`);

    const uiVerification = {
      nominal_mode_pass:
        !nominalCheck.ghostExists &&
        nominalCheck.actualExists &&
        !nominalCheck.rpmBadgeExists,
      hazard_mode_pass:
        hazardCheck.ghostExists &&
        hazardCheck.ghostStroke === "#00E676" &&
        Boolean(hazardCheck.rpmBadgeText?.includes("Target:")) &&
        Boolean(hazardCheck.statusPillText?.includes("Target:")),
      soft_chime_one_shot_pass:
        hazardCheck.chimeEvents.length === 1 &&
        hazardCheck.chimeEvents[0] === "hazard" &&
        repeatHazardChimes.length === 1 &&
        recoveryCheck.chimeEvents.length === 2 &&
        recoveryCheck.chimeEvents[1] === "safe" &&
        muteLabelAfterClick === "UNMUTE SOFT CHIME" &&
        mutedChimeEvents.length === 2,
      recovery_dormant_pass:
        !recoveryCheck.ghostExists && !recoveryCheck.rpmBadgeExists,
      details: {
        nominalCheck,
        hazardCheck,
        repeatHazardChimes,
        recoveryCheck,
        muteLabelAfterClick,
        mutedChimeEvents,
      },
    };

    fs.writeFileSync(
      path.join(METRICS_DIR, "ui_functional_verification.json"),
      JSON.stringify(uiVerification, null, 2)
    );
    console.log("UI Functional Verification:", JSON.stringify(uiVerification, null, 2));

    // =========================================================================
    // PART A: 500-SCENARIO IN-SILICO END-TO-END BENCHMARK IN CHROME
    // =========================================================================
    await cdp.evaluate(`(async () => {
      window.__TERRACORTEX_INJECT__({
        scenario_id: "bench_init_nominal",
        p_hyd: 20.0,
        theta_bkt: 45.0,
        rpm: 1500,
        soil_resistance: 0.3,
        oil_temp: 55.0,
        terrain_inclination: 4.0
      });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.__HML_CLEAR__();
    })()`);

    // Run 500 scenarios sequentially inside browser context with nominal isolation reset
    // so every single scenario triggers a clean nominal -> hazard transition & RAF paint
    const scenariosJson = JSON.stringify(scenarios);
    const rawResults = await cdp.evaluate(`(async () => {
      const scenarios = ${scenariosJson};
      const out = [];

      const waitNextPaint = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      for (let i = 0; i < scenarios.length; i++) {
        const sc = scenarios[i];

        // Brief nominal reset to guarantee fresh hazard transition
        window.__TERRACORTEX_INJECT__({
          scenario_id: "__reset_" + sc.scenario_id,
          p_hyd: 20.0,
          theta_bkt: sc.theta_bkt,
          rpm: sc.rpm,
          soil_resistance: 0.30,
          oil_temp: 55.0,
          terrain_inclination: 4.0
        });
        await waitNextPaint();

        // Simulate realistic asynchronous telemetry arrival unaligned to vsync (2..12 ms)
        await new Promise((resolve) => setTimeout(resolve, 2 + (i % 11)));

        const beforeLen = window.__HML_LOGS__.length;
        window.__TERRACORTEX_INJECT__(sc);

        // Wait until useLayoutEffect + requestAnimationFrame commits HML record
        let guard = 0;
        while (window.__HML_LOGS__.length === beforeLen && guard < 120) {
          await new Promise((r) => requestAnimationFrame(r));
          guard++;
        }

        const rec = window.__HML_LOGS__[window.__HML_LOGS__.length - 1];
        const ghostRendered = !!document.querySelector('[data-testid="target-ghost-needle"]');
        const rpmRendered = !!document.querySelector('[data-testid="rpm-target-badge"]');

        out.push({
          scenario_id: sc.scenario_id,
          category: sc.category,
          p_hyd: sc.p_hyd,
          theta_bkt: sc.theta_bkt,
          rpm: sc.rpm,
          soil_resistance: sc.soil_resistance,
          oil_temp: sc.oil_temp,
          terrain_inclination: sc.terrain_inclination,
          theta_bkt_target: rec.targetBucketAngle,
          rpm_target: rec.targetRpm,
          delta_theta: rec.deltaBucketAngle,
          delta_rpm: rec.deltaRpm,
          p_pred_after: rec.predictedPressureBar,
          converged: rec.converged,
          iterations: rec.iterations,
          kfc_pass: rec.kfcCompliant,
          ghost_rendered: ghostRendered,
          rpm_rendered: rpmRendered,
          T_eval: rec.T_eval,
          T_infer: rec.T_infer,
          T_pipe: rec.T_pipe,
          T_UI: rec.T_UI,
          HML: rec.HML,
        });
      }
      return out;
    })()`);

    if (!Array.isArray(rawResults) || rawResults.length !== 500) {
      throw new Error(
        `Expected 500 benchmark result rows, got ${rawResults?.length}`
      );
    }

    const jsonOutPath = path.join(SCORES_DIR, "benchmark_results_500.json");
    const csvOutPath = path.join(SCORES_DIR, "benchmark_results_500.csv");
    fs.writeFileSync(jsonOutPath, JSON.stringify(rawResults, null, 2));
    fs.writeFileSync(csvOutPath, toCsv(rawResults));

    console.log(`Saved 500-scenario results to:\n  ${jsonOutPath}\n  ${csvOutPath}`);
  } finally {
    if (cdp) {
      try {
        cdp.close();
      } catch {
        // ignore
      }
    }
    try {
      chromeProc.kill();
    } catch {
      // ignore
    }
    try {
      serverProc.kill();
    } catch {
      // ignore
    }
    await sleep(300);
    try {
      fs.rmSync(chromeProfileDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
