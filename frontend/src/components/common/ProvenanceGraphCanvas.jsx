import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { useTheme } from '../../context/ThemeContext';

const TYPE_ORDER = ['query', 'source', 'claim', 'evidence'];

function capitalizeType(t) {
  if (!t) return 'Node';
  return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
}

export default function ProvenanceGraphCanvas({
  graphData,
  compact = false,
  emptyText = 'Ask a question in the console to build the claim-source provenance graph.',
}) {
  const { theme } = useTheme();
  const canvasRef = useRef(null);
  const positionedRef = useRef([]);
  const [selectedId, setSelectedId] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);
  const [isOverNode, setIsOverNode] = useState(false);

  const palette = useMemo(() => {
    const cs = getComputedStyle(document.documentElement);
    const read = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    return {
      sheet: read('--sheet', '#FDFDFC'),
      ink: read('--ink', '#14203F'),
      ink2: read('--ink-2', '#46536F'),
      line: read('--line', '#C9D4E3'),
      lineStrong: read('--line-strong', '#9DAEC6'),
      pen: read('--pen', '#2347D5'),
      penWash: read('--pen-wash', '#E4EAFB'),
      mark: read('--mark', '#FFE53B'),
      red: read('--red', '#C4301F'),
    };
  }, [theme]);

  const activeFocusId = hoveredId || selectedId;

  const drawGraph = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, rect.width);
    const height = Math.max(compact ? 360 : 440, rect.height);
    const dpr = window.devicePixelRatio || 1;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const nodes = graphData?.nodes || [];
    const edges = graphData?.edges || [];

    if (nodes.length === 0) {
      positionedRef.current = [];
      ctx.fillStyle = palette.ink2;
      ctx.font = '500 14px Archivo, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(emptyText, width / 2, height / 2);
      return;
    }

    const colX = {
      query: width * 0.13,
      source: width * 0.37,
      claim: width * 0.63,
      evidence: width * 0.87,
    };

    const grouped = { query: [], source: [], claim: [], evidence: [], other: [] };
    nodes.forEach((n) => {
      if (TYPE_ORDER.includes(n.type)) grouped[n.type].push({ ...n });
      else grouped.other.push({ ...n });
    });

    const positioned = [];
    const placeGroup = (arr, x) => {
      arr.forEach((n, i) => {
        const y =
          arr.length === 1
            ? height * 0.5
            : height * 0.16 + (i * (height * 0.68)) / Math.max(1, arr.length - 1);
        positioned.push({ ...n, _x: x, _y: y });
      });
    };

    placeGroup(grouped.query, colX.query);
    placeGroup(grouped.source, colX.source);
    placeGroup(grouped.claim, colX.claim);
    placeGroup(grouped.evidence, colX.evidence);
    placeGroup(grouped.other, colX.source);

    positionedRef.current = positioned;
    const byId = new Map(positioned.map((n) => [n.id, n]));

    // Track nodes adjacent to active hover/selection
    const connectedIds = new Set();
    if (activeFocusId) {
      connectedIds.add(activeFocusId);
      edges.forEach((edge) => {
        if (edge.source === activeFocusId) connectedIds.add(edge.target);
        if (edge.target === activeFocusId) connectedIds.add(edge.source);
      });
    }

    // Column labels
    ctx.fillStyle = palette.ink2;
    ctx.font = '600 11px Archivo, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Query', colX.query, 24);
    ctx.fillText('Sources', colX.source, 24);
    ctx.fillText('Claims', colX.claim, 24);
    ctx.fillText('Evidence', colX.evidence, 24);

    // Draw edges with focus highlighting
    edges.forEach((edge) => {
      const src = byId.get(edge.source);
      const tgt = byId.get(edge.target);
      if (!src || !tgt) return;

      const isConflict = edge.label === 'contradicts';
      const touchesFocus =
        activeFocusId && (edge.source === activeFocusId || edge.target === activeFocusId);

      ctx.save();
      if (activeFocusId && !touchesFocus) {
        ctx.globalAlpha = 0.25;
      }

      ctx.beginPath();
      ctx.moveTo(src._x, src._y);
      ctx.lineTo(tgt._x, tgt._y);
      ctx.strokeStyle = isConflict
        ? palette.red
        : touchesFocus
          ? palette.pen
          : palette.lineStrong;
      ctx.lineWidth = touchesFocus ? 2.25 : 1.5;
      ctx.setLineDash(isConflict ? [4, 3] : []);
      ctx.stroke();
      ctx.setLineDash([]);

      if (edge.label && (!activeFocusId || touchesFocus)) {
        const midX = (src._x + tgt._x) / 2;
        const midY = (src._y + tgt._y) / 2 - 5;
        ctx.fillStyle = isConflict ? palette.red : touchesFocus ? palette.pen : palette.ink2;
        ctx.font = '500 10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(edge.label, midX, midY);
      }
      ctx.restore();
    });

    // Draw paper nodes
    positioned.forEach((node) => {
      const r = node.type === 'query' ? 18 : 13;
      const isSelected = selectedId === node.id;
      const isHovered = hoveredId === node.id;
      const dimmed = activeFocusId && !connectedIds.has(node.id);

      ctx.save();
      if (dimmed) ctx.globalAlpha = 0.35;

      ctx.beginPath();
      ctx.arc(node._x, node._y, r, 0, Math.PI * 2);

      if (node.type === 'query') ctx.fillStyle = palette.mark;
      else if (node.type === 'evidence') ctx.fillStyle = palette.penWash;
      else ctx.fillStyle = palette.sheet;

      ctx.fill();
      ctx.strokeStyle = isSelected || isHovered ? palette.pen : palette.ink;
      ctx.lineWidth = isSelected ? 3 : isHovered ? 2.5 : 1.75;
      ctx.stroke();

      ctx.fillStyle = palette.ink;
      ctx.font = `${isSelected || isHovered ? '700' : '600'} 11px Archivo, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      const label = (node.label || node.id || '').slice(0, 22);
      ctx.fillText(label, node._x, node._y + r + 15);
      ctx.restore();
    });
  }, [graphData, palette, compact, emptyText, activeFocusId, selectedId, hoveredId]);

  useEffect(() => {
    drawGraph();
    window.addEventListener('resize', drawGraph);
    return () => window.removeEventListener('resize', drawGraph);
  }, [drawGraph]);

  const findHitNode = (e) => {
    const canvas = canvasRef.current;
    if (!canvas || positionedRef.current.length === 0) return null;
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    return (
      positionedRef.current.find(
        (n) => Math.hypot(n._x - clickX, n._y - clickY) <= 22
      ) || null
    );
  };

  const handleMouseMove = (e) => {
    const hit = findHitNode(e);
    setHoveredId(hit ? hit.id : null);
    setIsOverNode(Boolean(hit));
  };

  const handleMouseLeave = () => {
    setHoveredId(null);
    setIsOverNode(false);
  };

  const handleClick = (e) => {
    const hit = findHitNode(e);
    setSelectedId(hit ? hit.id : null);
  };

  const selectedNode = useMemo(() => {
    if (!graphData?.nodes) return null;
    return graphData.nodes.find((n) => n.id === selectedId) || null;
  }, [graphData, selectedId]);

  return (
    <div className="prov-grid">
      <div className="paper" style={{ overflow: 'hidden' }}>
        <div className={`prov-canvas-wrap ${compact ? 'is-compact' : ''}`}>
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            onClick={handleClick}
            style={{ cursor: isOverNode ? 'pointer' : 'default' }}
          />
        </div>
        <div className="prov-legend">
          <span>
            <i className="prov-dot prov-dot-query" />
            Query root
          </span>
          <span>
            <i className="prov-dot prov-dot-node" />
            Source / Claim node
          </span>
          <span>
            <i className="prov-dot prov-dot-evid" />
            Evidence node
          </span>
          <span>
            <i className="prov-dot prov-dot-err" />
            Contradicts edge
          </span>
        </div>
      </div>

      <aside className="paper sheet-pad" aria-label="Node inspector">
        <h2 className="t-head">Node inspector</h2>
        <p className="t-small t-muted">
          Hover a node to trace its links, or click to inspect platform, weight, and details.
        </p>

        <hr className="rule" style={{ margin: '14px 0' }} />

        {selectedNode ? (
          <div className="stack-md">
            <div>
              <div className="t-xs t-dim">Label</div>
              <div style={{ fontWeight: 600, marginTop: '2px' }}>
                {selectedNode.label || selectedNode.id}
              </div>
            </div>
            <div className="row-wrap">
              <span className="tag tag-ink">{capitalizeType(selectedNode.type)}</span>
              {selectedNode.platform && <span className="tag tag-pen">{selectedNode.platform}</span>}
            </div>
            <div>
              <div className="t-xs t-dim">Node ID</div>
              <div className="code t-small">{selectedNode.id}</div>
            </div>
            {selectedNode.credibility != null && (
              <div>
                <div className="t-xs t-dim">Credibility weight</div>
                <div className="t-num" style={{ fontWeight: 700 }}>
                  {Number(selectedNode.credibility).toFixed(3)}
                </div>
              </div>
            )}
            <div>
              <div className="t-xs t-dim">Details</div>
              <p className="t-small" style={{ lineHeight: 1.5, marginTop: '2px' }}>
                {selectedNode.details || 'Recorded lineage node in Layer 4 provenance graph.'}
              </p>
            </div>
          </div>
        ) : (
          <p className="t-small t-muted">
            {graphData?.nodes?.length
              ? `${graphData.nodes.length} nodes and ${graphData.edges?.length || 0} edges loaded. Click a node to inspect.`
              : 'No graph data loaded.'}
          </p>
        )}
      </aside>
    </div>
  );
}
