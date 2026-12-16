import React, { useState, useEffect, useCallback } from 'react';
import { API_BASE } from '../../config';
import { useTheme } from '../../context/ThemeContext';
import Icon from '../../components/common/Icon';

const DEFAULT_SERVICES = [
  {
    id: 'supabase_db',
    name: 'Supabase PostgreSQL',
    sub: 'Primary database',
    status: 'idle',
    healthy: false,
    latency_ms: 0,
    message: 'Not tested yet.',
  },
  {
    id: 'smtp2go',
    name: 'SMTP2GO',
    sub: 'Transactional email',
    status: 'idle',
    healthy: false,
    latency_ms: 0,
    message: 'Not tested yet.',
  },
  {
    id: 'websocket_core',
    name: 'WebSocket telemetry',
    sub: 'Pipeline progress events',
    status: 'idle',
    healthy: false,
    latency_ms: 0,
    message: 'Not tested yet.',
  },
  {
    id: 'cloudflare_r2',
    name: 'Cloudflare R2',
    sub: 'Response payload storage',
    status: 'idle',
    healthy: false,
    latency_ms: 0,
    message: 'Not tested yet.',
  },
  {
    id: 'data_sources',
    name: 'Data sources',
    sub: 'Stack Overflow, GitHub, Hacker News',
    status: 'idle',
    healthy: false,
    latency_ms: 0,
    message: 'Not tested yet.',
  },
  {
    id: 'llm_api',
    name: 'LLM gateway',
    sub: 'Configured AI providers',
    status: 'idle',
    healthy: false,
    latency_ms: 0,
    message: 'Not tested yet.',
  },
];

function getStatusBadge(svc, isLoading) {
  if (isLoading) return { cls: 'status-pend', label: 'Checking' };
  if (svc.status === 'idle') return { cls: 'status-idle', label: 'Idle' };
  if (svc.healthy && svc.status !== 'degraded') return { cls: 'status-ok', label: 'Online' };
  if (svc.status === 'degraded' || svc.status === 'warn') return { cls: 'status-warn', label: 'Slow' };
  return { cls: 'status-err', label: 'Down' };
}

export default function SystemHealthView() {
  const { showToast } = useTheme();

  const [healthData, setHealthData] = useState(() => {
    try {
      const saved = localStorage.getItem('ci_admin_health_data');
      if (saved) {
        const parsed = JSON.parse(saved);
        const merged = DEFAULT_SERVICES.map((def) => {
          const found = parsed.services?.find((s) => s.id === def.id);
          return found ? { ...def, ...found } : def;
        });
        return { ...parsed, services: merged };
      }
    } catch {
      // ignore storage errors
    }
    return { services: DEFAULT_SERVICES, overall_status: 'idle' };
  });

  const [sparks, setSparks] = useState(() => {
    try {
      const saved = localStorage.getItem('ci_admin_health_sparks');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const [loadingServices, setLoadingServices] = useState({});
  const [error, setError] = useState(null);
  const [lastChecked, setLastChecked] = useState(() => {
    const saved = localStorage.getItem('ci_admin_health_last_checked');
    return saved ? new Date(saved) : null;
  });
  const [timeUntilNextCheck, setTimeUntilNextCheck] = useState(600);

  const runHealthCheck = useCallback(
    async (serviceId = null) => {
      if (serviceId) {
        setLoadingServices((prev) => ({ ...prev, [serviceId]: true }));
      } else {
        const allLoading = {};
        DEFAULT_SERVICES.forEach((s) => {
          allLoading[s.id] = true;
        });
        setLoadingServices(allLoading);
        setTimeUntilNextCheck(600);
      }

      setError(null);

      try {
        const token = localStorage.getItem('auth_token');
        const url = serviceId
          ? `${API_BASE}/auth/system-health?service=${serviceId}`
          : `${API_BASE}/auth/system-health`;

        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!res.ok) {
          throw new Error(`Health check failed (HTTP ${res.status}).`);
        }

        const data = await res.json();

        setHealthData((prev) => {
          const updatedList = [...prev.services];
          data.services.forEach((svc) => {
            const idx = updatedList.findIndex((x) => x.id === svc.id);
            const merged = idx !== -1 ? { ...updatedList[idx], ...svc } : svc;
            if (idx !== -1) updatedList[idx] = merged;
            else updatedList.push(merged);
          });

          const tested = updatedList.filter((s) => s.status !== 'idle');
          const allHealthy = tested.length > 0 && tested.every((s) => s.healthy);
          const anyErr = updatedList.some((s) => s.status === 'error');
          const next = {
            ...data,
            services: updatedList,
            overall_status: tested.length === 0 ? 'idle' : allHealthy ? 'active' : anyErr ? 'error' : 'degraded',
          };
          localStorage.setItem('ci_admin_health_data', JSON.stringify(next));
          return next;
        });

        setSparks((prev) => {
          const next = { ...prev };
          data.services.forEach((svc) => {
            const existing = Array.isArray(next[svc.id]) ? next[svc.id] : [];
            const point = svc.healthy ? Math.max(1, Math.round(svc.latency_ms || 1)) : 0;
            next[svc.id] = [...existing.slice(-9), point];
          });
          localStorage.setItem('ci_admin_health_sparks', JSON.stringify(next));
          return next;
        });

        const checkTime = new Date();
        setLastChecked(checkTime);
        localStorage.setItem('ci_admin_health_last_checked', checkTime.toISOString());

        showToast(serviceId ? 'Service checked' : 'All services checked');
      } catch (err) {
        setError(err.message || 'Unable to run system check.');
      } finally {
        if (serviceId) {
          setLoadingServices((prev) => ({ ...prev, [serviceId]: false }));
        } else {
          setLoadingServices({});
        }
      }
    },
    [showToast]
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeUntilNextCheck((prev) => {
        if (prev <= 1) {
          runHealthCheck();
          return 600;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [runHealthCheck]);

  const services = healthData.services || DEFAULT_SERVICES;
  const testedServices = services.filter((s) => s.status !== 'idle');
  const healthyCount = testedServices.filter((s) => s.healthy && s.status !== 'degraded').length;
  const issues = testedServices.filter((s) => !s.healthy || s.status === 'degraded');

  const mins = Math.floor(timeUntilNextCheck / 60);
  const secs = String(timeUntilNextCheck % 60).padStart(2, '0');
  const anyLoading = Object.values(loadingServices).some(Boolean);

  return (
    <section className="view view-wide" aria-label="System check">
      {error && (
        <div className="banner-err" style={{ marginBottom: '20px' }} role="alert">
          <div>
            <div className="t-sub">Diagnostic error</div>
            <p className="t-small" style={{ marginTop: '4px' }}>{error}</p>
          </div>
          <button type="button" className="btn btn-sm btn-danger" onClick={() => runHealthCheck()}>
            Retry all
          </button>
        </div>
      )}

      <div className="paper">
        <div
          className="sheet-pad"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: '24px',
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <p className="summary">
              {testedServices.length === 0 ? (
                <>
                  Run diagnostics to verify <b>{services.length} services</b> across storage, email,
                  and AI providers.
                </>
              ) : (
                <>
                  <b>{healthyCount} of {services.length} services</b> are healthy.
                  {issues.length > 0 && (
                    <>
                      {' '}
                      {issues.map((s) => `${s.name} is ${s.status === 'degraded' ? 'slow' : 'down'}`).join('; ')}.
                    </>
                  )}
                </>
              )}
            </p>
            {lastChecked && (
              <p className="t-xs t-dim" style={{ marginTop: '6px' }}>
                Last checked at {lastChecked.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </p>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <span className="countdown">
              Next automatic check in <b>{mins}:{secs}</b>
            </span>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => runHealthCheck()}
              disabled={anyLoading}
            >
              <Icon name="refresh" />
              <span>{anyLoading ? 'Testing…' : 'Test all services'}</span>
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Service</th>
                <th>Status</th>
                <th className="num">Response</th>
                <th>Recent checks</th>
                <th>Detail</th>
                <th className="num"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {services.map((svc) => {
                const isLoading = Boolean(loadingServices[svc.id]);
                const badge = getStatusBadge(svc, isLoading);
                const sparkVals = sparks[svc.id] || [];
                const maxVal = Math.max(1, ...sparkVals);

                return (
                  <tr key={svc.id}>
                    <td>
                      <div className="svc">
                        <b>{svc.name}</b>
                        <small>{svc.sub || svc.type}</small>
                      </div>
                    </td>
                    <td>
                      <span className={`status ${badge.cls}`}>{badge.label}</span>
                    </td>
                    <td className="num code">
                      {svc.status === 'idle' || svc.latency_ms == null ? '—' : `${Math.round(svc.latency_ms)} ms`}
                    </td>
                    <td>
                      {sparkVals.length > 0 ? (
                        <span className="spark" aria-hidden="true">
                          {sparkVals.map((v, i) => (
                            <i
                              key={i}
                              className={v === 0 ? 'is-bad' : undefined}
                              style={{
                                height: v === 0 ? '100%' : `${Math.max(10, Math.round((v / maxVal) * 100))}%`,
                              }}
                            />
                          ))}
                        </span>
                      ) : (
                        <span className="t-xs t-dim">—</span>
                      )}
                    </td>
                    <td className="detail wrap">{svc.message}</td>
                    <td className="num">
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={isLoading}
                        onClick={() => runHealthCheck(svc.id)}
                      >
                        Test
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
