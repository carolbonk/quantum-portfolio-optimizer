const PALETTE = ["#10b981", "#22d3ee", "#f472b6", "#34d399", "#fbbf24", "#60a5fa", "#fb7185", "#a3e635"];
const $ = (id) => document.getElementById(id);
const fmtPct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const state = { presets: {}, preset: null, assets: [], maxAssets: 8, reps: 2, tab: "dist", result: null, anim: 0, tv: {}, tvKey: "" };
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const choose = (n, k) => { let c = 1; for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1); return Math.round(c); };

/* ---------- Black-Scholes (mirrors optimizer.py for live previews) ---------- */
function normCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
function callDelta([, price, strike, , vol]) {
  const T = +$("expiry").value / 12, r = +$("rate").value / 100, s = vol / 100;
  if (!(price > 0 && strike > 0 && s > 0)) return NaN;
  return normCdf((Math.log(price / strike) + (r + 0.5 * s * s) * T) / (s * Math.sqrt(T)));
}
const sortedDeltas = () => state.assets.map(callDelta).filter(Number.isFinite).sort((a, b) => a - b);

/* ---------- controls ---------- */
function renderPresets() {
  $("presets").innerHTML = Object.keys(state.presets)
    .map((name) => `<button type="button" class="${name === state.preset ? "on" : ""}" data-name="${name}">${name}</button>`)
    .join("");
}

function loadPreset(name) {
  state.preset = name;
  setAssets(state.presets[name].map((row) => [...row]));
}

function setAssets(rows) {
  state.assets = rows;
  renderPresets();
  renderRows();
  const n = state.assets.length;
  $("budget").value = Math.max(1, Math.round(n * 0.4));
  syncControls();
  const d = sortedDeltas(), k = +$("budget").value;
  const lo = d.slice(0, k).reduce((a, b) => a + b, 0), hi = d.slice(-k).reduce((a, b) => a + b, 0);
  $("delta").value = (Math.round(((lo + hi) / 2) * 20) / 20).toFixed(2);
  syncControls();
}

function renderRows() {
  $("asset-rows").innerHTML = state.assets
    .map((row, i) => `<tr data-i="${i}">
      <td><input aria-label="Ticker" data-c="0" value="${row[0]}" maxlength="8" /></td>
      ${[1, 2, 3, 4].map((c) => `<td><input aria-label="${["", "Price", "Strike", "Return %", "Volatility %"][c]}" data-c="${c}" type="number" step="any" value="${row[c]}" /></td>`).join("")}
      <td class="delta" data-delta></td>
      <td><button type="button" class="icon-btn" data-remove aria-label="Remove ${row[0]}">×</button></td>
    </tr>`)
    .join("");
  $("add-asset").disabled = state.assets.length >= state.maxAssets;
  $("asset-count").textContent = `${state.assets.length} / ${state.maxAssets} assets`;
}

function syncControls() {
  const n = state.assets.length, budget = $("budget");
  budget.max = Math.max(1, n - 1);
  if (+budget.value > +budget.max) budget.value = budget.max;
  $("budget-out").textContent = `${budget.value} of ${n}`;
  $("delta-out").textContent = (+$("delta").value).toFixed(2);
  $("expiry-out").textContent = `${$("expiry").value} mo`;
  $("rate-out").textContent = `${(+$("rate").value).toFixed(2)}%`;
  $("delta-box").style.opacity = $("use-delta").checked ? 1 : 0.35;
  $("delta").disabled = !$("use-delta").checked;

  document.querySelectorAll("#asset-rows tr").forEach((tr) => {
    const d = callDelta(state.assets[+tr.dataset.i]);
    tr.querySelector("[data-delta]").textContent = Number.isFinite(d) ? d.toFixed(2) : "—";
  });

  const d = sortedDeltas(), k = +budget.value, cap = +$("delta").value;
  const lo = d.slice(0, k).reduce((a, b) => a + b, 0), hi = d.slice(-k).reduce((a, b) => a + b, 0);
  const hint = $("delta-hint");
  hint.classList.toggle("bad", cap < lo || cap >= hi);
  hint.textContent = cap < lo
    ? `Infeasible: the ${k} lowest deltas already sum to ${lo.toFixed(2)}.`
    : cap >= hi
      ? `Never binds: even the ${k} highest deltas only sum to ${hi.toFixed(2)}.`
      : `Binding range for ${k} assets: ${lo.toFixed(2)} – ${hi.toFixed(2)}.`;
}

function bindControls() {
  $("presets").addEventListener("click", (e) => e.target.dataset.name && loadPreset(e.target.dataset.name));
  $("asset-rows").addEventListener("input", (e) => {
    const c = +e.target.dataset.c, i = +e.target.closest("tr").dataset.i;
    state.assets[i][c] = c === 0 ? e.target.value.toUpperCase() : parseFloat(e.target.value);
    state.preset = null;
    renderPresets();
    syncControls();
    liveRisk();
  });
  $("asset-rows").addEventListener("click", (e) => {
    if (!e.target.closest("[data-remove]") || state.assets.length <= 2) return;
    state.assets.splice(+e.target.closest("tr").dataset.i, 1);
    state.preset = null;
    renderPresets(); renderRows(); syncControls(); liveRisk();
  });
  $("add-asset").addEventListener("click", () => {
    state.assets.push([`NEW${state.assets.length + 1}`, 100, 100, 10, 25]);
    state.preset = null;
    renderPresets(); renderRows(); syncControls(); liveRisk();
  });
  ["budget", "delta", "expiry", "rate", "use-delta"].forEach((id) => $(id).addEventListener("input", () => { syncControls(); liveRisk(); }));
  $("delta").addEventListener("input", () => state.tab !== "risk" && setTab("risk"));
  $("reps").addEventListener("click", (e) => {
    if (!e.target.dataset.v) return;
    state.reps = +e.target.dataset.v;
    $("reps").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.target));
  });
  $("chart-tabs").addEventListener("click", (e) => {
    if (e.target.dataset.tab) setTab(e.target.dataset.tab);
  });
  $("run").addEventListener("click", run);
  $("tv-load").addEventListener("click", importTv);
  $("tv-file").addEventListener("change", (e) => e.target.files[0] && readTvFile(e.target.files[0]));
  $("tv-text").addEventListener("dragover", (e) => e.preventDefault());
  $("tv-text").addEventListener("drop", (e) => { e.preventDefault(); e.dataTransfer.files[0] && readTvFile(e.dataTransfer.files[0]); });
  bindTips();
}

function setTab(tab) {
  state.tab = tab;
  state.anim++;
  $("chart-tabs").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  renderChart();
}
const liveRisk = () => state.tab === "risk" && renderChart();

/* ---------- TradingView import ---------- */
async function readTvFile(file) {
  $("tv-text").value = (await file.text()).slice(0, 20000);
  importTv();
}

async function importTv() {
  const text = $("tv-text").value.trim(), msg = $("tv-msg"), btn = $("tv-load");
  msg.classList.remove("bad");
  if (!text) { msg.textContent = "Paste symbols or choose a watchlist file first."; return; }
  btn.disabled = true;
  msg.textContent = "Fetching a year of prices…";
  try {
    const res = await fetch("/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    const body = await res.json();
    if (!res.ok) throw new Error(typeof body.detail === "string" ? body.detail : res.statusText);
    body.symbols.forEach((s) => (state.tv[s.ticker] = s.tv));
    const live = body.quotes.length >= 2;
    state.preset = null;
    setAssets(live ? body.quotes.map((q) => [q.ticker, q.price, q.strike, q.ret, q.vol]) : body.symbols.map((s) => [s.ticker, 100, 100, 10, 30]));
    msg.textContent = live
      ? `Loaded ${body.quotes.length} stocks from the last year of prices.${body.total > body.symbols.length ? ` Your list has ${body.total}, so only the first ${body.symbols.length} are used.` : ""}${body.missing.length ? ` No data for ${body.missing.join(", ")}.` : ""} Edit anything, then run.`
      : "Couldn't fetch prices right now, so the numbers are placeholders. Fill them in, then run.";
    liveRisk();
  } catch (err) {
    msg.classList.add("bad");
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
}

function renderCharts() {
  const sel = state.result.selected, key = sel.map((t) => state.tv[t] || t).join();
  if (key === state.tvKey) return;
  state.tvKey = key;
  $("tv-charts").innerHTML = "";
  sel.forEach((t) => {
    const sym = state.tv[t] || t, card = document.createElement("div");
    card.className = "tv-card";
    card.innerHTML = `<div class="tradingview-widget-container"><div class="tradingview-widget-container__widget"></div></div>
      <a class="tv-link" href="https://www.tradingview.com/chart/?symbol=${encodeURIComponent(sym)}" target="_blank" rel="noopener">Open in TradingView ↗</a>`;
    const s = document.createElement("script");
    s.src = "https://s3.tradingview.com/external-embedding/embed-widget-mini-symbol-overview.js";
    s.async = true;
    s.textContent = JSON.stringify({ symbol: sym, width: "100%", height: 170, locale: "en", dateRange: "12M", colorTheme: "dark", isTransparent: true, autosize: false });
    card.firstElementChild.appendChild(s);
    $("tv-charts").appendChild(card);
  });
}

/* ---------- API ---------- */
async function run() {
  const btn = $("run");
  if (btn.classList.contains("busy")) return;
  btn.classList.add("busy");
  $("loading").hidden = false;
  let stopRegister = () => {};
  $("error").textContent = "";
  try {
    stopRegister = startRegister();
    const res = await fetch("/api/optimize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assets: state.assets.map(([ticker, price, strike, ret, vol]) => ({ ticker, price, strike, ret, vol })),
        budget: +$("budget").value,
        reps: state.reps,
        delta_limit: $("use-delta").checked ? +$("delta").value : null,
        expiry_months: +$("expiry").value,
        rate: +$("rate").value,
      }),
    });
    const body = await res.json();
    if (!res.ok) {
      const d = body.detail;
      throw new Error(Array.isArray(d) ? d.map((x) => `${x.loc.slice(-2).join(" ")}: ${x.msg}`).join("; ") : d || res.statusText);
    }
    state.result = body;
    renderResult(true);
  } catch (err) {
    $("error").textContent = err.message;
  } finally {
    btn.classList.remove("busy");
    stopRegister();
    $("loading").hidden = true;
  }
}

/* ---------- loading: a qubit register flickering through k-stock portfolios ---------- */
function startRegister() {
  const n = state.assets.length, k = Math.min(+$("budget").value, n);
  $("qreg").innerHTML = state.assets.map(([t]) => `<div class="q"><b>0</b><span>${t}</span></div>`).join("");
  $("loading-text").textContent = `Exploring all ${choose(n, k)} portfolios of ${k} stocks in superposition…`;
  const qs = [...$("qreg").children];
  const flip = () => {
    const on = new Set();
    while (on.size < k) on.add(Math.floor(Math.random() * n));
    qs.forEach((q, i) => { q.classList.toggle("on", on.has(i)); q.firstChild.textContent = on.has(i) ? "1" : "0"; });
  };
  flip();
  const id = still ? 0 : setInterval(flip, 150);
  return () => clearInterval(id);
}

/* ---------- results ---------- */
function countUp(el, to, format) {
  const t0 = performance.now(), dur = 700;
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    el.textContent = format(to * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderResult(replay = false) {
  const r = state.result, c = r.classical;
  const ok = r.matched_optimum;
  $("verdict").className = `verdict${ok ? "" : " warn"}`;
  $("verdict").innerHTML = ok
    ? `<div class="badge">✓</div><div><strong>QAOA found the exact optimum</strong><span>It matches the best of all ${c.portfolios_checked} portfolios checked classically.</span></div>`
    : r.feasible
      ? `<div class="badge">≈</div><div><strong>QAOA reached ${fmtPct(r.approx_ratio, 0)} of the optimum</strong><span>The exact search prefers ${c.selected.join(", ")}. Try more layers (p).</span></div>`
      : `<div class="badge">!</div><div><strong>QAOA's best sample breaks a constraint</strong><span>Add layers or loosen the delta cap. The exact optimum is ${c.selected.join(", ") || "infeasible"}.</span></div>`;

  const capPct = r.delta_limit ? Math.min(100, (r.total_delta / r.delta_limit) * 100) : 0;
  const kpis = [
    { label: "Expected return", v: r.total_return, f: (x) => fmtPct(x), foot: "sum of annual returns", accent: "linear-gradient(90deg,#34d399,#22d3ee)" },
    { label: "Portfolio Σ delta", v: r.total_delta, f: (x) => x.toFixed(3), foot: r.delta_limit ? `cap ${r.delta_limit.toFixed(2)}` : "no cap", meter: r.delta_limit ? capPct : null, over: r.delta_limit && r.total_delta > r.delta_limit },
    { label: "Avg volatility", v: r.avg_vol, f: (x) => fmtPct(x, 0), foot: "annualised", accent: "linear-gradient(90deg,#f472b6,#fbbf24)" },
    { label: "Qubits", v: r.qubits, f: (x) => Math.round(x), foot: `${r.asset_qubits} assets + ${r.qubits - r.asset_qubits} slack`, accent: "linear-gradient(90deg,#10b981,#f472b6)" },
    { label: "QAOA solve", v: r.seconds, f: (x) => `${x.toFixed(2)}s`, foot: `p = ${r.reps}, ${r.convergence.length} evaluations`, accent: "linear-gradient(90deg,#22d3ee,#10b981)" },
    { label: "Classical check", v: c.seconds * 1000, f: (x) => `${x.toFixed(2)}ms`, foot: `${c.portfolios_checked} portfolios, exhaustive`, accent: "linear-gradient(90deg,#64748b,#94a3b8)" },
  ];
  $("kpis").innerHTML = kpis
    .map((k, i) => `<div class="panel kpi" style="${k.accent ? `--accent:${k.accent}` : ""}"><div class="label">${k.label}</div><div class="value" data-k="${i}"></div><div class="foot">${k.foot}</div>${k.meter != null ? `<div class="meter${k.over ? " over" : ""}"><i style="width:0"></i></div>` : ""}</div>`)
    .join("");
  kpis.forEach((k, i) => countUp(document.querySelector(`[data-k="${i}"]`), k.v, k.f));
  requestAnimationFrame(() => document.querySelectorAll(".meter i").forEach((m) => (m.style.width = `${capPct}%`)));

  const color = (t) => PALETTE[r.universe.findIndex((u) => u.ticker === t) % PALETTE.length];
  $("holdings").innerHTML = r.selected
    .map((t, i) => {
      const u = r.universe.find((x) => x.ticker === t);
      return `<div class="holding" style="animation-delay:${i * 60}ms"><div class="avatar" style="background:linear-gradient(135deg,${color(t)},${color(t)}88)">${t.slice(0, 4)}</div>
        <div><div class="t">${t} <span class="muted small">${fmtPct(1 / r.selected.length, 0)}</span></div><div class="s">ret ${fmtPct(u.ret)} · Δ ${u.delta.toFixed(2)} · σ ${fmtPct(u.vol, 0)}</div></div></div>`;
    })
    .join("") || `<p class="muted">No assets selected.</p>`;

  renderInsight();
  renderCharts();
  if (replay && state.tab === "dist" && !still) replayDist();
  else renderChart();
}

function renderInsight() {
  const r = state.result, c = r.classical, slack = r.qubits - r.asset_qubits;
  const names = (xs) => xs.map((x) => `<b>${x}</b>`).join(", ");
  const paras = [
    `QAOA built a <b>${r.qubits}-qubit</b> circuit (${r.asset_qubits} asset qubits${slack ? ` + ${slack} slack qubits for the delta cap` : ""}) with <code>p = ${r.reps}</code> layers. COBYLA tuned its ${2 * r.reps} angles over ${r.convergence.length} circuit evaluations in ${r.seconds.toFixed(2)}s.`,
    r.matched_optimum
      ? `The best valid portfolio QAOA measured, ${names(r.selected)}, matches the exact optimum from checking all ${c.portfolios_checked} portfolios classically (${(c.seconds * 1000).toFixed(2)} ms).`
      : `QAOA returned ${names(r.selected)}, while the exhaustive search found ${names(c.selected)} with ${fmtPct(c.total_return)} expected return.`,
    `Portfolio delta is <b>${r.total_delta.toFixed(3)}</b>. If you hold one call per stock, the basket gains about <b>$${r.total_delta.toFixed(2)}</b> when every underlying rises $1.`,
  ];
  const minSel = Math.min(...r.universe.filter((u) => u.selected).map((u) => u.ret));
  const skipped = r.universe.filter((u) => !u.selected && u.ret > minSel).sort((a, b) => b.ret - a.ret)[0];
  if (skipped && r.delta_limit && r.matched_optimum) {
    paras.push(`<b>${skipped.ticker}</b> has a higher return (${fmtPct(skipped.ret)}), but its delta of ${skipped.delta.toFixed(2)} would push the basket past the ${r.delta_limit.toFixed(2)} cap, so it was left out.`);
  }
  paras.push(`<span class="muted">${r.constraint_note}</span>`);
  $("insight").innerHTML = paras.map((p) => `<p>${p}</p>`).join("");
}

/* ---------- charts ---------- */
const CAPTIONS = {
  dist: "How often each portfolio was measured from the optimised circuit. Cyan is QAOA's answer; grey breaks a constraint.",
  risk: "Every possible portfolio by total delta and expected return, live from the table. Drag the delta cap: dots over the cap grey out and the star is the best portfolio still allowed.",
  conv: "QUBO energy at each COBYLA step. Lower energy means better portfolios become more likely.",
  alloc: "Equal-weight allocation across the selected assets.",
  circuit: "QAOA ansatz: a Dicke state over exactly k assets, then p rounds of cost and XY-mixer layers, then measurement. Hover or tap a gate to see what it does.",
};

const baseLayout = (extra = {}) => ({
  paper_bgcolor: "rgba(0,0,0,0)",
  plot_bgcolor: "rgba(0,0,0,0)",
  font: { family: "Inter, system-ui, sans-serif", color: "#aab3cc", size: 12 },
  margin: { l: 56, r: 18, t: 16, b: 48 },
  xaxis: { gridcolor: "rgba(148,163,184,0.1)", zeroline: false, ...(extra.xaxis || {}) },
  yaxis: { gridcolor: "rgba(148,163,184,0.1)", zeroline: false, ...(extra.yaxis || {}) },
  showlegend: false,
  hoverlabel: { bgcolor: "#0d1226", bordercolor: "#10b981", font: { family: "Inter", color: "#e6e9f5" } },
  ...Object.fromEntries(Object.entries(extra).filter(([k]) => !["xaxis", "yaxis"].includes(k))),
});

function distData(r, narrow) {
  const same = (c) => c.tickers.join() === r.selected.join();
  const cs = r.candidates.slice(0, narrow ? 8 : 12);
  const answer = r.candidates.find(same);
  if (answer && !cs.includes(answer)) cs[cs.length - 1] = answer;
  const data = [{
    type: "bar", orientation: "h",
    x: cs.map((c) => c.probability), y: cs.map((c) => c.tickers.join(" + ") || "∅"),
    customdata: cs.map((c) => c.bitstring),
    marker: { color: cs.map((c) => (same(c) ? "#22d3ee" : c.feasible ? "#10b981" : "#334155")), line: { width: 0 } },
    hovertemplate: "%{y}<br>|%{customdata}⟩<br>p = %{x:.3f}<extra></extra>",
  }];
  const layout = baseLayout({ margin: { l: narrow ? 110 : 170, r: 18, t: 10, b: 44 }, xaxis: { title: "probability", tickformat: ".0%" }, yaxis: { autorange: "reversed", automargin: true }, bargap: 0.35 });
  return { cs, data, layout };
}

/* Replays the run: bars start at the uniform Dicke-state probability and sharpen as COBYLA's best energy improves. */
function replayDist() {
  const r = state.result, id = ++state.anim, narrow = window.innerWidth < 640;
  const { cs, data, layout } = distData(r, narrow);
  const k = r.selected.length, uniform = 1 / choose(r.asset_qubits, k);
  const conv = r.convergence, N = conv.length, e0 = conv[0];
  const best = conv.map((_, i) => Math.min(...conv.slice(0, i + 1)));
  const span = e0 - best[N - 1] || 1;
  layout.xaxis.range = [0, Math.max(uniform, ...cs.map((c) => c.probability)) * 1.12];
  $("chart-caption").textContent = CAPTIONS.dist;
  $("circuit").hidden = true;
  $("chart").style.display = "block";
  const t0 = performance.now(), dur = 2800;
  let w = 0;
  const frame = (t) => {
    if (id !== state.anim) return;
    const prog = Math.min(1, (t - t0) / dur), s = Math.round(prog * (N - 1));
    w += ((prog < 1 ? (e0 - best[s]) / span : 1) - w) * 0.2;
    if (prog >= 1 && 1 - w < 0.01) w = 1;
    data[0].x = cs.map((c) => uniform + (c.probability - uniform) * w);
    Plotly.react("chart", data, layout, { displayModeBar: false, responsive: true });
    $("chart-caption").textContent = w < 1
      ? `Replaying the run: COBYLA step ${s + 1} of ${N}. Every ${k}-stock portfolio starts equally likely, then the tuned circuit concentrates on the best ones.`
      : CAPTIONS.dist;
    if (w < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function riskData() {
  const narrow = window.innerWidth < 640;
  const r = state.result, k = Math.min(+$("budget").value, state.assets.length);
  const cap = $("use-delta").checked ? +$("delta").value : null;
  const a = state.assets.map((row) => ({ t: row[0], d: callDelta(row), r: row[3] })).filter((x) => Number.isFinite(x.d) && Number.isFinite(x.r));
  const ps = [];
  const pick = (start, chosen) => {
    if (chosen.length === k) return ps.push({ t: chosen.map((x) => x.t), d: chosen.reduce((s, x) => s + x.d, 0), r: chosen.reduce((s, x) => s + x.r, 0) });
    for (let i = start; i < a.length; i++) pick(i + 1, [...chosen, a[i]]);
  };
  pick(0, []);
  const ok = (p) => cap == null || p.d <= cap + 1e-9;
  const best = ps.filter(ok).sort((x, y) => y.r - x.r)[0];
  const key = (ts) => [...ts].sort().join();
  const last = r && ps.find((p) => key(p.t) === key(r.selected));
  const trace = (pts, name, marker) => ({
    type: "scatter", mode: "markers", name, x: pts.map((p) => p.d), y: pts.map((p) => p.r), text: pts.map((p) => p.t.join(" + ")),
    marker, hovertemplate: "<b>%{text}</b><br>Σ Δ %{x:.3f}<br>return %{y:.1f}%<extra></extra>",
  });
  const data = [
    trace(ps.filter((p) => !ok(p)), "over cap", { size: 9, color: "rgba(100,116,139,0.35)" }),
    trace(ps.filter(ok), "within cap", { size: 10, color: "rgba(16,185,129,0.8)", line: { color: "rgba(255,255,255,0.25)", width: 1 } }),
  ];
  if (last) data.push(trace([last], "last QAOA answer", { size: 24, color: "rgba(0,0,0,0)", line: { color: "#fbbf24", width: 2 } }));
  if (best) data.push(trace([best], "best under cap", { size: 18, symbol: "star", color: "#22d3ee", line: { color: "#fff", width: 1 } }));
  const xs = ps.map((p) => p.d).concat(cap ?? []), ys = ps.map((p) => p.r);
  const pad = (v, f) => { const lo = Math.min(...v), hi = Math.max(...v), d = (hi - lo || 1) * f; return [lo - d, hi + d]; };
  const xr = pad(xs.length ? xs : [0, 1], 0.08), yr = pad(ys.length ? ys : [0, 1], 0.12);
  const shapes = cap == null ? [] : [
    { type: "rect", xref: "x", yref: "paper", x0: xr[0], x1: cap, y0: 0, y1: 1, fillcolor: "rgba(16,185,129,0.08)", line: { width: 0 } },
    { type: "rect", xref: "x", yref: "paper", x0: cap, x1: xr[1], y0: 0, y1: 1, fillcolor: "rgba(251,113,133,0.07)", line: { width: 0 } },
    { type: "line", xref: "x", yref: "paper", x0: cap, x1: cap, y0: 0, y1: 1, line: { color: "#34d399", width: 2, dash: "dash" } },
  ];
  const annotations = cap == null ? [] : [{ x: cap, y: 1, xref: "x", yref: "paper", yanchor: "bottom", showarrow: false, text: `Δ cap ${cap.toFixed(2)}`, font: { color: "#34d399", size: 12 } }];
  if (cap != null && !best) annotations.push({ x: 0.5, y: 0.5, xref: "paper", yref: "paper", showarrow: false, text: `No ${k}-stock portfolio fits under this cap`, font: { color: "#fb7185", size: 13 }, bgcolor: "rgba(4,5,13,0.75)" });
  const layout = baseLayout({
    margin: { l: 56, r: 18, t: 30, b: narrow ? 48 : 92 }, shapes, annotations, showlegend: !narrow,
    legend: { orientation: "h", x: 0, y: -0.24, yanchor: "top", font: { size: 11 } },
    xaxis: { title: `total call delta of ${k} stocks`, range: xr }, yaxis: { title: "expected return (%)", range: yr },
  });
  return { data, layout };
}

function renderChart() {
  const r = state.result;
  if (!window.Plotly || (!r && state.tab !== "risk")) return;
  $("chart-caption").textContent = CAPTIONS[state.tab];
  const isCircuit = state.tab === "circuit";
  $("circuit").hidden = !isCircuit;
  $("chart").style.display = isCircuit ? "none" : "block";
  if (isCircuit) return renderCircuit();

  const narrow = window.innerWidth < 640;
  let data, layout;
  if (state.tab === "dist") {
    ({ data, layout } = distData(r, narrow));
  } else if (state.tab === "risk") {
    ({ data, layout } = riskData());
  } else if (state.tab === "conv") {
    data = [{ type: "scatter", mode: "lines", y: r.convergence, line: { color: "#22d3ee", width: 2.5, shape: "spline" }, hovertemplate: "step %{x}<br>energy %{y:.4f}<extra></extra>" }];
    layout = baseLayout({ xaxis: { title: "COBYLA evaluation" }, yaxis: { title: "QUBO energy" } });
  } else {
    data = [{ type: "pie", hole: 0.64, labels: r.selected, values: r.selected.map(() => 1), sort: false,
      marker: { colors: r.selected.map((t) => PALETTE[r.universe.findIndex((u) => u.ticker === t) % PALETTE.length]), line: { color: "#0b1022", width: 3 } },
      textinfo: "label+percent", textfont: { color: "#fff", size: 13 }, hovertemplate: "%{label}: %{percent}<extra></extra>" }];
    layout = baseLayout({ margin: { l: 10, r: 10, t: 10, b: 10 }, annotations: [{ text: `<b>${r.selected.length}</b><br>assets`, showarrow: false, font: { size: 18, color: "#e6e9f5" } }] });
  }
  Plotly.react("chart", data, layout, { displayModeBar: false, responsive: true });
}

const TIPS = {
  dicke: "Dicke state: an equal superposition of every portfolio with exactly k stocks, so no shot wastes time on the wrong size.",
  h: "Hadamard: puts this slack qubit, which encodes room left under the delta cap, into superposition.",
  cost: "Cost layer: shifts the phase of each portfolio by its QUBO energy (return plus delta-cap penalty). COBYLA tunes the angle γ.",
  xy: "XY mixer: swaps stocks in and out of the basket while keeping exactly k selected. COBYLA tunes the angle β.",
  rx: "Rx mixer: explores the slack qubit's values. Same angle β as the XY mixer in this layer.",
  m: "Measurement: collapses the circuit to one portfolio. The circuit is sampled 2048 times.",
};

/* A scan line sweeps the wires every CYCLE seconds and each column of gates glows as it passes. */
function renderCircuit() {
  const r = state.result, n = r.qubits, p = r.reps, CYCLE = 4.5;
  const labels = [...r.universe.map((u) => u.ticker), ...Array.from({ length: n - r.asset_qubits }, (_, i) => `s${i}`)];
  const rowH = 30, top = 24, left = 70, colW = 58, layerW = colW * 2 + 18;
  const width = left + colW + p * layerW + colW + 30, height = top * 2 + rowH * (n - 1);
  const y = (i) => top + i * rowH, scanW = 46, from = left - scanW, travel = width - from;
  const col = (cx, body) => `<g class="col" style="animation-delay:${(((cx - from) / travel) * CYCLE).toFixed(2)}s;animation-duration:${CYCLE}s">${body}</g>`;
  let svg = `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" font-family="JetBrains Mono, monospace" font-size="11">`;
  svg += `<defs><linearGradient id="gc" x1="0" x2="1"><stop offset="0" stop-color="#059669" stop-opacity=".55"/><stop offset="1" stop-color="#2563eb" stop-opacity=".4"/></linearGradient>
    <linearGradient id="scan" x1="0" x2="1"><stop offset="0" stop-color="#22d3ee" stop-opacity="0"/><stop offset=".7" stop-color="#22d3ee" stop-opacity=".22"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></linearGradient></defs>`;
  labels.forEach((l, i) => {
    svg += `<text x="${left - 12}" y="${y(i) + 4}" text-anchor="end" fill="${i < r.asset_qubits ? "#cbd5e1" : "#64748b"}">${l}</text>`;
    svg += `<line x1="${left}" x2="${width - 16}" y1="${y(i)}" y2="${y(i)}" stroke="rgba(148,163,184,0.35)" />`;
  });
  if (!still) svg += `<rect class="scan" x="${from}" y="0" width="${scanW}" height="${height}" fill="url(#scan)"><animate attributeName="x" from="${from}" to="${width}" dur="${CYCLE}s" repeatCount="indefinite" /></rect>`;
  const gate = (x, i, text, fill, tip) => `<g class="gate" data-tip="${tip}"><rect x="${x}" y="${y(i) - 11}" width="${colW - 14}" height="22" rx="5" fill="${fill}" /><text x="${x + (colW - 14) / 2}" y="${y(i) + 4}" text-anchor="middle" fill="#fff">${text}</text></g>`;
  let x = left + 6, body = "";
  const mid = top + (rowH * (r.asset_qubits - 1)) / 2, cx0 = x + (colW - 14) / 2;
  body += `<g class="gate" data-tip="dicke"><rect x="${x}" y="${top - 14}" width="${colW - 14}" height="${top - 14 + rowH * (r.asset_qubits - 1) + 28}" rx="6" fill="#334155" stroke="#94a3b8" stroke-opacity=".5" />`;
  body += `<text x="${cx0}" y="${mid + 4}" text-anchor="middle" fill="#fff" transform="rotate(-90 ${cx0} ${mid})">Dicke k=${r.selected.length}</text></g>`;
  labels.slice(r.asset_qubits).forEach((_, j) => (body += gate(x, r.asset_qubits + j, "H", "#475569", "h")));
  svg += col(cx0, body);
  x += colW;
  for (let k = 1; k <= p; k++) {
    svg += col(x + (colW + 4) / 2, `<g class="gate" data-tip="cost"><rect x="${x}" y="${top - 14}" width="${colW + 4}" height="${height - 2 * top + 28}" rx="8" fill="url(#gc)" stroke="#34d399" stroke-opacity=".6" />
      <text x="${x + (colW + 4) / 2}" y="${height / 2 + 4}" text-anchor="middle" fill="#fff" font-size="12">U<tspan font-size="9" dy="3">C</tspan><tspan dy="-3">(γ${k})</tspan></text></g>`);
    x += colW + 14;
    svg += col(x + (colW - 14) / 2, labels.map((_, i) => (i < r.asset_qubits ? gate(x, i, `XY${k}`, "#0e7490", "xy") : gate(x, i, `Rx${k}`, "#0e7490", "rx"))).join(""));
    x += colW + 4;
  }
  svg += col(x + 15, labels.map((_, i) => `<g class="gate" data-tip="m"><rect x="${x}" y="${y(i) - 11}" width="30" height="22" rx="5" fill="#1e293b" stroke="#22d3ee" stroke-opacity=".6" /><path d="M${x + 7} ${y(i) + 5} q8 -12 16 0" stroke="#22d3ee" fill="none" /><line x1="${x + 15}" y1="${y(i) + 5}" x2="${x + 21}" y2="${y(i) - 6}" stroke="#22d3ee" /></g>`).join(""));
  $("circuit").innerHTML = svg + "</svg>";
}

function bindTips() {
  const tip = $("tip");
  const show = (e) => {
    const g = e.target.closest("[data-tip]");
    if (!g) return (tip.hidden = true);
    tip.textContent = TIPS[g.dataset.tip];
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(e.clientX - w / 2, innerWidth - w - 8))}px`;
    tip.style.top = `${e.clientY - h - 14 < 8 ? e.clientY + 18 : e.clientY - h - 14}px`;
  };
  $("circuit").addEventListener("pointermove", show);
  $("circuit").addEventListener("click", show);
  $("circuit").addEventListener("pointerleave", (e) => e.pointerType === "mouse" && (tip.hidden = true));
  addEventListener("scroll", () => (tip.hidden = true), { passive: true });
}

/* ---------- background qubit field ---------- */
function startField() {
  const c = $("field"), ctx = c.getContext("2d");
  let w, h, pts;
  const resize = () => {
    w = c.width = innerWidth * devicePixelRatio; h = c.height = innerHeight * devicePixelRatio;
    const count = Math.min(70, Math.round((innerWidth * innerHeight) / 22000));
    pts = Array.from({ length: count }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25, ph: Math.random() * 6.28 }));
  };
  const frame = (t) => {
    ctx.clearRect(0, 0, w, h);
    const link = 150 * devicePixelRatio;
    for (const a of pts) {
      a.x = (a.x + a.vx * devicePixelRatio + w) % w; a.y = (a.y + a.vy * devicePixelRatio + h) % h;
      for (const b of pts) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (a !== b && d < link) { ctx.strokeStyle = `rgba(16, 185, 129,${0.12 * (1 - d / link)})`; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      }
      const glow = 0.5 + 0.5 * Math.sin(t / 900 + a.ph);
      ctx.fillStyle = `rgba(34,211,238,${0.25 + 0.5 * glow})`;
      ctx.beginPath(); ctx.arc(a.x, a.y, (1.2 + glow * 1.4) * devicePixelRatio, 0, 6.28); ctx.fill();
    }
    if (!still) requestAnimationFrame(frame);
  };
  resize(); addEventListener("resize", resize); requestAnimationFrame(frame);
}

/* ---------- boot ---------- */
async function boot() {
  startField();
  bindControls();
  const cfg = await (await fetch("/api/presets")).json();
  state.presets = cfg.presets;
  state.maxAssets = cfg.max_assets;
  loadPreset(cfg.default);
  run();
  let t;
  addEventListener("resize", () => { clearTimeout(t); t = setTimeout(renderChart, 150); });
}
boot();
