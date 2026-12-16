import React, { useState, useEffect } from 'react';
import { Handle, Position } from '@xyflow/react';

export default function StandardLLMNode({ data, isConnectable }) {
  const [status, setStatus] = useState('idle');

  useEffect(() => {
    if (!data.inputData) return undefined;
    setStatus('done');
    const t = setTimeout(() => {
      const out = {
        _meta: { node: 'Baseline LLM', status: 'completed' },
        query: data.inputData.query,
        response: 'Standard LLM baseline response routed around the community pipeline.',
      };
      data.onExecute?.(out);
    }, 350);
    return () => clearTimeout(t);
  }, [data.inputData, data.onExecute]);

  return (
    <div className="paper node-rf is-sm">
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} />

      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">LLM</span>
          <div>
            <div>Baseline model</div>
            <div className="node-rf-sub">Direct fallback branch</div>
          </div>
        </div>
      </div>

      <div className="node-rf-body">
        <div className="node-rf-row">
          <span className="t-xs t-dim">Branch state</span>
          <span className={`status ${status === 'done' ? 'status-ok' : 'status-idle'}`}>
            {status === 'done' ? 'Responded' : 'Idle'}
          </span>
        </div>
      </div>

      <Handle type="source" position={Position.Right} isConnectable={isConnectable} />
    </div>
  );
}
