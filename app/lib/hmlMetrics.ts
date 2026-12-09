/**
 * Sub-Millisecond Hazard Mitigation Latency (HML) Instrumentation (Sprint 2C)
 *
 * Uses monotonic high-resolution `performance.now()` (never Date.now()) to capture:
 *   HML = t_render - t_ingest = T_eval + T_infer + T_pipe + T_UI
 *
 * Targets (Bab 3.5.2):
 *   - T_eval  <= 1.0 ms
 *   - T_infer <= 20.0 ms
 *   - T_UI    <= 16.7 ms (>= 60 fps via requestAnimationFrame)
 *   - HML     <  50.0 ms
 */

export interface HmlTelemetryRecord {
  id: number;
  scenarioId?: string;
  triggered: boolean;
  t_ingest: number;
  T_eval: number;
  T_infer: number;
  T_pipe: number;
  T_UI: number;
  t_render: number;
  HML: number;
  pHyd: number;
  thetaBkt: number;
  rpm: number;
  targetBucketAngle: number | null;
  targetRpm: number | null;
  deltaBucketAngle: number;
  deltaRpm: number;
  predictedPressureBar: number;
  iterations: number;
  converged: boolean;
  kfcCompliant: boolean;
  withinBudget: boolean;
  recordedAtIso: string;
}

export interface HmlSummaryStats {
  count: number;
  meanHmlMs: number;
  stdHmlMs: number;
  minHmlMs: number;
  p99HmlMs: number;
  maxHmlMs: number;
  meanEvalMs: number;
  meanInferMs: number;
  meanPipeMs: number;
  meanUiMs: number;
  kfcPercent: number;
  hmlPassRatePercent: number;
}

const MAX_RECORDS = 2000;
const hmlLogBuffer: HmlTelemetryRecord[] = [];
let nextRecordId = 1;

declare global {
  interface Window {
    __HML_LOGS__?: HmlTelemetryRecord[];
    __HML_CLEAR__?: () => void;
    __HML_SUMMARY__?: () => HmlSummaryStats;
    __TERRACORTEX_INJECT__?: (raw: unknown) => void;
  }
}

export function appendHmlRecord(
  record: Omit<HmlTelemetryRecord, "id" | "recordedAtIso">
): HmlTelemetryRecord {
  const fullRecord: HmlTelemetryRecord = {
    ...record,
    id: nextRecordId++,
    T_eval: Number(record.T_eval.toFixed(4)),
    T_infer: Number(record.T_infer.toFixed(4)),
    T_pipe: Number(record.T_pipe.toFixed(4)),
    T_UI: Number(record.T_UI.toFixed(4)),
    HML: Number(record.HML.toFixed(4)),
    recordedAtIso: new Date().toISOString(),
  };

  if (hmlLogBuffer.length >= MAX_RECORDS) {
    hmlLogBuffer.shift();
  }
  hmlLogBuffer.push(fullRecord);

  if (typeof window !== "undefined") {
    window.__HML_LOGS__ = hmlLogBuffer;
    window.__HML_CLEAR__ = clearHmlLogs;
    window.__HML_SUMMARY__ = () => computeHmlSummary(hmlLogBuffer);
  }

  return fullRecord;
}

export function getHmlLogs(): HmlTelemetryRecord[] {
  return hmlLogBuffer;
}

export function clearHmlLogs(): void {
  hmlLogBuffer.length = 0;
  nextRecordId = 1;
  if (typeof window !== "undefined") {
    window.__HML_LOGS__ = hmlLogBuffer;
  }
}

export function computeHmlSummary(
  records: HmlTelemetryRecord[] = hmlLogBuffer
): HmlSummaryStats {
  if (records.length === 0) {
    return {
      count: 0,
      meanHmlMs: 0,
      stdHmlMs: 0,
      minHmlMs: 0,
      p99HmlMs: 0,
      maxHmlMs: 0,
      meanEvalMs: 0,
      meanInferMs: 0,
      meanPipeMs: 0,
      meanUiMs: 0,
      kfcPercent: 100,
      hmlPassRatePercent: 100,
    };
  }

  const n = records.length;
  const hmls = records.map((r) => r.HML).sort((a, b) => a - b);
  const meanHml = hmls.reduce((s, v) => s + v, 0) / n;
  const variance =
    hmls.reduce((s, v) => s + (v - meanHml) * (v - meanHml), 0) / n;
  const stdHml = Math.sqrt(variance);
  const p99Idx = Math.min(n - 1, Math.floor(n * 0.99));

  const meanEval = records.reduce((s, r) => s + r.T_eval, 0) / n;
  const meanInfer = records.reduce((s, r) => s + r.T_infer, 0) / n;
  const meanPipe = records.reduce((s, r) => s + r.T_pipe, 0) / n;
  const meanUi = records.reduce((s, r) => s + r.T_UI, 0) / n;

  const kfcOk = records.filter((r) => r.kfcCompliant).length;
  const hmlOk = records.filter((r) => r.HML < 50.0).length;

  return {
    count: n,
    meanHmlMs: Number(meanHml.toFixed(4)),
    stdHmlMs: Number(stdHml.toFixed(4)),
    minHmlMs: Number(hmls[0].toFixed(4)),
    p99HmlMs: Number(hmls[p99Idx].toFixed(4)),
    maxHmlMs: Number(hmls[n - 1].toFixed(4)),
    meanEvalMs: Number(meanEval.toFixed(4)),
    meanInferMs: Number(meanInfer.toFixed(4)),
    meanPipeMs: Number(meanPipe.toFixed(4)),
    meanUiMs: Number(meanUi.toFixed(4)),
    kfcPercent: Number(((kfcOk / n) * 100).toFixed(2)),
    hmlPassRatePercent: Number(((hmlOk / n) * 100).toFixed(2)),
  };
}
