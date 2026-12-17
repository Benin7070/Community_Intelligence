import React, { useState, useEffect, useRef, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { API_ROOT } from '../../config';
import { usePipeline } from '../../context/PipelineContext';
import { useTheme } from '../../context/ThemeContext';
import Icon from '../common/Icon';
import EvidenceTraceModal from './EvidenceTraceModal';
import { formatUsd } from '../common/TokenBreakdownPanel';
import { WebCitationsBlock } from '../common/WebCitationsBlock';
import { buildCollation, tokenize, tokenOverlap } from '../../utils/collate';

function shortModelLabel(model) {
  if (!model) return 'GPT-4o mini';
  if (model.includes('claude')) return 'Claude 3.5 Sonnet';
  if (model.includes('gemini')) return 'Gemini 1.5 Pro';
  if (model.includes('gpt-4o-mini')) return 'GPT-4o mini';
  if (model.includes('gpt-4o')) return 'GPT-4o';
  return model;
}

function formatLatencySec(ms) {
  const val = Number(ms);
  if (!Number.isFinite(val) || val <= 0) return '—';
  return `${(val / 1000).toFixed(2)} s`;
}

function extractNodeText(children) {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(extractNodeText).join(' ');
  }
  if (React.isValidElement(children) && children.props?.children) {
    return extractNodeText(children.props.children);
  }
  return '';
}

export default function ChatTurnItem({
  message,
  index = 0,
  isLatest = false,
  onSelectPreference,
  onLockPreference,
  onRetryQuery,
}) {
  const { stages } = usePipeline();
  const { showToast } = useTheme();
  const {
    id,
    chatId,
    messageId,
    query,
    competitorModel,
    timestamp,
    loading,
    data,
    error,
    votedPreference,
    isLocked,
  } = message;

  const [localData, setLocalData] = useState(data);
  const [isFetchingR2, setIsFetchingR2] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const [retryTick, setRetryTick] = useState(0);
  const [layout, setLayout] = useState('split'); // 'split' | 'collated'
  const [expandedTurn, setExpandedTurn] = useState(false);
  const [hoveredClaimIdx, setHoveredClaimIdx] = useState(null);
  const [flashedIdx, setFlashedIdx] = useState(null);
  const [expandedAnswer, setExpandedAnswer] = useState(null);
  const [traceOpen, setTraceOpen] = useState(false);
  const [traceInitialTab, setTraceInitialTab] = useState('calibration');
  const [elapsedMs, setElapsedMs] = useState(0);
  const dialogRef = useRef(null);

  // Elapsed counter during active loading
  useEffect(() => {
    if (!loading) {
      setElapsedMs(0);
      return undefined;
    }
    const start = performance.now();
    const timer = setInterval(() => {
      setElapsedMs(performance.now() - start);
    }, 100);
    return () => clearInterval(timer);
  }, [loading]);

  // Lazy load R2 JSON for historical chats with timeout & 404 error handling
  useEffect(() => {
    if (data) {
      setLocalData(data);
      setFetchError(null);
      return undefined;
    }

    if (!localData && message.r2_url) {
      const controller = new AbortController();
      let didTimeout = false;
      const timeoutId = setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, 10000);

      setIsFetchingR2(true);
      setFetchError(null);

      const token = localStorage.getItem('auth_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      let fetchUrl = message.r2_url;
      if (fetchUrl.startsWith('/api')) {
        fetchUrl = `${API_ROOT}${fetchUrl}`;
      }

      fetch(fetchUrl, { headers, signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) {
            let detail = '';
            try {
              const errJson = await res.json();
              detail = errJson?.detail ? ` (${errJson.detail})` : '';
            } catch {
              // ignore non-JSON body
            }
            if (res.status === 404) {
              throw new Error(`Saved response payload not found (404)${detail}.`);
            }
            throw new Error(`Failed to load response payload (HTTP ${res.status})${detail}.`);
          }
          return res.json();
        })
        .then((json) => {
          setLocalData(json);
          setFetchError(null);
          setIsFetchingR2(false);
        })
        .catch((err) => {
          if (err.name === 'AbortError' && !didTimeout) return;
          const msg = didTimeout
            ? 'Request timed out while loading saved response (10s).'
            : (err.message || 'Failed to load saved response.');
          setFetchError(msg);
          setIsFetchingR2(false);
        })
        .finally(() => {
          clearTimeout(timeoutId);
        });

      return () => {
        clearTimeout(timeoutId);
        controller.abort();
      };
    }
    return undefined;
  }, [data, localData, message.r2_url, retryTick]);

  // Native <dialog> open/close sync for full answer view
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (expandedAnswer && !dlg.open) {
      dlg.showModal();
    } else if (!expandedAnswer && dlg.open) {
      dlg.close();
    }
  }, [expandedAnswer]);

  const clusters = localData?.consensus_clusters || [];
  const primaryCluster = clusters[0] || null;
  const rawConfidence =
    primaryCluster?.confidence_score ??
    primaryCluster?.uncertainty?.confidence_score ??
    null;
  const hasCalibratedConfidence =
    rawConfidence !== null && Number.isFinite(Number(rawConfidence));
  const confidencePercent = hasCalibratedConfidence
    ? Math.max(0, Math.min(100, Math.round(Number(rawConfidence) * 100)))
    : null;
  const clusterStatus =
    primaryCluster?.status || (hasCalibratedConfidence ? 'supported' : 'uncalibrated');
  const abstained = clusterStatus === 'abstain' || primaryCluster?.uncertainty?.abstention_flag;

  const compModel = localData?.competitor_model || competitorModel || 'gpt-4o-mini';
  const compLatency = localData?.competitor_latency_ms || 0;
  const compTokens = localData?.competitor_token_usage || 0;
  const ciLatency = localData?.ci_latency_ms || 0;
  const ciTokens = localData?.ci_token_usage || 0;
  const tb = localData?.token_breakdown || null;
  const baseStage = tb?.baseline || null;
  const ciTotals = tb?.ci_totals || null;
  const baseCostUsd = baseStage?.cost?.pricing_available ? baseStage.cost.total_cost_usd : null;
  const ciCostUsd = ciTotals?.pricing_complete ? ciTotals.total_cost_usd : null;

  const answerAText = localData?.chatgpt_response || '';
  const answerBText = localData?.detailed_synthesis || localData?.headline_answer || '';
  const baselineWebSearch = Boolean(localData?.baseline_web_search);
  const baselineCitations = Array.isArray(localData?.baseline_citations)
    ? localData.baseline_citations
    : [];

  // Flatten claims joined with their real Evidence weights from consensus_clusters
  const evidenceItems = useMemo(() => {
    const items = [];
    const seen = new Set();
    clusters.forEach((cluster) => {
      const evByClaim = new Map();
      (cluster.evidence || []).forEach((ev) => {
        if (ev.claim_id && !evByClaim.has(ev.claim_id)) {
          evByClaim.set(ev.claim_id, ev);
        }
      });
      (cluster.claims || []).forEach((c) => {
        if (!c.text || seen.has(c.text)) return;
        seen.add(c.text);
        const ev = evByClaim.get(c.claim_id);
        items.push({
          id: c.claim_id || `c_${items.length}`,
          text: c.text,
          platform: c.platform || ev?.platform || 'Community',
          relationship: ev?.relationship || null,
          credibility: ev?.credibility_weight ?? null,
          independence: ev?.independence_score ?? null,
          tokens: tokenize(c.text),
        });
      });
    });
    return items.slice(0, 6);
  }, [clusters]);

  const collation = useMemo(() => {
    if (layout !== 'collated' || !answerAText || !answerBText) return null;
    return buildCollation(answerAText, answerBText, evidenceItems);
  }, [layout, answerAText, answerBText, evidenceItems]);

  const isCiVoted = votedPreference === 'ci_pipeline';
  const isCompetitorVoted = votedPreference === 'competitor' || votedPreference === 'chatgpt';
  const isTieVoted = votedPreference === 'tie';

  const shortChoiceLabel = isCiVoted ? 'B' : isCompetitorVoted ? 'A' : isTieVoted ? 'Equal' : 'Recorded';
  const longChoiceLabel = isCiVoted
    ? 'answer B'
    : isCompetitorVoted
      ? 'answer A'
      : 'equal';

  const handleVote = (choice) => {
    if (isLocked) return;
    onSelectPreference?.(id, choice);
  };

  const handleLock = () => {
    if (isLocked || !votedPreference) return;
    onLockPreference?.(id, votedPreference, true);
    showToast('Choice locked');
  };

  const jumpToEvidence = (cIdx) => {
    setHoveredClaimIdx(cIdx);
    setFlashedIdx(cIdx);
    const el = document.getElementById(`evid-${id}-${cIdx}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      el.focus({ preventScroll: true });
    }
    setTimeout(() => {
      setFlashedIdx((curr) => (curr === cIdx ? null : curr));
    }, 950);
  };

  const getActivePipelineNote = () => {
    const activeStage = stages?.find((s) => s.status === 'active');
    if (activeStage) return `${activeStage.title}: ${activeStage.desc}`;
    if (elapsedMs > 4500) return 'Scoring claims and calibrating confidence';
    if (elapsedMs > 1800) return 'Reading community threads across platforms';
    return 'Querying Stack Overflow, GitHub, and Reddit';
  };

  // Custom Markdown renderers for Answer B to link paragraphs to matching claims
  const answerBMarkdownComponents = useMemo(() => {
    const renderLinkedBlock = (Tag) =>
      function LinkedBlock({ children }) {
        const blockText = extractNodeText(children);
        const blockTokens = tokenize(blockText);
        const matchingIndices = [];
        evidenceItems.forEach((ev, idx) => {
          if (tokenOverlap(ev.tokens, blockTokens) >= 0.28) {
            matchingIndices.push(idx);
          }
        });
        const isHighlighted =
          hoveredClaimIdx !== null && matchingIndices.includes(hoveredClaimIdx);

        return (
          <Tag
            className={matchingIndices.length > 0 ? `s ${isHighlighted ? 'is-hl' : ''}` : undefined}
            tabIndex={matchingIndices.length > 0 ? 0 : undefined}
            onMouseEnter={
              matchingIndices.length > 0 ? () => setHoveredClaimIdx(matchingIndices[0]) : undefined
            }
            onMouseLeave={
              matchingIndices.length > 0 ? () => setHoveredClaimIdx(null) : undefined
            }
            onFocus={
              matchingIndices.length > 0 ? () => setHoveredClaimIdx(matchingIndices[0]) : undefined
            }
            onBlur={matchingIndices.length > 0 ? () => setHoveredClaimIdx(null) : undefined}
          >
            {children}
            {matchingIndices.length > 0 && (
              <sup className="cite">
                {matchingIndices.slice(0, 3).map((cIdx) => (
                  <a
                    key={cIdx}
                    href={`#evid-${id}-${cIdx}`}
                    className={hoveredClaimIdx === cIdx ? 'is-hl' : undefined}
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setHoveredClaimIdx(cIdx);
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      jumpToEvidence(cIdx);
                    }}
                  >
                    {cIdx + 1}
                  </a>
                ))}
              </sup>
            )}
          </Tag>
        );
      };

    return {
      a: ({ node, ...props }) => <a target="_blank" rel="noopener noreferrer" {...props} />,
      p: renderLinkedBlock('p'),
      li: renderLinkedBlock('li'),
    };
  }, [evidenceItems, hoveredClaimIdx, id]);

  // Collapsible summary card for previously locked turns
  if (!loading && !error && !fetchError && localData && isLocked && !isLatest && !expandedTurn) {
    return (
      <article className="turn">
        <div className="paper turn-done">
          <div>
            <h2 className="q-text">{query}</h2>
            <p className="t-small t-dim" style={{ marginTop: '6px' }}>
              Question {index + 1}. You chose {longChoiceLabel} and locked it
              {timestamp ? ` at ${timestamp}` : ''}.
            </p>
          </div>
          <div className="row-wrap">
            <span className="tag tag-ink">
              <Icon name="lock" />
              <span>Locked: {shortChoiceLabel}</span>
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setTraceOpen(true)}
            >
              <Icon name="flow" />
              <span>Trace</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setExpandedTurn(true)}
            >
              Review
            </button>
          </div>
        </div>
        <EvidenceTraceModal
          open={traceOpen}
          onClose={() => setTraceOpen(false)}
          data={localData}
          query={query}
        />
      </article>
    );
  }

  const canCollate = Boolean(answerAText && answerBText);

  return (
    <article className="turn" data-layout={layout}>
      <header className="turn-q">
        <h2 className="q-text">{query}</h2>
        <div className="q-meta">
          <span>Question {index + 1}</span>
          {chatId && (
            <span className="code">
              {chatId.slice(0, 8)} / {(messageId || id).slice(0, 6)}
            </span>
          )}
          {timestamp && <time>{timestamp}</time>}
        </div>
      </header>

      {/* Parallel Loading Lanes */}
      {(loading || isFetchingR2) && !error && !fetchError && (
        <div className="paper lanes" role="status" aria-live="polite">
          {loading ? (
            <>
              <div className="lane lane-a">
                <span className="badge">A</span>
                <div className="lane-track" />
                <span className="lane-time">{(elapsedMs / 1000).toFixed(2)} s</span>
                <span className="lane-note">
                  {shortModelLabel(compModel)} is answering from model knowledge
                </span>
              </div>
              <div className="lane lane-b">
                <span className="badge badge-b">B</span>
                <div className="lane-track" />
                <span className="lane-time">{(elapsedMs / 1000).toFixed(2)} s</span>
                <span className="lane-note">{getActivePipelineNote()}</span>
              </div>
            </>
          ) : (
            <div className="lane lane-b">
              <span className="badge badge-b">B</span>
              <div className="lane-track" />
              <span className="lane-time">Loading</span>
              <span className="lane-note">Loading saved response payload…</span>
            </div>
          )}
        </div>
      )}

      {/* Error State (Pipeline or Saved R2 Fetch) */}
      {(error || fetchError) && !loading && !isFetchingR2 && (
        <div className="banner-err" role="alert">
          <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
            <Icon name="warn" size="lg" />
            <div>
              <div className="t-sub">{error ? 'Pipeline error' : 'Could not load saved response'}</div>
              <p className="t-small" style={{ marginTop: '4px' }}>
                {error || fetchError}
              </p>
            </div>
          </div>
          {fetchError && !error ? (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => setRetryTick((t) => t + 1)}
            >
              <Icon name="refresh" />
              <span>Retry</span>
            </button>
          ) : onRetryQuery ? (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => onRetryQuery(query)}
            >
              <Icon name="refresh" />
              <span>Run again</span>
            </button>
          ) : null}
        </div>
      )}

      {/* Results */}
      {!loading && !error && !isFetchingR2 && localData && (
        <>
          <div className="turn-tools">
            {isLocked && expandedTurn && !isLatest && (
              <button
                type="button"
                className="btn btn-sm btn-quiet"
                onClick={() => setExpandedTurn(false)}
              >
                Collapse turn
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setTraceInitialTab('calibration');
                setTraceOpen(true);
              }}
            >
              <Icon name="flow" />
              <span>Inspect trace</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setTraceInitialTab('tokens');
                setTraceOpen(true);
              }}
            >
              <Icon name="text" />
              <span>Tokens &amp; cost</span>
            </button>
            <div className="seg" role="group" aria-label="Comparison layout">
              <button
                type="button"
                aria-pressed={layout === 'split'}
                onClick={() => setLayout('split')}
              >
                Side by side
              </button>
              <button
                type="button"
                aria-pressed={layout === 'collated'}
                disabled={!canCollate}
                title={canCollate ? 'Compare sentences side-by-side in one sheet' : 'Requires both responses'}
                onClick={() => setLayout('collated')}
              >
                Collated
              </button>
            </div>
          </div>

          <div className="pair">
            {/* Answer A: Baseline */}
            <section
              className={[
                'paper',
                'answer',
                'enter',
                isCompetitorVoted && !isLocked ? 'is-picked' : '',
                isCompetitorVoted && isLocked ? 'is-locked thunk' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-labelledby={`ans-a-${id}`}
            >
              {isCompetitorVoted && isLocked && (
                <div className="stamp">
                  Locked
                  <small>{timestamp || 'Saved'}</small>
                </div>
              )}
              <header className="ans-head">
                <span className="badge">A</span>
                <span className="ans-name" id={`ans-a-${id}`}>Baseline</span>
                <span className="ans-model">
                  {shortModelLabel(compModel)}
                  {baselineWebSearch ? ' · Web search' : ''}
                </span>
                <div className="ans-metrics">
                  <span title="Response time">
                    <Icon name="clock" />
                    {formatLatencySec(compLatency)}
                  </span>
                  {compTokens > 0 && (
                    <span
                      title={
                        baseStage
                          ? `${baseStage.model_id}: ${baseStage.input_tokens} in / ${baseStage.output_tokens} out`
                          : 'Tokens used'
                      }
                    >
                      <Icon name="text" />
                      {compTokens.toLocaleString()} tok
                      {baseCostUsd != null ? ` · ${formatUsd(baseCostUsd)}` : ''}
                    </span>
                  )}
                </div>
              </header>

              <div className="ans-body is-folded">
                <div className="prose">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      a: ({ node, ...props }) => <a target="_blank" rel="noopener noreferrer" {...props} />,
                    }}
                  >
                    {answerAText || 'Standard model baseline response was not returned.'}
                  </ReactMarkdown>
                </div>
              </div>

              <div className="fold-bar">
                <span>Showing the first part</span>
                <button
                  type="button"
                  className="btn btn-sm btn-quiet"
                  onClick={() =>
                    setExpandedAnswer({
                      title: 'Baseline answer',
                      sub: `${shortModelLabel(compModel)}${baselineWebSearch ? ' · Web search' : ''} · ${formatLatencySec(compLatency)}${compTokens > 0 ? ` · ${compTokens} tokens` : ''}`,
                      markdown: answerAText || 'No response body recorded.',
                      citations: baselineCitations,
                    })
                  }
                >
                  <Icon name="expand" />
                  <span>Open full answer</span>
                </button>
              </div>

              <WebCitationsBlock citations={baselineCitations} maxItems={6} />

              <p className="ans-foot">
                {baselineWebSearch || baselineCitations.length > 0
                  ? 'Generated with live web search without developer thread verification.'
                  : 'Generated from pre-trained model weights without developer thread verification.'}
              </p>
            </section>

            {/* Answer B: Community Intelligence */}
            <section
              className={[
                'paper',
                'answer',
                'enter',
                'd2',
                isCiVoted && !isLocked ? 'is-picked' : '',
                isCiVoted && isLocked ? 'is-locked thunk' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              aria-labelledby={`ans-b-${id}`}
            >
              {isCiVoted && isLocked && (
                <div className="stamp">
                  Locked
                  <small>{timestamp || 'Saved'}</small>
                </div>
              )}
              <header className="ans-head">
                <span className="badge badge-b">B</span>
                <span className="ans-name" id={`ans-b-${id}`}>Community Intelligence</span>
                <span className="ans-model">Evidence-grounded</span>
                <div className="ans-metrics">
                  <span title="Response time">
                    <Icon name="clock" />
                    {formatLatencySec(ciLatency)}
                  </span>
                  {ciTokens > 0 && (
                    <span
                      title={
                        ciTotals
                          ? `CI total: ${ciTotals.input_tokens} in / ${ciTotals.output_tokens} out`
                          : 'Tokens used'
                      }
                    >
                      <Icon name="text" />
                      {ciTokens.toLocaleString()} tok
                      {ciCostUsd != null ? ` · ${formatUsd(ciCostUsd)}` : ''}
                    </span>
                  )}
                </div>
              </header>

              <div className="ans-conf">
                <div className="conf-read">
                  <span className="lbl">Confidence</span>
                  <span className="big">
                    {hasCalibratedConfidence ? (
                      <>
                        {confidencePercent}
                        <small>%</small>
                      </>
                    ) : (
                      <span className="t-muted">—</span>
                    )}
                  </span>
                </div>
                <div>
                  <div
                    className="ruler"
                    style={{ '--v': confidencePercent ?? 0 }}
                    role="img"
                    aria-label={
                      hasCalibratedConfidence
                        ? `Confidence ${confidencePercent} out of 100`
                        : 'Confidence uncalibrated'
                    }
                  >
                    <div className="ruler-track">
                      {hasCalibratedConfidence && <i className="ruler-mark" />}
                    </div>
                    <div className="ruler-scale">
                      <span>0</span>
                      <span>50</span>
                      <span>100</span>
                    </div>
                  </div>
                </div>
                <span
                  className={`tag ${!hasCalibratedConfidence
                    ? ''
                    : abstained || clusterStatus === 'contradicted'
                      ? 'tag-red'
                      : 'tag-mark'
                    }`}
                  style={{ width: 'max-content' }}
                >
                  {!hasCalibratedConfidence
                    ? 'Uncalibrated · no cluster telemetry'
                    : abstained
                      ? 'Abstained · insufficient consensus'
                      : clusterStatus === 'contradicted'
                        ? `Contested across ${evidenceItems.length || 1} claims`
                        : `Supported by ${evidenceItems.length} ${evidenceItems.length === 1 ? 'claim' : 'claims'}`}
                </span>
              </div>

              {localData.headline_answer && (
                <div className="ans-gist">
                  <p className="lbl">Community consensus</p>
                  <p>{localData.headline_answer}</p>
                </div>
              )}

              {localData.detailed_synthesis && (
                <>
                  <div className="ans-body is-folded">
                    <div className="prose">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={answerBMarkdownComponents}
                      >
                        {localData.detailed_synthesis}
                      </ReactMarkdown>
                    </div>
                  </div>
                  <div className="fold-bar">
                    <span>Showing the first part</span>
                    <button
                      type="button"
                      className="btn btn-sm btn-quiet"
                      onClick={() =>
                        setExpandedAnswer({
                          title: 'Community Intelligence answer',
                          sub: `${hasCalibratedConfidence ? `Confidence ${confidencePercent}% · ` : 'Uncalibrated · '}${formatLatencySec(ciLatency)}${ciTokens > 0 ? ` · ${ciTokens} tokens` : ''}`,
                          markdown: localData.detailed_synthesis,
                        })
                      }
                    >
                      <Icon name="expand" />
                      <span>Open full answer</span>
                    </button>
                  </div>
                </>
              )}

              {evidenceItems.length > 0 && (
                <div className="evid">
                  <div className="evid-head">
                    <span>Evidence behind this answer</span>
                    <span>Credibility</span>
                  </div>
                  <ol>
                    {evidenceItems.map((ev, eIdx) => (
                      <li
                        key={ev.id}
                        id={`evid-${id}-${eIdx}`}
                        tabIndex={0}
                        className={[
                          hoveredClaimIdx === eIdx ? 'is-hl' : '',
                          flashedIdx === eIdx ? 'evid-li-flash' : '',
                        ]
                          .filter(Boolean)
                          .join(' ') || undefined}
                        onMouseEnter={() => setHoveredClaimIdx(eIdx)}
                        onMouseLeave={() => setHoveredClaimIdx(null)}
                        onFocus={() => setHoveredClaimIdx(eIdx)}
                        onBlur={() => setHoveredClaimIdx(null)}
                      >
                        <span className="n">{eIdx + 1}</span>
                        <span className="c">
                          {ev.text}
                          <span className="src">
                            {ev.platform}
                            {ev.relationship ? ` · ${ev.relationship}` : ''}
                            {ev.independence != null ? ` · ${Math.round(ev.independence * 100)}% independent` : ''}
                          </span>
                        </span>
                        <span className="cred">
                          {ev.credibility != null ? Number(ev.credibility).toFixed(2) : '—'}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {localData.caveats && localData.caveats.length > 0 && (
                <div className="note">
                  <Icon name="warn" />
                  <div>
                    <b>Caveats &amp; version notes</b>
                    <ul style={{ marginTop: '4px', display: 'grid', gap: '3px' }}>
                      {localData.caveats.slice(0, 3).map((cav, cIdx) => (
                        <li key={cIdx}>{cav}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {localData.confidence_explanation && (
                <p className="ans-foot">{localData.confidence_explanation}</p>
              )}
            </section>
          </div>

          {/* Honest Collated View (client-side sentence token comparison) */}
          {collation && (
            <section className="paper collate" aria-label="Collated view">
              <header className="collate-head">
                <h3 className="t-sub">Answer B compared against Answer A</h3>
                <div className="legend">
                  <span><i className="sw sw-both" />Shared statement</span>
                  <span><i className="sw sw-b" />Only in B</span>
                  <span><i className="sw sw-a" />Only in A</span>
                </div>
              </header>
              <div className="collate-grid">
                <div className="collate-text">
                  {collation.rowsB.length > 0 ? (
                    collation.rowsB.map((row, rIdx) => (
                      <div key={rIdx} className="crow">
                        <i className={`g ${row.kind === 'both' ? 'both' : 'b'}`} />
                        <p className="t">
                          <span className={row.kind === 'both' ? 'both' : 'only-b'}>
                            {row.text}
                          </span>
                          {row.citedClaims.length > 0 && (
                            <sup className="cite">
                              {row.citedClaims.map((n) => (
                                <a
                                  key={n}
                                  href={`#evid-${id}-${n - 1}`}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    setLayout('split');
                                    setTimeout(() => jumpToEvidence(n - 1), 60);
                                  }}
                                >
                                  {n}
                                </a>
                              ))}
                            </sup>
                          )}
                        </p>
                      </div>
                    ))
                  ) : (
                    <p className="t-small t-muted">No full sentences available to compare.</p>
                  )}
                </div>

                <aside className="collate-margin">
                  <h3>
                    {collation.bothCount} in both, {collation.onlyBCount} only in B, {collation.onlyACount} only in A
                  </h3>
                  <p className="t-xs t-dim">
                    Matched client-side by content-token overlap across sentences.
                  </p>
                  {collation.onlyA.map((sent, aIdx) => (
                    <div key={aIdx} className="cnote">
                      <b>Only in A</b>
                      <q>{sent}</q>
                      <small>Not matched in Answer B.</small>
                    </div>
                  ))}
                </aside>
              </div>
            </section>
          )}

          {/* Ballot */}
          <section
            className={`paper ballot ${isTieVoted && isLocked ? 'thunk' : ''}`}
            aria-label="Your vote"
          >
            {isTieVoted && isLocked && (
              <div className="stamp" style={{ top: '-18px', right: '24px' }}>
                Locked
                <small>{timestamp || 'Saved'}</small>
              </div>
            )}

            <div>
              <h3 className="t-sub">Which answer is better?</h3>
              <p className="t-small t-muted" style={{ marginTop: '2px' }}>
                {isLocked
                  ? "Your choice is saved. It can't be changed."
                  : votedPreference
                    ? `You picked ${longChoiceLabel}. Lock it to record your vote.`
                    : "Pick one, then lock it. A locked choice can't be changed."}
              </p>
            </div>

            <div className="ballot-act">
              <div className="seg" role="radiogroup" aria-label="Preferred answer">
                <button
                  type="button"
                  role="radio"
                  aria-checked={isCompetitorVoted}
                  disabled={isLocked}
                  onClick={() => handleVote('competitor')}
                >
                  A is better
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={isTieVoted}
                  disabled={isLocked}
                  onClick={() => handleVote('tie')}
                >
                  Equal
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={isCiVoted}
                  disabled={isLocked}
                  onClick={() => handleVote('ci_pipeline')}
                >
                  B is better
                </button>
              </div>

              {isLocked ? (
                <span className="locked-note">
                  <Icon name="lock" />
                  <span>Locked</span>
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!votedPreference}
                  onClick={handleLock}
                >
                  <Icon name="lock" />
                  <span>Lock choice</span>
                </button>
              )}
            </div>
          </section>
        </>
      )}

      {/* Native Full Answer Dialog */}
      <dialog
        ref={dialogRef}
        className="dlg"
        aria-labelledby={`dlg-full-${id}`}
        onCancel={(e) => {
          e.preventDefault();
          setExpandedAnswer(null);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) setExpandedAnswer(null);
        }}
      >
        <div className="dlg-head">
          <div>
            <h2 className="t-head" id={`dlg-full-${id}`}>{expandedAnswer?.title}</h2>
            <p className="t-small t-muted" style={{ marginTop: '2px' }}>{expandedAnswer?.sub}</p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close"
            onClick={() => setExpandedAnswer(null)}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="dlg-body">
          <div className="prose">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ node, ...props }) => <a target="_blank" rel="noopener noreferrer" {...props} />,
              }}
            >
              {expandedAnswer?.markdown || ''}
            </ReactMarkdown>
          </div>
          <WebCitationsBlock
            citations={expandedAnswer?.citations}
            style={{ margin: '18px -24px -18px' }}
          />
        </div>
      </dialog>
      <EvidenceTraceModal
        open={traceOpen}
        onClose={() => setTraceOpen(false)}
        data={localData}
        query={query}
        initialTab={traceInitialTab}
      />
    </article>
  );
}
