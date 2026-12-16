import React from 'react';

export default function ConflictsCalibrationPanel({ data }) {
  if (!data) return null;

  const conflictSummary = data.conflict_summary || {};
  const primaryCluster =
    (data.consensus_clusters && data.consensus_clusters[0]) || null;
  const hasCluster = Boolean(primaryCluster);
  const uncertainty = primaryCluster?.uncertainty || {};

  const consensusPct = Math.round(
    Number(conflictSummary.consensus_rate ?? primaryCluster?.confidence_score ?? 0) * 100
  );
  const epistemic = Number(uncertainty.epistemic_uncertainty ?? 0);
  const aleatoric = Number(uncertainty.aleatoric_uncertainty ?? 0);
  const abstained = Boolean(uncertainty.abstention_flag || primaryCluster?.status === 'abstain');
  const confidenceScore = Number(uncertainty.confidence_score ?? primaryCluster?.confidence_score ?? 0);

  const evidenceList = primaryCluster?.evidence || [];
  const claimsList = primaryCluster?.claims || [];
  const viewpoints = conflictSummary.competing_viewpoints || [];

  const guardStatusClass = !hasCluster
    ? 'status-idle'
    : abstained
      ? 'status-err'
      : confidenceScore >= 0.4
        ? 'status-ok'
        : 'status-warn';
  const guardLabel = !hasCluster
    ? 'Uncalibrated'
    : abstained
      ? 'Abstained'
      : confidenceScore >= 0.4
        ? 'Cleared'
        : 'Low confidence';

  return (
    <div className="stack-lg">
      <div className="paper sheet-pad">
        <p className="summary">
          {hasCluster ? (
            <>
              Consensus agreement stands at <b>{consensusPct}%</b> across {evidenceList.length}{' '}
              {evidenceList.length === 1 ? 'piece' : 'pieces'} of evaluated evidence
              {conflictSummary.conflict_detected ? ' with competing viewpoints flagged.' : '.'}
            </>
          ) : (
            <>
              No evidence cluster calibration was recorded for this response (Standard LLM mode or
              pre-calibration turn).
            </>
          )}
        </p>

        <div className="conflict-split" style={{ marginTop: '24px' }}>
          <div className="stack-md">
            <div className="stack-sm">
              <div className="row-between">
                <span className="t-sub">Consensus agreement</span>
                <b className="t-num">{consensusPct}%</b>
              </div>
              <div
                className="ruler"
                style={{ '--v': consensusPct }}
                role="img"
                aria-label={`Consensus agreement ${consensusPct}%`}
              >
                <div className="ruler-track"><i className="ruler-mark" /></div>
                <div className="ruler-scale"><span>0</span><span>50</span><span>100</span></div>
              </div>
            </div>

            <div className="gate-row">
              <div>
                <div className="t-sub">Abstention guardrail</div>
                <p className="t-small t-muted">
                  {uncertainty.abstention_reason ||
                    'Minimum confidence threshold is 0.40 before asserting an answer.'}
                </p>
              </div>
              <span className={`status ${guardStatusClass}`}>{guardLabel}</span>
            </div>
          </div>

          <div className="stack-sm">
            <div className="gate-row">
              <div>
                <div className="t-sub">Epistemic uncertainty</div>
                <p className="t-small t-muted">Due to limited or sparse independent evidence.</p>
              </div>
              <span className="code t-num" style={{ fontWeight: 700 }}>{epistemic.toFixed(3)}</span>
            </div>

            <div className="gate-row">
              <div>
                <div className="t-sub">Aleatoric uncertainty</div>
                <p className="t-small t-muted">Due to genuine conflict or platform version variance.</p>
              </div>
              <span className="code t-num" style={{ fontWeight: 700 }}>{aleatoric.toFixed(3)}</span>
            </div>

            <div className="gate-row">
              <div>
                <div className="t-sub">Calibration method</div>
                <p className="t-small t-muted">
                  {uncertainty.calibration_method || 'Bayesian Evidence Update'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {viewpoints.length > 0 && (
          <div className="stack-sm" style={{ marginTop: '20px' }}>
            <div className="t-xs t-dim" style={{ fontWeight: 600 }}>Competing viewpoints detected</div>
            {viewpoints.map((vp, idx) => (
              <div key={idx} className="claim-quote">
                {vp}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="paper">
        <div className="sheet-pad" style={{ paddingBottom: '14px' }}>
          <h2 className="t-head">Evidence relationships &amp; weights</h2>
          <p className="t-small t-muted">
            Per-claim relationship classification, credibility weighting, and MinHash independence score.
          </p>
        </div>

        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Claim</th>
                <th>Platform</th>
                <th>Relationship</th>
                <th className="num">Credibility</th>
                <th className="num">Independence</th>
                <th>Resolution</th>
              </tr>
            </thead>
            <tbody>
              {evidenceList.length === 0 ? (
                <tr className="tbl-empty">
                  <td colSpan={6}>No per-claim conflict weights returned for this turn.</td>
                </tr>
              ) : (
                evidenceList.map((ev, idx) => {
                  const claim = claimsList.find((c) => c.claim_id === ev.claim_id) || {};
                  const relClass =
                    ev.relationship === 'contradicts'
                      ? 'status-err'
                      : ev.relationship === 'qualifies'
                        ? 'status-warn'
                        : 'status-ok';
                  return (
                    <tr key={ev.evidence_id || idx}>
                      <td className="wrap" style={{ maxWidth: '420px' }}>
                        {claim.text || ev.content || ev.claim_id}
                      </td>
                      <td><span className="tag">{ev.platform}</span></td>
                      <td>
                        <span className={`status ${relClass}`}>
                          {ev.relationship || 'supports'}
                        </span>
                      </td>
                      <td className="num code">{Number(ev.credibility_weight ?? 1).toFixed(3)}</td>
                      <td className="num code">{Number(ev.independence_score ?? 1).toFixed(2)}</td>
                      <td className="t-small t-muted">
                        {conflictSummary.resolution_strategy || 'Contextual qualification'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
