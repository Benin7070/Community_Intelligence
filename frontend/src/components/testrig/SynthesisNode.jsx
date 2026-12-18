import React, { useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { API_BASE } from '../../config';
import { getAuthHeaders } from '../../utils/authHeaders';
import Icon from '../common/Icon';

export default function SynthesisNode({ data, isConnectable }) {
  const [isLoading, setIsLoading] = useState(false);
  const [outputJson, setOutputJson] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [isInfoOpen, setIsInfoOpen] = useState(false);

  const handleExecute = async () => {
    if (!data.inputData) {
      setErrorMsg('Extract claims in M2 first.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const response = await fetch(`${API_BASE}/testrig/synthesize`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ claims_data: data.inputData }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to cluster claims.');
      }

      const finalOutput = await response.json();
      setOutputJson(finalOutput);
      data.onExecute?.(finalOutput);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to cluster claims.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="paper node-rf is-lg">
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} />

      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">M3</span>
          <div>
            <div>Evidence assessment</div>
            <div className="node-rf-sub">Cluster supporting claims</div>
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
            disabled={isLoading || !data.inputData}
          >
            {isLoading ? 'Clustering…' : 'Cluster'}
          </button>
        </div>
      </div>

      <div className="node-rf-body">
        <div className="node-rf-row">
          <span className="t-xs t-dim">Input claims</span>
          <span className={`status ${data.inputData ? 'status-ok' : 'status-idle'}`}>
            {data.inputData ? 'Connected' : 'Waiting'}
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
            <b className="t-small">M3 Evidence assessment</b>
            <button type="button" className="icon-btn" onClick={() => setIsInfoOpen(false)} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
          <p className="t-xs t-muted">
            Groups semantically equivalent claims from M2 into distinct argument clusters with
            supporting post IDs so M4 can score their reliability deterministically.
          </p>
        </div>
      )}
    </div>
  );
}
