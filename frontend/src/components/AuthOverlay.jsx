import React, { useState } from 'react';
import BrandMark from './common/BrandMark';
import Icon from './common/Icon';
import { GitHubRepoLink } from './common/GitHubLink';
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
          <span className="auth-kicker">What is Community-Based Intelligence?</span>
          <h2 className="t-display">Real developer proof over a single guess.</h2>
          <p>
            Community-based intelligence brings together real solutions, debates, and fixes shared by
            practitioners across open developer communities—such as GitHub, Stack Overflow, forums,
            and more. It matters because a single summary or popular post can be outdated or
            one-sided; weighing accepted fixes, recency, and agreement helps uncover what actually
            works in practice.
          </p>
        </div>

        <div className="auth-uses" aria-label="About this platform">
          <span className="auth-kicker">About this platform</span>
          <ul className="auth-use-list">
            <li>
              <span className="auth-use-num">01</span>
              <div>
                <b>Weighs proven evidence, not just raw likes</b>
                <span>
                  Checks accepted answers, freshness, contributor track records, and duplicate posts so tested solutions rise first.
                </span>
              </div>
            </li>
            <li>
              <span className="auth-use-num">02</span>
              <div>
                <b>Shows conflicts &amp; warns when proof is thin</b>
                <span>
                  Highlights catches and differing opinions cleanly, and honestly holds back instead of guessing when data is missing.
                </span>
              </div>
            </li>
            <li>
              <span className="auth-use-num">03</span>
              <div>
                <b>Side-by-side LLM comparison for pure testing</b>
                <span>
                  Routes complex questions through community verification alongside a standard AI answer so you can test and judge which is better.
                </span>
              </div>
            </li>
          </ul>
        </div>
      </aside>

      <section className="auth-main">
        <div className="auth-main-top">
          <GitHubRepoLink className="repo-btn" label="GitHub" iconSize={15} />
        </div>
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
