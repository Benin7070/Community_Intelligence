import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  ReactFlow,
  Controls,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
} from '@xyflow/react';
import TextInputNode from '../components/testrig/TextInputNode';
import ClassifierNode from '../components/testrig/ClassifierNode';
import DataAcquisitionNode from '../components/testrig/DataAcquisitionNode';
import DecisionNode from '../components/testrig/DecisionNode';
import ClaimModelingNode from '../components/testrig/ClaimModelingNode';
import SynthesisNode from '../components/testrig/SynthesisNode';
import ReliabilityNode from '../components/testrig/ReliabilityNode';
import UncertaintyNode from '../components/testrig/UncertaintyNode';
import StandardLLMNode from '../components/testrig/StandardLLMNode';
import OutputNode from '../components/testrig/OutputNode';
import Icon from '../components/common/Icon';
import { useTheme } from '../context/ThemeContext';
import { API_BASE } from '../config';

const nodeTypes = {
  textInput: TextInputNode,
  classifier: ClassifierNode,
  dataAcquisition: DataAcquisitionNode,
  decision: DecisionNode,
  claimNode: ClaimModelingNode,
  synthesis: SynthesisNode,
  reliability: ReliabilityNode,
  uncertainty: UncertaintyNode,
  standardLLM: StandardLLMNode,
  output: OutputNode,
};

const initialNodes = [
  { id: 'node-1', type: 'textInput', position: { x: 40, y: 160 }, data: { onExecute: null } },
  { id: 'node-2', type: 'classifier', position: { x: 440, y: 160 }, data: { inputData: null, onExecute: null } },
  { id: 'node-router', type: 'decision', position: { x: 850, y: 160 }, data: { inputData: null, onExecute: null } },
  { id: 'node-3', type: 'dataAcquisition', position: { x: 1250, y: 60 }, data: { inputData: null, onExecute: null } },
  { id: 'node-4', type: 'claimNode', position: { x: 1700, y: 60 }, data: { inputData: null, onExecute: null } },
  { id: 'node-5', type: 'synthesis', position: { x: 2180, y: 60 }, data: { inputData: null, onExecute: null } },
  { id: 'node-6', type: 'reliability', position: { x: 2630, y: 140 }, data: { m1Data: null, m3Data: null, onExecute: null } },
  { id: 'node-7', type: 'uncertainty', position: { x: 3110, y: 140 }, data: { inputData: null, onExecute: null } },
  { id: 'node-llm', type: 'standardLLM', position: { x: 1250, y: 420 }, data: { inputData: null, onExecute: null } },
  { id: 'node-output', type: 'output', position: { x: 3560, y: 240 }, data: { ciData: null, llmData: null } },
];

const edgeStyleDefault = { stroke: 'var(--line-strong)', strokeWidth: 1.75 };
const edgeStyleActive = { stroke: 'var(--pen)', strokeWidth: 2 };

const initialEdges = [
  { id: 'e1-2', source: 'node-1', target: 'node-2', type: 'smoothstep', style: edgeStyleActive },
  { id: 'e2-r', source: 'node-2', target: 'node-router', type: 'smoothstep', style: edgeStyleActive },
  { id: 'er-3', source: 'node-router', sourceHandle: 'TRUE', target: 'node-3', type: 'smoothstep', style: edgeStyleActive },
  { id: 'er-llm', source: 'node-router', sourceHandle: 'FALSE', target: 'node-llm', type: 'smoothstep', style: edgeStyleDefault },
  { id: 'e3-4', source: 'node-3', target: 'node-4', type: 'smoothstep', style: edgeStyleActive },
  { id: 'e4-5', source: 'node-4', target: 'node-5', type: 'smoothstep', style: edgeStyleActive },
  { id: 'e3-6', source: 'node-3', target: 'node-6', targetHandle: 'm1-input', type: 'smoothstep', style: edgeStyleDefault },
  { id: 'e5-6', source: 'node-5', target: 'node-6', targetHandle: 'm3-input', type: 'smoothstep', style: edgeStyleActive },
  { id: 'e6-7', source: 'node-6', target: 'node-7', type: 'smoothstep', style: edgeStyleActive },
  { id: 'e7-out', source: 'node-7', target: 'node-output', targetHandle: 'ci-input', type: 'smoothstep', style: edgeStyleActive },
  { id: 'ellm-out', source: 'node-llm', target: 'node-output', targetHandle: 'llm-input', type: 'smoothstep', style: edgeStyleDefault },
];

export default function AdminTestRigView() {
  const { theme, showToast } = useTheme();
  const [nodes, setNodes] = useState(initialNodes);
  const [edges, setEdges] = useState(initialEdges);
  const [isDeploying, setIsDeploying] = useState(false);
  const [showDeployDlg, setShowDeployDlg] = useState(false);
  const [storedRule, setStoredRule] = useState(null);
  const deployDlgRef = useRef(null);

  const onNodesChange = useCallback(
    (changes) => setNodes((nds) => applyNodeChanges(changes, nds)),
    []
  );
  const onEdgesChange = useCallback(
    (changes) => setEdges((eds) => applyEdgeChanges(changes, eds)),
    []
  );
  const onConnect = useCallback(
    (params) =>
      setEdges((eds) =>
        addEdge({ ...params, type: 'smoothstep', style: edgeStyleActive }, eds)
      ),
    []
  );

  const handleExecuteNode1 = useCallback((output) => {
    setEdges((currentEdges) => {
      const connectedEdges = currentEdges.filter((e) => e.source === 'node-1');
      if (connectedEdges.length > 0) {
        setNodes((nds) =>
          nds.map((node) => {
            if (connectedEdges.some((e) => e.target === node.id)) {
              return { ...node, data: { ...node.data, inputData: output } };
            }
            if (node.id === 'node-7') {
              return { ...node, data: { ...node.data, query: output.data?.text || output.query } };
            }
            return node;
          })
        );
      }
      return currentEdges;
    });
  }, []);

  const handleExecuteNode2 = useCallback((output) => {
    setEdges((currentEdges) => {
      const connectedEdges = currentEdges.filter((e) => e.source === 'node-2');
      if (connectedEdges.length > 0) {
        setNodes((nds) =>
          nds.map((node) =>
            connectedEdges.some((e) => e.target === node.id)
              ? { ...node, data: { ...node.data, inputData: output } }
              : node
          )
        );
      }
      return currentEdges;
    });
  }, []);

  const handleExecuteRouter = useCallback((output, pathId) => {
    setEdges((currentEdges) => {
      const connectedEdges = currentEdges.filter(
        (e) => e.source === 'node-router' && e.sourceHandle === pathId
      );
      if (connectedEdges.length > 0) {
        setNodes((nds) =>
          nds.map((node) =>
            connectedEdges.some((e) => e.target === node.id)
              ? { ...node, data: { ...node.data, inputData: output } }
              : node
          )
        );
      }
      return currentEdges;
    });
  }, []);

  const handleExecuteNode3 = useCallback((output) => {
    setEdges((currentEdges) => {
      const connectedEdges = currentEdges.filter((e) => e.source === 'node-3');
      if (connectedEdges.length > 0) {
        setNodes((nds) =>
          nds.map((node) => {
            const edge = connectedEdges.find((e) => e.target === node.id);
            if (!edge) return node;
            if (node.id === 'node-6' && edge.targetHandle === 'm1-input') {
              return { ...node, data: { ...node.data, m1Data: output } };
            }
            return { ...node, data: { ...node.data, inputData: output } };
          })
        );
      }
      return currentEdges;
    });
  }, []);

  const handleExecuteNode4 = useCallback((output) => {
    setEdges((currentEdges) => {
      const connectedEdges = currentEdges.filter((e) => e.source === 'node-4');
      if (connectedEdges.length > 0) {
        setNodes((nds) =>
          nds.map((node) =>
            connectedEdges.some((e) => e.target === node.id)
              ? { ...node, data: { ...node.data, inputData: output } }
              : node
          )
        );
      }
      return currentEdges;
    });
  }, []);

  const handleExecuteNode5 = useCallback((output) => {
    setEdges((currentEdges) => {
      const connectedEdges = currentEdges.filter((e) => e.source === 'node-5');
      if (connectedEdges.length > 0) {
        setNodes((nds) =>
          nds.map((node) => {
            const edge = connectedEdges.find((e) => e.target === node.id);
            if (edge && node.id === 'node-6' && edge.targetHandle === 'm3-input') {
              return { ...node, data: { ...node.data, m3Data: output } };
            }
            return node;
          })
        );
      }
      return currentEdges;
    });
  }, []);

  const handleExecuteNode6 = useCallback((output) => {
    setEdges((currentEdges) => {
      const connectedEdges = currentEdges.filter((e) => e.source === 'node-6');
      if (connectedEdges.length > 0) {
        setNodes((nds) =>
          nds.map((node) =>
            connectedEdges.some((e) => e.target === node.id)
              ? { ...node, data: { ...node.data, inputData: output } }
              : node
          )
        );
      }
      return currentEdges;
    });
  }, []);

  const handleExecuteNode7 = useCallback((output) => {
    setEdges((currentEdges) => {
      const connectedEdges = currentEdges.filter((e) => e.source === 'node-7');
      if (connectedEdges.length > 0) {
        setNodes((nds) =>
          nds.map((node) => {
            const edge = connectedEdges.find((e) => e.target === node.id);
            if (edge && node.id === 'node-output' && edge.targetHandle === 'ci-input') {
              return { ...node, data: { ...node.data, ciData: output } };
            }
            return node;
          })
        );
      }
      return currentEdges;
    });
  }, []);

  const handleExecuteLLM = useCallback((output) => {
    setEdges((currentEdges) => {
      const connectedEdges = currentEdges.filter((e) => e.source === 'node-llm');
      if (connectedEdges.length > 0) {
        setNodes((nds) =>
          nds.map((node) => {
            const edge = connectedEdges.find((e) => e.target === node.id);
            if (edge && node.id === 'node-output' && edge.targetHandle === 'llm-input') {
              return { ...node, data: { ...node.data, llmData: output } };
            }
            return node;
          })
        );
      }
      return currentEdges;
    });
  }, []);

  useEffect(() => {
    setNodes((nds) =>
      nds.map((node) => {
        if (node.id === 'node-1') return { ...node, data: { ...node.data, onExecute: handleExecuteNode1 } };
        if (node.id === 'node-2') return { ...node, data: { ...node.data, onExecute: handleExecuteNode2 } };
        if (node.id === 'node-router') return { ...node, data: { ...node.data, onExecute: handleExecuteRouter } };
        if (node.id === 'node-3') return { ...node, data: { ...node.data, onExecute: handleExecuteNode3 } };
        if (node.id === 'node-4') return { ...node, data: { ...node.data, onExecute: handleExecuteNode4 } };
        if (node.id === 'node-5') return { ...node, data: { ...node.data, onExecute: handleExecuteNode5 } };
        if (node.id === 'node-6') return { ...node, data: { ...node.data, onExecute: handleExecuteNode6 } };
        if (node.id === 'node-7') return { ...node, data: { ...node.data, onExecute: handleExecuteNode7 } };
        if (node.id === 'node-llm') return { ...node, data: { ...node.data, onExecute: handleExecuteLLM } };
        return node;
      })
    );
  }, [
    handleExecuteNode1,
    handleExecuteNode2,
    handleExecuteRouter,
    handleExecuteNode3,
    handleExecuteNode4,
    handleExecuteNode5,
    handleExecuteNode6,
    handleExecuteNode7,
    handleExecuteLLM,
  ]);

  useEffect(() => {
    const dlg = deployDlgRef.current;
    if (!dlg) return;
    if (showDeployDlg && !dlg.open) dlg.showModal();
    else if (!showDeployDlg && dlg.open) dlg.close();
  }, [showDeployDlg]);

  const openDeployModal = () => {
    try {
      const savedRuleStr = localStorage.getItem('decisionNodeRule_node-router');
      setStoredRule(savedRuleStr ? JSON.parse(savedRuleStr) : null);
    } catch {
      setStoredRule(null);
    }
    setShowDeployDlg(true);
  };

  const handleDeployToProduction = async () => {
    setIsDeploying(true);
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/testrig/deploy`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ routingRule: storedRule }),
      });

      if (res.ok) {
        setShowDeployDlg(false);
        showToast('Routing rule deployed to production');
      } else {
        showToast('Failed to deploy routing rule');
      }
    } catch {
      showToast('Network error deploying routing rule');
    } finally {
      setIsDeploying(false);
    }
  };

  return (
    <section className="view view-wide" aria-label="Workflow test rig">
      <div className="paper rig" style={{ height: 'min(740px, calc(100vh - 150px))' }}>
        <div className="rig-bar">
          <span className="tag tag-pen">Interactive DAG</span>
          <span className="t-small t-muted">
            Run nodes from left to right to inspect raw payloads, routing branches, and credibility math.
          </span>
          <span className="grow" />
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={openDeployModal}
            disabled={isDeploying}
          >
            {isDeploying ? 'Deploying…' : 'Deploy routing rule'}
          </button>
        </div>

        <div className="rig-canvas rig-rf">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            nodeTypes={nodeTypes}
            fitView
            colorMode={theme === 'night' ? 'dark' : 'light'}
          >
            <Controls />
          </ReactFlow>
        </div>
      </div>

      {/* Deploy Confirmation Dialog */}
      <dialog
        ref={deployDlgRef}
        className="dlg dlg-sm"
        aria-labelledby="dlg-deploy-title"
        onCancel={(e) => {
          e.preventDefault();
          setShowDeployDlg(false);
        }}
        onClick={(e) => {
          if (e.target === deployDlgRef.current) setShowDeployDlg(false);
        }}
      >
        <div className="dlg-head">
          <h2 className="t-head" id="dlg-deploy-title">Deploy this routing rule?</h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close"
            onClick={() => setShowDeployDlg(false)}
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="dlg-body" style={{ display: 'grid', gap: '12px' }}>
          <p className="t-small">
            The router sends a query to the Community Intelligence pipeline when it matches this
            condition. Non-matching queries route to the standard baseline model.
          </p>
          <pre
            className="code"
            style={{
              margin: 0,
              padding: '12px 14px',
              background: 'var(--sunk)',
              borderRadius: 'var(--r-field)',
              fontSize: '12px',
            }}
          >
            {storedRule
              ? `If ${storedRule.key} === ${String(storedRule.value)}: Community pipeline\nOtherwise: Standard baseline`
              : 'Default rule (no custom Router condition saved yet)'}
          </pre>
          <p className="t-small t-muted">
            Users will see this routing behaviour on their next question.
          </p>
        </div>

        <div className="dlg-foot">
          <button
            type="button"
            className="btn"
            onClick={() => setShowDeployDlg(false)}
            disabled={isDeploying}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleDeployToProduction}
            disabled={isDeploying}
          >
            {isDeploying ? 'Deploying…' : 'Deploy rule'}
          </button>
        </div>
      </dialog>
    </section>
  );
}
