"""Fill stock inputs from a year of daily closes (Yahoo Finance chart API, no key needed)."""

import json
import math
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

SYMBOL = re.compile(r"^(?:([A-Z0-9_]+):)?([A-Z0-9.\-]{1,8})$")
URL = "https://query1.finance.yahoo.com/v8/finance/chart/{}?range=1y&interval=1d"


def parse_symbols(text: str) -> list[tuple[str, str]]:
    """TradingView watchlist exports look like '###Section,NASDAQ:AAPL,NYSE:IBM'. Returns (ticker, tv_symbol)."""
    out, seen = [], set()
    for tok in re.split(r"[\s,;]+", text.upper()):
        m = SYMBOL.match(tok.strip())
        if not tok or tok.startswith("#") or not m or m.group(2) in seen:
            continue
        seen.add(m.group(2))
        out.append((m.group(2), tok))
    return out


@lru_cache(maxsize=512)
def _quote(ticker: str, hour: int) -> dict:
    req = urllib.request.Request(URL.format(urllib.parse.quote(ticker.replace(".", "-"))), headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=8) as r:
        res = json.load(r)["chart"]["result"][0]
    closes = [c for c in res["indicators"]["quote"][0]["close"] if c]
    if len(closes) < 60:
        raise ValueError("not enough price history")
    logs = [math.log(b / a) for a, b in zip(closes, closes[1:])]
    mean = sum(logs) / len(logs)
    vol = math.sqrt(sum((x - mean) ** 2 for x in logs) / (len(logs) - 1) * 252)
    price = closes[-1]
    return {
        "price": round(price, 2),
        "strike": round(price, 2 if price < 10 else 0),
        "ret": round(max(-99.0, min(500.0, (price / closes[0] - 1) * 100)), 1),
        "vol": round(max(1.0, min(500.0, vol * 100)), 1),
    }


def quotes(symbols: list[tuple[str, str]]) -> tuple[list[dict], list[str]]:
    hour = int(time.time() // 3600)

    def one(sym):
        try:
            return {"ticker": sym[0], "tv": sym[1], **_quote(sym[0], hour)}
        except Exception:
            return None

    with ThreadPoolExecutor(8) as ex:
        got = list(ex.map(one, symbols))
    return [q for q in got if q], [s[0] for s, q in zip(symbols, got) if not q]
