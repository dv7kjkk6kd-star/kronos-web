# Kronos web

Repozitář: kronos-web

Statický web (GitHub Pages) o modelu Kronos: předpovědi na 6 trzích, hra, zpětný test, deník, návod.
- `scripts/predict.py` generuje `data/forecasts.json` a `data/journal.json` (spouští se ze složky `Kronos/`: `PYTHONPATH=. .venv/bin/python ../scripts/predict.py`).
- `.github/workflows/forecast.yml` to pouští denně v 6:15 UTC na CPU a commituje data.
- `Kronos/` je naklonovaný upstream repozitář (gitignore), lokálně s `.venv` přes uv (Python 3.12).
- Na Apple Silicon je nutné `model.eval()`, jinak MPS padá na dropoutu.
- HTML stránky jsou ručně psané (sdílené `style.css` a `app.js`), jen papírově, žádné napojení na brokera.
