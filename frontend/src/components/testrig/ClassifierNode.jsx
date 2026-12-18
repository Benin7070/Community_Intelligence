import React, { useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { API_BASE } from '../../config';
import { getAuthHeaders } from '../../utils/authHeaders';

export default function ClassifierNode({ data }) {
  const [outputJson, setOutputJson] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleExecute = async () => {
    const inputData = data.inputData;
    if (!inputData?.data?.text) {
      setOutputJson({ error: 'Run the Question prompt node first.' });
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/testrig/classify`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ query: inputData.data.text }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Classification request failed.');
      }

      const result = await res.json();
      const finalOutput = {
        type: 'classifier_node',
        timestamp: new Date().toISOString(),
        routing: {
          destination: result.destination,
          confidence: result.confidence,
          probabilities: result.probabilities,
          prediction_raw: result.prediction_raw,
        },
        payload: inputData.data,
        destination: result.destination,
        query: inputData.data.text,
      };

      setOutputJson(finalOutput);
      data.onExecute?.(finalOutput);
    } catch (err) {
      setOutputJson({ error: err.message });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="paper node-rf">
      <Handle type="target" position={Position.Left} />

      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">Q</span>
          <div>
            <div>Heuristic classifier</div>
            <div className="node-rf-sub">TF-IDF + Naive Bayes</div>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={handleExecute}
          disabled={isLoading || !data.inputData}
        >
          {isLoading ? 'Running…' : 'Classify'}
        </button>
      </div>

      <div className="node-rf-body">
        <div className="node-rf-row">
          <span className="t-xs t-dim">Input</span>
          <span className={`status ${data.inputData ? 'status-ok' : 'status-idle'}`}>
            {data.inputData ? 'Ready' : 'Waiting'}
          </span>
        </div>

        <div className="node-rf-trunc">
          {data.inputData?.data?.text || 'No prompt connected'}
        </div>

        {outputJson && (
          <pre className="node-rf-pre">{JSON.stringify(outputJson, null, 2)}</pre>
        )}
      </div>

      <Handle type="source" position={Position.Right} />
    </div>
  );
}
