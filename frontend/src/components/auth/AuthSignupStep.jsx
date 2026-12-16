import React, { useState } from 'react';
import { AUTH_API } from '../../config';
import Icon from '../common/Icon';

export default function AuthSignupStep({ email, onEditEmail, onLoginSuccess, onError }) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    if (password.length < 6) {
      onError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      onError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${AUTH_API}/request-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (res.ok) {
        setOtpRequested(true);
        onError(null);
      } else {
        onError(data.detail || 'Failed to request verification code.');
      }
    } catch {
      onError('Network error while requesting verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAndRegister = async (e) => {
    e.preventDefault();
    if (!otp || otp.length !== 6) {
      onError('Enter the 6-digit verification code.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${AUTH_API}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, otp }),
      });
      const data = await res.json();
      if (res.ok && data.access_token) {
        onLoginSuccess(data.access_token, data.user);
      } else {
        onError(data.detail || 'Registration failed.');
      }
    } catch {
      onError('Network error while creating account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      className="auth-form"
      onSubmit={otpRequested ? handleVerifyAndRegister : handleRequestOtp}
      autoComplete="off"
      noValidate
    >
      <div>
        <span className="tag tag-mark">No account found for this email</span>
        <h1 className="t-title" style={{ marginTop: '12px' }}>
          Create your account
        </h1>
        <p className="who" style={{ marginTop: '8px' }}>
          <span>
            <b>{email}</b>
          </span>
          <button type="button" className="link-btn" onClick={onEditEmail}>
            Change
          </button>
        </p>
      </div>

      <div className="field">
        <label htmlFor="authSignupPassword">Choose a password</label>
        <div className="input-wrap">
          <input
            type={showPass ? 'text' : 'password'}
            id="authSignupPassword"
            className="input"
            placeholder="At least 6 characters"
            autoComplete="new-password"
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={otpRequested || loading}
            required
            autoFocus
          />
          <button
            type="button"
            className="icon-btn"
            aria-label={showPass ? 'Hide password' : 'Show password'}
            onClick={() => setShowPass((v) => !v)}
          >
            <Icon name={showPass ? 'eye-off' : 'eye'} />
          </button>
        </div>
      </div>

      <div className="field">
        <label htmlFor="authSignupPasswordConfirm">Confirm password</label>
        <input
          type={showPass ? 'text' : 'password'}
          id="authSignupPasswordConfirm"
          className="input"
          placeholder="Repeat password"
          autoComplete="new-password"
          minLength={6}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          disabled={otpRequested || loading}
          required
        />
      </div>

      {otpRequested && (
        <>
          <div className="field">
            <label htmlFor="authSignupOtp">6-digit email code</label>
            <input
              type="text"
              id="authSignupOtp"
              className="input otp"
              placeholder="000000"
              maxLength={6}
              inputMode="numeric"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ''))}
              disabled={loading}
              required
              autoFocus
            />
          </div>
          <div className="auth-row">
            <span>Sent a code to your email.</span>
            <button
              type="button"
              className="link-btn"
              onClick={handleRequestOtp}
              disabled={loading}
            >
              Resend code
            </button>
          </div>
        </>
      )}

      <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
        {loading
          ? 'Processing…'
          : otpRequested
            ? 'Verify and create account'
            : 'Send verification code'}
      </button>
    </form>
  );
}
