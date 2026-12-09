"""
Controlled In-Cab Kinematic & Counterfactual Benchmark Suite Generator (Sprint 3A).

Generates exactly 500 deterministic hydraulic anomaly scenarios matching Bab 3.5.1:
  1. 150 light_critical:           34.8 < p_hyd <= 38.0 bar, 30 <= theta_bkt <= 60 deg
  2. 200 high_critical_near_bound: 38.0 < p_hyd <= 45.0 bar, 10 <= theta_bkt <= 25 (100)
                                   or 65 <= theta_bkt <= 80 deg (100)
  3. 150 dynamic_env_spike:        34.8 < p_hyd <= 45.0 bar, high rock resistance + extreme x_imm

Outputs:
  - research/data/processed/benchmark_suite_500.json
  - research/data/processed/benchmark_suite_500.csv
"""

import json
from pathlib import Path
import numpy as np
import pandas as pd

SEED = 20260500
BASE_TIMESTAMP_MS = 1780000000000  # Fixed deterministic epoch base (ms)

BASE_DIR = Path(__file__).resolve().parents[1]
PROCESSED_DIR = BASE_DIR / "data" / "processed"
ARTIFACTS_DIR = BASE_DIR / "artifacts"


def build_scenarios(seed: int = SEED) -> list[dict]:
    rng = np.random.default_rng(seed)
    scenarios: list[dict] = []
    idx = 0

    def make_record(
        scenario_id: str,
        category: str,
        p_hyd: float,
        theta_bkt: float,
        rpm: int,
        soil_resistance: float,
        oil_temp: float,
        terrain_inclination: float,
    ) -> dict:
        nonlocal idx
        theta_boom = round(float(rng.uniform(28.0, 72.0)), 2)
        theta_arm = round(float(rng.uniform(42.0, 108.0)), 2)
        cmsi_score = round(min(99.0, 82.0 + (p_hyd - 34.8) * 1.45), 1)
        cavitation_hz = round(float(105.0 + (p_hyd - 34.8) * 5.2 + rng.uniform(-3.0, 3.0)), 1)

        rec = {
            "scenario_id": scenario_id,
            "category": category,
            "seed": seed,
            "excavator_id": "XCMG-EX-04",
            "timestamp": BASE_TIMESTAMP_MS + idx * 25,
            "p_hyd": round(float(p_hyd), 3),
            "theta_boom": theta_boom,
            "theta_arm": theta_arm,
            "theta_bkt": round(float(theta_bkt), 2),
            "rpm": int(rpm),
            "soil_resistance": round(float(soil_resistance), 4),
            "oil_temp": round(float(oil_temp), 2),
            "terrain_inclination": round(float(terrain_inclination), 2),
            "cortex_inference": {
                "soil_strata": "HARD_ROCK" if soil_resistance >= 0.65 else "NORMAL_SOFT",
                "is_anomaly": True,
                "cmsi_score": cmsi_score,
                "cavitation_hz": cavitation_hz,
            },
        }
        idx += 1
        return rec

    # 1. 150 Light Critical Scenarios (34.8 < P_hyd <= 38.0 bar, 30 <= theta_bkt <= 60 deg)
    for i in range(1, 151):
        p_hyd = rng.uniform(34.85, 38.00)
        theta_bkt = rng.uniform(30.0, 60.0)
        rpm = int(rng.integers(1200, 2001))
        soil_res = rng.uniform(0.55, 0.85)
        oil_temp = rng.uniform(55.0, 76.0)
        slope = rng.uniform(2.0, 14.0)
        scenarios.append(
            make_record(
                f"LC-{i:03d}",
                "light_critical",
                p_hyd,
                theta_bkt,
                rpm,
                soil_res,
                oil_temp,
                slope,
            )
        )

    # 2. 200 High Critical Near-Bound Scenarios (38.0 < P_hyd <= 45.0 bar)
    #    - 100 near lower bound [10, 25] deg
    #    - 100 near upper bound [65, 80] deg
    for i in range(1, 201):
        p_hyd = rng.uniform(38.05, 45.00)
        if i <= 100:
            theta_bkt = rng.uniform(10.0, 25.0)
        else:
            theta_bkt = rng.uniform(65.0, 80.0)

        # Include near-bound RPM regimes to stress box constraints
        rpm_mode = i % 3
        if rpm_mode == 0:
            rpm = int(rng.integers(1200, 1321))
        elif rpm_mode == 1:
            rpm = int(rng.integers(1880, 2001))
        else:
            rpm = int(rng.integers(1350, 1851))

        soil_res = rng.uniform(0.75, 1.00)
        oil_temp = rng.uniform(60.0, 88.0)
        slope = rng.uniform(5.0, 22.0)
        scenarios.append(
            make_record(
                f"HCNB-{i:03d}",
                "high_critical_near_bound",
                p_hyd,
                theta_bkt,
                rpm,
                soil_res,
                oil_temp,
                slope,
            )
        )

    # 3. 150 Dynamic Environmental Spike Scenarios (34.8 < P_hyd <= 45.0 bar, extreme x_imm)
    for i in range(1, 151):
        p_hyd = rng.uniform(34.90, 45.00)
        theta_bkt = rng.uniform(10.0, 80.0)
        rpm = int(rng.integers(1200, 2001))
        soil_res = rng.uniform(0.80, 1.00)
        oil_temp = rng.uniform(65.0, 95.0)
        slope = rng.uniform(10.0, 28.0)
        scenarios.append(
            make_record(
                f"DES-{i:03d}",
                "dynamic_env_spike",
                p_hyd,
                theta_bkt,
                rpm,
                soil_res,
                oil_temp,
                slope,
            )
        )

    return scenarios


def save_suite(scenarios: list[dict]) -> tuple[Path, Path]:
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    json_path = PROCESSED_DIR / "benchmark_suite_500.json"
    csv_path = PROCESSED_DIR / "benchmark_suite_500.csv"

    bundle = {
        "suite_name": "Controlled In-Cab Kinematic & Counterfactual Benchmark Suite",
        "version": "1.0.0",
        "seed": SEED,
        "total_scenarios": len(scenarios),
        "strata_counts": {
            "light_critical": sum(1 for s in scenarios if s["category"] == "light_critical"),
            "high_critical_near_bound": sum(
                1 for s in scenarios if s["category"] == "high_critical_near_bound"
            ),
            "dynamic_env_spike": sum(
                1 for s in scenarios if s["category"] == "dynamic_env_spike"
            ),
        },
        "scenarios": scenarios,
    }

    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(bundle, f, indent=2)

    flat_rows = [
        {
            "scenario_id": s["scenario_id"],
            "category": s["category"],
            "seed": s["seed"],
            "timestamp": s["timestamp"],
            "p_hyd": s["p_hyd"],
            "theta_boom": s["theta_boom"],
            "theta_arm": s["theta_arm"],
            "theta_bkt": s["theta_bkt"],
            "rpm": s["rpm"],
            "soil_resistance": s["soil_resistance"],
            "oil_temp": s["oil_temp"],
            "terrain_inclination": s["terrain_inclination"],
            "soil_strata": s["cortex_inference"]["soil_strata"],
        }
        for s in scenarios
    ]
    pd.DataFrame(flat_rows).to_csv(csv_path, index=False)

    return json_path, csv_path


def main() -> None:
    scenarios = build_scenarios(SEED)
    json_path, csv_path = save_suite(scenarios)
    print(f"Generated {len(scenarios)} benchmark scenarios (seed={SEED}).")
    print(f"JSON: {json_path}")
    print(f"CSV : {csv_path}")


if __name__ == "__main__":
    main()
