import React, { useState, useEffect } from 'react';
import { AUTH_API } from '../../config';

export default function AuthOtpStep({
  email,
  onEditEmail,
  onLoginSuccess,
  onSwitchToPassword,
  onError,
}) {
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(30);

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = setInterval(() => {
      setCountdown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!otp || otp.length !== 6) {
      onError('Enter the 6-digit verification code.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${AUTH_API}/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp }),
      });
      const data = await res.json();

      if (res.ok && data.access_token) {
        onLoginSuccess(data.access_token, data.user);
      } else {
        onError(data.detail || 'Invalid verification code.');
      }
    } catch {
      onError('Network error while verifying code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (countdown > 0 || loading) return;
    setLoading(true);
    try {
      const res = await fetch(`${AUTH_API}/request-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.ok) {
        setCountdown(30);
        onError(null);
      } else {
        const data = await res.json();
        onError(data.detail || 'Failed to resend code.');
      }
    } catch {
      onError('Network error while resending code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="auth-form" onSubmit={handleSubmit} autoComplete="off" noValidate>
      <div>
        <h1 className="t-title">
          <span className="mark-underline">Enter your code</span>
        </h1>
        <p className="who" style={{ marginTop: '8px' }}>
          <span>
            We sent 6 digits to <b>{email}</b>
          </span>
          <button type="button" className="link-btn" onClick={onEditEmail}>
            Change
          </button>
        </p>
      </div>

      <div className="field">
        <label htmlFor="authOtp">6-digit code</label>
        <input
          type="text"
          id="authOtp"
          name="one-time-code"
          className="input otp"
          placeholder="000000"
          maxLength={6}
          inputMode="numeric"
          autoComplete="one-time-code"
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ''))}
          disabled={loading}
          required
          autoFocus
        />
      </div>

      <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
        {loading ? 'Verifying…' : 'Verify and continue'}
      </button>

      <div className="auth-row">
        <span>
          {countdown > 0
            ? `Resend code in 0:${String(countdown).padStart(2, '0')}`
            : "Didn't receive a code?"}
        </span>
        <button
          type="button"
          className="link-btn"
          onClick={handleResend}
          disabled={countdown > 0 || loading}
        >
          Resend code
        </button>
      </div>

      <button
        type="button"
        className="link-btn"
        style={{ justifySelf: 'start' }}
        onClick={onSwitchToPassword}
      >
        Back to password sign-in
      </button>
    </form>
  );
}
