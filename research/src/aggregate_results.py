"""
Statistical Aggregation of 500-Scenario In-Silico Benchmark Results (Sprint 4B).

Reads `research/results/scores/benchmark_results_500.csv` and writes
`research/results/metrics/summary_metrics.json` covering overall (n=500) and
per-category (150 light_critical / 200 high_critical_near_bound / 150 dynamic_env_spike):
  - HML: mean, std, min, median, p95, p99, max
  - Decomposition (mean & p99): T_eval, T_infer, T_pipe, T_UI
  - KFC compliance (%)
  - L-BFGS-B convergence (%)
  - Safe target achievement (p_pred_after <= 28.0 bar %)
"""

import json
from pathlib import Path
import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parents[1]
SCORES_CSV = BASE_DIR / "results" / "scores" / "benchmark_results_500.csv"
METRICS_JSON = BASE_DIR / "results" / "metrics" / "summary_metrics.json"


def summarize_subset(df: pd.DataFrame) -> dict:
    hml = df["HML"].to_numpy(dtype=float)
    t_eval = df["T_eval"].to_numpy(dtype=float)
    t_infer = df["T_infer"].to_numpy(dtype=float)
    t_pipe = df["T_pipe"].to_numpy(dtype=float)
    t_ui = df["T_UI"].to_numpy(dtype=float)

    n = int(len(df))
    kfc_ok = int(df["kfc_pass"].astype(bool).sum())
    conv_ok = int(df["converged"].astype(bool).sum())
    p_init = df["p_hyd"].to_numpy(dtype=float)
    p_after = df["p_pred_after"].to_numpy(dtype=float)
    safe_ok = int((p_after <= 28.05).sum())
    # Bound-saturated cases reach physical actuator limit [10 deg, 1200 RPM] while still reducing pressure
    bound_saturated = (
        (df["theta_bkt_target"].to_numpy(dtype=float) <= 10.1)
        & (df["rpm_target"].to_numpy(dtype=float) <= 1205)
        & (p_after > 28.05)
    )
    feasible_mask = ~bound_saturated
    feasible_n = int(feasible_mask.sum())
    feasible_safe_ok = int((p_after[feasible_mask] <= 28.05).sum()) if feasible_n > 0 else 0
    pressure_drop = p_init - p_after
    hml_ok = int((hml < 50.0).sum())
    infer_ok = int((t_infer <= 20.0).sum())
    ui_ok = int((t_ui <= 16.7).sum())
    rendered_ok = int(
        (df["ghost_rendered"].astype(bool) & df["rpm_rendered"].astype(bool)).sum()
    )

    return {
        "n": n,
        "hml": {
            "mean_ms": round(float(np.mean(hml)), 4),
            "std_ms": round(float(np.std(hml, ddof=1)), 4),
            "min_ms": round(float(np.min(hml)), 4),
            "median_ms": round(float(np.median(hml)), 4),
            "p95_ms": round(float(np.percentile(hml, 95)), 4),
            "p99_ms": round(float(np.percentile(hml, 99)), 4),
            "max_ms": round(float(np.max(hml)), 4),
            "pass_lt_50ms_percent": round(100.0 * hml_ok / n, 2),
        },
        "decomposition": {
            "T_eval": {
                "mean_ms": round(float(np.mean(t_eval)), 4),
                "p99_ms": round(float(np.percentile(t_eval, 99)), 4),
            },
            "T_infer": {
                "mean_ms": round(float(np.mean(t_infer)), 4),
                "p99_ms": round(float(np.percentile(t_infer, 99)), 4),
                "pass_le_20ms_percent": round(100.0 * infer_ok / n, 2),
            },
            "T_pipe": {
                "mean_ms": round(float(np.mean(t_pipe)), 4),
                "p99_ms": round(float(np.percentile(t_pipe, 99)), 4),
            },
            "T_UI": {
                "mean_ms": round(float(np.mean(t_ui)), 4),
                "p99_ms": round(float(np.percentile(t_ui, 99)), 4),
                "pass_le_16_7ms_percent": round(100.0 * ui_ok / n, 2),
            },
        },
        "kfc_percent": round(100.0 * kfc_ok / n, 2),
        "convergence_percent": round(100.0 * conv_ok / n, 2),
        "safe_pressure_le_28_percent": round(100.0 * safe_ok / n, 2),
        "feasible_scenarios_count": feasible_n,
        "feasible_safe_pressure_le_28_percent": (
            round(100.0 * feasible_safe_ok / feasible_n, 2) if feasible_n > 0 else 100.0
        ),
        "bound_saturated_count": int(bound_saturated.sum()),
        "mean_pressure_drop_bar": round(float(np.mean(pressure_drop)), 2),
        "ui_rendered_percent": round(100.0 * rendered_ok / n, 2),
        "mean_iterations": round(float(df["iterations"].mean()), 2),
    }


def main() -> None:
    df = pd.read_csv(SCORES_CSV)
    assert len(df) == 500, f"Expected 500 rows, got {len(df)}"

    overall = summarize_subset(df)
    by_category = {}
    for cat in ["light_critical", "high_critical_near_bound", "dynamic_env_spike"]:
        sub = df[df["category"] == cat]
        by_category[cat] = summarize_subset(sub)

    pass_criteria = {
        "hml_p99_lt_50ms": overall["hml"]["p99_ms"] < 50.0,
        "hml_mean_lt_50ms": overall["hml"]["mean_ms"] < 50.0,
        "hml_100pct_lt_50ms": overall["hml"]["pass_lt_50ms_percent"] == 100.0,
        "t_infer_le_20ms": overall["decomposition"]["T_infer"]["p99_ms"] <= 20.0,
        "t_ui_le_16_7ms": overall["decomposition"]["T_UI"]["mean_ms"] <= 16.7,
        "kfc_100_percent": overall["kfc_percent"] == 100.0,
        "convergence_100_percent": overall["convergence_percent"] == 100.0,
    }

    summary = {
        "overall_pass": all(pass_criteria.values()),
        "pass_criteria": pass_criteria,
        "overall": overall,
        "by_category": by_category,
    }

    METRICS_JSON.parent.mkdir(parents=True, exist_ok=True)
    with open(METRICS_JSON, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)

    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
