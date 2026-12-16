import React, { useState, useEffect, useRef } from 'react';
import { AUTH_API } from '../config';
import { useTheme } from '../context/ThemeContext';
import Icon from './common/Icon';
import AccountSettingsModal from './auth/AccountSettingsModal';

const VIEW_MAP = {
  dashboard: {
    title: 'Console',
    sub: 'Compare the baseline model against evidence collated from developer threads.',
  },
  architecture: {
    title: 'System blueprint',
    sub: 'Six-layer pipeline from query routing to calibrated synthesis and human feedback.',
  },
  sources: {
    title: 'Data sources',
    sub: 'Developer threads indexed per platform with credibility scoring for this workspace.',
  },
  provenance: {
    title: 'Provenance graph',
    sub: 'Lineage network linking the active query, source posts, extracted claims, and evidence.',
  },
  conflicts: {
    title: 'Conflicts & uncertainty',
    sub: 'Consensus clusters, competing claims, and abstention gate checks for the current query.',
  },
  admin: {
    title: 'Users',
    sub: 'Manage member roles, account suspension, and maintenance bypass permissions.',
  },
  'admin-preferences': {
    title: 'Chat records',
    sub: 'All recorded chat sessions, user preferences, user-deleted chats, and full message inspection.',
  },
  'admin-audit': {
    title: 'Audit log',
    sub: 'Recent user access, moderation, and administrative policy changes.',
  },
  'admin-test-rig': {
    title: 'Workflow test rig',
    sub: 'Inspect, tune, and run individual pipeline modules without redeploying.',
  },
  'admin-health': {
    title: 'System check',
    sub: 'Live connectivity diagnostics for database, email, storage, and AI providers.',
  },
  'admin-control-center': {
    title: 'Control center',
    sub: 'Search mode, baseline model selection, automated alerts, and maintenance gate.',
  },
};

const MODE_LABELS = {
  real: 'Real web search',
  llm: 'LLM synthesis',
  mock: 'Simulated benchmark',
};

const MODEL_LABELS = {
  'gpt-4o-mini': 'GPT-4o mini',
  'OpenAI (GPT-4o-mini)': 'GPT-4o mini',
  'gpt-4o': 'GPT-4o',
  'claude-3.5-sonnet': 'Claude 3.5 Sonnet',
  'gemini-1.5-pro': 'Gemini 1.5 Pro',
};

const PROVIDER_NAMES = {
  openai: 'OpenAI',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
};

export default function Header({ user, onLogout, currentView, onToggleRail }) {
  const { theme, toggleTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [siteMeta, setSiteMeta] = useState({ mode: 'Real web search', model: 'GPT-4o mini' });
  const menuRef = useRef(null);

  useEffect(() => {
    const fetchMeta = async () => {
      try {
        const res = await fetch(`${AUTH_API}/settings`);
        if (!res.ok) return;
        const data = await res.json();
        const rawMod = data.competitor_model || 'gpt-4o-mini';
        const modLabel = MODEL_LABELS[rawMod] || rawMod;
        const provLabel = PROVIDER_NAMES[data.competitor_provider] || '';
        setSiteMeta({
          mode: MODE_LABELS[data.pipeline_mode] || data.pipeline_mode || 'Real web search',
          model: provLabel && !modLabel.toLowerCase().includes(provLabel.toLowerCase())
            ? `${provLabel} · ${modLabel}`
            : modLabel,
        });
      } catch {
        // leave default labels if unavailable
      }
    };
    fetchMeta();
    window.addEventListener('ci-settings-updated', fetchMeta);
    return () => window.removeEventListener('ci-settings-updated', fetchMeta);
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointer = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const { title, sub } = VIEW_MAP[currentView] || { title: currentView, sub: '' };
  const emailPrefix = user?.email ? user.email.split('@')[0] : 'U';
  const initials = emailPrefix.slice(0, 2).toUpperCase();

  return (
    <header className="strip">
      <div className="strip-lead">
        <button
          type="button"
          className="icon-btn is-bordered menu-btn"
          aria-label="Open navigation"
          onClick={onToggleRail}
        >
          <Icon name="menu" />
        </button>
        <div>
          <h1 className="t-title">{title}</h1>
          <p className="strip-sub">{sub}</p>
        </div>
      </div>

      <div className="strip-aside">
        <dl className="kv">
          <dt>Search mode</dt>
          <dd>{siteMeta.mode}</dd>
        </dl>
        <dl className="kv">
          <dt>Baseline model</dt>
          <dd>{siteMeta.model}</dd>
        </dl>
        <button
          type="button"
          className="icon-btn is-bordered"
          onClick={toggleTheme}
          aria-label={theme === 'night' ? 'Switch to paper theme' : 'Switch to night theme'}
          title={theme === 'night' ? 'Switch to paper theme' : 'Switch to night theme'}
        >
          <Icon name={theme === 'night' ? 'sun' : 'moon'} />
        </button>

        <div className="menu" ref={menuRef}>
          <button
            type="button"
            className="avatar"
            aria-haspopup="true"
            aria-expanded={menuOpen}
            aria-label="Account menu"
            onClick={() => setMenuOpen((v) => !v)}
          >
            {initials}
          </button>

          {menuOpen && (
            <div className="menu-panel" role="menu">
              <div className="menu-who">
                <b>{user?.email}</b>
                <br />
                <span className="t-xs t-dim">
                  {user?.role === 'admin' ? 'Administrator' : 'Member'}
                </span>
              </div>
              <button
                type="button"
                className="menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setShowSettings(true);
                }}
              >
                <Icon name="user" />
                <span>Account settings</span>
              </button>
              <button
                type="button"
                className="menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
              >
                <Icon name="logout" />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <AccountSettingsModal
        open={showSettings}
        user={user}
        onClose={() => setShowSettings(false)}
      />
    </header>
  );
}
