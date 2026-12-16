import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PipelineProvider } from './context/PipelineContext';
import { ThemeProvider } from './context/ThemeContext';
import Sprite from './components/common/Sprite';
import AuthOverlay from './components/AuthOverlay';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import DeleteSessionModal from './components/chat/DeleteSessionModal';
import DashboardView from './views/DashboardView';
import ProvenanceView from './views/ProvenanceView';
import ArchitectureView from './views/ArchitectureView';
import ConflictsView from './views/ConflictsView';
import SourcesView from './views/SourcesView';
import AdminView from './views/AdminView';

const ADMIN_VIEWS = new Set([
  'admin',
  'admin-audit',
  'admin-health',
  'admin-preferences',
  'admin-test-rig',
  'admin-control-center',
]);

function AppContent() {
  const { user, loading, login, logout } = useAuth();
  const [currentView, setCurrentView] = useState('dashboard');
  const [navGroup, setNavGroup] = useState('main');
  const [railOpen, setRailOpen] = useState(false);

  useEffect(() => {
    if (user && user.role !== 'admin') {
      if (navGroup === 'admin' || currentView.startsWith('admin')) {
        setNavGroup('main');
        setCurrentView('dashboard');
      }
    }
  }, [user, navGroup, currentView]);

  useEffect(() => {
    if (!railOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setRailOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [railOpen]);

  if (loading) return null;
  if (!user) {
    return <AuthOverlay onLogin={login} />;
  }

  const handleBackdropClick = (e) => {
    if (railOpen && e.target === e.currentTarget) {
      setRailOpen(false);
    }
  };

  return (
    <div className={`app ${railOpen ? 'rail-open' : ''}`} onClick={handleBackdropClick}>
      <Sidebar
        currentView={currentView}
        setCurrentView={setCurrentView}
        navGroup={navGroup}
        setNavGroup={setNavGroup}
        onNavigate={() => setRailOpen(false)}
      />
      <div className="main">
        <Header
          user={user}
          onLogout={logout}
          currentView={currentView}
          onToggleRail={() => setRailOpen((v) => !v)}
        />
        {currentView === 'dashboard' ? (
          <DashboardView />
        ) : (
          <main className="scroll">
            {currentView === 'provenance' && <ProvenanceView />}
            {currentView === 'architecture' && <ArchitectureView />}
            {currentView === 'conflicts' && <ConflictsView />}
            {currentView === 'sources' && <SourcesView />}
            {ADMIN_VIEWS.has(currentView) && user?.role === 'admin' && (
              <AdminView subView={currentView} />
            )}
          </main>
        )}
      </div>
      <DeleteSessionModal />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <Sprite />
      <AuthProvider>
        <PipelineProvider>
          <AppContent />
        </PipelineProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
