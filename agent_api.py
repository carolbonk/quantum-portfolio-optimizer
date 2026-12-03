"""Gradio API + MCP server, so AI assistants and scripts can call the optimizer as a tool."""

import json
import gradio as gr
from fastapi import HTTPException

from market import parse_symbols, quotes
from optimizer import MAX_ASSETS
from presets import PRESETS


def optimize_portfolio(symbols: str, portfolio_size: int = 3, max_delta: float = 0, qaoa_layers: int = 2) -> dict:
    """Pick the highest-return basket of stocks with QAOA (Qiskit Aer simulator), keeping the summed Black-Scholes call delta under a cap, and check it against an exact classical search.

    Args:
        symbols: 2 to 8 stocks, TradingView style ("NASDAQ:IONQ, NYSE:RGTI, NVDA") or a preset name ("Quantum & AI Leaders", "Tech Giants", "Datacenter REITs", "Green Energy", "Dividend Kings"). For stocks, price, trailing 1-year return and volatility come from the last year of daily closes, and the strike is the current price.
        portfolio_size: How many stocks to pick. Must be smaller than the number of stocks.
        max_delta: Cap on the summed call deltas of the picked stocks (each delta is between 0 and 1). 0 means no cap.
        qaoa_layers: QAOA depth p, from 1 to 4.

    Returns:
        The picked stocks with their return and delta, the exact classical optimum, whether QAOA matched it, and the inputs used. Historical data, not investment advice.
    """
    from server import OptimizeRequest, _cached_run

    if not 1 <= qaoa_layers <= 4:
        raise gr.Error("QAOA layers must be between 1 and 4.")
    if not 0 <= max_delta <= 10:
        raise gr.Error("Max total delta must be between 0 (no cap) and 10.")

    preset = next((rows for name, rows in PRESETS.items() if name.lower() == symbols.strip().lower()), None)
    missing = []
    if preset:
        assets = [dict(zip(("ticker", "price", "strike", "ret", "vol"), row)) for row in preset]
    else:
        parsed = parse_symbols(symbols)[:MAX_ASSETS]
        if len(parsed) < 2:
            raise gr.Error("Give at least two symbols, like NASDAQ:IONQ, NYSE:RGTI.")
        found, missing = quotes(parsed)
        if len(found) < 2:
            raise gr.Error("Couldn't fetch prices for at least two of those symbols. Try again later or check the tickers.")
        assets = [{k: q[k] for k in ("ticker", "price", "strike", "ret", "vol")} for q in found]
    try:
        req = OptimizeRequest(assets=assets, budget=int(portfolio_size), reps=int(qaoa_layers), delta_limit=max_delta or None)
        res = _cached_run(req.model_dump_json())
    except HTTPException as e:
        raise gr.Error(e.detail)
    except ValueError as e:
        raise gr.Error(str(e))


    r = json.loads(res)
    return {
        "picked": r["selected"],
        "expected_return_pct": round(r["total_return"] * 100, 2),
        "total_delta": round(r["total_delta"], 3),
        "delta_cap": max_delta or None,
        "within_cap": r["feasible"],
        "classical_optimum": r["classical"]["selected"],
        "qaoa_matched_classical": r["matched_optimum"],
        "qubits": r["qubits"],
        "qaoa_seconds": round(r["seconds"], 2),
        "stocks": [
            {"ticker": a["ticker"], "price": a["price"], "strike": a["strike"], "return_pct": round(a["ret"] * 100, 1),
             "volatility_pct": round(a["vol"] * 100, 1), "delta": round(a["delta"], 3)}
            for a in r["universe"]
        ],
        "no_data_for": missing,
        "note": "Returns use the trailing year (or illustrative presets). Past returns don't predict future ones; not investment advice.",
    }


demo = gr.Interface(
    optimize_portfolio,
    [gr.Textbox(label="Symbols or preset", value="NASDAQ:IONQ, NYSE:RGTI, NASDAQ:NVDA, NASDAQ:MSFT, NYSE:IBM"),
     gr.Number(label="Portfolio size", value=3, precision=0), gr.Number(label="Max total delta (0 = no cap)", value=0),
     gr.Number(label="QAOA layers", value=2, precision=0)],
    gr.JSON(label="Result"),
    title="Quantum Portfolio Optimizer API",
    api_name="optimize_portfolio",
    flagging_mode="never",
)
