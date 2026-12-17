import React, { useState, useEffect } from 'react';
import { AUTH_API } from '../config';
import { useTheme } from '../context/ThemeContext';
import Icon from './common/Icon';
import { GitHubRepoLink } from './common/GitHubLink';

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

export default function Header({ currentView, onToggleRail }) {
  const { theme, toggleTheme } = useTheme();
  const [siteMeta, setSiteMeta] = useState({ mode: 'Real web search', model: 'GPT-4o mini' });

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

  const { title, sub } = VIEW_MAP[currentView] || { title: currentView, sub: '' };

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
        <GitHubRepoLink className="repo-btn" label="GitHub" iconSize={15} />
        <button
          type="button"
          className="icon-btn is-bordered"
          onClick={toggleTheme}
          aria-label={theme === 'night' ? 'Switch to paper theme' : 'Switch to night theme'}
          title={theme === 'night' ? 'Switch to paper theme' : 'Switch to night theme'}
        >
          <Icon name={theme === 'night' ? 'sun' : 'moon'} />
        </button>
      </div>
    </header>
  );
}
