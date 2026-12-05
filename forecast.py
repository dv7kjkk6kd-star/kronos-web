# forecast.py: run Kronos on your own candles and plot the forecast next to what really happened.
# Put it in the Kronos folder, then run:  python forecast.py your_candles.csv 120
import sys
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from model import Kronos, KronosTokenizer, KronosPredictor

CSV = sys.argv[1]
AHEAD = int(sys.argv[2]) if len(sys.argv) > 2 else 120
LOOKBACK = 400
RUNS = 3

df = pd.read_csv(CSV, encoding="utf-8-sig")
df.columns = [c.strip().lower() for c in df.columns]
time_col = next((c for c in ("timestamps", "timestamp", "time", "date", "datetime") if c in df.columns), None)
if time_col is None:
    sys.exit("No time column found. Name it time, date or timestamps.")
missing = [c for c in ("open", "high", "low", "close") if c not in df.columns]
if missing:
    sys.exit(f"Missing columns: {missing}")

t = df[time_col]
unit = "s" if pd.api.types.is_numeric_dtype(t) else None
df["timestamps"] = pd.to_datetime(t, unit=unit, utc=True).dt.tz_localize(None)
if "volume" in df.columns:
    df["volume"] = pd.to_numeric(df["volume"], errors="coerce").fillna(0)
df = df.dropna(subset=["open", "high", "low", "close"]).sort_values("timestamps").reset_index(drop=True)
if len(df) < LOOKBACK + AHEAD:
    sys.exit(f"Need at least {LOOKBACK + AHEAD} candles. This file has {len(df)}.")
df = df.tail(LOOKBACK + AHEAD).reset_index(drop=True)
cols = ["open", "high", "low", "close"] + (["volume"] if "volume" in df.columns else [])

tokenizer = KronosTokenizer.from_pretrained("NeoQuasar/Kronos-Tokenizer-base")
model = Kronos.from_pretrained("NeoQuasar/Kronos-small")
model.eval(); tokenizer.eval()  # bez toho na Apple Silicon (MPS) padá dropout
predictor = KronosPredictor(model, tokenizer, max_context=512)

x_df = df.loc[:LOOKBACK - 1, cols]
x_time = df.loc[:LOOKBACK - 1, "timestamps"]
y_time = df.loc[LOOKBACK:, "timestamps"]

paths = []
for run in range(RUNS):
    pred = predictor.predict(df=x_df, x_timestamp=x_time, y_timestamp=y_time, pred_len=AHEAD,
                             T=1.0, top_p=0.9, sample_count=1, verbose=False)
    paths.append(pred["close"].values)
    print(f"Run {run + 1} of {RUNS} done")

plt.figure(figsize=(11, 5))
plt.plot(df["timestamps"], df["close"], color="black", linewidth=1.2, label="Real close")
for i, path in enumerate(paths):
    plt.plot(y_time, path, color="tab:orange", alpha=0.7, linewidth=1, label="Kronos forecast runs" if i == 0 else None)
plt.axvline(y_time.iloc[0], color="gray", linestyle="--", linewidth=1)
plt.title(f"Kronos-small: {RUNS} forecast runs vs what really happened")
plt.legend()
plt.tight_layout()
plt.savefig("forecast.png", dpi=150)

last_known = df["close"].iloc[LOOKBACK - 1]
real_end = df["close"].iloc[-1]
print(f"Last candle Kronos saw closed at {last_known:.2f}. The real close {AHEAD} candles later: {real_end:.2f}.")
for i, path in enumerate(paths, 1):
    print(f"Run {i} forecast for that candle: {path[-1]:.2f}")
print("Chart saved as forecast.png")
