import React, { useState, useEffect } from 'react';
import { Handle, Position } from '@xyflow/react';

export default function OutputNode({ data, isConnectable }) {
  const [outputJson, setOutputJson] = useState(null);

  useEffect(() => {
    if (data.ciData || data.llmData) {
      setOutputJson(data.ciData || data.llmData);
    }
  }, [data.ciData, data.llmData]);

  return (
    <div className="paper node-rf is-md">
      <Handle
        type="target"
        position={Position.Left}
        id="ci-input"
        isConnectable={isConnectable}
        style={{ top: '34%' }}
      />
      <Handle
        type="target"
        position={Position.Left}
        id="llm-input"
        isConnectable={isConnectable}
        style={{ top: '72%' }}
      />

      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">Out</span>
          <div>
            <div>Console output</div>
            <div className="node-rf-sub">Final response payload</div>
          </div>
        </div>
      </div>

      <div className="node-rf-body">
        <div className="node-rf-row">
          <span className="t-xs t-dim">Payload</span>
          <span className={`status ${outputJson ? 'status-ok' : 'status-idle'}`}>
            {outputJson ? 'Ready' : 'Waiting'}
          </span>
        </div>

        {outputJson && (
          <div className="node-rf-card">
            <div className="t-xs t-dim">
              Source: <b>{outputJson._meta?.node || 'Community Intelligence pipeline'}</b>
            </div>
            {(outputJson.headline_answer || outputJson.response || outputJson.calibration_reason) && (
              <p className="t-xs">
                {(outputJson.headline_answer || outputJson.response || outputJson.calibration_reason).slice(0, 110)}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
