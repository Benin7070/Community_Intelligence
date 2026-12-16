import React, { useState, useEffect, useCallback, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { API_BASE } from '../../config';
import { useTheme } from '../../context/ThemeContext';
import Icon from '../../components/common/Icon';

function PayloadText({ chatId, messageId, dataKey, fallbackContent, defaultText }) {
  const [text, setText] = useState('Loading…');

  useEffect(() => {
    const loadLegacy = (content) => {
      if (!content) {
        setText(defaultText);
        return;
      }
      if (content.startsWith('http') && content.includes('X-Amz-Signature')) {
        fetch(content)
          .then((r) => r.text())
          .then(setText)
          .catch(() => setText('Failed to load saved response from storage.'));
      } else {
        setText(content);
      }
    };

    if (chatId && messageId) {
      const controller = new AbortController();
      let didTimeout = false;
      const timeoutId = setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, 10000);

      const token = localStorage.getItem('auth_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      fetch(`${API_BASE}/chats/${chatId}/messages/${messageId}/payload`, {
        headers,
        signal: controller.signal,
      })
        .then((r) => {
          if (!r.ok) {
            throw new Error(r.status === 404 ? 'Payload not found (404)' : `HTTP ${r.status}`);
          }
          return r.json();
        })
        .then((json) => {
          if (json && json[dataKey]) {
            setText(
              typeof json[dataKey] === 'string'
                ? json[dataKey]
                : JSON.stringify(json[dataKey], null, 2)
            );
          } else {
            loadLegacy(fallbackContent);
          }
        })
        .catch((err) => {
          if (err.name === 'AbortError' && !didTimeout) return;
          if (fallbackContent) {
            loadLegacy(fallbackContent);
          } else {
            setText(
              didTimeout
                ? 'Timed out loading saved response (10s).'
                : `${err.message}. ${defaultText}`
            );
          }
        })
        .finally(() => clearTimeout(timeoutId));

      return () => {
        clearTimeout(timeoutId);
        controller.abort();
      };
    }

    loadLegacy(fallbackContent);
    return undefined;
  }, [chatId, messageId, dataKey, fallbackContent, defaultText]);

  return (
    <div className="prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}

export default function UserPreferencesView() {
  const { showToast } = useTheme();
  const [preferences, setPreferences] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [prefFilter, setPrefFilter] = useState('');
  const [lockFilter, setLockFilter] = useState('');
  const [selectedItem, setSelectedItem] = useState(null);
  const inspectRef = useRef(null);

  const fetchPreferences = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/feedback/preferences`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        throw new Error(`Failed to load preferences (HTTP ${res.status}).`);
      }

      const data = await res.json();
      setPreferences(data);
    } catch (err) {
      setError(err.message || 'Error loading preference records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPreferences();
  }, [fetchPreferences]);

  useEffect(() => {
    const dlg = inspectRef.current;
    if (!dlg) return;
    if (selectedItem && !dlg.open) dlg.showModal();
    else if (!selectedItem && dlg.open) dlg.close();
  }, [selectedItem]);

  const totalCount = preferences.length;
  const ciWins = preferences.filter((p) => p.preferred_model === 'ci_pipeline').length;
  const compWins = preferences.filter(
    (p) => p.preferred_model === 'competitor' || p.preferred_model === 'chatgpt'
  ).length;
  const ties = preferences.filter((p) => p.preferred_model === 'tie').length;
  const lockedCount = preferences.filter((p) => p.is_locked).length;
  const openCount = totalCount - lockedCount;

  const ciPct = totalCount > 0 ? Math.round((ciWins / totalCount) * 100) : 0;

  const avgCiSec =
    totalCount > 0
      ? (
          preferences.reduce((acc, p) => acc + (Number(p.ci_latency_ms) || 0), 0) /
          totalCount /
          1000
        ).toFixed(1)
      : '—';
  const avgCompSec =
    totalCount > 0
      ? (
          preferences.reduce((acc, p) => acc + (Number(p.competitor_latency_ms) || 0), 0) /
          totalCount /
          1000
        ).toFixed(1)
      : '—';

  const chatIdCounts = preferences.reduce((acc, p) => {
    if (p.chat_id) acc[p.chat_id] = (acc[p.chat_id] || 0) + 1;
    return acc;
  }, {});

  const filteredPreferences = preferences.filter((item) => {
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (item.query || '').toLowerCase().includes(q) ||
      (item.user_email || '').toLowerCase().includes(q) ||
      (item.chat_id || '').toLowerCase().includes(q) ||
      (item.message_id || '').toLowerCase().includes(q);

    const compStr = (item.competitor_model || '').toLowerCase();
    const matchesModel =
      !modelFilter ||
      (modelFilter === 'gpt-4o' && (compStr.includes('gpt-4o') || compStr.includes('openai'))) ||
      (modelFilter === 'claude-3.5-sonnet' && compStr.includes('claude')) ||
      (modelFilter === 'gemini-1.5-pro' && compStr.includes('gemini'));

    const matchesPref =
      !prefFilter ||
      (prefFilter === 'ci' && item.preferred_model === 'ci_pipeline') ||
      (prefFilter === 'base' &&
        (item.preferred_model === 'competitor' || item.preferred_model === 'chatgpt')) ||
      (prefFilter === 'tie' && item.preferred_model === 'tie');

    const matchesLock =
      !lockFilter ||
      (lockFilter === '1' && item.is_locked) ||
      (lockFilter === '0' && !item.is_locked);

    return matchesSearch && matchesModel && matchesPref && matchesLock;
  });

  const prefLabel = (pref) => {
    if (pref === 'ci_pipeline') return { text: 'Community Intelligence', cls: 'b' };
    if (pref === 'tie') return { text: 'Equal', cls: 'tie' };
    return { text: 'Baseline', cls: '' };
  };

  return (
    <section className="view view-wide" aria-label="Preferences">
      {error && (
        <div className="banner-err" style={{ marginBottom: '20px' }} role="alert">
          <div>
            <div className="t-sub">Could not load evaluations</div>
            <p className="t-small" style={{ marginTop: '4px' }}>{error}</p>
          </div>
          <button type="button" className="btn btn-sm btn-danger" onClick={fetchPreferences}>
            Retry
          </button>
        </div>
      )}

      <div className="paper">
        <div className="findings">
          <p className="summary">
            Of <b>{totalCount} recorded {totalCount === 1 ? 'choice' : 'choices'}</b>, Community
            Intelligence won <b>{ciWins}</b> ({ciPct}%). The baseline won {compWins} and {ties}{' '}
            {ties === 1 ? 'was a tie' : 'were ties'}.
          </p>

          <div>
            <div
              className="split"
              role="img"
              aria-label={`${ciWins} for Community Intelligence, ${compWins} for baseline, ${ties} ties`}
            >
              <i className="s-b" style={{ flex: ciWins || (totalCount ? 0 : 1) }} />
              <i style={{ flex: compWins || (totalCount ? 0 : 1) }} />
              <i className="s-tie" style={{ flex: ties || (totalCount ? 0 : 1) }} />
            </div>
            <div className="split-key">
              <span className="k-b">Community Intelligence {ciWins}</span>
              <span>Baseline {compWins}</span>
              <span className="k-tie">Equal {ties}</span>
            </div>
            <p className="t-small t-muted" style={{ marginTop: '12px' }}>
              Community Intelligence averaged {avgCiSec} s per answer, the baseline {avgCompSec} s.
              {' '}{openCount} of {totalCount} evaluations are still open.
            </p>
          </div>
        </div>

        <div className="toolbar">
          <div className="search">
            <Icon name="search" />
            <input
              type="search"
              className="input input-sm"
              placeholder="Search prompt, user, or session"
              aria-label="Search evaluations"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <select
            className="select select-sm"
            style={{ width: 'auto' }}
            aria-label="Baseline model"
            value={modelFilter}
            onChange={(e) => setModelFilter(e.target.value)}
          >
            <option value="">Any baseline model</option>
            <option value="gpt-4o">GPT-4o</option>
            <option value="claude-3.5-sonnet">Claude 3.5 Sonnet</option>
            <option value="gemini-1.5-pro">Gemini 1.5 Pro</option>
          </select>

          <select
            className="select select-sm"
            style={{ width: 'auto' }}
            aria-label="Preference"
            value={prefFilter}
            onChange={(e) => setPrefFilter(e.target.value)}
          >
            <option value="">Any preference</option>
            <option value="ci">Community Intelligence</option>
            <option value="base">Baseline</option>
            <option value="tie">Equal</option>
          </select>

          <select
            className="select select-sm"
            style={{ width: 'auto' }}
            aria-label="Status"
            value={lockFilter}
            onChange={(e) => setLockFilter(e.target.value)}
          >
            <option value="">Locked and open</option>
            <option value="1">Locked</option>
            <option value="0">Open</option>
          </select>

          <span className="grow" />

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              fetchPreferences();
              showToast('Evaluations refreshed');
            }}
            disabled={loading}
          >
            <Icon name="refresh" />
            <span>{loading ? 'Loading…' : 'Refresh'}</span>
          </button>
        </div>

        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Question</th>
                <th>Baseline model</th>
                <th className="num">Time (CI / baseline)</th>
                <th>Preferred</th>
                <th>Status</th>
                <th className="num"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filteredPreferences.length === 0 ? (
                <tr className="tbl-empty">
                  <td colSpan={6}>
                    {loading
                      ? 'Loading preference records…'
                      : 'No evaluations match these filters. Clear a filter to see more.'}
                  </td>
                </tr>
              ) : (
                filteredPreferences.map((item, idx) => {
                  const p = prefLabel(item.preferred_model);
                  const isFollowUp = (chatIdCounts[item.chat_id] || 0) > 1;
                  const ciSec = item.ci_latency_ms ? `${(item.ci_latency_ms / 1000).toFixed(2)} s` : '—';
                  const compSec = item.competitor_latency_ms
                    ? `${(item.competitor_latency_ms / 1000).toFixed(2)} s`
                    : '—';

                  return (
                    <tr key={item.feedback_id || idx}>
                      <td>
                        <div className="q-cell">
                          <b title={item.query}>{item.query || 'Untitled prompt'}</b>
                          <small>
                            <span>{item.user_email}</span>
                            {item.chat_id && (
                              <span className="code">
                                {item.chat_id.slice(0, 8)} / {(item.message_id || 'msg').slice(0, 8)}
                              </span>
                            )}
                            {isFollowUp && <span className="tag">Follow-up</span>}
                          </small>
                        </div>
                      </td>
                      <td className="t-small">{item.competitor_model || 'GPT-4o'}</td>
                      <td className="num t-small code">
                        {ciSec} / {compSec}
                      </td>
                      <td>
                        <span className={`pref-cell ${p.cls}`}>
                          <i />
                          {p.text}
                        </span>
                      </td>
                      <td>
                        <span className={`status ${item.is_locked ? 'status-ok' : 'status-idle'}`}>
                          {item.is_locked ? 'Locked' : 'Open'}
                        </span>
                      </td>
                      <td className="num">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setSelectedItem(item)}
                        >
                          Compare
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Native Compare Outputs Dialog */}
      <dialog
        ref={inspectRef}
        className="dlg"
        aria-labelledby="dlg-pref-title"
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
            <h2 className="t-head" id="dlg-pref-title">Compare outputs</h2>
            <p className="t-small t-muted" style={{ marginTop: '2px' }}>
              {selectedItem?.chat_id || 'session'} / {selectedItem?.message_id || 'turn'} · asked by{' '}
              {selectedItem?.user_email}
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

        <div className="dlg-body">
          {selectedItem && (
            <>
              <p className="t-small t-dim" style={{ marginBottom: '4px' }}>Prompt</p>
              <p
                className="t-read"
                style={{ marginBottom: '20px', fontWeight: 500, fontSize: '20px', maxWidth: '58ch' }}
              >
                {selectedItem.query}
              </p>

              <div className="cmp">
                <section className="paper">
                  <header className="ans-head">
                    <span className="badge">A</span>
                    <span className="ans-name">Baseline</span>
                    <span className="ans-model">{selectedItem.competitor_model || 'GPT-4o'}</span>
                    <div className="ans-metrics">
                      <span>
                        <Icon name="clock" />
                        {selectedItem.competitor_latency_ms
                          ? `${(selectedItem.competitor_latency_ms / 1000).toFixed(2)} s`
                          : '—'}
                      </span>
                    </div>
                  </header>
                  <div className="ans-body" style={{ paddingBottom: '18px' }}>
                    <PayloadText
                      chatId={selectedItem.chat_id}
                      messageId={selectedItem.message_id}
                      dataKey="chatgpt_response"
                      fallbackContent={selectedItem.competitor_response}
                      defaultText="Baseline response body unavailable."
                    />
                  </div>
                </section>

                <section className="paper">
                  <header className="ans-head">
                    <span className="badge badge-b">B</span>
                    <span className="ans-name">Community Intelligence</span>
                    <div className="ans-metrics">
                      <span>
                        <Icon name="clock" />
                        {selectedItem.ci_latency_ms
                          ? `${(selectedItem.ci_latency_ms / 1000).toFixed(2)} s`
                          : '—'}
                      </span>
                    </div>
                  </header>
                  <div className="ans-body" style={{ paddingBottom: '18px' }}>
                    <PayloadText
                      chatId={selectedItem.chat_id}
                      messageId={selectedItem.message_id}
                      dataKey="detailed_synthesis"
                      fallbackContent={selectedItem.ci_response}
                      defaultText="Community Intelligence synthesis unavailable."
                    />
                  </div>
                </section>
              </div>

              <div className="verdict" style={{ marginTop: '20px' }}>
                <b>Preferred:</b> {prefLabel(selectedItem.preferred_model).text}
                <span className={`status ${selectedItem.is_locked ? 'status-ok' : 'status-idle'}`}>
                  {selectedItem.is_locked ? 'Locked' : 'Not locked yet'}
                </span>
              </div>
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
