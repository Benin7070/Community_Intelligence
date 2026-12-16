import React, { useState, useEffect, useRef } from 'react';
import { usePipeline } from '../context/PipelineContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ChatTurnItem from '../components/chat/ChatTurnItem';
import ChatInputBar from '../components/chat/ChatInputBar';
import Icon from '../components/common/Icon';
import { API_BASE } from '../config';

const STARTER_PICKS = [
  'Why does my useEffect run twice in development with React 19?',
  'How do I stop a FastAPI background task from blocking the event loop?',
  'PyTorch CUDA out of memory in DataLoader multiprocessing workers',
];

export default function DashboardView() {
  const [query, setQuery] = useState('');
  const [competitorModel, setCompetitorModel] = useState('gpt-4o-mini');
  const [siteSettings, setSiteSettings] = useState(null);
  const messagesEndRef = useRef(null);

  const [armedDeleteChat, setArmedDeleteChat] = useState(false);

  const { user } = useAuth();
  const { showToast } = useTheme();
  const {
    loading,
    chatMessages,
    historyList,
    activeChatId,
    executePipeline,
    lockPreference,
    startNewChat,
    deleteChat,
  } = usePipeline();

  useEffect(() => {
    if (!armedDeleteChat) return undefined;
    const t = setTimeout(() => setArmedDeleteChat(false), 3000);
    return () => clearTimeout(t);
  }, [armedDeleteChat]);

  const isSavedSession = historyList?.some((c) => c.id === activeChatId);

  const handleDeleteCurrentSession = async () => {
    if (!isSavedSession || loading) return;
    if (!armedDeleteChat) {
      setArmedDeleteChat(true);
      return;
    }
    setArmedDeleteChat(false);
    const res = await deleteChat(activeChatId);
    if (res.ok) {
      showToast('Session deleted');
    } else {
      showToast(res.error || 'Could not delete session');
    }
  };

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/settings`);
        if (res.ok) {
          const data = await res.json();
          setSiteSettings(data);
          if (data.competitor_model) {
            setCompetitorModel(data.competitor_model);
          }
        }
      } catch (err) {
        console.error('Failed to load settings:', err);
      }
    };
    fetchSettings();
    window.addEventListener('ci-settings-updated', fetchSettings);
    return () => window.removeEventListener('ci-settings-updated', fetchSettings);
  }, []);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages.length, loading]);

  const handleSubmit = (overrideQuery) => {
    const target = (typeof overrideQuery === 'string' ? overrideQuery : query).trim();
    if (!target || loading) return;
    executePipeline(target, siteSettings?.competitor_model || competitorModel);
    if (typeof overrideQuery !== 'string') {
      setQuery('');
    }
  };

  if (siteSettings === null) {
    return (
      <div className="scroll">
        <div className="view" style={{ padding: '48px 0' }}>
          <p className="t-small t-muted">Checking workspace settings…</p>
        </div>
      </div>
    );
  }

  if (user?.is_suspended === 1) {
    return (
      <div className="scroll">
        <div className="view" style={{ padding: '48px 0' }}>
          <div className="paper sheet-pad rule-top" style={{ maxWidth: '520px', borderTopColor: 'var(--red)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--red)' }}>
              <Icon name="warn" size="lg" />
              <h2 className="t-head">Account suspended</h2>
            </div>
            <p className="t-read t-muted" style={{ marginTop: '12px' }}>
              Your account has been temporarily suspended by an administrator. Contact your workspace
              administrator if you believe this is a mistake.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (
    siteSettings?.maintenance_mode === 1 &&
    user?.role !== 'admin' &&
    user?.bypass_maintenance !== 1
  ) {
    return (
      <div className="scroll">
        <div className="view" style={{ padding: '48px 0' }}>
          <div className="paper sheet-pad rule-top" style={{ maxWidth: '520px' }}>
            <span className="tag tag-mark">Maintenance</span>
            <h2 className="t-head" style={{ marginTop: '12px' }}>Scheduled maintenance</h2>
            <p className="t-read t-muted" style={{ marginTop: '8px' }}>
              {siteSettings?.maintenance_message ||
                'We are running scheduled maintenance and upgrades. Please check back shortly.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="scroll">
        <section className="view" aria-label="Comparison console">
          <div className="session-bar">
            <dl className="kv">
              <dt>Session</dt>
              <dd>
                <span className="code">{activeChatId}</span>
              </dd>
            </dl>
            <dl className="kv">
              <dt>Questions</dt>
              <dd>{chatMessages.length}</dd>
            </dl>
            <p className="t-small t-dim grow">
              Your votes are saved to improve the pipeline.
            </p>
            <div className="row-wrap">
              {isSavedSession && (
                <button
                  type="button"
                  className={`btn btn-sm ${armedDeleteChat ? 'btn-danger' : 'btn-quiet'}`}
                  onClick={handleDeleteCurrentSession}
                  disabled={loading}
                  title={armedDeleteChat ? 'Click again to delete this session' : 'Delete current session'}
                >
                  <Icon name="trash" />
                  <span>{armedDeleteChat ? 'Confirm delete?' : 'Delete session'}</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={startNewChat}
                disabled={loading || chatMessages.length === 0}
              >
                <Icon name="plus" />
                <span>New session</span>
              </button>
            </div>
          </div>

          {chatMessages.length === 0 ? (
            <div className="empty">
              <h2 className="t-title">Ask one question, read two answers.</h2>
              <p className="t-read t-muted">
                Type a technical question below. You&apos;ll see a standard model&apos;s answer next to one
                built from community evidence. Then choose which one you trust.
              </p>
              <div className="picks">
                {STARTER_PICKS.map((pick) => (
                  <button
                    key={pick}
                    type="button"
                    className="pick"
                    onClick={() => handleSubmit(pick)}
                    disabled={loading}
                  >
                    <span>{pick}</span>
                    <Icon name="plus" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div>
              {chatMessages.map((msg, idx) => (
                <ChatTurnItem
                  key={msg.id}
                  index={idx}
                  isLatest={idx === chatMessages.length - 1}
                  message={msg}
                  onSelectPreference={(msgId, pref) => lockPreference(msgId, pref, false)}
                  onLockPreference={(msgId, pref, isLocked) => lockPreference(msgId, pref, isLocked)}
                  onRetryQuery={(q) => handleSubmit(q)}
                />
              ))}
            </div>
          )}

          <div ref={messagesEndRef} />
        </section>
      </div>

      <ChatInputBar
        query={query}
        setQuery={setQuery}
        onSubmit={() => handleSubmit()}
        loading={loading}
      />
    </>
  );
}
