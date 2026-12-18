import React, { useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { API_BASE } from '../../config';
import { getAuthHeaders } from '../../utils/authHeaders';
import Icon from '../common/Icon';

export default function ReliabilityNode({ data, isConnectable }) {
  const [isLoading, setIsLoading] = useState(false);
  const [outputJson, setOutputJson] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [isInfoOpen, setIsInfoOpen] = useState(false);

  const handleExecute = async () => {
    if (!data.m1Data || !data.m3Data) {
      setErrorMsg('Requires both M1 raw posts and M3 clusters.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const response = await fetch(`${API_BASE}/testrig/reliability`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          clusters_data: data.m3Data,
          acquired_data: data.m1Data,
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to calculate reliability.');
      }

      const finalOutput = await response.json();
      setOutputJson(finalOutput);
      data.onExecute?.(finalOutput);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to calculate reliability.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="paper node-rf is-xl">
      <Handle
        type="target"
        position={Position.Left}
        id="m1-input"
        isConnectable={isConnectable}
        style={{ top: '34%' }}
      />
      <Handle
        type="target"
        position={Position.Left}
        id="m3-input"
        isConnectable={isConnectable}
        style={{ top: '72%' }}
      />

      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">M4</span>
          <div>
            <div>Reliability &amp; signals</div>
            <div className="node-rf-sub">Credibility scoring</div>
          </div>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn btn-sm btn-quiet" onClick={() => setIsInfoOpen((v) => !v)}>
            Info
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleExecute}
            disabled={isLoading || !data.m1Data || !data.m3Data}
          >
            {isLoading ? 'Scoring…' : 'Score'}
          </button>
        </div>
      </div>

      <div className="node-rf-body">
        <div className="node-rf-row">
          <span className="t-xs t-dim">M1 raw metadata</span>
          <span className={`status ${data.m1Data ? 'status-ok' : 'status-idle'}`}>
            {data.m1Data ? 'Connected' : 'Waiting'}
          </span>
        </div>
        <div className="node-rf-row">
          <span className="t-xs t-dim">M3 claim clusters</span>
          <span className={`status ${data.m3Data ? 'status-ok' : 'status-idle'}`}>
            {data.m3Data ? 'Connected' : 'Waiting'}
          </span>
        </div>

        {errorMsg && <p className="node-rf-err">{errorMsg}</p>}

        {outputJson && (
          <pre className="node-rf-pre">{JSON.stringify(outputJson, null, 2)}</pre>
        )}
      </div>

      <Handle type="source" position={Position.Right} isConnectable={isConnectable} />

      {isInfoOpen && (
        <div className="paper node-rf-pop">
          <div className="row-between" style={{ marginBottom: '8px' }}>
            <b className="t-small">M4 Reliability math</b>
            <button type="button" className="icon-btn" onClick={() => setIsInfoOpen(false)} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
          <p className="t-xs t-muted">
            Deterministic scoring without LLM guesswork: joins M3 clusters with M1 votes,
            author reputation, and recency decay to compute claim confidence weights.
          </p>
        </div>
      )}
    </div>
  );
}
