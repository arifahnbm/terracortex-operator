"""
Deterministic Hydraulic-Kinematic Telemetry Dataset Generator (Sprint 1A).

Grounded in the operating regimes of `terracortex-iot/simulator.py`
(NORMAL_SOFT, HARD_ROCK, overload/cavitation spikes, and dynamic digging cycles)
scaled to the in-cab operator pressure domain (bar: ~12..45 bar, critical > 34.8 bar).

Outputs:
  - research/data/raw/hydraulic_telemetry_raw.csv
  - research/data/processed/train.csv
  - research/data/processed/val.csv
  - research/data/processed/test.csv
"""

from pathlib import Path
import numpy as np
import pandas as pd

SEED = 42
N_SAMPLES = 3000

BASE_DIR = Path(__file__).resolve().parents[1]
RAW_DIR = BASE_DIR / "data" / "raw"
PROCESSED_DIR = BASE_DIR / "data" / "processed"


def compute_physical_hydraulic_pressure(
    theta_bkt: np.ndarray,
    rpm: np.ndarray,
    soil_resistance: np.ndarray,
    oil_temp: np.ndarray,
    terrain_inclination: np.ndarray,
    rng: np.random.Generator,
) -> np.ndarray:
    """
    Physical response surface anchored to `simulator.py` regimes:
      - NORMAL_SOFT (theta ~35 deg, rpm ~1200, low soil_resistance ~0.25) -> ~18.0 bar
      - HARD_ROCK   (theta ~65 deg, rpm ~1850, high soil_resistance ~0.85) -> ~28.5..33.8 bar
      - Overload    (theta ~75..80 deg, rpm ~1950, rock ~0.95, slope > 10 deg) -> > 34.8..45.0 bar
    """
    z_theta = (theta_bkt - 45.0) / 35.0
    z_rpm = (rpm - 1600.0) / 400.0
    x_temp = (oil_temp - 55.0) / 30.0
    x_slope = terrain_inclination / 30.0

    # Smooth nonlinear physical load curve + realistic sensor micro-jitter
    base_pressure = (
        18.2
        + 6.4 * z_theta
        + 4.1 * z_rpm
        + 1.35 * (z_theta ** 2)
        + 1.15 * (z_theta * z_rpm)
        + 0.85 * (z_rpm ** 2)
        + 10.8 * soil_resistance
        + 1.1 * x_temp
        + 2.4 * x_slope
        + 2.6 * (z_theta * soil_resistance)
        + 1.4 * (z_rpm * soil_resistance)
        + 0.45 * (z_theta * x_slope)
        + 0.30 * (z_rpm * x_temp)
    )

    noise = rng.normal(loc=0.0, scale=0.35, size=theta_bkt.shape)
    return np.clip(base_pressure + noise, 10.0, 48.0)


def generate_dataset() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    rng = np.random.default_rng(SEED)

    # Stratified sampling across soft, transition, and hard-rock overload regimes
    n_soft = 1000
    n_med = 1000
    n_hard = N_SAMPLES - n_soft - n_med

    theta_soft = rng.uniform(10.0, 60.0, size=n_soft)
    rpm_soft = rng.uniform(1200.0, 1750.0, size=n_soft)
    soil_soft = rng.uniform(0.10, 0.45, size=n_soft)
    temp_soft = rng.uniform(42.0, 68.0, size=n_soft)
    slope_soft = rng.uniform(0.0, 10.0, size=n_soft)

    theta_med = rng.uniform(25.0, 75.0, size=n_med)
    rpm_med = rng.uniform(1350.0, 1950.0, size=n_med)
    soil_med = rng.uniform(0.45, 0.80, size=n_med)
    temp_med = rng.uniform(52.0, 82.0, size=n_med)
    slope_med = rng.uniform(2.0, 18.0, size=n_med)

    theta_hard = rng.uniform(40.0, 80.0, size=n_hard)
    rpm_hard = rng.uniform(1500.0, 2000.0, size=n_hard)
    soil_hard = rng.uniform(0.75, 1.00, size=n_hard)
    temp_hard = rng.uniform(60.0, 92.0, size=n_hard)
    slope_hard = rng.uniform(5.0, 25.0, size=n_hard)

    theta_bkt = np.concatenate([theta_soft, theta_med, theta_hard])
    rpm = np.concatenate([rpm_soft, rpm_med, rpm_hard])
    soil_resistance = np.concatenate([soil_soft, soil_med, soil_hard])
    oil_temp = np.concatenate([temp_soft, temp_med, temp_hard])
    terrain_inclination = np.concatenate([slope_soft, slope_med, slope_hard])

    p_hyd = compute_physical_hydraulic_pressure(
        theta_bkt, rpm, soil_resistance, oil_temp, terrain_inclination, rng
    )

    df = pd.DataFrame(
        {
            "theta_bkt": np.round(theta_bkt, 3),
            "rpm": np.round(rpm, 1),
            "soil_resistance": np.round(soil_resistance, 4),
            "oil_temp": np.round(oil_temp, 2),
            "terrain_inclination": np.round(terrain_inclination, 2),
            "p_hyd": np.round(p_hyd, 4),
        }
    )

    # Shuffle deterministically
    df = df.sample(frac=1.0, random_state=SEED).reset_index(drop=True)

    raw_path = RAW_DIR / "hydraulic_telemetry_raw.csv"
    df.to_csv(raw_path, index=False)

    # 70% train / 15% val / 15% test split
    n_train = int(0.70 * len(df))
    n_val = int(0.15 * len(df))

    train_df = df.iloc[:n_train]
    val_df = df.iloc[n_train : n_train + n_val]
    test_df = df.iloc[n_train + n_val :]

    train_df.to_csv(PROCESSED_DIR / "train.csv", index=False)
    val_df.to_csv(PROCESSED_DIR / "val.csv", index=False)
    test_df.to_csv(PROCESSED_DIR / "test.csv", index=False)

    n_safe = int((df["p_hyd"] <= 28.0).sum())
    n_crit = int((df["p_hyd"] > 34.8).sum())

    print(f"Saved raw dataset: {raw_path} (rows={len(df)})")
    print(
        f"Splits -> train={len(train_df)}, val={len(val_df)}, test={len(test_df)}"
    )
    print(
        f"Pressure range: [{df['p_hyd'].min():.2f}, {df['p_hyd'].max():.2f}] bar | "
        f"safe(<=28.0): {n_safe} | critical(>34.8): {n_crit}"
    )


if __name__ == "__main__":
    generate_dataset()
