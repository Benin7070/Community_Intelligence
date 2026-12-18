import React, { useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { API_BASE } from '../../config';
import { getAuthHeaders } from '../../utils/authHeaders';
import Icon from '../common/Icon';

export default function ClaimModelingNode({ data, isConnectable }) {
  const [isLoading, setIsLoading] = useState(false);
  const [outputJson, setOutputJson] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [isInfoOpen, setIsInfoOpen] = useState(false);

  const acquiredData = data.inputData?.acquired_data;

  const handleExecute = async () => {
    if (!acquiredData) {
      setErrorMsg('Acquire data in M1 first.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const response = await fetch(`${API_BASE}/testrig/model-claims`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ acquired_data: acquiredData }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to extract claims.');
      }
      const json = await response.json();
      setOutputJson(json);

      data.onExecute?.({
        type: 'claim_modeling_node',
        claims: json.claims,
      });
    } catch {
      setErrorMsg('Error executing claim extraction.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="paper node-rf is-lg">
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} />

      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">M2</span>
          <div>
            <div>Claim modeling</div>
            <div className="node-rf-sub">Extract assertions</div>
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
            disabled={isLoading || !acquiredData}
          >
            {isLoading ? 'Extracting…' : 'Extract'}
          </button>
        </div>
      </div>

      <div className="node-rf-body">
        <div className="node-rf-row">
          <span className="t-xs t-dim">Acquired posts</span>
          <span className={`status ${acquiredData ? 'status-ok' : 'status-idle'}`}>
            {acquiredData ? 'Received' : 'Waiting'}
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
            <b className="t-small">M2 Claim modeling</b>
            <button type="button" className="icon-btn" onClick={() => setIsInfoOpen(false)} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
          <p className="t-xs t-muted">
            Strips HTML/noise and parses titles plus short body snippets into discrete,
            post-indexed claims and framework tags.
          </p>
        </div>
      )}
    </div>
  );
}
