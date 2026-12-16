import React from 'react';

const LAYER3_MODULES = [
  {
    id: '3.1',
    title: 'Community Data Acquisition',
    desc: 'Collect heterogeneous threads from Stack Overflow, GitHub, and Hacker News.',
  },
  {
    id: '3.2',
    title: 'Claim & Context Modeling',
    desc: 'Decompose raw answers into versioned, environment-scoped claims.',
  },
  {
    id: '3.3',
    title: 'Evidence Assessment',
    desc: 'Classify how retrieved evidence supports, contradicts, or qualifies a claim.',
  },
  {
    id: '3.4',
    title: 'Provenance & Independence',
    desc: 'Deduplicate syndicated copies with MinHash / SimHash lineage chains.',
  },
  {
    id: '3.5',
    title: 'Reliability & Community Signals',
    desc: 'Weight sources by votes, reputation, badges, accepted status, and recency.',
  },
  {
    id: '3.6',
    title: 'Collective Support & Conflict',
    desc: 'Cluster agreeing claims and track competing developer viewpoints.',
  },
  {
    id: '3.7',
    title: 'Uncertainty & Abstention',
    desc: 'Calibrate confidence and withhold certainty when evidence is sparse.',
  },
];

export default function ArchitectureView() {
  return (
    <section className="view view-wide" aria-label="System blueprint">
      <div className="paper bp">
        <div className="bp-band">
          <div className="bp-name">
            <span className="bp-n">1</span>
            <h2 className="t-head">User interface</h2>
            <p className="t-small t-muted">Where a question enters and both answers are compared.</p>
          </div>
          <div className="bp-flow">
            <div className="bp-step">
              <b>User query</b>
              <span>Natural-language prompt</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Web &amp; API interface</b>
              <span>REST + WebSocket stream</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Final response</b>
              <span>Dual sheets, citations &amp; votes</span>
            </div>
          </div>
        </div>

        <div className="bp-band">
          <div className="bp-name">
            <span className="bp-n">2</span>
            <h2 className="t-head">Query understanding &amp; routing</h2>
            <p className="t-small t-muted">Decides whether community evidence should be retrieved.</p>
          </div>
          <div className="bp-flow">
            <div className="bp-step">
              <b>Conversation context</b>
              <span>Follow-up reference resolution</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Query analysis</b>
              <span>Intent, entities &amp; domain</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Pipeline router</b>
              <span>Routes CI vs general query</span>
            </div>
          </div>
        </div>

        <div className="bp-band">
          <div className="bp-name">
            <span className="bp-n">3</span>
            <h2 className="t-head">Community intelligence core</h2>
            <p className="t-small t-muted">Seven modules turning forum threads into calibrated consensus.</p>
          </div>
          <div className="bp-mods">
            {LAYER3_MODULES.map((m) => (
              <div key={m.id} className="bp-mod">
                <span className="id">{m.id}</span>
                <b>{m.title}</b>
                <span>{m.desc}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bp-band">
          <div className="bp-name">
            <span className="bp-n">4</span>
            <h2 className="t-head">Data &amp; knowledge layer</h2>
            <p className="t-small t-muted">Stores raw posts, extracted claims, and source lineage.</p>
          </div>
          <div className="bp-flow">
            <div className="bp-step">
              <b>Raw data store</b>
              <span>Community posts &amp; cache</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Retrieved content</b>
              <span>Claims, metadata &amp; weights</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Provenance graph</b>
              <span>Linked claim-source lineage</span>
            </div>
          </div>
        </div>

        <div className="bp-band">
          <div className="bp-name">
            <span className="bp-n">5</span>
            <h2 className="t-head">LLM synthesis &amp; response</h2>
            <p className="t-small t-muted">Drafts grounded answers from clustered evidence.</p>
          </div>
          <div className="bp-flow">
            <div className="bp-step">
              <b>Evidence synthesis</b>
              <span>Structured claims &amp; conflicts</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Answer formatter</b>
              <span>Headline, caveats &amp; citations</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Consensus output</b>
              <span>Delivered alongside baseline</span>
            </div>
          </div>
        </div>

        <div className="bp-band is-loop">
          <div className="bp-name">
            <span className="bp-n">6</span>
            <h2 className="t-head">Human feedback loop</h2>
            <p className="t-small t-muted">Locked choices feed back into evaluation and tuning.</p>
          </div>
          <div className="bp-flow">
            <div className="bp-step">
              <b>Preference vote</b>
              <span>A, B, or equal</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Feedback store</b>
              <span>Locked decisions in Postgres</span>
            </div>
            <i className="bp-link" aria-hidden="true" />
            <div className="bp-step">
              <b>Continuous tuning</b>
              <span>Reliability &amp; prompt refinement</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
