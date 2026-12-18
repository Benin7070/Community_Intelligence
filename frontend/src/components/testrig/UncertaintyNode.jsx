import React, { useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { API_BASE } from '../../config';
import { getAuthHeaders } from '../../utils/authHeaders';
import Icon from '../common/Icon';

export default function UncertaintyNode({ data, isConnectable }) {
  const [isLoading, setIsLoading] = useState(false);
  const [outputJson, setOutputJson] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [isInfoOpen, setIsInfoOpen] = useState(false);

  const handleExecute = async () => {
    if (!data.inputData) {
      setErrorMsg('Run M4 scoring first.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const response = await fetch(`${API_BASE}/testrig/uncertainty`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ m4_data: data.inputData }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to run abstention guard.');
      }

      const finalOutput = await response.json();
      setOutputJson(finalOutput);
      data.onExecute?.(finalOutput);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to run abstention guard.');
    } finally {
      setIsLoading(false);
    }
  };

  const guardClass =
    outputJson?.guard_action === 'HALT_PIPELINE'
      ? 'status-err'
      : outputJson?.guard_action === 'PROCEED_WITH_WARNING'
        ? 'status-warn'
        : 'status-ok';

  return (
    <div className="paper node-rf is-lg">
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} />

      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">M5</span>
          <div>
            <div>Uncertainty &amp; abstain</div>
            <div className="node-rf-sub">Calibration guardrail</div>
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
            {isLoading ? 'Checking…' : 'Check guard'}
          </button>
        </div>
      </div>

      <div className="node-rf-body">
        <div className="node-rf-row">
          <span className="t-xs t-dim">M4 reliability weights</span>
          <span className={`status ${data.inputData ? 'status-ok' : 'status-idle'}`}>
            {data.inputData ? 'Received' : 'Waiting'}
          </span>
        </div>

        {errorMsg && <p className="node-rf-err">{errorMsg}</p>}

        {outputJson && (
          <div className="node-rf-card">
            <div className="node-rf-row">
              <span className={`status ${guardClass}`}>
                {(outputJson.guard_action || 'OK').replace(/_/g, ' ')}
              </span>
              <span className="t-xs t-num">
                <b>{outputJson.bayesian_confidence ?? '—'}%</b>
              </span>
            </div>
            {outputJson.uncertainty_type && (
              <div className="t-xs">
                <b>Uncertainty:</b> {outputJson.uncertainty_type}
              </div>
            )}
            {outputJson.calibration_reason && (
              <p className="t-xs t-muted">{outputJson.calibration_reason}</p>
            )}
          </div>
        )}
      </div>

      <Handle type="source" position={Position.Right} isConnectable={isConnectable} />

      {isInfoOpen && (
        <div className="paper node-rf-pop">
          <div className="row-between" style={{ marginBottom: '8px' }}>
            <b className="t-small">M5 Abstention guard</b>
            <button type="button" className="icon-btn" onClick={() => setIsInfoOpen(false)} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
          <p className="t-xs t-muted">
            Evaluates epistemic sparsity vs aleatoric conflict and halts or flags the answer when
            empirical support falls below threshold.
          </p>
        </div>
      )}
    </div>
  );
}
