import React, { useState, useEffect, useCallback, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { API_BASE } from '../../config';
import { useTheme } from '../../context/ThemeContext';
import Icon from '../../components/common/Icon';
import ConflictsCalibrationPanel from '../../components/common/ConflictsCalibrationPanel';
import ProvenanceGraphCanvas from '../../components/common/ProvenanceGraphCanvas';
import TokenBreakdownPanel, { formatUsd } from '../../components/common/TokenBreakdownPanel';
import { WebCitationsBlock } from '../../components/common/WebCitationsBlock';

function formatTimestamp(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatSec(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `${(n / 1000).toFixed(2)} s`;
}

function formatTokens(n) {
  const num = Number(n || 0);
  if (!num) return '0';
  return num.toLocaleString();
}

function modelFamilyLabel(fam) {
  if (!fam) return 'Other baseline';
  if (fam === 'gpt-4o-mini') return 'GPT-4o mini';
  if (fam === 'gpt-4o') return 'GPT-4o';
  if (fam === 'claude-3.5-sonnet') return 'Claude 3.5 Sonnet';
  if (fam === 'gemini-1.5-pro') return 'Gemini 1.5 Pro';
  if (fam === 'other') return 'Other baseline';
  return fam;
}

function modelDisplayLabel(raw) {
  if (!raw) return 'GPT-4o mini';
  const low = raw.toLowerCase();
  if (low.includes('claude')) return 'Claude 3.5 Sonnet';
  if (low.includes('gemini')) return 'Gemini 1.5 Pro';
  if (low.includes('gpt-4o-mini')) return 'GPT-4o mini';
  if (low.includes('gpt-4o')) return 'GPT-4o';
  return raw;
}

function prefMeta(pref) {
  if (pref === 'ci_pipeline') return { text: 'Community Intelligence', short: 'B', cls: 'b', won: true };
  if (pref === 'competitor' || pref === 'chatgpt') return { text: 'Baseline', short: 'A', cls: '', won: true };
  if (pref === 'tie') return { text: 'Equal', short: '=', cls: 'tie', won: false };
  return { text: 'Unvoted', short: '—', cls: 'tie', won: false };
}

export default function UserPreferencesView() {
  const { showToast } = useTheme();
  const [records, setRecords] = useState([]);
  const [kpis, setKpis] = useState(null);
  const [pagination, setPagination] = useState({ page: 1, page_size: 25, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters pushed to SQL warehouse
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [prefFilter, setPrefFilter] = useState('');
  const [lockFilter, setLockFilter] = useState('');
  const [deletedFilter, setDeletedFilter] = useState('');
  const [page, setPage] = useState(1);

  // Tabbed detail modal state
  const [selectedItem, setSelectedItem] = useState(null);
  const [detailTab, setDetailTab] = useState('comparison');
  const [payloadData, setPayloadData] = useState(null);
  const [payloadLoading, setPayloadLoading] = useState(false);
  const [payloadError, setPayloadError] = useState(null);
  const [payloadRetryTick, setPayloadRetryTick] = useState(0);
  const inspectRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 180);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchWarehouseRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: '25',
      });
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (modelFilter) params.set('model_family', modelFilter);
      if (prefFilter) params.set('preferred_outcome', prefFilter);
      if (lockFilter) params.set('is_locked', lockFilter);
      if (deletedFilter) params.set('session_state', deletedFilter);

      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/analytics/chat-records?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        throw new Error(`Failed to load chat records (HTTP ${res.status}).`);
      }

      const data = await res.json();
      setKpis(data.kpis || null);
      setRecords(data.records || []);
      setPagination(data.pagination || { page: 1, page_size: 25, total: 0, total_pages: 1 });
    } catch (err) {
      setError(err.message || 'Error loading chat records.');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, modelFilter, prefFilter, lockFilter, deletedFilter]);

  useEffect(() => {
    fetchWarehouseRecords();
  }, [fetchWarehouseRecords]);

  useEffect(() => {
    const dlg = inspectRef.current;
    if (!dlg) return;
    if (selectedItem && !dlg.open) {
      setDetailTab('comparison');
      dlg.showModal();
    } else if (!selectedItem && dlg.open) {
      dlg.close();
    }
  }, [selectedItem]);

  useEffect(() => {
    if (!selectedItem) {
      setPayloadData(null);
      setPayloadError(null);
      setPayloadLoading(false);
      return undefined;
    }

    if (!selectedItem.chat_id || !selectedItem.message_id || !selectedItem.has_payload) {
      setPayloadData(null);
      setPayloadLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    let didTimeout = false;
    const timeoutId = setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, 10000);

    setPayloadLoading(true);
    setPayloadError(null);
    setPayloadData(null);

    const token = localStorage.getItem('auth_token');
    fetch(
      `${API_BASE}/chats/${selectedItem.chat_id}/messages/${selectedItem.message_id}/payload`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: controller.signal,
      }
    )
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(
            res.status === 404
              ? 'Full JSON payload not found in object storage (404).'
              : `HTTP ${res.status}`
          );
        }
        return res.json();
      })
      .then((json) => {
        setPayloadData(json);
        setPayloadError(null);
      })
      .catch((err) => {
        if (err.name === 'AbortError' && !didTimeout) return;
        setPayloadError(didTimeout ? 'Timed out loading saved payload (10s).' : err.message);
      })
      .finally(() => {
        clearTimeout(timeoutId);
        setPayloadLoading(false);
      });

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [selectedItem, payloadRetryTick]);

  const totalCount = kpis?.total_turns ?? 0;
  const votedTotal = kpis?.voted_turns ?? 0;
  const ciWins = kpis?.ci_wins ?? 0;
  const compWins = kpis?.baseline_wins ?? 0;
  const ties = kpis?.ties ?? 0;
  const unvotedCount = kpis?.unvoted_turns ?? 0;
  const lockedCount = kpis?.locked_turns ?? 0;
  const deletedByUserCount = kpis?.deleted_turns ?? 0;
  const ciPct = kpis?.ci_win_rate_pct ?? 0;
  const avgCiMs = kpis?.avg_ci_latency_ms ?? 0;
  const avgCompMs = kpis?.avg_comp_latency_ms ?? 0;
  const totalCiTokens = kpis?.total_ci_tokens ?? 0;
  const totalCompTokens = kpis?.total_comp_tokens ?? 0;
  const totalCiIn = kpis?.total_ci_input_tokens ?? 0;
  const totalCiOut = kpis?.total_ci_output_tokens ?? 0;
  const totalCompIn = kpis?.total_comp_input_tokens ?? 0;
  const totalCompOut = kpis?.total_comp_output_tokens ?? 0;
  const totalCiCostUsd = kpis?.total_ci_cost_usd ?? 0;
  const totalCompCostUsd = kpis?.total_comp_cost_usd ?? 0;
  const modelBreakdown = kpis?.by_model || [];

  const speedDeltaMs = avgCiMs && avgCompMs ? avgCiMs - avgCompMs : null;

  const activeFilterTags = [];
  if (debouncedSearch.trim()) {
    activeFilterTags.push({
      key: 'search',
      label: `Search: "${debouncedSearch.trim()}"`,
      clear: () => { setSearchInput(''); setDebouncedSearch(''); setPage(1); },
    });
  }
  if (modelFilter) {
    activeFilterTags.push({
      key: 'model',
      label: `Model: ${modelFamilyLabel(modelFilter)}`,
      clear: () => { setModelFilter(''); setPage(1); },
    });
  }
  if (prefFilter) {
    const pLabel =
      prefFilter === 'ci'
        ? 'Community Intelligence'
        : prefFilter === 'base'
          ? 'Baseline'
          : prefFilter === 'tie'
            ? 'Equal'
            : 'Unvoted';
    activeFilterTags.push({
      key: 'pref',
      label: `Vote: ${pLabel}`,
      clear: () => { setPrefFilter(''); setPage(1); },
    });
  }
  if (lockFilter) {
    activeFilterTags.push({
      key: 'lock',
      label: `Choice: ${lockFilter === '1' ? 'Locked' : 'Open'}`,
      clear: () => { setLockFilter(''); setPage(1); },
    });
  }
  if (deletedFilter) {
    activeFilterTags.push({
      key: 'del',
      label: `Session: ${deletedFilter === 'deleted' ? 'Deleted by user' : 'Active'}`,
      clear: () => { setDeletedFilter(''); setPage(1); },
    });
  }

  const clearAllFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setModelFilter('');
    setPrefFilter('');
    setLockFilter('');
    setDeletedFilter('');
    setPage(1);
  };

  const baselineText =
    payloadData?.chatgpt_response ||
    selectedItem?.competitor_response ||
    'Baseline model response unavailable for this record.';
  const ciText =
    payloadData?.detailed_synthesis ||
    payloadData?.headline_answer ||
    selectedItem?.ci_response ||
    'Community Intelligence synthesis unavailable for this record.';

  const sourcesEntries = Object.entries(payloadData?.sources_summary || {});
  const routing = payloadData?.routing || {};

  return (
    <section className="view view-wide" aria-label="Chat records">
      {error && (
        <div className="banner-err" style={{ marginBottom: '20px' }} role="alert">
          <div>
            <div className="t-sub">Could not load chat records</div>
            <p className="t-small" style={{ marginTop: '4px' }}>{error}</p>
          </div>
          <button type="button" className="btn btn-sm btn-danger" onClick={fetchWarehouseRecords}>
            Retry
          </button>
        </div>
      )}

      <div className="paper">
        {/* Top Highlighted Headline */}
        <div className="sheet-pad">
          <p className="summary">
            <b>{totalCount} chat {totalCount === 1 ? 'record' : 'records'}</b> indexed across sessions:{' '}
            {votedTotal > 0 ? (
              <>
                Community Intelligence won <b>{ciWins}</b> ({ciPct}% of voted turns) vs. Baseline{' '}
                {compWins}.
              </>
            ) : (
              'no votes recorded yet.'
            )}{' '}
            {deletedByUserCount > 0
              ? `${deletedByUserCount} ${deletedByUserCount === 1 ? 'turn is' : 'turns are'} marked deleted by user.`
              : 'All tracked sessions are currently active.'}
          </p>
        </div>

        {/* 3-Column Ruled Warehouse KPI Band */}
        <div className="kpi-band">
          <div className="kpi-col">
            <span className="kpi-label">Preference verdict</span>
            <div className="kpi-num">
              <b>{ciPct}%</b> <span className="t-small t-muted" style={{ fontWeight: 500 }}>CI win rate</span>
            </div>
            <div
              className="split"
              role="img"
              aria-label={`${ciWins} for Community Intelligence, ${compWins} for baseline, ${ties} ties`}
            >
              <i className="s-b" style={{ flex: ciWins || (votedTotal ? 0 : 1) }} />
              <i style={{ flex: compWins || (votedTotal ? 0 : 1) }} />
              <i className="s-tie" style={{ flex: ties || (votedTotal ? 0 : 1) }} />
            </div>
            <div className="split-key" style={{ marginTop: '4px' }}>
              <span className="k-b">CI {ciWins}</span>
              <span>Base {compWins}</span>
              <span className="k-tie">Tie {ties} · Unvoted {unvotedCount}</span>
            </div>
          </div>

          <div className="kpi-col">
            <span className="kpi-label">Time, tokens &amp; USD spend</span>
            <div className="kpi-pair">
              <div className="kpi-num">
                <b>{formatSec(avgCiMs)}</b> <span className="t-xs t-muted">CI avg</span>
              </div>
              <span className="t-small t-muted">vs {formatSec(avgCompMs)} base</span>
            </div>
            <p className="kpi-sub">
              {speedDeltaMs !== null ? (
                <>
                  Mean speed difference:{' '}
                  <span className={`delta-pill ${speedDeltaMs <= 0 ? 'is-faster' : 'is-slower'}`}>
                    {speedDeltaMs > 0 ? `+${(speedDeltaMs / 1000).toFixed(2)} s` : `${(speedDeltaMs / 1000).toFixed(2)} s`}
                  </span>
                </>
              ) : (
                'Timing comparison updates once queries record both latencies.'
              )}
              <br />
              Tokens: <b className="code">{formatTokens(totalCiTokens)}</b> CI (
              <span className="code">{formatTokens(totalCiIn)} in / {formatTokens(totalCiOut)} out</span>) ·{' '}
              <span className="code">{formatTokens(totalCompTokens)}</span> base (
              <span className="code">{formatTokens(totalCompIn)} in / {formatTokens(totalCompOut)} out</span>)
              {(totalCiCostUsd > 0 || totalCompCostUsd > 0) && (
                <>
                  <br />
                  Recorded spend: <b className="code">{formatUsd(totalCiCostUsd)}</b> CI /{' '}
                  <span className="code">{formatUsd(totalCompCostUsd)}</span> base
                </>
              )}
            </p>
          </div>

          <div className="kpi-col">
            <span className="kpi-label">Calibration &amp; session hygiene</span>
            <div className="kpi-pair">
              <div className="kpi-num">
                <b>{kpis?.avg_confidence_pct != null ? `${kpis.avg_confidence_pct}%` : '—'}</b>{' '}
                <span className="t-xs t-muted">mean confidence</span>
              </div>
            </div>
            <p className="kpi-sub">
              <b>{lockedCount}</b> of {totalCount} turns locked ·{' '}
              <b>{deletedByUserCount}</b> deleted by users ·{' '}
              <b>{kpis?.abstentions ?? 0}</b> abstentions triggered
            </p>
          </div>
        </div>

        {/* Compact Per-Model Benchmark Matrix */}
        {modelBreakdown.length > 0 && (
          <div className="model-matrix">
            <div className="model-matrix-head">
              <span className="t-xs" style={{ fontWeight: 700, color: 'var(--ink-2)' }}>
                Model benchmark rollup (from warehouse aggregates)
              </span>
              <span className="t-xs t-dim">Pre-aggregated by model family</span>
            </div>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Baseline model compared</th>
                    <th className="num">Turns</th>
                    <th className="num">Voted</th>
                    <th className="num">CI win rate</th>
                    <th className="num">Avg speed (CI / base)</th>
                    <th className="num">Tokens (CI / base)</th>
                    <th className="num">Cost (CI / base)</th>
                  </tr>
                </thead>
                <tbody>
                  {modelBreakdown.map((m) => (
                    <tr key={m.model_family}>
                      <td><b>{modelFamilyLabel(m.model_family)}</b></td>
                      <td className="num code">{m.total_turns}</td>
                      <td className="num code">{m.voted_turns}</td>
                      <td className="num">
                        <span className="tag tag-mark">{m.ci_win_rate_pct}%</span>
                      </td>
                      <td className="num code">
                        {formatSec(m.avg_ci_latency_ms)} / {formatSec(m.avg_comp_latency_ms)}
                      </td>
                      <td className="num code">
                        {formatTokens(m.total_ci_tokens)} / {formatTokens(m.total_comp_tokens)}
                      </td>
                      <td className="num code">
                        {m.total_ci_cost_usd > 0 || m.total_comp_cost_usd > 0
                          ? `${formatUsd(m.total_ci_cost_usd)} / ${formatUsd(m.total_comp_cost_usd)}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Explained Filter Dropdowns */}
        <div className="filter-bar">
          <div className="filter-grid">
            <div className="filter-field">
              <label htmlFor="cr-search">Search records</label>
              <div className="search">
                <Icon name="search" />
                <input
                  id="cr-search"
                  type="search"
                  className="input input-sm"
                  placeholder="Prompt, email, or ID"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </div>
              <span className="filter-help">Matches question wording, user email, or chat ID.</span>
            </div>

            <div className="filter-field">
              <label htmlFor="cr-model">Baseline model</label>
              <select
                id="cr-model"
                className="select select-sm"
                value={modelFilter}
                onChange={(e) => { setModelFilter(e.target.value); setPage(1); }}
              >
                <option value="">All baseline models</option>
                {Array.from(
                  new Set([
                    'gpt-4o-mini',
                    'gpt-4o',
                    ...modelBreakdown.map((m) => m.model_family),
                  ])
                ).map((fam) => (
                  <option key={fam} value={fam}>
                    {fam === 'gpt-4o' ? 'GPT-4o (legacy)' : modelFamilyLabel(fam)}
                  </option>
                ))}
              </select>
              <span className="filter-help">Isolate runs against one baseline provider.</span>
            </div>

            <div className="filter-field">
              <label htmlFor="cr-pref">Preference outcome</label>
              <select
                id="cr-pref"
                className="select select-sm"
                value={prefFilter}
                onChange={(e) => { setPrefFilter(e.target.value); setPage(1); }}
              >
                <option value="">All outcomes</option>
                <option value="ci">Community Intelligence won ({ciWins})</option>
                <option value="base">Baseline won ({compWins})</option>
                <option value="tie">Equal / Tie ({ties})</option>
                <option value="none">Unvoted turns ({unvotedCount})</option>
              </select>
              <span className="filter-help">Filter by user verdict or turns left unvoted.</span>
            </div>

            <div className="filter-field">
              <label htmlFor="cr-lock">Choice lock status</label>
              <select
                id="cr-lock"
                className="select select-sm"
                value={lockFilter}
                onChange={(e) => { setLockFilter(e.target.value); setPage(1); }}
              >
                <option value="">Locked and open ({totalCount})</option>
                <option value="1">Locked only ({lockedCount})</option>
                <option value="0">Open / unlocked ({Math.max(0, totalCount - lockedCount)})</option>
              </select>
              <span className="filter-help">Distinguish finalized votes from pending choices.</span>
            </div>

            <div className="filter-field">
              <label htmlFor="cr-session">User session state</label>
              <select
                id="cr-session"
                className="select select-sm"
                value={deletedFilter}
                onChange={(e) => { setDeletedFilter(e.target.value); setPage(1); }}
              >
                <option value="">Active &amp; deleted ({totalCount})</option>
                <option value="active">Active sessions ({kpis?.active_turns ?? Math.max(0, totalCount - deletedByUserCount)})</option>
                <option value="deleted">Deleted by user ({deletedByUserCount})</option>
              </select>
              <span className="filter-help">Track sessions removed from a user&apos;s own sidebar.</span>
            </div>
          </div>

          <div className="filter-status">
            <div className="row-wrap">
              <span>
                Showing <b>{records.length}</b> on page {pagination.page} ({pagination.total} matching{' '}
                of {totalCount} total)
              </span>
              {activeFilterTags.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className="tag tag-mark"
                  style={{ border: 0 }}
                  onClick={t.clear}
                  title="Remove filter"
                >
                  {t.label} ×
                </button>
              ))}
            </div>

            <div className="row-wrap">
              {activeFilterTags.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-quiet"
                  onClick={clearAllFilters}
                >
                  Clear filters
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  fetchWarehouseRecords();
                  showToast('Chat records refreshed');
                }}
                disabled={loading}
              >
                <Icon name="refresh" />
                <span>{loading ? 'Loading…' : 'Refresh'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Highlighted Chat Records Table */}
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Question &amp; session context</th>
                <th>Model compared</th>
                <th className="num">Time &amp; speed delta</th>
                <th>Preferred outcome</th>
                <th>Choice &amp; session</th>
                <th className="num"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {records.length === 0 ? (
                <tr className="tbl-empty">
                  <td colSpan={6}>
                    {loading
                      ? 'Loading warehouse chat records…'
                      : 'No chat records match these filters. Clear one or more filters above.'}
                  </td>
                </tr>
              ) : (
                records.map((item, idx) => {
                  const p = prefMeta(item.preferred_model);
                  const isMultiTurn = (item.session_turn_count || 1) > 1;
                  const deltaMs =
                    item.ci_latency_ms > 0 && item.competitor_latency_ms > 0
                      ? item.latency_delta_ms
                      : null;
                  const totalTok = (item.ci_token_usage || 0) + (item.competitor_token_usage || 0);

                  return (
                    <tr key={item.turn_sk || item.feedback_id || idx}>
                      <td>
                        <div className="q-cell">
                          <b title={item.query}>{item.query || 'Untitled prompt'}</b>
                          <small className="row-subline">
                            <span>{item.user_email}</span>
                            {item.chat_id && (
                              <span className="code">
                                {item.chat_id.slice(0, 8)} / {(item.message_id || 'msg').slice(0, 8)}
                              </span>
                            )}
                            {isMultiTurn && (
                              <span className="tag">
                                Turn {item.turn_index} of {item.session_turn_count}
                              </span>
                            )}
                            {item.routing_domain && item.routing_domain !== 'General' && (
                              <span className="tag tag-pen">{item.routing_domain}</span>
                            )}
                            {item.confidence_score != null && (
                              <span className="tag">{Math.round(item.confidence_score * 100)}% conf</span>
                            )}
                          </small>
                        </div>
                      </td>

                      <td>
                        <div className="stack-xs">
                          <span style={{ fontWeight: 600 }}>{modelFamilyLabel(item.model_family)}</span>
                          {totalTok > 0 && (
                            <span className="t-xs t-dim code">
                              {(item.ci_token_usage || 0).toLocaleString()} / {(item.competitor_token_usage || 0).toLocaleString()} tok
                              {item.ci_cost_usd != null || item.competitor_cost_usd != null
                                ? ` · ${formatUsd(item.ci_cost_usd)} / ${formatUsd(item.competitor_cost_usd)}`
                                : ''}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="num">
                        <div className="row-metrics">
                          <span className="code t-small">
                            <b>{formatSec(item.ci_latency_ms)}</b> / {formatSec(item.competitor_latency_ms)}
                          </span>
                          {deltaMs !== null && (
                            <span className={`delta-pill ${deltaMs <= 0 ? 'is-faster' : 'is-slower'}`}>
                              {deltaMs <= 0
                                ? `${(Math.abs(deltaMs) / 1000).toFixed(2)} s faster`
                                : `+${(deltaMs / 1000).toFixed(2)} s slower`}
                            </span>
                          )}
                        </div>
                      </td>

                      <td>
                        <span
                          className={`pref-cell ${p.cls} ${item.preferred_model === 'ci_pipeline' ? 'tag tag-mark' : ''}`}
                        >
                          <i />
                          {p.text}
                        </span>
                      </td>

                      <td>
                        <div className="stack-xs">
                          <span className={`status ${item.is_locked ? 'status-ok' : 'status-idle'}`}>
                            {item.is_locked ? 'Locked' : 'Open'}
                          </span>
                          {item.chat_is_deleted ? (
                            <span className="status status-err">
                              Deleted by user
                            </span>
                          ) : (
                            <span className="t-xs t-dim">Session active</span>
                          )}
                        </div>
                      </td>

                      <td className="num">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setSelectedItem(item)}
                        >
                          View details
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Warehouse Pagination Bar */}
        <div className="pager">
          <span>
            Page <b>{pagination.page}</b> of {pagination.total_pages} · {pagination.total} records
          </span>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-sm"
              disabled={pagination.page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={pagination.page >= pagination.total_pages || loading}
              onClick={() => setPage((p) => Math.min(pagination.total_pages, p + 1))}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Tabbed Detailed View Dialog */}
      <dialog
        ref={inspectRef}
        className="dlg dlg-wide"
        aria-labelledby="dlg-record-title"
        onCancel={(e) => {
          e.preventDefault();
          setSelectedItem(null);
        }}
        onClick={(e) => {
          if (e.target === inspectRef.current) setSelectedItem(null);
        }}
      >
        <div className="dlg-head">
          <div>
            <h2 className="t-head" id="dlg-record-title">Chat message detail</h2>
            <p className="t-small t-muted" style={{ marginTop: '2px' }}>
              {selectedItem?.chat_id || 'session'} / {selectedItem?.message_id || 'turn'} ·{' '}
              {selectedItem?.user_email}
              {selectedItem?.chat_is_deleted && ' · Deleted by user'}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close"
            onClick={() => setSelectedItem(null)}
          >
            <Icon name="close" />
          </button>
        </div>

        <div className="trace-tabs">
          <div className="seg" role="tablist" aria-label="Message inspection tabs">
            {[
              { id: 'comparison', label: 'Comparison' },
              { id: 'tokens', label: 'Tokens & cost' },
              { id: 'evidence', label: 'Evidence & claims' },
              { id: 'provenance', label: 'Provenance & sources' },
              { id: 'metadata', label: 'Record metadata' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={detailTab === t.id}
                aria-pressed={detailTab === t.id}
                onClick={() => setDetailTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="row-wrap">
            {selectedItem?.chat_is_deleted && (
              <span className="tag tag-red">Deleted by user</span>
            )}
            <span className={`status ${selectedItem?.is_locked ? 'status-ok' : 'status-idle'}`}>
              {selectedItem?.is_locked ? 'Choice locked' : 'Open choice'}
            </span>
          </div>
        </div>

        <div className="dlg-body">
          {selectedItem && (
            <>
              {selectedItem.chat_is_deleted && (
                <div className="banner-err" style={{ marginBottom: '16px' }}>
                  <div>
                    <div className="t-sub">Session deleted by user</div>
                    <p className="t-small" style={{ marginTop: '2px' }}>
                      Removed from {selectedItem.deleted_by || selectedItem.user_email}&apos;s sidebar
                      {selectedItem.deleted_at ? ` at ${formatTimestamp(selectedItem.deleted_at)}` : ''}.
                      Retained in warehouse records for administrative audit.
                    </p>
                  </div>
                </div>
              )}

              {payloadLoading && (
                <p className="t-small t-muted" style={{ marginBottom: '12px' }}>
                  Loading stored payload from object storage…
                </p>
              )}

              {payloadError && (
                <div className="banner-err" style={{ marginBottom: '16px' }}>
                  <div>
                    <div className="t-sub">Payload note</div>
                    <p className="t-small" style={{ marginTop: '2px' }}>{payloadError}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => setPayloadRetryTick((t) => t + 1)}
                  >
                    Retry load
                  </button>
                </div>
              )}

              {detailTab === 'comparison' && (
                <div className="stack-lg">
                  <div>
                    <p className="t-small t-dim" style={{ marginBottom: '4px' }}>Prompt</p>
                    <p className="t-read" style={{ fontWeight: 500, fontSize: '20px', maxWidth: '60ch' }}>
                      {selectedItem.query}
                    </p>
                  </div>

                  <div className="cmp">
                    <section className="paper">
                      <header className="ans-head">
                        <span className="badge">A</span>
                        <span className="ans-name">Baseline</span>
                        <span className="ans-model">
                          {modelDisplayLabel(selectedItem.competitor_model)}
                          {payloadData?.baseline_web_search ? ' · Web search' : ''}
                        </span>
                        <div className="ans-metrics">
                          <span>
                            <Icon name="clock" />
                            {formatSec(payloadData?.competitor_latency_ms || selectedItem.competitor_latency_ms)}
                          </span>
                          {(payloadData?.competitor_token_usage ?? selectedItem.competitor_token_usage ?? 0) > 0 && (
                            <span>
                              <Icon name="text" />
                              {payloadData?.competitor_token_usage ?? selectedItem.competitor_token_usage} tokens
                            </span>
                          )}
                        </div>
                      </header>
                      <div className="ans-body" style={{ paddingBottom: '18px' }}>
                        <div className="prose">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{baselineText}</ReactMarkdown>
                        </div>
                      </div>
                      <WebCitationsBlock citations={payloadData?.baseline_citations} maxItems={8} />
                    </section>

                    <section className="paper">
                      <header className="ans-head">
                        <span className="badge badge-b">B</span>
                        <span className="ans-name">Community Intelligence</span>
                        <div className="ans-metrics">
                          <span>
                            <Icon name="clock" />
                            {formatSec(payloadData?.ci_latency_ms || selectedItem.ci_latency_ms)}
                          </span>
                          {(payloadData?.ci_token_usage ?? selectedItem.ci_token_usage ?? 0) > 0 && (
                            <span>
                              <Icon name="text" />
                              {payloadData?.ci_token_usage ?? selectedItem.ci_token_usage} tokens
                            </span>
                          )}
                        </div>
                      </header>
                      {payloadData?.headline_answer && (
                        <div className="ans-gist">
                          <p className="lbl">Community consensus</p>
                          <p>{payloadData.headline_answer}</p>
                        </div>
                      )}
                      <div className="ans-body" style={{ paddingBottom: '18px' }}>
                        <div className="prose">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{ciText}</ReactMarkdown>
                        </div>
                      </div>
                    </section>
                  </div>

                  <div className="verdict">
                    <b>Recorded outcome:</b> {prefMeta(selectedItem.preferred_model).text}
                    <span className={`status ${selectedItem.is_locked ? 'status-ok' : 'status-idle'}`}>
                      {selectedItem.is_locked ? 'Locked' : 'Open / not locked'}
                    </span>
                  </div>
                </div>
              )}

              {detailTab === 'tokens' && (
                <TokenBreakdownPanel
                  tokenBreakdown={payloadData?.token_breakdown || null}
                  ciTokens={payloadData?.ci_token_usage ?? selectedItem.ci_token_usage}
                  compTokens={payloadData?.competitor_token_usage ?? selectedItem.competitor_token_usage}
                  ciInputTokens={selectedItem.ci_input_tokens}
                  ciOutputTokens={selectedItem.ci_output_tokens}
                  compInputTokens={selectedItem.competitor_input_tokens}
                  compOutputTokens={selectedItem.competitor_output_tokens}
                  ciCostUsd={selectedItem.ci_cost_usd}
                  compCostUsd={selectedItem.competitor_cost_usd}
                  compModel={selectedItem.competitor_model}
                />
              )}

              {detailTab === 'evidence' && (
                payloadData ? (
                  <ConflictsCalibrationPanel data={payloadData} />
                ) : (
                  <div className="paper paper-flat sheet-pad">
                    <p className="t-small t-muted">
                      {payloadLoading
                        ? 'Loading evidence clusters and claim relationships…'
                        : 'Full claim & evidence clusters require an object-storage payload (R2) on this message.'}
                    </p>
                  </div>
                )
              )}

              {detailTab === 'provenance' && (
                <div className="trace-panel">
                  <ProvenanceGraphCanvas
                    graphData={payloadData?.provenance_graph || null}
                    compact
                    emptyText={
                      payloadLoading
                        ? 'Loading provenance graph…'
                        : 'No provenance graph stored for this message.'
                    }
                  />

                  <div className="trace-routing">
                    <div className="row-wrap">
                      {(routing.intent || selectedItem.routing_intent) && (
                        <span className="tag tag-mark">
                          Intent: {routing.intent || selectedItem.routing_intent}
                        </span>
                      )}
                      {(routing.domain || selectedItem.routing_domain) && (
                        <span className="tag tag-pen">
                          {routing.domain || selectedItem.routing_domain}
                        </span>
                      )}
                      {routing.confidence != null && (
                        <span className="tag">
                          Router confidence: {Math.round(Number(routing.confidence) * 100)}%
                        </span>
                      )}
                    </div>
                    {routing.rationale && <p className="t-small">{routing.rationale}</p>}
                  </div>

                  {sourcesEntries.length > 0 && (
                    <div className="paper paper-flat">
                      <div className="table-wrap">
                        <table className="tbl">
                          <thead>
                            <tr>
                              <th>Platform</th>
                              <th className="num">Threads retrieved</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sourcesEntries.map(([plat, count]) => (
                              <tr key={plat}>
                                <td><b>{plat}</b></td>
                                <td className="num code">{count}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {detailTab === 'metadata' && (
                <div className="paper paper-flat">
                  <div className="table-wrap">
                    <table className="tbl">
                      <tbody>
                        <tr><th>Chat ID</th><td className="code">{selectedItem.chat_id}</td></tr>
                        <tr><th>Message ID</th><td className="code">{selectedItem.message_id}</td></tr>
                        <tr><th>Warehouse Turn Key</th><td className="code">{selectedItem.turn_sk || '—'}</td></tr>
                        <tr><th>Record / Feedback ID</th><td className="code">{selectedItem.feedback_id}</td></tr>
                        <tr><th>User email</th><td>{selectedItem.user_email}</td></tr>
                        <tr><th>Timestamp</th><td className="code">{selectedItem.time_str || '—'}</td></tr>
                        <tr><th>Baseline model</th><td>{selectedItem.competitor_model || '—'} ({selectedItem.model_family})</td></tr>
                        <tr><th>Preferred outcome</th><td>{prefMeta(selectedItem.preferred_model).text}</td></tr>
                        <tr><th>Lock status</th><td>{selectedItem.is_locked ? 'Locked' : 'Open'}</td></tr>
                        <tr>
                          <th>Session status</th>
                          <td>
                            {selectedItem.chat_is_deleted
                              ? `Deleted by ${selectedItem.deleted_by || 'user'} (${formatTimestamp(selectedItem.deleted_at)})`
                              : 'Active'}
                          </td>
                        </tr>
                        <tr>
                          <th>Latencies (CI / baseline)</th>
                          <td className="code">
                            {payloadData?.ci_latency_ms || selectedItem.ci_latency_ms || 0} ms /{' '}
                            {payloadData?.competitor_latency_ms || selectedItem.competitor_latency_ms || 0} ms
                          </td>
                        </tr>
                        <tr>
                          <th>Token usage (CI / baseline)</th>
                          <td className="code">
                            {payloadData?.ci_token_usage ?? selectedItem.ci_token_usage ?? 0} /{' '}
                            {payloadData?.competitor_token_usage ?? selectedItem.competitor_token_usage ?? 0}
                            {(selectedItem.ci_input_tokens > 0 || selectedItem.competitor_input_tokens > 0) && (
                              <span className="t-dim">
                                {' '}({selectedItem.ci_input_tokens} in / {selectedItem.ci_output_tokens} out CI ·{' '}
                                {selectedItem.competitor_input_tokens} in / {selectedItem.competitor_output_tokens} out base)
                              </span>
                            )}
                          </td>
                        </tr>
                        <tr>
                          <th>Cost (CI / baseline USD)</th>
                          <td className="code">
                            {formatUsd(
                              payloadData?.token_breakdown?.ci_totals?.total_cost_usd ?? selectedItem.ci_cost_usd,
                              'Unlisted / not saved'
                            )}{' '}
                            /{' '}
                            {formatUsd(
                              payloadData?.token_breakdown?.baseline?.cost?.total_cost_usd ?? selectedItem.competitor_cost_usd,
                              'Unlisted / not saved'
                            )}
                          </td>
                        </tr>
                        {selectedItem.ci_model_summary && (
                          <tr>
                            <th>CI models used</th>
                            <td className="code">{selectedItem.ci_model_summary}</td>
                          </tr>
                        )}
                        <tr>
                          <th>Confidence / claims / sources</th>
                          <td className="code">
                            {selectedItem.confidence_score != null
                              ? `${Math.round(selectedItem.confidence_score * 100)}%`
                              : '—'}{' '}
                            / {selectedItem.claims_count ?? 0} claims / {selectedItem.sources_total ?? 0} sources
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="dlg-foot">
          <button type="button" className="btn" onClick={() => setSelectedItem(null)}>
            Close
          </button>
        </div>
      </dialog>
    </section>
  );
}
