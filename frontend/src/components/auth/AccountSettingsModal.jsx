import React, { useState, useEffect, useRef } from 'react';
import { AUTH_API } from '../../config';
import { useAuth } from '../../context/AuthContext';
import Icon from '../common/Icon';

export default function AccountSettingsModal({ open, user, onClose }) {
  const { token } = useAuth();
  const dialogRef = useRef(null);

  const [mode, setMode] = useState('idle'); // 'idle' | 'request_otp' | 'reset_form'
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setMode('idle');
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSuccess(null);
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const handleDialogClick = (e) => {
    if (e.target === dialogRef.current) {
      onClose();
    }
  };

  const authHeader = token || localStorage.getItem('auth_token');

  const handleRequestOtp = async () => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`${AUTH_API}/password-reset/request-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authHeader}`,
        },
      });
      const data = await res.json();
      if (res.ok) {
        setMode('reset_form');
      } else {
        setError(data.detail || 'Failed to send verification code.');
      }
    } catch {
      setError('Network error requesting verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitReset = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!otp || otp.length !== 6) {
      setError('Enter the 6-digit verification code.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${AUTH_API}/password-reset/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authHeader}`,
        },
        body: JSON.stringify({ otp, new_password: newPassword }),
      });
      const data = await res.json();
      if (res.ok) {
        setSuccess('Password updated.');
        setMode('idle');
        setOtp('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        setError(data.detail || 'Failed to update password.');
      }
    } catch {
      setError('Network error updating password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="dlg dlg-sm"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={handleDialogClick}
      aria-labelledby="dlg-acct-title"
    >
      <div className="dlg-head">
        <div>
          <h2 className="t-head" id="dlg-acct-title">Account settings</h2>
          <p className="t-small t-muted" style={{ marginTop: '2px' }}>
            Session identity and password recovery
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>

      <div className="dlg-body stack-lg">
        <div className="profile-box">
          <span className="avatar">
            {(user?.email ? user.email.split('@')[0].slice(0, 2) : 'U').toUpperCase()}
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{user?.email}</div>
            <div className="row-wrap" style={{ marginTop: '4px' }}>
              <span className="tag tag-pen">
                {user?.role === 'admin' ? 'Administrator' : 'Member'}
              </span>
              <span className="status status-ok">Active session</span>
            </div>
          </div>
        </div>

        {error && (
          <div className="field-error" role="alert">
            <Icon name="warn" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="note-ok-box">
            <Icon name="check" />
            <span>{success}</span>
          </div>
        )}

        <hr className="rule" />

        {mode === 'idle' && (
          <div className="row-between">
            <div>
              <div style={{ fontWeight: 600 }}>Password &amp; OTP sign-in</div>
              <p className="t-small t-muted">
                Reset your password via 6-digit email verification.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setMode('request_otp');
                setError(null);
                setSuccess(null);
              }}
            >
              Change password
            </button>
          </div>
        )}

        {mode === 'request_otp' && (
          <div className="stack-md">
            <p className="t-small t-muted">
              We will send a 6-digit verification code to <b>{user?.email}</b>.
            </p>
            <div className="row-end">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setMode('idle')}
                disabled={loading}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleRequestOtp}
                disabled={loading}
              >
                {loading ? 'Sending…' : 'Send code'}
              </button>
            </div>
          </div>
        )}

        {mode === 'reset_form' && (
          <form onSubmit={handleSubmitReset} className="stack-md">
            <div className="field">
              <label htmlFor="accountResetOtp">6-digit code</label>
              <input
                type="text"
                id="accountResetOtp"
                className="input otp"
                maxLength={6}
                inputMode="numeric"
                placeholder="000000"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ''))}
                disabled={loading}
                required
                autoFocus
              />
            </div>

            <div className="field">
              <label htmlFor="accountResetNewPassword">New password</label>
              <div className="input-wrap">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  id="accountResetNewPassword"
                  className="input"
                  minLength={6}
                  placeholder="At least 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={loading}
                  required
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowNewPassword((v) => !v)}
                >
                  <Icon name={showNewPassword ? 'eye-off' : 'eye'} />
                </button>
              </div>
            </div>

            <div className="field">
              <label htmlFor="accountResetConfirmPassword">Confirm password</label>
              <input
                type={showNewPassword ? 'text' : 'password'}
                id="accountResetConfirmPassword"
                className="input"
                minLength={6}
                placeholder="Repeat new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={loading}
                required
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
              <button
                type="button"
                className="link-btn t-small"
                onClick={handleRequestOtp}
                disabled={loading}
              >
                Resend code
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setMode('idle')}
                  disabled={loading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={loading}
                >
                  {loading ? 'Updating…' : 'Update password'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
