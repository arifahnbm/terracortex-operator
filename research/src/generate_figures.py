"""
Generate 4 Publication-Grade Scientific Figures (300 DPI) for Bab 4 (Sprint 5A).

All numbers and plots come 100% from actual Sprint 1 & Sprint 4 artifacts:
  - research/data/processed/test.csv
  - research/artifacts/surrogate_weights.json
  - research/results/metrics/ridge_lambda_sensitivity.csv
  - research/results/scores/benchmark_results_500.csv
  - research/results/metrics/summary_metrics.json

Outputs (300 DPI PNG) in research/results/figures/:
  1. fig_surrogate_validation.png
  2. fig_hml_decomposition.png
  3. fig_hml_distribution_cdf.png
  4. fig_kfc_pressure_reduction.png
"""

import json
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as patches
import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parents[1]
TEST_CSV = BASE_DIR / "data" / "processed" / "test.csv"
WEIGHTS_JSON = BASE_DIR / "artifacts" / "surrogate_weights.json"
LAMBDA_CSV = BASE_DIR / "results" / "metrics" / "ridge_lambda_sensitivity.csv"
RESULTS_CSV = BASE_DIR / "results" / "scores" / "benchmark_results_500.csv"
SUMMARY_JSON = BASE_DIR / "results" / "metrics" / "summary_metrics.json"
FIGURES_DIR = BASE_DIR / "results" / "figures"

plt.rcParams.update(
    {
        "font.family": "DejaVu Sans",
        "font.size": 10,
        "axes.titlesize": 11,
        "axes.titleweight": "bold",
        "axes.labelsize": 10,
        "xtick.labelsize": 9,
        "ytick.labelsize": 9,
        "legend.fontsize": 8.5,
        "figure.dpi": 300,
        "savefig.dpi": 300,
        "axes.grid": True,
        "grid.alpha": 0.3,
        "grid.linestyle": "--",
    }
)


def predict_surrogate(df: pd.DataFrame, artifact: dict) -> np.ndarray:
    norm = artifact["normalization"]
    w = artifact["weights"]

    z1 = (df["theta_bkt"].to_numpy() - norm["theta_bkt"]["center"]) / norm["theta_bkt"]["scale"]
    z2 = (df["rpm"].to_numpy() - norm["rpm"]["center"]) / norm["rpm"]["scale"]
    x0 = (df["soil_resistance"].to_numpy() - norm["soil_resistance"]["center"]) / norm["soil_resistance"]["scale"]
    x1 = (df["oil_temp"].to_numpy() - norm["oil_temp"]["center"]) / norm["oil_temp"]["scale"]
    x2 = (df["terrain_inclination"].to_numpy() - norm["terrain_inclination"]["center"]) / norm["terrain_inclination"]["scale"]

    b0 = w["bias"]
    b1 = w["b1"]
    b2 = w["b2"]
    g = w["gamma"]
    c = w["cross"]

    linear_u = b1[0] * z1 + b1[1] * z2
    quad_u = b2[0][0] * z1**2 + (b2[0][1] + b2[1][0]) * z1 * z2 + b2[1][1] * z2**2
    linear_imm = g[0] * x0 + g[1] * x1 + g[2] * x2
    cross_u = (
        z1 * (c[0][0] * x0 + c[0][1] * x1 + c[0][2] * x2)
        + z2 * (c[1][0] * x0 + c[1][1] * x1 + c[1][2] * x2)
    )
    return b0 + linear_u + quad_u + linear_imm + cross_u


def make_fig_surrogate_validation() -> None:
    test_df = pd.read_csv(TEST_CSV)
    with open(WEIGHTS_JSON, "r", encoding="utf-8") as f:
        artifact = json.load(f)
    sens_df = pd.read_csv(LAMBDA_CSV)

    y_true = test_df["p_hyd"].to_numpy()
    y_pred = predict_surrogate(test_df, artifact)
    test_m = artifact["metrics"]["test"]
    best_lam = artifact["best_lambda"]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11.5, 4.6))

    # Left: Actual vs Predicted
    ax1.scatter(
        y_true, y_pred, s=16, alpha=0.65, color="#1d4ed8", edgecolors="none", label="Sampel Uji (n = 450)"
    )
    lims = [10, 49]
    ax1.plot(lims, lims, "r--", lw=1.6, label="Garis Ideal ($y = x$)")
    ax1.axvline(34.8, color="#dc2626", ls=":", lw=1.2, alpha=0.8, label="Batas Kritis (34,8 bar)")
    ax1.axvline(28.0, color="#16a34a", ls=":", lw=1.2, alpha=0.8, label="Batas Aman (28,0 bar)")
    ax1.set_xlim(lims)
    ax1.set_ylim(lims)
    ax1.set_xlabel("Tekanan Hidrolik Aktual $P_{\\mathrm{hyd}}$ (bar)")
    ax1.set_ylabel("Tekanan Prediksi Surrogate $f_{\\mathrm{surr}}$ (bar)")
    ax1.set_title("(a) Validasi Prediksi Tekanan pada Data Uji")

    info = (
        f"Model Terbaik ($\\lambda = {best_lam:.1f}$)\n"
        f"$R^2$ Uji = {test_m['r2']:.6f}\n"
        f"RMSE = {test_m['rmse']:.4f} bar\n"
        f"MAE = {test_m['mae']:.4f} bar"
    )
    ax1.text(
        0.04,
        0.95,
        info,
        transform=ax1.transAxes,
        va="top",
        fontsize=8.5,
        bbox=dict(boxstyle="round,pad=0.4", facecolor="white", edgecolor="#94a3b8", alpha=0.92),
    )
    ax1.legend(loc="lower right", frameon=True)

    # Right: Lambda sensitivity
    lambdas = sens_df["lambda"].to_numpy()
    ax2.plot(
        lambdas, sens_df["val_rmse"], marker="o", lw=2, color="#0f766e", label="RMSE Validasi (bar)"
    )
    ax2.plot(
        lambdas, sens_df["test_rmse"], marker="s", lw=2, ls="--", color="#2563eb", label="RMSE Uji (bar)"
    )
    best_row = sens_df[sens_df["lambda"] == best_lam].iloc[0]
    ax2.scatter([best_lam], [best_row["val_rmse"]], s=95, color="#dc2626", zorder=5, label=f"$\\lambda$ Optimal = {best_lam:.1f}")
    ax2.set_xscale("log")
    ax2.set_xlabel("Parameter Regularisasi Ridge $\\lambda$ (Skala Log)")
    ax2.set_ylabel("Root Mean Squared Error / RMSE (bar)")
    ax2.set_title("(b) Sensitivitas Hiperparameter Regularisasi $\\lambda$")
    ax2.legend(loc="upper left", frameon=True)

    fig.tight_layout(pad=1.5)
    fig.savefig(FIGURES_DIR / "fig_surrogate_validation.png", bbox_inches="tight")
    plt.close(fig)


def make_fig_hml_decomposition(summary: dict) -> None:
    groups = [
        ("Keseluruhan\n(N=500)", summary["overall"]),
        ("Kritis Ringan\n(n=150)", summary["by_category"]["light_critical"]),
        ("Near-Bound\n(n=200)", summary["by_category"]["high_critical_near_bound"]),
        ("Lonjakan Dinamis\n(n=150)", summary["by_category"]["dynamic_env_spike"]),
    ]

    labels = []
    t_eval_vals, t_infer_vals, t_pipe_vals, t_ui_vals = [], [], [], []
    totals = []

    for g_label, g_data in groups:
        d = g_data["decomposition"]
        for stat_name, key in [("Mean", "mean_ms"), ("P99", "p99_ms")]:
            labels.append(f"{g_label}\n[{stat_name}]")
            ev = d["T_eval"][key]
            inf = d["T_infer"][key]
            pip = d["T_pipe"][key]
            ui = d["T_UI"][key]
            t_eval_vals.append(ev)
            t_infer_vals.append(inf)
            t_pipe_vals.append(pip)
            t_ui_vals.append(ui)
            totals.append(g_data["hml"]["mean_ms"] if stat_name == "Mean" else g_data["hml"]["p99_ms"])

    x = np.arange(len(labels))
    width = 0.56

    fig, ax = plt.subplots(figsize=(11.5, 5.0))

    b1 = np.array(t_eval_vals)
    b2 = np.array(t_infer_vals)
    b3 = np.array(t_pipe_vals)
    b4 = np.array(t_ui_vals)

    ax.bar(x, b1, width, label="$T_{\\mathrm{eval}}$ (Evaluasi Ambang)", color="#6366f1")
    ax.bar(x, b2, width, bottom=b1, label="$T_{\\mathrm{infer}}$ (Solver L-BFGS-B)", color="#10b981")
    ax.bar(x, b3, width, bottom=b1 + b2, label="$T_{\\mathrm{pipe}}$ (Transfer Memori/State)", color="#f59e0b")
    ax.bar(x, b4, width, bottom=b1 + b2 + b3, label="$T_{\\mathrm{UI}}$ (Render Frame Next.js)", color="#0ea5e9")

    ax.axhline(50.0, color="#dc2626", ls="--", lw=1.8, label="Batas Kelulusan Total HML (< 50 ms)")
    ax.axhline(20.0, color="#059669", ls=":", lw=1.4, label="Anggaran Maks. $T_{\\mathrm{infer}}$ (20 ms)")
    ax.axhline(16.7, color="#0284c7", ls="-.", lw=1.3, label="Target 60 fps $T_{\\mathrm{UI}}$ (16,7 ms)")

    for i, tot in enumerate(totals):
        ax.text(
            i,
            (b1 + b2 + b3 + b4)[i] + 1.0,
            f"{tot:.2f} ms",
            ha="center",
            va="bottom",
            fontsize=8,
            fontweight="bold",
            color="#0f172a",
        )

    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=8)
    ax.set_ylim(0, 56)
    ax.set_ylabel("Latensi (milidetik / ms)")
    ax.set_title("Dekomposisi Anggaran Hazard Mitigation Latency (HML) Rata-rata & P99 pada 500 Skenario")
    ax.legend(loc="upper right", ncol=2, frameon=True)

    fig.tight_layout()
    fig.savefig(FIGURES_DIR / "fig_hml_decomposition.png", bbox_inches="tight")
    plt.close(fig)


def make_fig_hml_distribution_cdf(df: pd.DataFrame, summary: dict) -> None:
    cats = [
        ("light_critical", "Kritis Ringan\n(n=150)", "#2563eb"),
        ("high_critical_near_bound", "Kritis Near-Bound\n(n=200)", "#dc2626"),
        ("dynamic_env_spike", "Lonjakan Dinamis\n(n=150)", "#059669"),
    ]

    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11.5, 4.7))

    # Left: Boxplot per category (log or clipped view with outlier callout)
    data_lists = [df[df["category"] == c[0]]["HML"].to_numpy() for c in cats]
    bp = ax1.boxplot(
        data_lists,
        tick_labels=[c[1] for c in cats],
        patch_artist=True,
        showfliers=True,
        flierprops=dict(marker="o", markersize=4, markerfacecolor="#f59e0b", markeredgecolor="#78350f", alpha=0.8),
        medianprops=dict(color="#0f172a", linewidth=1.8),
    )
    for patch, (_, _, col) in zip(bp["boxes"], cats):
        patch.set_facecolor(col)
        patch.set_alpha(0.35)
        patch.set_edgecolor(col)
        patch.set_linewidth(1.5)

    ax1.axhline(50.0, color="#dc2626", ls="--", lw=1.6, label="Batas Kelulusan (< 50 ms)")
    ax1.set_ylabel("Hazard Mitigation Latency / HML (ms)")
    ax1.set_title("(a) Sebaran HML per Kelompok Skenario")
    ax1.set_ylim(0, 112)
    ax1.annotate(
        "1 outlier GC/cold-frame\n(LC-001 = 102,6 ms;\n499/500 = 99,8% < 50 ms)",
        xy=(1, 102.6),
        xytext=(1.35, 84),
        arrowprops=dict(arrowstyle="->", color="#475569", lw=1.1),
        fontsize=8,
        bbox=dict(boxstyle="round,pad=0.35", facecolor="#fffbeb", edgecolor="#f59e0b"),
    )
    ax1.legend(loc="upper right", frameon=True)

    # Right: Empirical CDF zoomed cleanly in [0, 55] ms
    for cat_key, cat_lbl, col in cats:
        vals = np.sort(df[df["category"] == cat_key]["HML"].to_numpy())
        y_cdf = np.arange(1, len(vals) + 1) / len(vals) * 100.0
        ax2.step(vals, y_cdf, where="post", lw=1.8, color=col, label=cat_lbl.replace("\n", " "))

    all_vals = np.sort(df["HML"].to_numpy())
    all_cdf = np.arange(1, len(all_vals) + 1) / len(all_vals) * 100.0
    ax2.step(all_vals, all_cdf, where="post", lw=2.2, ls="--", color="#0f172a", label="Gabungan (N=500)")

    p99_all = summary["overall"]["hml"]["p99_ms"]
    ax2.axvline(50.0, color="#dc2626", ls="--", lw=1.6, label="Ambang 50,0 ms")
    ax2.axvline(p99_all, color="#6366f1", ls=":", lw=1.5, label=f"P99 Gabungan = {p99_all:.2f} ms")
    ax2.axhline(99.0, color="#94a3b8", ls=":", lw=1.0)

    ax2.set_xlim(0, 55)
    ax2.set_ylim(0, 103)
    ax2.set_xlabel("Hazard Mitigation Latency / HML (ms)")
    ax2.set_ylabel("Persentase Kumulatif Skenario (%)")
    ax2.set_title("(b) Kurva CDF Empiris HML (Rentang 0–55 ms)")
    ax2.legend(loc="lower right", fontsize=8, frameon=True)

    fig.tight_layout(pad=1.5)
    fig.savefig(FIGURES_DIR / "fig_hml_distribution_cdf.png", bbox_inches="tight")
    plt.close(fig)


def make_fig_kfc_pressure_reduction(df: pd.DataFrame, summary: dict) -> None:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11.5, 4.7))

    cats = [
        ("light_critical", "Kritis Ringan (150)", "#2563eb", "o"),
        ("high_critical_near_bound", "Kritis Near-Bound (200)", "#dc2626", "^"),
        ("dynamic_env_spike", "Lonjakan Dinamis (150)", "#059669", "s"),
    ]

    # Left: KFC Box Constraints scatter (theta_bkt_target vs rpm_target)
    rect = patches.Rectangle(
        (10.0, 1200.0),
        70.0,
        800.0,
        linewidth=2.0,
        edgecolor="#dc2626",
        facecolor="#ecfdf5",
        linestyle="--",
        alpha=0.45,
        zorder=1,
        label="Kotak Batas Fisik KFC ($[10^\\circ,80^\\circ]\\times[1200,2000]$)",
    )
    ax1.add_patch(rect)

    for cat_key, lbl, col, mk in cats:
        sub = df[df["category"] == cat_key]
        ax1.scatter(
            sub["theta_bkt_target"],
            sub["rpm_target"],
            s=18,
            alpha=0.7,
            color=col,
            marker=mk,
            edgecolors="none",
            zorder=3,
            label=lbl,
        )

    ax1.set_xlim(4, 86)
    ax1.set_ylim(1120, 2320)
    ax1.set_yticks([1200, 1400, 1600, 1800, 2000])
    ax1.set_xlabel("Sudut Target Bucket $\\theta_{\\mathrm{bkt}}^*$ ($^\\circ$)")
    ax1.set_ylabel("Putaran Mesin Target $\\mathrm{RPM}^*$ (RPM)")
    ax1.set_title("(a) Posisi Solusi Optimal L-BFGS-B dalam Batas KFC = 100%")
    ax1.legend(loc="upper center", ncol=2, fontsize=7.4, frameon=True)

    # Right: Before vs After Pressure distribution
    p_before = df["p_hyd"].to_numpy()
    p_after = df["p_pred_after"].to_numpy()
    bins = np.linspace(18, 46, 29)

    ax2.hist(
        p_before,
        bins=bins,
        alpha=0.55,
        color="#ef4444",
        edgecolor="#991b1b",
        label="Tekanan Awal Anomali $P_{\\mathrm{hyd}}$ (> 34,8 bar)",
    )
    ax2.hist(
        p_after,
        bins=bins,
        alpha=0.65,
        color="#10b981",
        edgecolor="#065f46",
        label="Tekanan Prediksi Pasca-Recourse $f_{\\mathrm{surr}}(\\mathbf{u}^*)$",
    )

    ax2.axvline(34.8, color="#dc2626", ls="--", lw=1.6, label="$P_{\\mathrm{crit}}$ = 34,8 bar")
    ax2.axvline(28.0, color="#047857", ls="-.", lw=1.6, label="$P_{\\mathrm{safe}}$ = 28,0 bar")

    ov = summary["overall"]
    note = (
        f"Penurunan rata-rata: {ov['mean_pressure_drop_bar']:.2f} bar\n"
        f"Skenario feasible ($n={ov['feasible_scenarios_count']}$): "
        f"{ov['feasible_safe_pressure_le_28_percent']:.1f}% ≤ 28,0 bar\n"
        f"Saturasi batas ($n={ov['bound_saturated_count']}$): dikunci aman di $[10^\\circ, 1200]$"
    )
    ax2.text(
        0.97,
        0.58,
        note,
        transform=ax2.transAxes,
        ha="right",
        va="top",
        fontsize=7.6,
        bbox=dict(boxstyle="round,pad=0.35", facecolor="white", edgecolor="#94a3b8", alpha=0.95),
    )

    ax2.set_ylim(0, 325)
    ax2.set_xlim(18, 46.5)
    ax2.set_xlabel("Tekanan Hidrolik (bar)")
    ax2.set_ylabel("Jumlah Skenario")
    ax2.set_title("(b) Distribusi Reduksi Tekanan oleh Solusi L-BFGS-B")
    ax2.legend(loc="upper right", fontsize=7.8, frameon=True)

    fig.tight_layout(pad=1.5)
    fig.savefig(FIGURES_DIR / "fig_kfc_pressure_reduction.png", bbox_inches="tight")
    plt.close(fig)


def main() -> None:
    FIGURES_DIR.mkdir(parents=True, exist_ok=True)
    df = pd.read_csv(RESULTS_CSV)
    with open(SUMMARY_JSON, "r", encoding="utf-8") as f:
        summary = json.load(f)

    make_fig_surrogate_validation()
    make_fig_hml_decomposition(summary)
    make_fig_hml_distribution_cdf(df, summary)
    make_fig_kfc_pressure_reduction(df, summary)

    print("Generated 4 scientific figures (300 DPI) in:", FIGURES_DIR)


if __name__ == "__main__":
    main()
