import React, { useState } from 'react';
import BrandMark from './common/BrandMark';
import Icon from './common/Icon';
import AuthEmailStep from './auth/AuthEmailStep';
import AuthPasswordStep from './auth/AuthPasswordStep';
import AuthOtpStep from './auth/AuthOtpStep';
import AuthSignupStep from './auth/AuthSignupStep';

export default function AuthOverlay({ onLogin }) {
  const [step, setStep] = useState('email'); // 'email' | 'password' | 'otp' | 'signup'
  const [email, setEmail] = useState('');
  const [error, setError] = useState(null);

  const handleEmailNext = (submittedEmail, isRegistered) => {
    setEmail(submittedEmail);
    setError(null);
    setStep(isRegistered ? 'password' : 'signup');
  };

  const handleEditEmail = () => {
    setStep('email');
    setError(null);
  };

  return (
    <main className="auth">
      <aside className="auth-side">
        <div className="rail-brand">
          <BrandMark />
          <span className="rail-word">Community<br />Intelligence</span>
        </div>

        <div className="auth-pitch">
          <h2 className="t-display">Two answers to every question.</h2>
          <p>
            One from a standard model, one built from what Stack Overflow, GitHub and Hacker News
            actually say. You pick the one that holds up, and your choice is saved.
          </p>
        </div>

        <div className="pages" aria-hidden="true">
          <div className="pg pg-a">
            <span className="badge">A</span>
            <i className="ln" style={{ width: '92%' }} />
            <i className="ln" style={{ width: '78%' }} />
            <i className="ln hl" style={{ width: '86%' }} />
            <i className="ln" style={{ width: '64%' }} />
            <i className="ln" style={{ width: '90%' }} />
            <i className="ln hl" style={{ width: '52%' }} />
            <i className="ln" style={{ width: '70%' }} />
          </div>
          <div className="pg pg-b">
            <span className="badge badge-b">B</span>
            <i className="ln" style={{ width: '88%' }} />
            <i className="ln hl" style={{ width: '94%' }} />
            <i className="ln pen" style={{ width: '72%' }} />
            <i className="ln hl" style={{ width: '80%' }} />
            <i className="ln" style={{ width: '60%' }} />
            <i className="ln pen" style={{ width: '84%' }} />
            <i className="ln" style={{ width: '46%' }} />
          </div>
        </div>
      </aside>

      <section className="auth-main">
        <div style={{ width: '100%', maxWidth: '380px', display: 'grid', gap: '16px' }}>
          {error && (
            <div className="field-error" role="alert">
              <Icon name="warn" />
              <span>{error}</span>
            </div>
          )}

          {step === 'email' && (
            <AuthEmailStep onNext={handleEmailNext} onError={setError} />
          )}

          {step === 'password' && (
            <AuthPasswordStep
              email={email}
              onEditEmail={handleEditEmail}
              onLoginSuccess={onLogin}
              onSwitchToOtp={() => {
                setStep('otp');
                setError(null);
              }}
              onError={setError}
            />
          )}

          {step === 'otp' && (
            <AuthOtpStep
              email={email}
              onEditEmail={handleEditEmail}
              onLoginSuccess={onLogin}
              onSwitchToPassword={() => {
                setStep('password');
                setError(null);
              }}
              onError={setError}
            />
          )}

          {step === 'signup' && (
            <AuthSignupStep
              email={email}
              onEditEmail={handleEditEmail}
              onLoginSuccess={onLogin}
              onError={setError}
            />
          )}
        </div>
      </section>
    </main>
  );
}
