import React from 'react';

export function formatTok(val) {
  const n = Number(val || 0);
  return n.toLocaleString();
}

export function formatUsd(val, fallback = '—') {
  if (val === null || val === undefined || Number.isNaN(Number(val))) {
    return fallback;
  }
  const n = Number(val);
  if (n === 0) return '$0.00';
  if (Math.abs(n) < 0.0001) return `$${n.toFixed(6)}`;
  if (Math.abs(n) < 0.01) return `$${n.toFixed(5)}`;
  if (Math.abs(n) < 1) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

export function formatDeltaUsd(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return null;
  const n = Number(val);
  const abs = formatUsd(Math.abs(n));
  return n >= 0 ? `+${abs}` : `-${abs}`;
}

export default function TokenBreakdownPanel({
  tokenBreakdown,
  ciTokens = 0,
  compTokens = 0,
  ciInputTokens = 0,
  ciOutputTokens = 0,
  compInputTokens = 0,
  compOutputTokens = 0,
  ciCostUsd = null,
  compCostUsd = null,
  compModel = '',
}) {
  if (!tokenBreakdown) {
    const legacyCi = Number(ciTokens || 0);
    const legacyBase = Number(compTokens || 0);
    return (
      <div className="stack-lg">
        <div className="paper paper-flat sheet-pad">
          <p className="summary">
            Recorded totals: <b>{formatTok(legacyCi)}</b> CI tokens
            {ciCostUsd != null ? ` (${formatUsd(ciCostUsd)})` : ''} vs.{' '}
            <b>{formatTok(legacyBase)}</b> Baseline tokens
            {compCostUsd != null ? ` (${formatUsd(compCostUsd)})` : ''}.
          </p>
          <p className="t-small t-muted" style={{ marginTop: '8px' }}>
            Per-stage input/output and cost breakdown ledger was not saved on this older response.
            New queries automatically record exact per-stage usage and USD cost.
          </p>
          {(ciInputTokens > 0 || compInputTokens > 0) && (
            <p className="t-xs code t-muted" style={{ marginTop: '8px' }}>
              CI split: {formatTok(ciInputTokens)} in / {formatTok(ciOutputTokens)} out · Base split:{' '}
              {formatTok(compInputTokens)} in / {formatTok(compOutputTokens)} out
            </p>
          )}
        </div>
      </div>
    );
  }

  const base = tokenBreakdown.baseline || {};
  const ci = tokenBreakdown.ci_totals || {};
  const stages = tokenBreakdown.ci_stages || [];
  const baseCost = base.cost || {};
  const ciCostVal = ci.pricing_complete ? ci.total_cost_usd : ci.known_cost_usd;
  const deltaTok = Number(tokenBreakdown.delta_tokens ?? (ci.total_tokens || 0) - (base.total_tokens || 0));
  const deltaCostStr = formatDeltaUsd(tokenBreakdown.delta_cost_usd);

  return (
    <div className="stack-lg">
      {/* Side-by-side summary strip */}
      <div className="cmp">
        <section className="paper paper-flat sheet-pad">
          <div className="row-between">
            <span className="kpi-label">Answer A · Baseline</span>
            <span className="tag code">
              {base.provider && base.provider !== 'none' ? `${base.provider} · ` : ''}
              {base.model_id || compModel || 'baseline'}
            </span>
          </div>
          <div className="kpi-pair" style={{ marginTop: '10px' }}>
            <div className="kpi-num">
              <b>{formatTok(base.total_tokens)}</b>{' '}
              <span className="t-xs t-muted">tokens</span>
            </div>
            <span className="code" style={{ fontWeight: 700, fontSize: '15px' }}>
              {baseCost.pricing_available
                ? formatUsd(baseCost.total_cost_usd)
                : 'Rate unconfigured'}
            </span>
          </div>
          <p className="kpi-sub" style={{ marginTop: '8px' }}>
            Input: <b className="code">{formatTok(base.input_tokens)}</b>
            {base.cached_tokens > 0 && (
              <>
                {' '}
                (cached <span className="code">{formatTok(base.cached_tokens)}</span>)
              </>
            )}{' '}
            · Output: <b className="code">{formatTok(base.output_tokens)}</b>
            {base.reasoning_tokens > 0 && (
              <>
                {' '}
                (reasoning <span className="code">{formatTok(base.reasoning_tokens)}</span>)
              </>
            )}
            <br />
            {baseCost.pricing_available ? (
              <span className="t-xs t-dim code">
                Rate: ${baseCost.input_rate_per_1m}/1M in · ${baseCost.output_rate_per_1m}/1M out (
                {baseCost.pricing_source})
              </span>
            ) : (
              <span className="t-xs t-dim">
                Set model pricing in Admin → Control Center to track USD cost.
              </span>
            )}
          </p>
        </section>

        <section className="paper paper-flat sheet-pad">
          <div className="row-between">
            <span className="kpi-label">Answer B · Community Intelligence</span>
            {tokenBreakdown.ratio_to_baseline != null && (
              <span className="tag tag-mark code">{tokenBreakdown.ratio_to_baseline}× baseline</span>
            )}
          </div>
          <div className="kpi-pair" style={{ marginTop: '10px' }}>
            <div className="kpi-num">
              <b>{formatTok(ci.total_tokens)}</b>{' '}
              <span className="t-xs t-muted">tokens</span>
            </div>
            <span className="code" style={{ fontWeight: 700, fontSize: '15px' }}>
              {ci.pricing_complete
                ? formatUsd(ci.total_cost_usd)
                : ciCostVal > 0
                  ? `${formatUsd(ciCostVal)}+`
                  : 'Rate unconfigured'}
            </span>
          </div>
          <p className="kpi-sub" style={{ marginTop: '8px' }}>
            Input: <b className="code">{formatTok(ci.input_tokens)}</b>
            {ci.cached_tokens > 0 && (
              <>
                {' '}
                (cached <span className="code">{formatTok(ci.cached_tokens)}</span>)
              </>
            )}{' '}
            · Output: <b className="code">{formatTok(ci.output_tokens)}</b>
            {ci.reasoning_tokens > 0 && (
              <>
                {' '}
                (reasoning <span className="code">{formatTok(ci.reasoning_tokens)}</span>)
              </>
            )}
            <br />
            Difference vs Baseline:{' '}
            <span className="code">
              {deltaTok >= 0 ? `+${formatTok(deltaTok)}` : formatTok(deltaTok)} tok
            </span>
            {deltaCostStr && <span className="code"> · {deltaCostStr} USD</span>}
          </p>
        </section>
      </div>

      {/* Stage-by-stage ledger */}
      <div className="paper paper-flat">
        <div className="sheet-pad" style={{ paddingBottom: '12px' }}>
          <h3 className="t-sub">Stage-by-stage token &amp; cost ledger</h3>
          <p className="t-small t-muted">
            Exact API usage returned by each model call; math-only stages execute at 0 LLM tokens.
          </p>
        </div>

        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Stage / Pipeline</th>
                <th>Model used</th>
                <th className="num">Calls</th>
                <th className="num">Input</th>
                <th className="num">Output</th>
                <th className="num">Cached / Reason</th>
                <th className="num">Total tokens</th>
                <th className="num">Cost (USD)</th>
              </tr>
            </thead>
            <tbody>
              {stages.map((st) => {
                const isDet = st.source_type === 'deterministic';
                const c = st.cost || {};
                const extraParts = [];
                if (st.cached_tokens > 0) extraParts.push(`${formatTok(st.cached_tokens)}c`);
                if (st.reasoning_tokens > 0) extraParts.push(`${formatTok(st.reasoning_tokens)}r`);

                return (
                  <tr key={st.stage_id}>
                    <td>
                      <b>{st.stage_label}</b>
                      {isDet && (
                        <span className="tag" style={{ marginLeft: '8px' }}>Deterministic</span>
                      )}
                      {st.source_type === 'fallback' && !st.usage_available && (
                        <span className="tag tag-red" style={{ marginLeft: '8px' }}>Unmeasured</span>
                      )}
                    </td>
                    <td className="code">
                      {st.model_id
                        ? `${st.provider && st.provider !== 'none' ? `${st.provider} · ` : ''}${st.model_id}`
                        : '—'}
                    </td>
                    <td className="num code">{st.call_count ?? 0}</td>
                    <td className="num code">{formatTok(st.input_tokens)}</td>
                    <td className="num code">{formatTok(st.output_tokens)}</td>
                    <td className="num code t-muted">
                      {extraParts.length > 0 ? extraParts.join(' / ') : '—'}
                    </td>
                    <td className="num code">
                      <b>{formatTok(st.total_tokens)}</b>
                    </td>
                    <td className="num code">
                      {c.pricing_available ? formatUsd(c.total_cost_usd) : 'Unlisted'}
                    </td>
                  </tr>
                );
              })}

              {/* CI Subtotal Row */}
              <tr style={{ background: 'var(--sunk)', fontWeight: 700 }}>
                <td colSpan={2}>Community Intelligence subtotal</td>
                <td className="num code">
                  {stages.reduce((acc, s) => acc + Number(s.call_count || 0), 0)}
                </td>
                <td className="num code">{formatTok(ci.input_tokens)}</td>
                <td className="num code">{formatTok(ci.output_tokens)}</td>
                <td className="num code">
                  {ci.cached_tokens || ci.reasoning_tokens
                    ? `${formatTok(ci.cached_tokens)}c / ${formatTok(ci.reasoning_tokens)}r`
                    : '—'}
                </td>
                <td className="num code">{formatTok(ci.total_tokens)}</td>
                <td className="num code">
                  {ci.pricing_complete
                    ? formatUsd(ci.total_cost_usd)
                    : ciCostVal > 0
                      ? `${formatUsd(ciCostVal)}+`
                      : 'Unlisted'}
                </td>
              </tr>

              {/* Baseline Row */}
              <tr>
                <td>
                  <b>Baseline (Answer A)</b>
                </td>
                <td className="code">
                  {base.model_id
                    ? `${base.provider && base.provider !== 'none' ? `${base.provider} · ` : ''}${base.model_id}`
                    : compModel || '—'}
                </td>
                <td className="num code">{base.call_count ?? 0}</td>
                <td className="num code">{formatTok(base.input_tokens)}</td>
                <td className="num code">{formatTok(base.output_tokens)}</td>
                <td className="num code t-muted">
                  {base.cached_tokens || base.reasoning_tokens
                    ? `${formatTok(base.cached_tokens)}c / ${formatTok(base.reasoning_tokens)}r`
                    : '—'}
                </td>
                <td className="num code">
                  <b>{formatTok(base.total_tokens)}</b>
                </td>
                <td className="num code">
                  {baseCost.pricing_available ? formatUsd(baseCost.total_cost_usd) : 'Unlisted'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
