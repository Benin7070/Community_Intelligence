import React, { useState } from 'react';
import { Handle, Position } from '@xyflow/react';

export default function TextInputNode({ data }) {
  const [inputText, setInputText] = useState('');
  const [outputJson, setOutputJson] = useState(null);

  const handleExecute = () => {
    const output = {
      type: 'input_node',
      timestamp: new Date().toISOString(),
      data: { text: inputText },
    };
    setOutputJson(output);
    data.onExecute?.(output);
  };

  return (
    <div className="paper node-rf">
      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">In</span>
          <div>
            <div>Question prompt</div>
            <div className="node-rf-sub">Manual trigger</div>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={handleExecute}
          disabled={!inputText.trim()}
        >
          Run
        </button>
      </div>

      <div className="node-rf-body">
        <label htmlFor="rig-input-text" className="t-xs t-dim" style={{ fontWeight: 600 }}>
          Input query
        </label>
        <textarea
          id="rig-input-text"
          className="textarea node-rf-textarea"
          placeholder="Enter a technical question to pass downstream…"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
        />

        {outputJson && (
          <pre className="node-rf-pre">{JSON.stringify(outputJson, null, 2)}</pre>
        )}
      </div>

      <Handle type="source" position={Position.Right} />
    </div>
  );
}
