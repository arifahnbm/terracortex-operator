/**
 * Edge AI Actionable Counterfactual Recourse Solver
 *
 * Implements:
 * 1. Calibrated Second-order Ridge Polynomial surrogate f_surr(u, x_imm)
 *    loaded directly from `research/artifacts/surrogate_weights.json`.
 * 2. Closed-form analytical gradient of the smooth penalty objective J(Delta u):
 *      J(Delta u) = ||Delta u||_W^2 + rho * max(0, f_surr(u, x_imm) - P_safe)^2
 * 3. Limited-memory BFGS with Box Constraints (L-BFGS-B, m = 5) ensuring 100%
 *    Kinematic Feasibility Compliance (KFC):
 *      - bucketAngle in [10, 80] deg
 *      - engineRpm   in [1200, 2000] RPM
 */

import surrogateArtifact from "../../research/artifacts/surrogate_weights.json" with { type: "json" };

export const BUCKET_ANGLE_MIN = surrogateArtifact.normalization.theta_bkt.min;
export const BUCKET_ANGLE_MAX = surrogateArtifact.normalization.theta_bkt.max;
export const ENGINE_RPM_MIN = surrogateArtifact.normalization.rpm.min;
export const ENGINE_RPM_MAX = surrogateArtifact.normalization.rpm.max;

export const PRESSURE_CRITICAL_BAR = 34.8;
export const PRESSURE_SAFE_TARGET_BAR = 28.0;

export const SURROGATE_METADATA = {
  modelType: surrogateArtifact.model_type,
  bestLambda: surrogateArtifact.best_lambda,
  metrics: surrogateArtifact.metrics,
};

export interface TelemetryInput {
  pressureBar: number;
  bucketAngleDeg: number;
  engineRpm: number;
  soilStrata?: "SOFT" | "ROCK";
  soilResistance?: number;
  oilTempC?: number;
  terrainSlopeDeg?: number;
  forceTriggered?: boolean;
}

export interface RecourseResult {
  triggered: boolean;
  currentBucketAngleDeg: number;
  currentEngineRpm: number;
  targetBucketAngleDeg: number | null;
  targetEngineRpm: number | null;
  deltaBucketAngleDeg: number;
  deltaEngineRpm: number;
  predictedPressureBar: number;
  evalMs: number;
  inferenceMs: number;
  iterations: number;
  converged: boolean;
  kfcCompliant: boolean;
}

interface NormalizedBounds {
  min: [number, number];
  max: [number, number];
}

interface RidgePoly2Model {
  // Normalized feature space:
  //   z1 = (theta_bkt - center) / scale, z2 = (rpm - center) / scale
  //   f_surr(z, x_imm) = bias + b1^T z + z^T B2 z + gamma^T x_imm + z^T C x_imm
  bias: number;
  b1: [number, number];
  b2: [[number, number], [number, number]];
  gamma: [number, number, number];
  cross: [[number, number, number], [number, number, number]];
}

const NORM = surrogateArtifact.normalization;

const SURROGATE_MODEL: RidgePoly2Model = {
  bias: surrogateArtifact.weights.bias,
  b1: [surrogateArtifact.weights.b1[0], surrogateArtifact.weights.b1[1]],
  b2: [
    [surrogateArtifact.weights.b2[0][0], surrogateArtifact.weights.b2[0][1]],
    [surrogateArtifact.weights.b2[1][0], surrogateArtifact.weights.b2[1][1]],
  ],
  gamma: [
    surrogateArtifact.weights.gamma[0],
    surrogateArtifact.weights.gamma[1],
    surrogateArtifact.weights.gamma[2],
  ],
  cross: [
    [
      surrogateArtifact.weights.cross[0][0],
      surrogateArtifact.weights.cross[0][1],
      surrogateArtifact.weights.cross[0][2],
    ],
    [
      surrogateArtifact.weights.cross[1][0],
      surrogateArtifact.weights.cross[1][1],
      surrogateArtifact.weights.cross[1][2],
    ],
  ],
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function toNormalizedAngle(deg: number): number {
  return (deg - NORM.theta_bkt.center) / NORM.theta_bkt.scale;
}

function toNormalizedRpm(rpm: number): number {
  return (rpm - NORM.rpm.center) / NORM.rpm.scale;
}

function fromNormalizedAngle(z1: number): number {
  return clamp(
    z1 * NORM.theta_bkt.scale + NORM.theta_bkt.center,
    BUCKET_ANGLE_MIN,
    BUCKET_ANGLE_MAX
  );
}

function fromNormalizedRpm(z2: number): number {
  return clamp(
    z2 * NORM.rpm.scale + NORM.rpm.center,
    ENGINE_RPM_MIN,
    ENGINE_RPM_MAX
  );
}

function evaluateSurrogateAndGradZ(
  model: RidgePoly2Model,
  z: [number, number],
  xImm: [number, number, number],
  pressureBias: number
): { pressure: number; gradZ: [number, number] } {
  const [z1, z2] = z;
  const [x0, x1, x2] = xImm;

  const linearU = model.b1[0] * z1 + model.b1[1] * z2;
  const quadU =
    model.b2[0][0] * z1 * z1 +
    (model.b2[0][1] + model.b2[1][0]) * z1 * z2 +
    model.b2[1][1] * z2 * z2;
  const linearImm =
    model.gamma[0] * x0 + model.gamma[1] * x1 + model.gamma[2] * x2;
  const c0x = model.cross[0][0] * x0 + model.cross[0][1] * x1 + model.cross[0][2] * x2;
  const c1x = model.cross[1][0] * x0 + model.cross[1][1] * x1 + model.cross[1][2] * x2;
  const crossU = z1 * c0x + z2 * c1x;

  const pressure = model.bias + linearU + quadU + linearImm + crossU + pressureBias;

  // Closed-form analytical gradient: df_surr / dz = b1 + 2 B2 z + C x_imm
  const gradZ1 =
    model.b1[0] +
    2 * model.b2[0][0] * z1 +
    (model.b2[0][1] + model.b2[1][0]) * z2 +
    c0x;
  const gradZ2 =
    model.b1[1] +
    (model.b2[0][1] + model.b2[1][0]) * z1 +
    2 * model.b2[1][1] * z2 +
    c1x;

  return { pressure, gradZ: [gradZ1, gradZ2] };
}

function projectToBounds(
  v: [number, number],
  bounds: NormalizedBounds
): [number, number] {
  return [
    clamp(v[0], bounds.min[0], bounds.max[0]),
    clamp(v[1], bounds.min[1], bounds.max[1]),
  ];
}

/**
 * Computes Generalized Cauchy active-bound mask and performs L-BFGS-B
 * two-loop subspace update (m = 5) with projected Armijo backtracking.
 */
function runLbfgsB(
  z0: [number, number],
  xImm: [number, number, number],
  pressureBias: number,
  bounds: NormalizedBounds,
  maxIter = 60,
  memorySize = 5
): {
  zOpt: [number, number];
  iterations: number;
  converged: boolean;
  predictedPressure: number;
} {
  const weights: [number, number] = [1.0, 1.35]; // slightly prefer bucket curl before RPM drop
  const rho = 80.0; // penalty factor on max(0, f_surr - P_safe)^2

  const evalObjective = (z: [number, number]) => {
    const dz0 = z[0] - z0[0];
    const dz1 = z[1] - z0[1];
    const effort = weights[0] * dz0 * dz0 + weights[1] * dz1 * dz1;

    const { pressure, gradZ } = evaluateSurrogateAndGradZ(
      SURROGATE_MODEL,
      z,
      xImm,
      pressureBias
    );
    const violation = Math.max(0, pressure - PRESSURE_SAFE_TARGET_BAR);
    const obj = effort + rho * violation * violation;

    // Exact closed-form analytical gradient of J(Delta u)
    const g0 = 2 * weights[0] * dz0 + 2 * rho * violation * gradZ[0];
    const g1 = 2 * weights[1] * dz1 + 2 * rho * violation * gradZ[1];

    return { obj, grad: [g0, g1] as [number, number], pressure };
  };

  let z = projectToBounds(z0, bounds);
  let current = evalObjective(z);

  const sHistory: Array<[number, number]> = [];
  const yHistory: Array<[number, number]> = [];
  const rhoHistory: number[] = [];

  let iter = 0;
  let converged = false;
  for (; iter < maxIter; iter++) {
    // Check projected gradient norm for KKT convergence on box bounds
    const zNextCheck = projectToBounds(
      [z[0] - current.grad[0], z[1] - current.grad[1]],
      bounds
    );
    const pg0 = zNextCheck[0] - z[0];
    const pg1 = zNextCheck[1] - z[1];
    const pgNorm = Math.hypot(pg0, pg1);
    if (pgNorm < 5e-4) {
      converged = true;
      break;
    }

    // Step 1: Identify active box constraints via projected gradient (Cauchy check)
    const isFree: [boolean, boolean] = [
      !(
        (z[0] <= bounds.min[0] + 1e-9 && current.grad[0] > 0) ||
        (z[0] >= bounds.max[0] - 1e-9 && current.grad[0] < 0)
      ),
      !(
        (z[1] <= bounds.min[1] + 1e-9 && current.grad[1] > 0) ||
        (z[1] >= bounds.max[1] - 1e-9 && current.grad[1] < 0)
      ),
    ];

    // Step 2: L-BFGS two-loop recursion restricted to free subspace
    const q: [number, number] = [
      isFree[0] ? current.grad[0] : 0,
      isFree[1] ? current.grad[1] : 0,
    ];
    const alphas = new Array<number>(sHistory.length).fill(0);

    for (let i = sHistory.length - 1; i >= 0; i--) {
      const s = sHistory[i];
      const y = yHistory[i];
      const alpha = rhoHistory[i] * (s[0] * q[0] + s[1] * q[1]);
      alphas[i] = alpha;
      q[0] -= alpha * y[0];
      q[1] -= alpha * y[1];
    }

    let gammaScale = 1.0;
    if (sHistory.length > 0) {
      const lastS = sHistory[sHistory.length - 1];
      const lastY = yHistory[yHistory.length - 1];
      const yy = lastY[0] * lastY[0] + lastY[1] * lastY[1];
      if (yy > 1e-12) {
        gammaScale = (lastS[0] * lastY[0] + lastS[1] * lastY[1]) / yy;
      }
    }

    const r: [number, number] = [
      isFree[0] ? gammaScale * q[0] : 0,
      isFree[1] ? gammaScale * q[1] : 0,
    ];

    for (let i = 0; i < sHistory.length; i++) {
      const s = sHistory[i];
      const y = yHistory[i];
      const beta = rhoHistory[i] * (y[0] * r[0] + y[1] * r[1]);
      r[0] += s[0] * (alphas[i] - beta);
      r[1] += s[1] * (alphas[i] - beta);
    }

    let dir: [number, number] = [
      isFree[0] ? -r[0] : 0,
      isFree[1] ? -r[1] : 0,
    ];
    if (dir[0] * current.grad[0] + dir[1] * current.grad[1] >= -1e-12) {
      dir = [
        isFree[0] ? -current.grad[0] : 0,
        isFree[1] ? -current.grad[1] : 0,
      ];
    }

    // Step 3: Projected backtracking Armijo line search
    let step = 1.0;
    let accepted = false;
    let zTrial = z;
    let trial = current;

    for (let ls = 0; ls < 24; ls++) {
      zTrial = projectToBounds(
        [z[0] + step * dir[0], z[1] + step * dir[1]],
        bounds
      );
      const sTrial: [number, number] = [zTrial[0] - z[0], zTrial[1] - z[1]];
      const directionalDeriv =
        current.grad[0] * sTrial[0] + current.grad[1] * sTrial[1];

      trial = evalObjective(zTrial);
      if (trial.obj <= current.obj + 1e-4 * directionalDeriv) {
        accepted = true;
        break;
      }
      step *= 0.5;
    }

    if (!accepted) {
      // Fallback projected steepest descent micro-step if L-BFGS direction stalled at kink
      let fallbackAccepted = false;
      let fbStep = 0.05;
      for (let ls = 0; ls < 20; ls++) {
        zTrial = projectToBounds(
          [z[0] - fbStep * current.grad[0], z[1] - fbStep * current.grad[1]],
          bounds
        );
        trial = evalObjective(zTrial);
        if (trial.obj < current.obj) {
          fallbackAccepted = true;
          break;
        }
        fbStep *= 0.5;
      }
      if (!fallbackAccepted) {
        converged = true;
        break;
      }
    }

    const stepNorm = Math.hypot(zTrial[0] - z[0], zTrial[1] - z[1]);
    const relObjChange =
      Math.abs(current.obj - trial.obj) / Math.max(1.0, current.obj);

    const s: [number, number] = [zTrial[0] - z[0], zTrial[1] - z[1]];
    const y: [number, number] = [
      trial.grad[0] - current.grad[0],
      trial.grad[1] - current.grad[1],
    ];
    const sy = s[0] * y[0] + s[1] * y[1];

    if (sy > 1e-10) {
      if (sHistory.length >= memorySize) {
        sHistory.shift();
        yHistory.shift();
        rhoHistory.shift();
      }
      sHistory.push(s);
      yHistory.push(y);
      rhoHistory.push(1.0 / sy);
    }

    z = zTrial;
    current = trial;

    // Standard L-BFGS-B ftol / step convergence criterion
    if (relObjChange < 1e-7 || stepNorm < 1e-5) {
      converged = true;
      break;
    }
  }

  if (!converged) {
    const zFinalCheck = projectToBounds(
      [z[0] - current.grad[0], z[1] - current.grad[1]],
      bounds
    );
    const finalPgNorm = Math.hypot(
      zFinalCheck[0] - z[0],
      zFinalCheck[1] - z[1]
    );
    if (finalPgNorm < 1e-3) {
      converged = true;
    }
  }

  return {
    zOpt: z,
    iterations: iter,
    converged,
    predictedPressure: current.pressure,
  };
}

/**
 * Evaluates hydraulic threshold and, when P_hyd > 34.8 bar, executes the
 * L-BFGS-B counterfactual recourse solver in-memory on the Edge client.
 */
export function solveCounterfactualRecourse(
  input: TelemetryInput
): RecourseResult {
  const tEvalStart = performance.now();

  const currentBucket = clamp(
    input.bucketAngleDeg,
    BUCKET_ANGLE_MIN,
    BUCKET_ANGLE_MAX
  );
  const currentRpm = clamp(input.engineRpm, ENGINE_RPM_MIN, ENGINE_RPM_MAX);

  const triggered =
    input.forceTriggered ?? input.pressureBar > PRESSURE_CRITICAL_BAR;
  const evalMs = performance.now() - tEvalStart;

  if (!triggered) {
    return {
      triggered: false,
      currentBucketAngleDeg: currentBucket,
      currentEngineRpm: currentRpm,
      targetBucketAngleDeg: null,
      targetEngineRpm: null,
      deltaBucketAngleDeg: 0,
      deltaEngineRpm: 0,
      predictedPressureBar: input.pressureBar,
      evalMs,
      inferenceMs: 0,
      iterations: 0,
      converged: true,
      kfcCompliant: true,
    };
  }

  const tInferStart = performance.now();

  const z0: [number, number] = [
    toNormalizedAngle(currentBucket),
    toNormalizedRpm(currentRpm),
  ];

  const soilVal =
    input.soilResistance ?? (input.soilStrata === "ROCK" ? 0.9 : 0.3);
  const oilVal = input.oilTempC ?? 55.0;
  const slopeVal = input.terrainSlopeDeg ?? 5.0;

  const xImm: [number, number, number] = [
    (clamp(soilVal, 0, 1) - NORM.soil_resistance.center) /
      NORM.soil_resistance.scale,
    (clamp(oilVal, 20, 120) - NORM.oil_temp.center) / NORM.oil_temp.scale,
    (clamp(slopeVal, 0, 35) - NORM.terrain_inclination.center) /
      NORM.terrain_inclination.scale,
  ];

  // Calibrate local offset so f_surr(u0, x_imm) matches instantaneous measured pressure
  const baseline = evaluateSurrogateAndGradZ(SURROGATE_MODEL, z0, xImm, 0);
  const pressureBias = input.pressureBar - baseline.pressure;

  const bounds: NormalizedBounds = {
    min: [
      toNormalizedAngle(BUCKET_ANGLE_MIN),
      toNormalizedRpm(ENGINE_RPM_MIN),
    ],
    max: [
      toNormalizedAngle(BUCKET_ANGLE_MAX),
      toNormalizedRpm(ENGINE_RPM_MAX),
    ],
  };

  const { zOpt, iterations, converged, predictedPressure } = runLbfgsB(
    z0,
    xImm,
    pressureBias,
    bounds,
    60,
    5
  );

  const targetBucket = Number(fromNormalizedAngle(zOpt[0]).toFixed(1));
  const targetRpm = Math.round(fromNormalizedRpm(zOpt[1]));

  const kfcCompliant =
    targetBucket >= BUCKET_ANGLE_MIN &&
    targetBucket <= BUCKET_ANGLE_MAX &&
    targetRpm >= ENGINE_RPM_MIN &&
    targetRpm <= ENGINE_RPM_MAX;

  const inferenceMs = performance.now() - tInferStart;

  return {
    triggered: true,
    currentBucketAngleDeg: currentBucket,
    currentEngineRpm: currentRpm,
    targetBucketAngleDeg: targetBucket,
    targetEngineRpm: targetRpm,
    deltaBucketAngleDeg: Number((targetBucket - currentBucket).toFixed(1)),
    deltaEngineRpm: Math.round(targetRpm - currentRpm),
    predictedPressureBar: Number(predictedPressure.toFixed(2)),
    evalMs,
    inferenceMs,
    iterations,
    converged,
    kfcCompliant,
  };
}
