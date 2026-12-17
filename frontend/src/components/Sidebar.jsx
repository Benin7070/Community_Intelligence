import React, { useState, useEffect, useRef } from 'react';
import { usePipeline } from '../context/PipelineContext';
import { useAuth } from '../context/AuthContext';
import Icon from './common/Icon';
import BrandMark from './common/BrandMark';
import AccountSettingsModal from './auth/AccountSettingsModal';

function RailUserFooter({ onNavigate }) {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointer = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const emailPrefix = user?.email ? user.email.split('@')[0] : 'U';
  const initials = emailPrefix.slice(0, 2).toUpperCase();
  const roleLabel = user?.role === 'admin' ? 'Administrator' : 'Member';

  return (
    <div className="rail-foot">
      <div className="rail-user" ref={menuRef}>
        <button
          type="button"
          className="rail-user-btn"
          aria-haspopup="true"
          aria-expanded={menuOpen}
          aria-label="Account menu"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <span className="rail-user-avatar" aria-hidden="true">
            {initials}
          </span>
          <span className="rail-user-meta">
            <span className="rail-user-email">{user?.email || 'Signed in'}</span>
            <span className="rail-user-role">{roleLabel}</span>
          </span>
          <span className="rail-user-chev" aria-hidden="true">
            <Icon name="chevron" />
          </span>
        </button>

        {menuOpen && (
          <div className="rail-user-menu" role="menu">
            <div className="rail-user-menu-head">
              <b>{user?.email}</b>
              <span className="rail-user-role">{roleLabel}</span>
            </div>
            <button
              type="button"
              className="rail-user-menu-item"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setShowSettings(true);
                if (onNavigate) onNavigate();
              }}
            >
              <Icon name="user" />
              <span>Account settings</span>
            </button>
            <button
              type="button"
              className="rail-user-menu-item is-danger"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                if (onNavigate) onNavigate();
                logout();
              }}
            >
              <Icon name="logout" />
              <span>Sign out</span>
            </button>
          </div>
        )}
      </div>

      <AccountSettingsModal
        open={showSettings}
        user={user}
        onClose={() => setShowSettings(false)}
      />
    </div>
  );
}

function formatSessionDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (date.toDateString() === yest.toDateString()) {
    return 'Yesterday';
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export default function Sidebar({ currentView, setCurrentView, navGroup, setNavGroup, onNavigate }) {
  const { historyList, loadChat, activeChatId, startNewChat, requestDeleteChat } = usePipeline();
  const { user } = useAuth();

  const handleDeleteClick = (e, chat) => {
    e.stopPropagation();
    requestDeleteChat(chat);
  };

  const selectView = (view, group = navGroup) => {
    setNavGroup(group);
    setCurrentView(view);
    onNavigate?.();
  };

  if (navGroup === 'admin' && user?.role === 'admin') {
    return (
      <aside className="rail" aria-label="Admin navigation">
        <div className="rail-band">Admin console</div>
        <button
          type="button"
          className="rail-brand"
          style={{ border: 0, background: 'transparent', textAlign: 'left', color: 'inherit' }}
          onClick={() => selectView('admin', 'admin')}
          aria-label="Community Intelligence admin"
        >
          <BrandMark />
          <span className="rail-word">Community<br />Intelligence</span>
        </button>

        <nav className="rail-nav">
          <button
            type="button"
            className="rail-link"
            onClick={() => selectView('dashboard', 'main')}
          >
            <Icon name="back" />
            <span>Back to console</span>
          </button>
        </nav>

        <div className="rail-head"><span>Manage</span></div>
        <nav className="rail-nav">
          <button
            type="button"
            className="rail-link"
            aria-current={currentView === 'admin' ? 'page' : undefined}
            onClick={() => selectView('admin', 'admin')}
          >
            <Icon name="user" />
            <span>Users</span>
          </button>
          <button
            type="button"
            className="rail-link"
            aria-current={currentView === 'admin-preferences' ? 'page' : undefined}
            onClick={() => selectView('admin-preferences', 'admin')}
          >
            <Icon name="collate" />
            <span>Chat records</span>
          </button>
          <button
            type="button"
            className="rail-link"
            aria-current={currentView === 'admin-audit' ? 'page' : undefined}
            onClick={() => selectView('admin-audit', 'admin')}
          >
            <Icon name="doc" />
            <span>Audit log</span>
          </button>
        </nav>

        <div className="rail-head"><span>Pipeline</span></div>
        <nav className="rail-nav">
          <button
            type="button"
            className="rail-link"
            aria-current={currentView === 'admin-test-rig' ? 'page' : undefined}
            onClick={() => selectView('admin-test-rig', 'admin')}
          >
            <Icon name="flow" />
            <span>Test rig</span>
          </button>
          <button
            type="button"
            className="rail-link"
            aria-current={currentView === 'admin-health' ? 'page' : undefined}
            onClick={() => selectView('admin-health', 'admin')}
          >
            <Icon name="pulse" />
            <span>System check</span>
          </button>
          <button
            type="button"
            className="rail-link"
            aria-current={currentView === 'admin-control-center' ? 'page' : undefined}
            onClick={() => selectView('admin-control-center', 'admin')}
          >
            <Icon name="sliders" />
            <span>Control center</span>
          </button>
        </nav>

        <RailUserFooter onNavigate={onNavigate} />
      </aside>
    );
  }

  return (
    <aside className="rail" aria-label="Main navigation">
      <button
        type="button"
        className="rail-brand"
        style={{ border: 0, background: 'transparent', textAlign: 'left', color: 'inherit' }}
        onClick={() => selectView('dashboard', 'main')}
        aria-label="Community Intelligence home"
      >
        <BrandMark />
        <span className="rail-word">Community<br />Intelligence</span>
      </button>

      <nav className="rail-nav">
        <button
          type="button"
          className="rail-link"
          aria-current={currentView === 'dashboard' ? 'page' : undefined}
          onClick={() => selectView('dashboard', 'main')}
        >
          <Icon name="compare" />
          <span>Console</span>
        </button>
        <button
          type="button"
          className="rail-link"
          aria-current={currentView === 'architecture' ? 'page' : undefined}
          onClick={() => selectView('architecture', 'main')}
        >
          <Icon name="layers" />
          <span>Blueprint</span>
        </button>
        <button
          type="button"
          className="rail-link"
          aria-current={currentView === 'sources' ? 'page' : undefined}
          onClick={() => selectView('sources', 'main')}
        >
          <Icon name="db" />
          <span>Data sources</span>
        </button>
        <button
          type="button"
          className="rail-link"
          aria-current={currentView === 'provenance' ? 'page' : undefined}
          onClick={() => selectView('provenance', 'main')}
        >
          <Icon name="flow" />
          <span>Provenance</span>
        </button>
        <button
          type="button"
          className="rail-link"
          aria-current={currentView === 'conflicts' ? 'page' : undefined}
          onClick={() => selectView('conflicts', 'main')}
        >
          <Icon name="warn" />
          <span>Conflicts</span>
        </button>
      </nav>

      {user?.role === 'admin' && (
        <div className="rail-admin">
          <button
            type="button"
            className="rail-link"
            onClick={() => selectView('admin', 'admin')}
          >
            <Icon name="shield" />
            <span>Admin console</span>
          </button>
        </div>
      )}

      <div className="rail-head">
        <span>Sessions</span>
        <button
          type="button"
          className="icon-btn"
          aria-label="New session"
          title="New session"
          onClick={() => {
            startNewChat();
            selectView('dashboard', 'main');
          }}
        >
          <Icon name="plus" />
        </button>
      </div>

      <div className="sess">
        {historyList && historyList.length > 0 ? (
          historyList.map((chat) => {
            const isCurrent = activeChatId === chat.id && currentView === 'dashboard';
            return (
              <div key={chat.id} className="sess-row">
                <button
                  type="button"
                  className="sess-item"
                  aria-current={isCurrent ? 'true' : undefined}
                  onClick={() => {
                    loadChat(chat.id);
                    selectView('dashboard', 'main');
                  }}
                  title={chat.title}
                >
                  <span className="sess-t">{chat.title}</span>
                  <span className="sess-d">{formatSessionDate(chat.updated_at || chat.created_at)}</span>
                </button>
                <button
                  type="button"
                  className="sess-del"
                  aria-label={`Delete session ${chat.title}`}
                  title="Delete session"
                  onClick={(e) => handleDeleteClick(e, chat)}
                >
                  <Icon name="trash" />
                </button>
              </div>
            );
          })
        ) : (
          <p className="sess-d" style={{ padding: '8px 12px' }}>No saved sessions yet.</p>
        )}
      </div>

      <RailUserFooter onNavigate={onNavigate} />
    </aside>
  );
}
