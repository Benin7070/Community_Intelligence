import React from 'react';
import { usePipeline } from '../context/PipelineContext';
import ConflictsCalibrationPanel from '../components/common/ConflictsCalibrationPanel';

export default function ConflictsView() {
  const { currentData } = usePipeline();

  if (!currentData) {
    return (
      <section className="view" aria-label="Conflicts and uncertainty">
        <div className="paper sheet-pad">
          <p className="summary">
            Run a question in the console to inspect <b>consensus agreement</b>, uncertainty bounds,
            and competing claims.
          </p>
          <p className="t-small t-muted" style={{ marginTop: '8px' }}>
            Once a response finishes, this view displays epistemic vs aleatoric uncertainty, the
            abstention guardrail status, and every claim relationship weight.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="view" aria-label="Conflicts and uncertainty">
      <ConflictsCalibrationPanel data={currentData} />
    </section>
  );
}
