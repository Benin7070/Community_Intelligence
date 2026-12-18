import React, { useState, useEffect } from 'react';
import { Handle, Position } from '@xyflow/react';
import { API_BASE } from '../../config';
import { getAuthHeaders } from '../../utils/authHeaders';
import Icon from '../common/Icon';

export default function DataAcquisitionNode({ data, isConnectable }) {
  const [isLoading, setIsLoading] = useState(false);
  const [outputJson, setOutputJson] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isInfoOpen, setIsInfoOpen] = useState(false);
  const [sources, setSources] = useState([]);

  useEffect(() => {
    fetch(`${API_BASE}/testrig/m1-sources`, {
      headers: getAuthHeaders(),
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((d) => {
        if (d.sources) setSources(d.sources);
      })
      .catch((err) => console.error('Failed to load M1 sources:', err));
  }, []);

  const query = data.inputData?.query || '';

  const handleExecute = async () => {
    if (!query) {
      setErrorMsg('No query received from previous node.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const activeSourceIds = sources.filter((s) => s.active).map((s) => s.id);
      const response = await fetch(`${API_BASE}/testrig/acquire`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          query,
          active_sources: activeSourceIds,
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to acquire posts from backend.');
      }

      const finalOutput = await response.json();
      setOutputJson(finalOutput);
      data.onExecute?.(finalOutput);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to acquire posts from backend.');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleSource = (id) => {
    setSources((prev) => prev.map((s) => (s.id === id ? { ...s, active: !s.active } : s)));
  };

  return (
    <div className="paper node-rf is-lg">
      <Handle type="target" position={Position.Left} isConnectable={isConnectable} />

      <div className="node-rf-head">
        <div className="node-rf-title">
          <span className="node-tag">M1</span>
          <div>
            <div>Data acquisition</div>
            <div className="node-rf-sub">Live web retrieval</div>
          </div>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn-sm btn-quiet"
            onClick={() => {
              setIsInfoOpen((v) => !v);
              setIsEditOpen(false);
            }}
          >
            Info
          </button>
          <button
            type="button"
            className="btn btn-sm btn-quiet"
            onClick={() => {
              setIsEditOpen((v) => !v);
              setIsInfoOpen(false);
            }}
          >
            Sources
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleExecute}
            disabled={isLoading || !data.inputData}
          >
            {isLoading ? 'Fetching…' : 'Acquire'}
          </button>
        </div>
      </div>

      <div className="node-rf-body">
        <div className="row-wrap">
          {sources
            .filter((s) => s.active)
            .map((s) => (
              <span key={s.id} className="tag tag-pen">
                {s.name}
              </span>
            ))}
        </div>

        <div className="node-rf-row">
          <span className="t-xs t-dim">Input query</span>
          <span className={`status ${query ? 'status-ok' : 'status-idle'}`}>
            {query ? 'Ready' : 'Waiting'}
          </span>
        </div>

        <div className="node-rf-trunc">{query || 'No query connected'}</div>

        {errorMsg && <p className="node-rf-err">{errorMsg}</p>}

        {outputJson && (
          <pre className="node-rf-pre">{JSON.stringify(outputJson, null, 2)}</pre>
        )}
      </div>

      <Handle type="source" position={Position.Right} isConnectable={isConnectable} />

      {isEditOpen && (
        <div className="paper node-rf-pop">
          <div className="row-between" style={{ marginBottom: '10px' }}>
            <b className="t-small">Active sources</b>
            <button type="button" className="icon-btn" onClick={() => setIsEditOpen(false)} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
          <div className="stack-sm">
            {sources.map((s) => (
              <label key={s.id} className="node-rf-source-opt">
                <span>{s.name}</span>
                <input type="checkbox" checked={s.active} onChange={() => toggleSource(s.id)} />
              </label>
            ))}
          </div>
        </div>
      )}

      {isInfoOpen && (
        <div className="paper node-rf-pop">
          <div className="row-between" style={{ marginBottom: '8px' }}>
            <b className="t-small">M1 Data acquisition</b>
            <button type="button" className="icon-btn" onClick={() => setIsInfoOpen(false)} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
          <p className="t-xs t-muted">
            Formulates targeted search queries and fetches matching threads in parallel across the
            selected developer platforms.
          </p>
        </div>
      )}
    </div>
  );
}
