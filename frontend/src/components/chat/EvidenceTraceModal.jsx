import React, { useState, useEffect, useRef } from 'react';
import Icon from '../common/Icon';
import ConflictsCalibrationPanel from '../common/ConflictsCalibrationPanel';
import ProvenanceGraphCanvas from '../common/ProvenanceGraphCanvas';
import TokenBreakdownPanel from '../common/TokenBreakdownPanel';

export default function EvidenceTraceModal({ open, onClose, data, query, initialTab = 'calibration' }) {
  const dlgRef = useRef(null);
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setTab(initialTab || 'calibration');
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open, initialTab]);

  if (!data) {
    return <dialog ref={dlgRef} className="dlg dlg-wide" />;
  }

  const routing = data.routing || {};
  const sourcesSummary = data.sources_summary || {};
  const sourceEntries = Object.entries(sourcesSummary);
  const totalPosts = sourceEntries.reduce((sum, [, n]) => sum + Number(n || 0), 0);

  return (
    <dialog
      ref={dlgRef}
      className="dlg dlg-wide"
      aria-labelledby="dlg-trace-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dlgRef.current) onClose();
      }}
    >
      <div className="dlg-head">
        <div>
          <h2 className="t-head" id="dlg-trace-title">Evidence &amp; calibration trace</h2>
          <p className="t-small t-muted" style={{ marginTop: '2px' }}>
            {query}
          </p>
        </div>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>

      <div className="trace-tabs">
        <div className="seg" role="tablist" aria-label="Trace sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'calibration'}
            aria-pressed={tab === 'calibration'}
            onClick={() => setTab('calibration')}
          >
            Calibration &amp; conflicts
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'provenance'}
            aria-pressed={tab === 'provenance'}
            onClick={() => setTab('provenance')}
          >
            Provenance graph
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'sources'}
            aria-pressed={tab === 'sources'}
            onClick={() => setTab('sources')}
          >
            Sources &amp; routing
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'tokens'}
            aria-pressed={tab === 'tokens'}
            onClick={() => setTab('tokens')}
          >
            Tokens &amp; cost
          </button>
        </div>

        <span className="t-xs t-dim">
          {totalPosts} indexed {totalPosts === 1 ? 'post' : 'posts'} ·{' '}
          {data.provenance_graph?.nodes?.length || 0} lineage nodes
        </span>
      </div>

      <div className="dlg-body">
        {tab === 'calibration' && <ConflictsCalibrationPanel data={data} />}

        {tab === 'provenance' && (
          <ProvenanceGraphCanvas
            graphData={data.provenance_graph}
            compact
            emptyText="No provenance graph nodes were recorded for this turn."
          />
        )}

        {tab === 'sources' && (
          <div className="trace-panel">
            <div className="trace-routing">
              <div className="row-wrap">
                {routing.intent && <span className="tag tag-mark">Intent: {routing.intent}</span>}
                {routing.domain && <span className="tag tag-pen">{routing.domain}</span>}
                {routing.confidence != null && (
                  <span className="tag">
                    Router confidence: {Math.round(Number(routing.confidence) * 100)}%
                  </span>
                )}
              </div>
              {routing.rationale && (
                <p className="t-small">{routing.rationale}</p>
              )}
              {routing.detected_entities?.length > 0 && (
                <div className="row-wrap">
                  <span className="t-xs t-dim">Entities:</span>
                  {routing.detected_entities.map((ent, idx) => (
                    <span key={idx} className="tag code">{ent}</span>
                  ))}
                </div>
              )}
            </div>

            <div className="paper paper-flat">
              <div className="sheet-pad" style={{ paddingBottom: '14px' }}>
                <h3 className="t-sub">Retrieved thread counts</h3>
                <p className="t-small t-muted">
                  Platforms queried during Layer 3 community evidence acquisition.
                </p>
              </div>
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Platform</th>
                      <th className="num">Threads retrieved</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sourceEntries.length === 0 ? (
                      <tr className="tbl-empty">
                        <td colSpan={2}>No source breakdown was stored for this response.</td>
                      </tr>
                    ) : (
                      sourceEntries.map(([plat, count]) => (
                        <tr key={plat}>
                          <td><b>{plat}</b></td>
                          <td className="num code">{count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'tokens' && (
          <TokenBreakdownPanel
            tokenBreakdown={data.token_breakdown}
            ciTokens={data.ci_token_usage}
            compTokens={data.competitor_token_usage}
            compModel={data.competitor_model}
          />
        )}
      </div>

      <div className="dlg-foot">
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}
