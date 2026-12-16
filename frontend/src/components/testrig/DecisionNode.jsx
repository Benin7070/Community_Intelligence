import React, { useState, useEffect } from 'react';
import { Handle, Position } from '@xyflow/react';

export default function DecisionNode({ id, data, isConnectable }) {
  const [activePath, setActivePath] = useState(null);

  const [rule, setRule] = useState(() => {
    try {
      const saved = localStorage.getItem(`decisionNodeRule_${id}`);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (rule) {
      localStorage.setItem(`decisionNodeRule_${id}`, JSON.stringify(rule));
    }
  }, [rule, id]);

  useEffect(() => {
    if (data.inputData && rule) {
      const isTrue = data.inputData[rule.key] === rule.value;
      const path = isTrue ? 'TRUE' : 'FALSE';
      const t = setTimeout(() => {
        setActivePath(path);
        data.onExecute?.(data.inputData, path);
      }, 300);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [data.inputData, rule, data]);

  const handleSetRule = (key, value) => {
    setRule({ key, value });
    setActivePath(null);
  };

  return (
    <div className="paper node-rf is-sm is-decision">
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} />

      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">If</span>
          <div>
            <div>Router rule</div>
            <div className="node-rf-sub">Deployable condition</div>
          </div>
        </div>
      </div>

      <div className="node-rf-body">
        <div className="node-rf-trunc" style={{ fontFamily: 'var(--f-ui)' }}>
          {rule ? (
            <>
              If <b>{rule.key}</b> === <b>{String(rule.value)}</b>
            </>
          ) : (
            <span className="t-dim">No rule picked yet</span>
          )}
        </div>

        {!data.inputData ? (
          <p className="t-xs t-dim">Run Classifier to inspect fields and pick a TRUE condition.</p>
        ) : (
          <div className="stack-xs">
            <div className="t-xs t-dim">Click a field to set TRUE rule:</div>
            {Object.entries(data.inputData).map(([k, v]) => {
              if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') {
                return null;
              }
              const selected = rule && rule.key === k && rule.value === v;
              return (
                <button
                  key={k}
                  type="button"
                  className={`node-rf-rule-btn ${selected ? 'is-active' : ''}`}
                  onClick={() => handleSetRule(k, v)}
                >
                  <b>{k}</b>
                  <span className="code">{String(v)}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="stack-xs">
          <div className="node-rf-row">
            <span>TRUE branch</span>
            <span className={`status ${activePath === 'TRUE' ? 'status-ok' : 'status-idle'}`}>
              {activePath === 'TRUE' ? 'Matched' : 'Idle'}
            </span>
          </div>
          <div className="node-rf-row">
            <span>FALSE branch</span>
            <span className={`status ${activePath === 'FALSE' ? 'status-warn' : 'status-idle'}`}>
              {activePath === 'FALSE' ? 'Fallback' : 'Idle'}
            </span>
          </div>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        id="TRUE"
        isConnectable={isConnectable}
        style={{ top: '76%' }}
      />
      <Handle
        type="source"
        position={Position.Right}
        id="FALSE"
        isConnectable={isConnectable}
        style={{ top: '89%' }}
      />
    </div>
  );
}
