import React, { useState, useEffect } from 'react';
import { usePipeline } from '../context/PipelineContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Icon from './common/Icon';
import BrandMark from './common/BrandMark';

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
  const { historyList, loadChat, activeChatId, startNewChat, deleteChat } = usePipeline();
  const { user } = useAuth();
  const { showToast } = useTheme();
  const [armedChatId, setArmedChatId] = useState(null);

  useEffect(() => {
    if (!armedChatId) return undefined;
    const t = setTimeout(() => setArmedChatId(null), 3000);
    return () => clearTimeout(t);
  }, [armedChatId]);

  const handleDeleteClick = async (e, chatId) => {
    e.stopPropagation();
    if (armedChatId !== chatId) {
      setArmedChatId(chatId);
      return;
    }
    setArmedChatId(null);
    const res = await deleteChat(chatId);
    if (res.ok) {
      showToast('Session deleted');
    } else {
      showToast(res.error || 'Could not delete session');
    }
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
            const isArmed = armedChatId === chat.id;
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
                  className={`sess-del ${isArmed ? 'is-armed' : ''}`}
                  aria-label={isArmed ? `Confirm delete session ${chat.title}` : `Delete session ${chat.title}`}
                  title={isArmed ? 'Click again to delete session' : 'Delete session'}
                  onClick={(e) => handleDeleteClick(e, chat.id)}
                >
                  {isArmed ? 'Delete?' : <Icon name="trash" />}
                </button>
              </div>
            );
          })
        ) : (
          <p className="sess-d" style={{ padding: '8px 12px' }}>No saved sessions yet.</p>
        )}
      </div>

      {user?.role === 'admin' && (
        <div className="rail-foot">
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
    </aside>
  );
}
