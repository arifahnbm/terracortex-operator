"""
Validation & Reproducibility Audit for `benchmark_suite_500.json` (Sprint 3B).

Verifies:
  1. Exact count: 500 scenarios (150 light_critical + 200 high_critical_near_bound + 150 dynamic_env_spike)
  2. Zero NaN / null values across all required telemetry fields
  3. Exact hazard & kinematic bounds per category (Bab 3.5.1)
  4. Byte-for-byte reproducibility against `build_scenarios(SEED)` via SHA-256
  5. Prints descriptive summary table (min, max, mean) per category
"""

import hashlib
import json
import math
from pathlib import Path
import pandas as pd
from generate_benchmark_suite import SEED, build_scenarios

BASE_DIR = Path(__file__).resolve().parents[1]
SUITE_PATH = BASE_DIR / "data" / "processed" / "benchmark_suite_500.json"

REQUIRED_FIELDS = [
    "scenario_id",
    "category",
    "seed",
    "timestamp",
    "p_hyd",
    "theta_boom",
    "theta_arm",
    "theta_bkt",
    "rpm",
    "soil_resistance",
    "oil_temp",
    "terrain_inclination",
]


def main() -> None:
    with open(SUITE_PATH, "r", encoding="utf-8") as f:
        disk_raw = f.read()
    bundle = json.loads(disk_raw)
    scenarios = bundle["scenarios"]

    # 1. Count check
    assert len(scenarios) == 500, f"Expected 500 scenarios, got {len(scenarios)}"
    df = pd.DataFrame(scenarios)

    counts = df["category"].value_counts().to_dict()
    assert counts.get("light_critical") == 150, f"light_critical != 150: {counts}"
    assert counts.get("high_critical_near_bound") == 200, f"high_critical_near_bound != 200: {counts}"
    assert counts.get("dynamic_env_spike") == 150, f"dynamic_env_spike != 150: {counts}"

    # 2. Null / NaN check
    for col in REQUIRED_FIELDS:
        assert col in df.columns, f"Missing column {col}"
        assert not df[col].isna().any(), f"Found NaN/null in {col}"
        if df[col].dtype.kind in ("f", "i"):
            assert all(math.isfinite(float(v)) for v in df[col]), f"Non-finite in {col}"

    # 3. Domain & category bounds check
    assert (df["p_hyd"] > 34.8).all(), "All scenarios must trigger P_hyd > 34.8 bar"
    assert (df["p_hyd"] <= 45.0).all(), "P_hyd exceeded 45.0 bar"
    assert ((df["theta_bkt"] >= 10.0) & (df["theta_bkt"] <= 80.0)).all(), "theta_bkt out of [10, 80]"
    assert ((df["rpm"] >= 1200) & (df["rpm"] <= 2000)).all(), "rpm out of [1200, 2000]"

    lc = df[df["category"] == "light_critical"]
    assert ((lc["p_hyd"] > 34.8) & (lc["p_hyd"] <= 38.0)).all()
    assert ((lc["theta_bkt"] >= 30.0) & (lc["theta_bkt"] <= 60.0)).all()

    hc = df[df["category"] == "high_critical_near_bound"]
    assert ((hc["p_hyd"] > 38.0) & (hc["p_hyd"] <= 45.0)).all()
    near_low = ((hc["theta_bkt"] >= 10.0) & (hc["theta_bkt"] <= 25.0)).sum()
    near_high = ((hc["theta_bkt"] >= 65.0) & (hc["theta_bkt"] <= 80.0)).sum()
    assert near_low == 100 and near_high == 100, f"Near-bound split mismatch: {near_low}/{near_high}"

    # 4. Reproducibility check (SHA-256 of re-generated JSON vs on-disk JSON)
    regenerated_bundle = {
        "suite_name": bundle["suite_name"],
        "version": bundle["version"],
        "seed": SEED,
        "total_scenarios": 500,
        "strata_counts": bundle["strata_counts"],
        "scenarios": build_scenarios(SEED),
    }
    regen_raw = json.dumps(regenerated_bundle, indent=2)
    disk_hash = hashlib.sha256(disk_raw.encode("utf-8")).hexdigest()
    regen_hash = hashlib.sha256(regen_raw.encode("utf-8")).hexdigest()
    assert disk_hash == regen_hash, "Reproducibility hash mismatch!"

    print(f"[PASS] All 500 scenarios validated (SHA-256={disk_hash[:16]}...)")
    print("\n=== Descriptive Statistics by Category ===")
    for cat in ["light_critical", "high_critical_near_bound", "dynamic_env_spike"]:
        sub = df[df["category"] == cat]
        print(f"\nCategory: {cat} (n={len(sub)})")
        for col in ["p_hyd", "theta_bkt", "rpm", "soil_resistance"]:
            print(
                f"  {col:16s} -> min={sub[col].min():8.3f} | max={sub[col].max():8.3f} | mean={sub[col].mean():8.3f}"
            )


if __name__ == "__main__":
    main()
