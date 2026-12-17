import React, { useState } from 'react';
import { AUTH_API } from '../../config';

export default function AuthEmailStep({ onNext, onError }) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      onError('Enter a valid email address.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${AUTH_API}/check-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json();

      if (res.ok) {
        onNext(cleanEmail, Boolean(data.exists));
      } else {
        onError(data.detail || 'Failed to check email.');
      }
    } catch {
      onError('Network error while checking email.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="auth-form" onSubmit={handleSubmit} autoComplete="on" noValidate>
      <div>
        <h1 className="t-title">
          <span className="mark-underline">Sign in</span> or create an account
        </h1>
        <p className="t-muted" style={{ marginTop: '6px' }}>
          Enter your email. We&apos;ll find your account or set up a new one.
        </p>
      </div>

      <div className="field">
        <label htmlFor="authEmail">Email</label>
        <input
          type="email"
          id="authEmail"
          name="email"
          className="input"
          placeholder="name@example.com"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={loading}
          autoFocus
        />
      </div>

      <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
        {loading ? 'Checking…' : 'Continue'}
      </button>

      <p className="auth-legal">
        Sign in with a password or a 6-digit one-time verification code sent to your inbox.
      </p>
    </form>
  );
}
