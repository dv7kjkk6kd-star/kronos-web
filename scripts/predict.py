# predict.py: stáhne veřejné svíčky (Yahoo přes yfinance), pustí na ně Kronos-small
# a zapíše data/forecasts.json pro web. Dvě úlohy na každý trh:
#   1) zpětný test: schová posledních H svíček, nechá Kronos je předpovědět, porovná s realitou
#   2) předpověď dopředu: posledních 400 svíček -> dalších H svíček
# Navíc vede papírový deník data/journal.json: každá dopředná předpověď se zapíše
# a až její čas uplyne, doplní se skutečná cena.
# Data: veřejné Yahoo chart API přímo přes urllib (yfinance na macOS padá na DNS).
# Spuštění ze složky Kronos:  PYTHONPATH=. python ../scripts/predict.py
import json, ssl, sys, datetime as dt, urllib.request
from pathlib import Path
import certifi
import numpy as np
import pandas as pd
from model import Kronos, KronosTokenizer, KronosPredictor

OUT = Path(__file__).resolve().parent.parent / "data"
LOOKBACK, RUNS, SHOW = 400, 5, 120  # SHOW = kolik svíček historie ukázat na webu

MARKETS = [  # id, ticker, název, interval, období, kolik svíček dopředu
    ("btc", "BTC-USD", "Bitcoin", "1h", "60d", 48),
    ("eth", "ETH-USD", "Ethereum", "1h", "60d", 48),
    ("nvda", "NVDA", "Nvidia", "1d", "3y", 20),
    ("aapl", "AAPL", "Apple", "1d", "3y", 20),
    ("spy", "SPY", "S&P 500 (SPY)", "1d", "3y", 20),
    ("cez", "CEZ.PR", "ČEZ", "1d", "3y", 20),
]


def candles(ticker, interval, period):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?range={period}&interval={interval}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    ctx = ssl.create_default_context(cafile=certifi.where())
    with urllib.request.urlopen(req, timeout=30, context=ctx) as r:
        res = json.load(r)["chart"]["result"][0]
    df = pd.DataFrame(res["indicators"]["quote"][0])[["open", "high", "low", "close", "volume"]]
    df["timestamps"] = pd.to_datetime(res["timestamp"], unit="s")
    df["volume"] = df["volume"].fillna(0)
    return df.dropna().reset_index(drop=True)


def future_times(last, interval, n):
    if interval == "1h":
        return pd.Series(pd.date_range(last, periods=n + 1, freq="h")[1:])
    return pd.Series(pd.bdate_range(last, periods=n + 1)[1:])  # shortcut: ignoruje svátky burzy


def runs(predictor, hist, y_time, ahead):
    x = hist[["open", "high", "low", "close", "volume"]].reset_index(drop=True)
    xt = hist["timestamps"].reset_index(drop=True)
    yt = y_time.reset_index(drop=True)
    preds = predictor.predict_batch([x] * RUNS, [xt] * RUNS, [yt] * RUNS, pred_len=ahead,
                                    T=1.0, top_p=0.9, sample_count=1, verbose=False)
    return [p["close"].round(4).tolist() for p in preds]


def ts(s):
    return [t.strftime("%Y-%m-%dT%H:%M") for t in s]


def ohlc(df):
    return df[["open", "high", "low", "close"]].round(4).values.tolist()


def main():
    OUT.mkdir(exist_ok=True)
    old = json.loads((OUT / "forecasts.json").read_text()) if (OUT / "forecasts.json").exists() else {"markets": []}
    old_by_id = {m["id"]: m for m in old["markets"]}
    journal_path = OUT / "journal.json"
    journal = json.loads(journal_path.read_text()) if journal_path.exists() else []

    tok = KronosTokenizer.from_pretrained("NeoQuasar/Kronos-Tokenizer-base").eval()
    model = Kronos.from_pretrained("NeoQuasar/Kronos-small").eval()  # eval(): jinak MPS padá na dropoutu
    predictor = KronosPredictor(model, tok, max_context=512)
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M")

    markets = []
    for mid, ticker, name, interval, period, ahead in MARKETS:
        try:
            df = candles(ticker, interval, period)
            if interval == "1h":
                df = df.iloc[:-1]  # poslední hodinová svíčka ještě není uzavřená
            if len(df) < LOOKBACK + ahead:
                raise ValueError(f"jen {len(df)} svíček")
            # 1) zpětný test na posledních `ahead` svíčkách, které model nevidí
            bt = df.tail(LOOKBACK + ahead).reset_index(drop=True)
            bt_runs = runs(predictor, bt.iloc[:LOOKBACK], bt["timestamps"].iloc[LOOKBACK:], ahead)
            # 2) dopředu
            hist = df.tail(LOOKBACK).reset_index(drop=True)
            fut = future_times(hist["timestamps"].iloc[-1], interval, ahead)
            fw_runs = runs(predictor, hist, fut, ahead)
        except Exception as e:  # jeden trh nesmí shodit ostatní; necháme jeho starou verzi
            print(f"{ticker}: přeskočeno ({e})", file=sys.stderr)
            if mid in old_by_id:
                markets.append(old_by_id[mid])
            continue

        shown = df.tail(SHOW + ahead).reset_index(drop=True)
        last_close = float(hist["close"].iloc[-1])
        ends = [r[-1] for r in fw_runs]
        markets.append({
            "id": mid, "ticker": ticker, "name": name, "interval": interval, "ahead": ahead,
            "candles": {"t": ts(shown["timestamps"]), "ohlc": ohlc(shown)},
            "backtest": {"start": SHOW, "runs": bt_runs},  # běhy začínají na indexu `start` v candles
            "forward": {"t": ts(fut), "runs": fw_runs, "last_close": round(last_close, 4)},
        })
        journal.append({"id": mid, "made": now, "from": ts(hist["timestamps"].tail(1))[0],
                        "until": ts(fut.tail(1))[0], "last_close": round(last_close, 4),
                        "mean_end": round(float(np.mean(ends)), 4),
                        "min_end": round(min(ends), 4), "max_end": round(max(ends), 4), "real_end": None})
        # doplň skutečnost do starších záznamů, jejichž čas už uplynul
        closes = df.set_index("timestamps")["close"]
        for j in journal:
            if j["id"] == mid and j["real_end"] is None:
                hit = closes[closes.index >= pd.Timestamp(j["until"])]
                if len(hit):
                    j["real_end"] = round(float(hit.iloc[0]), 4)
        print(f"{ticker}: hotovo, poslední close {last_close:.2f}, průměr běhů na konci {np.mean(ends):.2f}")

    (OUT / "forecasts.json").write_text(json.dumps({"updated": now, "model": "Kronos-small",
                                                    "lookback": LOOKBACK, "runs": RUNS,
                                                    "markets": markets}, ensure_ascii=False))
    journal_path.write_text(json.dumps(journal[-600:], ensure_ascii=False))


if __name__ == "__main__":
    main()
