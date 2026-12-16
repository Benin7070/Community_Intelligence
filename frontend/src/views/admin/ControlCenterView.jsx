import React, { useState, useEffect, useCallback } from 'react';
import { API_BASE } from '../../config';
import { useTheme } from '../../context/ThemeContext';
import Icon from '../../components/common/Icon';

const PIPELINE_MODES = [
  { id: 'llm', label: 'Standard LLM' },
  { id: 'mock', label: 'Community Intelligence, sample data' },
  { id: 'real', label: 'Community Intelligence, real web search' },
];

const PROVIDERS = [
  { id: 'openai', label: 'OpenAI' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'anthropic', label: 'Anthropic' },
];

function providerStatusBadge(info, isChecking) {
  if (isChecking) return { cls: 'status-pend', label: 'Validating key & loading models…' };
  if (!info || info.status === 'untested' || info.status === 'idle') {
    return {
      cls: 'status-idle',
      label: info?.key_configured ? 'Key present — click to validate' : 'Not tested',
    };
  }
  if (info.status === 'missing' || !info.key_configured) {
    return { cls: 'status-err', label: `${info?.env_var || 'API key'} missing` };
  }
  if (info.is_valid) {
    const count = info.models?.length || 0;
    return {
      cls: 'status-ok',
      label: `Valid · ${count} accessible ${count === 1 ? 'model' : 'models'}`,
    };
  }
  return { cls: 'status-err', label: 'Validation failed' };
}

function formatValidatedTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function ControlCenterView() {
  const { showToast } = useTheme();
  const [siteSettings, setSiteSettings] = useState({
    maintenance_mode: 0,
    maintenance_message: 'Site is under maintenance.',
    email_alerts_enabled: 1,
    pipeline_mode: 'real',
    competitor_provider: 'openai',
    competitor_model: 'gpt-4o-mini',
  });
  const [settingsLoading, setSettingsLoading] = useState(false);

  const [selectedProvider, setSelectedProvider] = useState('openai');
  const [draftModel, setDraftModel] = useState('gpt-4o-mini');
  const [providerMap, setProviderMap] = useState({});
  const [validatingProvider, setValidatingProvider] = useState(null);

  // Per-model USD pricing rate inspector/editor
  const [rateInfo, setRateInfo] = useState(null);
  const [editingRate, setEditingRate] = useState(false);
  const [rateDraft, setRateDraft] = useState({ input: '', cached: '', output: '' });
  const [savingRate, setSavingRate] = useState(false);

  const pickBestModelForProvider = useCallback((info, preferredModel) => {
    const models = info?.models || [];
    if (!models.length) return info?.default_model || '';
    if (preferredModel && models.some((m) => m.id === preferredModel)) {
      return preferredModel;
    }
    if (info?.default_model && models.some((m) => m.id === info.default_model)) {
      return info.default_model;
    }
    return models[0].id;
  }, []);

  const validateProvider = useCallback(
    async (providerId, forceRefresh = false, preferredModelOverride = null) => {
      setValidatingProvider(providerId);
      try {
        const token = localStorage.getItem('auth_token');
        const res = await fetch(
          `${API_BASE}/auth/providers/${providerId}/validate?force_refresh=${forceRefresh ? 'true' : 'false'}`,
          {
            method: 'POST',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        );
        if (!res.ok) {
          throw new Error(`Provider validation failed (HTTP ${res.status}).`);
        }
        const info = await res.json();
        setProviderMap((prev) => ({ ...prev, [providerId]: info }));
        setDraftModel((prevModel) =>
          pickBestModelForProvider(info, preferredModelOverride ?? prevModel)
        );
        if (forceRefresh) {
          showToast(
            info.is_valid
              ? `${info.name} validated (${info.models?.length || 0} models)`
              : info.error_message || `${info.name} validation failed`
          );
        }
        return info;
      } catch (err) {
        showToast(err.message || 'Could not validate provider.');
        return null;
      } finally {
        setValidatingProvider(null);
      }
    },
    [pickBestModelForProvider, showToast]
  );

  const loadInitialState = useCallback(async () => {
    try {
      const token = localStorage.getItem('auth_token');
      const [settingsRes, providersRes] = await Promise.all([
        fetch(`${API_BASE}/auth/settings`),
        fetch(`${API_BASE}/auth/providers`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }),
      ]);

      let activeProv = 'openai';
      let activeMod = 'gpt-4o-mini';

      if (settingsRes.ok) {
        const sData = await settingsRes.json();
        setSiteSettings(sData);
        activeProv = sData.competitor_provider || 'openai';
        activeMod = sData.competitor_model || 'gpt-4o-mini';
        setSelectedProvider(activeProv);
        setDraftModel(activeMod);
      }

      if (providersRes.ok) {
        const pData = await providersRes.json();
        const nextMap = {};
        (pData.providers || []).forEach((p) => {
          nextMap[p.provider] = p;
        });
        setProviderMap(nextMap);

        const activeInfo = nextMap[activeProv];
        if (activeInfo?.is_valid && activeInfo.models?.length) {
          setDraftModel(pickBestModelForProvider(activeInfo, activeMod));
        } else if (activeInfo && (activeInfo.status === 'untested' || activeInfo.status === 'idle') && activeInfo.key_configured) {
          validateProvider(activeProv, false, activeMod);
        }
      }
    } catch (err) {
      console.error('Failed to load control center state', err);
    }
  }, [pickBestModelForProvider, validateProvider]);

  useEffect(() => {
    loadInitialState();
  }, [loadInitialState]);

  const fetchRateForModel = useCallback(async (modelId) => {
    if (!modelId) {
      setRateInfo(null);
      return;
    }
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(
        `${API_BASE}/auth/pricing?model_id=${encodeURIComponent(modelId)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (res.ok) {
        const data = await res.json();
        setRateInfo(data);
        setEditingRate(false);
        setRateDraft({
          input: data.rate ? String(data.rate.input_per_1m) : '',
          cached:
            data.rate && data.rate.cached_input_per_1m != null
              ? String(data.rate.cached_input_per_1m)
              : '',
          output: data.rate ? String(data.rate.output_per_1m) : '',
        });
      }
    } catch {
      // keep silent if offline
    }
  }, []);

  useEffect(() => {
    fetchRateForModel(draftModel || siteSettings.competitor_model);
  }, [draftModel, siteSettings.competitor_model, fetchRateForModel]);

  const handleSaveCustomRate = async (e) => {
    e.preventDefault();
    const inVal = parseFloat(rateDraft.input);
    const outVal = parseFloat(rateDraft.output);
    const cVal = rateDraft.cached.trim() !== '' ? parseFloat(rateDraft.cached) : null;
    if (Number.isNaN(inVal) || Number.isNaN(outVal) || inVal < 0 || outVal < 0) {
      showToast('Enter valid non-negative input and output USD rates.');
      return;
    }
    setSavingRate(true);
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/auth/pricing`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          model_id: draftModel || siteSettings.competitor_model,
          provider: selectedProvider,
          input_per_1m: inVal,
          cached_input_per_1m: cVal,
          output_per_1m: outVal,
        }),
      });
      if (!res.ok) throw new Error('Failed to save model rate.');
      await fetchRateForModel(draftModel || siteSettings.competitor_model);
      showToast(`Saved USD rate for ${draftModel || siteSettings.competitor_model}`);
    } catch (err) {
      showToast(err.message || 'Could not save rate.');
    } finally {
      setSavingRate(false);
    }
  };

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
      return data;
    } catch (err) {
      showToast(err.message);
      return null;
    } finally {
      setSettingsLoading(false);
    }
  };

  const handleSwitchProvider = async (providerId) => {
    setSelectedProvider(providerId);
    const existing = providerMap[providerId];
    const preferred =
      providerId === siteSettings.competitor_provider ? siteSettings.competitor_model : null;

    if (existing && (existing.status === 'valid' || existing.status === 'invalid' || existing.status === 'missing')) {
      setDraftModel(pickBestModelForProvider(existing, preferred));
      // Ensure cache stays warm & fresh via backend cache endpoint if previously untested/invalid not yet locked
      if (existing.is_valid) return;
    }
    await validateProvider(providerId, false, preferred);
  };

  const handleModelChange = async (e) => {
    const nextModel = e.target.value;
    setDraftModel(nextModel);
    if (selectedProvider === siteSettings.competitor_provider) {
      await handleUpdateSettings(
        { competitor_provider: selectedProvider, competitor_model: nextModel },
        `Baseline model: ${nextModel}`
      );
    }
  };

  const activeInfo = providerMap[selectedProvider];
  const isChecking = validatingProvider === selectedProvider;
  const badge = providerStatusBadge(activeInfo, isChecking);
  const accessibleModels = activeInfo?.models || [];
  const activeProvMeta = PROVIDERS.find((p) => p.id === (siteSettings.competitor_provider || 'openai'));
  const needsApply =
    Boolean(activeInfo?.is_valid && accessibleModels.length > 0 && draftModel) &&
    (selectedProvider !== siteSettings.competitor_provider ||
      draftModel !== siteSettings.competitor_model);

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

        {/* Baseline Provider & Accessible Model Selector */}
        <div className="setting">
          <div>
            <h2 className="t-sub">Baseline provider &amp; model</h2>
            <p>
              Switch providers to validate API keys, discover accessible models, and set the cached
              Answer A baseline used across queries.
            </p>
            <p className="hint" style={{ marginTop: '10px' }}>
              Active in system:{' '}
              <strong style={{ color: 'var(--ink)' }}>
                {activeProvMeta?.label || siteSettings.competitor_provider}
              </strong>{' '}
              · <span className="code">{siteSettings.competitor_model}</span>
            </p>
          </div>

          <div className="setting-ctl">
            <div className="seg" role="radiogroup" aria-label="Baseline provider">
              {PROVIDERS.map((p) => {
                const pInfo = providerMap[p.id];
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={selectedProvider === p.id}
                    disabled={settingsLoading}
                    onClick={() => handleSwitchProvider(p.id)}
                  >
                    {p.label}
                    {pInfo?.is_valid ? ` (${pInfo.models?.length || 0})` : ''}
                  </button>
                );
              })}
            </div>

            <div className="provider-box" aria-live="polite">
              <div className="provider-head">
                <span className={`status ${badge.cls}`}>{badge.label}</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={Boolean(validatingProvider)}
                  onClick={() =>
                    validateProvider(
                      selectedProvider,
                      true,
                      selectedProvider === siteSettings.competitor_provider
                        ? siteSettings.competitor_model
                        : draftModel
                    )
                  }
                >
                  <Icon name="refresh" />
                  <span>{isChecking ? 'Testing…' : 'Re-test & refresh'}</span>
                </button>
              </div>

              {activeInfo && (
                <div className="provider-meta">
                  <span className="tag">
                    {activeInfo.key_configured
                      ? `Key: ${activeInfo.key_hint || 'configured'}`
                      : `${activeInfo.env_var} missing`}
                  </span>
                  {activeInfo.latency_ms > 0 && (
                    <span className="tag code">{activeInfo.latency_ms} ms</span>
                  )}
                  {activeInfo.from_cache && (
                    <span className="tag tag-mark">Cached check</span>
                  )}
                  {formatValidatedTime(activeInfo.validated_at) && (
                    <span className="t-xs t-dim">
                      Checked {formatValidatedTime(activeInfo.validated_at)}
                    </span>
                  )}
                </div>
              )}

              {activeInfo?.error_message && !activeInfo.is_valid && (
                <div className="field-error">
                  <span>{activeInfo.error_message}</span>
                </div>
              )}

              {activeInfo?.is_valid && accessibleModels.length > 0 && (
                <div className="field" style={{ gap: '6px' }}>
                  <label htmlFor="cc-model-select">
                    Accessible {activeInfo.name} models
                  </label>
                  <div className="model-pick-row">
                    <select
                      id="cc-model-select"
                      className="select select-sm"
                      value={draftModel}
                      disabled={settingsLoading || isChecking}
                      onChange={handleModelChange}
                    >
                      {accessibleModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.display_name && m.display_name !== m.id
                            ? `${m.display_name} (${m.id})`
                            : m.id}
                        </option>
                      ))}
                    </select>

                    {needsApply && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={settingsLoading || isChecking}
                        onClick={() =>
                          handleUpdateSettings(
                            {
                              competitor_provider: selectedProvider,
                              competitor_model: draftModel,
                            },
                            `Active baseline set: ${activeInfo.name} · ${draftModel}`
                          )
                        }
                      >
                        Apply as active baseline
                      </button>
                    )}
                  </div>

                  {/* Token Pricing Rate Summary & Optional Custom Override */}
                  <div className="provider-meta" style={{ marginTop: '6px' }}>
                    {rateInfo?.pricing_available && rateInfo.rate ? (
                      <span className="tag code">
                        Rate ({rateInfo.rate.source}): ${rateInfo.rate.input_per_1m}/1M in ·{' '}
                        {rateInfo.rate.cached_input_per_1m != null
                          ? `$${rateInfo.rate.cached_input_per_1m}/1M cached · `
                          : ''}
                        ${rateInfo.rate.output_per_1m}/1M out
                      </span>
                    ) : (
                      <span className="tag">Rate unconfigured for {draftModel}</span>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-quiet"
                      onClick={() => setEditingRate((v) => !v)}
                    >
                      {editingRate ? 'Cancel' : rateInfo?.pricing_available ? 'Edit rate' : 'Set rate'}
                    </button>
                  </div>

                  {editingRate && (
                    <form
                      onSubmit={handleSaveCustomRate}
                      className="row-wrap"
                      style={{ marginTop: '8px', alignItems: 'flex-end' }}
                    >
                      <div className="field" style={{ gap: '3px', width: '110px' }}>
                        <label htmlFor="rate-in">Input $/1M</label>
                        <input
                          id="rate-in"
                          type="number"
                          step="any"
                          min="0"
                          className="input input-sm"
                          value={rateDraft.input}
                          onChange={(e) => setRateDraft((r) => ({ ...r, input: e.target.value }))}
                          required
                        />
                      </div>
                      <div className="field" style={{ gap: '3px', width: '115px' }}>
                        <label htmlFor="rate-cached">Cached $/1M</label>
                        <input
                          id="rate-cached"
                          type="number"
                          step="any"
                          min="0"
                          className="input input-sm"
                          placeholder="optional"
                          value={rateDraft.cached}
                          onChange={(e) => setRateDraft((r) => ({ ...r, cached: e.target.value }))}
                        />
                      </div>
                      <div className="field" style={{ gap: '3px', width: '110px' }}>
                        <label htmlFor="rate-out">Output $/1M</label>
                        <input
                          id="rate-out"
                          type="number"
                          step="any"
                          min="0"
                          className="input input-sm"
                          value={rateDraft.output}
                          onChange={(e) => setRateDraft((r) => ({ ...r, output: e.target.value }))}
                          required
                        />
                      </div>
                      <button type="submit" className="btn btn-sm" disabled={savingRate}>
                        {savingRate ? 'Saving…' : 'Save rate'}
                      </button>
                    </form>
                  )}
                </div>
              )}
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
