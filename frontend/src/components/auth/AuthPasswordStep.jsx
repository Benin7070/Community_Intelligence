import React, { useState } from 'react';
import { AUTH_API } from '../../config';
import Icon from '../common/Icon';

export default function AuthPasswordStep({
  email,
  onEditEmail,
  onLoginSuccess,
  onSwitchToOtp,
  onError,
}) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!password) {
      onError('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${AUTH_API}/login-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();

      if (res.ok && data.access_token) {
        onLoginSuccess(data.access_token, data.user);
      } else {
        onError(data.detail || 'Invalid password.');
      }
    } catch {
      onError('Network error while signing in.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${AUTH_API}/request-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (res.ok) {
        onSwitchToOtp();
      } else {
        onError(data.detail || 'Failed to request verification code.');
      }
    } catch {
      onError('Network error while requesting code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="auth-form" onSubmit={handleSubmit} autoComplete="on" noValidate>
      <div>
        <h1 className="t-title">
          <span className="mark-underline">Welcome back</span>
        </h1>
        <p className="who" style={{ marginTop: '8px' }}>
          <span>
            Signing in as <b>{email}</b>
          </span>
          <button type="button" className="link-btn" onClick={onEditEmail}>
            Change
          </button>
        </p>
      </div>

      <div className="field">
        <label htmlFor="authLoginPassword">Password</label>
        <div className="input-wrap">
          <input
            type={showPassword ? 'text' : 'password'}
            id="authLoginPassword"
            name="password"
            className="input"
            placeholder="Enter your password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
            required
            autoFocus
          />
          <button
            type="button"
            className="icon-btn"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            onClick={() => setShowPassword((v) => !v)}
          >
            <Icon name={showPassword ? 'eye-off' : 'eye'} />
          </button>
        </div>
      </div>

      <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
        {loading ? 'Signing in…' : 'Sign in'}
      </button>

      <div className="divider">or</div>

      <button
        type="button"
        className="btn btn-block"
        onClick={handleRequestOtp}
        disabled={loading}
      >
        Email me a sign-in code
      </button>
    </form>
  );
}
