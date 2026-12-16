import React from 'react';
import { usePipeline } from '../context/PipelineContext';
import ProvenanceGraphCanvas from '../components/common/ProvenanceGraphCanvas';

export default function ProvenanceView() {
  const { currentData } = usePipeline();

  return (
    <section className="view view-wide" aria-label="Provenance graph">
      <ProvenanceGraphCanvas graphData={currentData?.provenance_graph || null} />
    </section>
  );
}
