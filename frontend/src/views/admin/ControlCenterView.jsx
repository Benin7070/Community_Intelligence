import React, { useState, useEffect, useCallback } from 'react';
import { API_BASE } from '../../config';
import { useTheme } from '../../context/ThemeContext';

const PIPELINE_MODES = [
  { id: 'llm', label: 'Standard LLM' },
  { id: 'mock', label: 'Community Intelligence, sample data' },
  { id: 'real', label: 'Community Intelligence, real web search' },
];

const BASELINE_MODELS = [
  { id: 'gpt-4o-mini', label: 'GPT-4o mini' },
  { id: 'claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
  { id: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' },
];

export default function ControlCenterView() {
  const { showToast } = useTheme();
  const [siteSettings, setSiteSettings] = useState({
    maintenance_mode: 0,
    maintenance_message: 'Site is under maintenance.',
    email_alerts_enabled: 1,
    pipeline_mode: 'real',
    competitor_model: 'gpt-4o-mini',
  });
  const [settingsLoading, setSettingsLoading] = useState(false);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/settings`);
      if (res.ok) {
        const data = await res.json();
        setSiteSettings(data);
      }
    } catch (err) {
      console.error('Failed to load site settings', err);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleUpdateSettings = async (updates, feedbackLabel = 'Settings saved') => {
    setSettingsLoading(true);
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/auth/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...siteSettings, ...updates }),
      });

      if (!res.ok) {
        throw new Error('Failed to save settings.');
      }

      const data = await res.json();
      setSiteSettings(data);
      window.dispatchEvent(new Event('ci-settings-updated'));
      showToast(feedbackLabel);
    } catch (err) {
      showToast(err.message);
    } finally {
      setSettingsLoading(false);
    }
  };

  return (
    <section className="view" aria-label="Control center">
      <div className="paper">
        {/* Pipeline mode */}
        <div className="setting">
          <div>
            <h2 className="t-sub">Pipeline mode</h2>
            <p>Choose which engine powers the Community Intelligence side of the console.</p>
          </div>
          <div className="setting-ctl">
            <div className="seg" role="radiogroup" aria-label="Pipeline mode">
              {PIPELINE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={siteSettings.pipeline_mode === m.id}
                  disabled={settingsLoading}
                  onClick={() =>
                    handleUpdateSettings({ pipeline_mode: m.id }, `Pipeline mode: ${m.label}`)
                  }
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="hint">
              Real web search pulls live threads from Stack Overflow, GitHub, and Hacker News.
            </p>
          </div>
        </div>

        {/* Baseline model */}
        <div className="setting">
          <div>
            <h2 className="t-sub">Baseline model</h2>
            <p>The standard model shown in Answer A alongside Community Intelligence.</p>
          </div>
          <div className="setting-ctl">
            <div className="seg" role="radiogroup" aria-label="Baseline model">
              {BASELINE_MODELS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={siteSettings.competitor_model === m.id}
                  disabled={settingsLoading}
                  onClick={() =>
                    handleUpdateSettings({ competitor_model: m.id }, `Baseline model: ${m.label}`)
                  }
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Maintenance mode */}
        <div className="setting">
          <div>
            <h2 className="t-sub">Maintenance mode</h2>
            <p>Blocks standard users from running queries. Admins and bypassed accounts keep access.</p>
          </div>
          <div className="setting-ctl">
            <div className="setting-row">
              <span className="switch">
                <input
                  type="checkbox"
                  id="sw-maint"
                  checked={siteSettings.maintenance_mode === 1}
                  disabled={settingsLoading}
                  onChange={(e) => {
                    const nextVal = e.target.checked ? 1 : 0;
                    handleUpdateSettings(
                      { maintenance_mode: nextVal },
                      nextVal === 1 ? 'Maintenance mode turned on' : 'Maintenance mode turned off'
                    );
                  }}
                />
                <span />
              </span>
              <label htmlFor="sw-maint">
                {siteSettings.maintenance_mode === 1
                  ? 'Maintenance mode is on'
                  : 'Maintenance mode is off'}
              </label>
            </div>

            <div className="field" style={{ width: '100%', maxWidth: '460px' }}>
              <label htmlFor="maint-msg">Message users see</label>
              <textarea
                id="maint-msg"
                className="textarea input"
                rows={2}
                value={siteSettings.maintenance_message || ''}
                onChange={(e) =>
                  setSiteSettings((prev) => ({ ...prev, maintenance_message: e.target.value }))
                }
                disabled={settingsLoading}
              />
            </div>

            <button
              type="button"
              className="btn btn-sm"
              disabled={settingsLoading}
              onClick={() => handleUpdateSettings({}, 'Maintenance message saved')}
            >
              Save message
            </button>

            <div className="paper gate" aria-label="Preview of the maintenance screen">
              <p className="t-xs t-dim" style={{ marginBottom: '8px' }}>What users see</p>
              <h3 className="t-sub">Scheduled maintenance</h3>
              <p style={{ marginTop: '4px' }}>
                {siteSettings.maintenance_message ||
                  'We are running scheduled maintenance and upgrades. Please check back shortly.'}
              </p>
            </div>
          </div>
        </div>

        {/* Email alerts */}
        <div className="setting">
          <div>
            <h2 className="t-sub">Health email alerts</h2>
            <p>Notify admins when a monitored database, storage, or provider check fails.</p>
          </div>
          <div className="setting-ctl">
            <div className="setting-row">
              <span className="switch">
                <input
                  type="checkbox"
                  id="sw-alerts"
                  checked={siteSettings.email_alerts_enabled === 1}
                  disabled={settingsLoading}
                  onChange={(e) => {
                    const nextVal = e.target.checked ? 1 : 0;
                    handleUpdateSettings(
                      { email_alerts_enabled: nextVal },
                      nextVal === 1 ? 'Health alerts turned on' : 'Health alerts turned off'
                    );
                  }}
                />
                <span />
              </span>
              <label htmlFor="sw-alerts">
                {siteSettings.email_alerts_enabled === 1 ? 'Alerts are on' : 'Alerts are off'}
              </label>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
