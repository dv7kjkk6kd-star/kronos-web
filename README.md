# Kronos — AI, která čte svíčkové grafy

Web: https://dv7kjkk6kd-star.github.io/kronos-web/

Česká stránka o open-source modelu [Kronos](https://github.com/shiyu-coder/Kronos) (MIT, Tsinghua). Každý den v 6:15 UTC GitHub Actions pustí Kronos-small na Bitcoin, Ethereum, Nvidii, Apple, S&P 500 (SPY) a ČEZ a výsledky zapíše do `data/`.

- **Předpověď**: 5 běhů na trh, interaktivní svíčkový graf
- **Ty vs Kronos**: hádej směr, pak se odkryje realita
- **Realita**: zpětný test + papírový deník, který se sám vyhodnocuje
- **Návod**: instalace přes uv, `forecast.py`, prompt pro Claude Code

Lokálně:

```bash
git clone https://github.com/shiyu-coder/Kronos.git && cd Kronos
uv venv --python 3.12 && uv pip install -r requirements.txt certifi
PYTHONPATH=. .venv/bin/python ../scripts/predict.py
```

Není to finanční rada. Nic neobchoduje, jen papírově.
