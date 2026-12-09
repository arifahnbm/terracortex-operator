"""
Order-2 Ridge Polynomial Surrogate Training & Lambda Sensitivity Analysis (Sprint 1B & 1C).

Fits the differentiable surrogate model from Bab 3.4.1:
  f_surr(u_norm, x_norm) = beta0 + beta1^T u_norm + u_norm^T B2 u_norm
                           + gamma^T x_norm + u_norm^T C x_norm

Evaluates lambda in {1e-4, 1e-3, 1e-2, 1e-1, 1, 10}, selects best lambda on val RMSE,
computes R^2, RMSE, MAE on val & test sets, saves metrics to research/results/metrics/,
and exports calibrated weights to research/artifacts/surrogate_weights.json.
"""

import json
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

BASE_DIR = Path(__file__).resolve().parents[1]
PROCESSED_DIR = BASE_DIR / "data" / "processed"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
METRICS_DIR = BASE_DIR / "results" / "metrics"

LAMBDAS = [1e-4, 1e-3, 1e-2, 1e-1, 1.0, 10.0]

NORM_CONFIG = {
    "theta_bkt": {"center": 45.0, "scale": 35.0, "min": 10.0, "max": 80.0},
    "rpm": {"center": 1600.0, "scale": 400.0, "min": 1200.0, "max": 2000.0},
    "soil_resistance": {"center": 0.0, "scale": 1.0},
    "oil_temp": {"center": 55.0, "scale": 30.0},
    "terrain_inclination": {"center": 0.0, "scale": 30.0},
}


def build_design_matrix(df: pd.DataFrame) -> np.ndarray:
    """
    Constructs the 14-column design matrix (excluding intercept):
      [z1, z2, z1^2, z1*z2, z2^2, x0, x1, x2, z1*x0, z1*x1, z1*x2, z2*x0, z2*x1, z2*x2]
    """
    z1 = (df["theta_bkt"].to_numpy() - NORM_CONFIG["theta_bkt"]["center"]) / NORM_CONFIG["theta_bkt"]["scale"]
    z2 = (df["rpm"].to_numpy() - NORM_CONFIG["rpm"]["center"]) / NORM_CONFIG["rpm"]["scale"]

    x0 = (df["soil_resistance"].to_numpy() - NORM_CONFIG["soil_resistance"]["center"]) / NORM_CONFIG["soil_resistance"]["scale"]
    x1 = (df["oil_temp"].to_numpy() - NORM_CONFIG["oil_temp"]["center"]) / NORM_CONFIG["oil_temp"]["scale"]
    x2 = (df["terrain_inclination"].to_numpy() - NORM_CONFIG["terrain_inclination"]["center"]) / NORM_CONFIG["terrain_inclination"]["scale"]

    return np.column_stack(
        [
            z1,
            z2,
            z1 * z1,
            z1 * z2,
            z2 * z2,
            x0,
            x1,
            x2,
            z1 * x0,
            z1 * x1,
            z1 * x2,
            z2 * x0,
            z2 * x1,
            z2 * x2,
        ]
    )


def eval_regression(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float]:
    rmse = float(np.sqrt(mean_squared_error(y_true, y_pred)))
    mae = float(mean_absolute_error(y_true, y_pred))
    r2 = float(r2_score(y_true, y_pred))
    return {"r2": r2, "rmse": rmse, "mae": mae}


def main() -> None:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    METRICS_DIR.mkdir(parents=True, exist_ok=True)

    train_df = pd.read_csv(PROCESSED_DIR / "train.csv")
    val_df = pd.read_csv(PROCESSED_DIR / "val.csv")
    test_df = pd.read_csv(PROCESSED_DIR / "test.csv")

    X_train = build_design_matrix(train_df)
    y_train = train_df["p_hyd"].to_numpy()

    X_val = build_design_matrix(val_df)
    y_val = val_df["p_hyd"].to_numpy()

    X_test = build_design_matrix(test_df)
    y_test = test_df["p_hyd"].to_numpy()

    sensitivity_rows = []
    best_model = None
    best_lambda = None
    best_val_rmse = float("inf")

    for lam in LAMBDAS:
        model = Ridge(alpha=lam, fit_intercept=True, solver="cholesky")
        model.fit(X_train, y_train)

        val_metrics = eval_regression(y_val, model.predict(X_val))
        test_metrics = eval_regression(y_test, model.predict(X_test))

        row = {
            "lambda": lam,
            "val_r2": round(val_metrics["r2"], 6),
            "val_rmse": round(val_metrics["rmse"], 6),
            "val_mae": round(val_metrics["mae"], 6),
            "test_r2": round(test_metrics["r2"], 6),
            "test_rmse": round(test_metrics["rmse"], 6),
            "test_mae": round(test_metrics["mae"], 6),
        }
        sensitivity_rows.append(row)

        if val_metrics["rmse"] < best_val_rmse:
            best_val_rmse = val_metrics["rmse"]
            best_model = model
            best_lambda = lam

    assert best_model is not None and best_lambda is not None

    sens_df = pd.DataFrame(sensitivity_rows)
    sens_df.to_csv(METRICS_DIR / "ridge_lambda_sensitivity.csv", index=False)

    w = best_model.coef_
    beta0 = float(best_model.intercept_)
    beta1 = [float(w[0]), float(w[1])]
    B2 = [
        [float(w[2]), float(0.5 * w[3])],
        [float(0.5 * w[3]), float(w[4])],
    ]
    gamma = [float(w[5]), float(w[6]), float(w[7])]
    C = [
        [float(w[8]), float(w[9]), float(w[10])],
        [float(w[11]), float(w[12]), float(w[13])],
    ]

    val_best = eval_regression(y_val, best_model.predict(X_val))
    test_best = eval_regression(y_test, best_model.predict(X_test))

    artifact = {
        "model_type": "order2_polynomial_ridge",
        "best_lambda": best_lambda,
        "normalization": NORM_CONFIG,
        "weights": {
            "bias": beta0,
            "b1": beta1,
            "b2": B2,
            "gamma": gamma,
            "cross": C,
        },
        "metrics": {
            "val": val_best,
            "test": test_best,
        },
    }

    weights_path = ARTIFACTS_DIR / "surrogate_weights.json"
    with open(weights_path, "w", encoding="utf-8") as f:
        json.dump(artifact, f, indent=2)

    metrics_summary_path = METRICS_DIR / "surrogate_evaluation.json"
    with open(metrics_summary_path, "w", encoding="utf-8") as f:
        json.dump(
            {
                "best_lambda": best_lambda,
                "sensitivity": sensitivity_rows,
                "best_val_metrics": val_best,
                "best_test_metrics": test_best,
            },
            f,
            indent=2,
        )

    print("=== Ridge Lambda Sensitivity ===")
    print(sens_df.to_string(index=False))
    print(f"\nBest lambda = {best_lambda}")
    print(f"Val  -> R2={val_best['r2']:.6f}, RMSE={val_best['rmse']:.4f} bar, MAE={val_best['mae']:.4f} bar")
    print(f"Test -> R2={test_best['r2']:.6f}, RMSE={test_best['rmse']:.4f} bar, MAE={test_best['mae']:.4f} bar")
    print(f"Exported weights to: {weights_path}")


if __name__ == "__main__":
    main()
