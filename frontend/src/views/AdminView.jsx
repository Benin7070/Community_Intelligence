import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Icon from '../components/common/Icon';
import SystemHealthView from './admin/SystemHealthView';
import UserPreferencesView from './admin/UserPreferencesView';
import AdminTestRigView from './AdminTestRigView';
import ControlCenterView from './admin/ControlCenterView';
import { API_BASE } from '../config';

function formatJoined(iso) {
  if (!iso) return 'Directory';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Directory';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function AdminView({ subView = 'admin' }) {
  const { user: currentUser } = useAuth();
  const { showToast } = useTheme();

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [armedDeleteId, setArmedDeleteId] = useState(null);
  const [auditLogs, setAuditLogs] = useState([
    {
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      action: 'Opened admin session',
      target: '—',
      result: 'Done',
    },
  ]);

  // Add user native <dialog>
  const addDlgRef = useRef(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('normal');
  const [provisionLoading, setProvisionLoading] = useState(false);
  const [provisionError, setProvisionError] = useState('');

  const addAuditLog = useCallback((action, target) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setAuditLogs((prev) => [{ time, action, target: target || '—', result: 'Done' }, ...prev]);
  }, []);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem('auth_token');
      if (!token) return;

      const res = await fetch(`${API_BASE}/auth/users`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        if (res.status === 403) {
          showToast('Administrative privileges required.');
          return;
        }
        throw new Error('Failed to retrieve user directory.');
      }

      const data = await res.json();
      setUsers(data);
    } catch (err) {
      showToast(err.message);
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (subView === 'admin') {
      fetchUsers();
    }
  }, [subView, fetchUsers]);

  useEffect(() => {
    const dlg = addDlgRef.current;
    if (!dlg) return;
    if (showAddModal && !dlg.open) {
      setProvisionError('');
      dlg.showModal();
    } else if (!showAddModal && dlg.open) {
      dlg.close();
    }
  }, [showAddModal]);

  useEffect(() => {
    if (armedDeleteId == null) return undefined;
    const t = setTimeout(() => setArmedDeleteId(null), 3000);
    return () => clearTimeout(t);
  }, [armedDeleteId]);

  const handleToggleSuspend = async (u) => {
    const newStatus = u.is_suspended === 1 ? 0 : 1;
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/auth/users/${u.id}/suspend`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ is_suspended: newStatus }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update suspension status.');
      }

      const updated = await res.json();
      setUsers((prev) =>
        prev.map((row) => (row.id === u.id ? { ...row, is_suspended: updated.is_suspended } : row))
      );
      showToast(newStatus === 1 ? 'Account suspended' : 'Account unsuspended');
      addAuditLog(newStatus === 1 ? 'Suspended account' : 'Unsuspended account', u.email);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleToggleBypass = async (u) => {
    const newStatus = u.bypass_maintenance === 1 ? 0 : 1;
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/auth/users/${u.id}/bypass`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bypass_maintenance: newStatus }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update bypass status.');
      }

      const updated = await res.json();
      setUsers((prev) =>
        prev.map((row) =>
          row.id === u.id ? { ...row, bypass_maintenance: updated.bypass_maintenance } : row
        )
      );
      showToast(`Maintenance bypass ${newStatus === 1 ? 'enabled' : 'disabled'}`);
      addAuditLog(
        newStatus === 1 ? 'Turned bypass on' : 'Turned bypass off',
        u.email
      );
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleToggleRole = async (u) => {
    const newRole = u.role === 'admin' ? 'normal' : 'admin';
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/auth/users/${u.id}/role`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ role: newRole }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to update role.');
      }

      const updated = await res.json();
      setUsers((prev) => prev.map((row) => (row.id === u.id ? { ...row, role: updated.role } : row)));
      showToast(`Role updated to ${newRole === 'admin' ? 'administrator' : 'standard'}`);
      addAuditLog(
        `Changed role to ${newRole === 'admin' ? 'administrator' : 'standard'}`,
        u.email
      );
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleDeleteUser = async (u) => {
    if (armedDeleteId !== u.id) {
      setArmedDeleteId(u.id);
      return;
    }
    setArmedDeleteId(null);

    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/auth/users/${u.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to delete user.');
      }

      setUsers((prev) => prev.filter((row) => row.id !== u.id));
      showToast('Account removed');
      addAuditLog('Deleted account', u.email);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleProvisionSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanEmail) return;

    setProvisionLoading(true);
    setProvisionError('');

    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(`${API_BASE}/auth/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ email: cleanEmail, role: newRole }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to provision account.');
      }

      const created = await res.json();
      setUsers((prev) => [...prev, created]);
      showToast(`Added ${cleanEmail}`);
      addAuditLog(`Added ${newRole} user`, cleanEmail);
      setShowAddModal(false);
      setNewEmail('');
      setNewRole('normal');
    } catch (err) {
      setProvisionError(err.message);
    } finally {
      setProvisionLoading(false);
    }
  };

  if (subView === 'admin-preferences') {
    return <UserPreferencesView />;
  }
  if (subView === 'admin-control-center') {
    return <ControlCenterView />;
  }
  if (subView === 'admin-test-rig') {
    return <AdminTestRigView />;
  }
  if (subView === 'admin-health') {
    return <SystemHealthView />;
  }

  if (subView === 'admin-audit') {
    return (
      <section className="view view-wide" aria-label="Audit log">
        <div className="paper">
          <div className="sheet-pad">
            <p className="summary">
              Showing <b>{auditLogs.length} {auditLogs.length === 1 ? 'action' : 'actions'}</b> from
              this admin session.
            </p>
          </div>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Admin</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((log, idx) => (
                  <tr key={idx}>
                    <td className="code">{log.time}</td>
                    <td>{currentUser?.email}</td>
                    <td>{log.action}</td>
                    <td className="wrap">{log.target}</td>
                    <td>
                      <span className="status status-ok">{log.result}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    );
  }

  const adminCount = users.filter((u) => u.role === 'admin').length;
  const normalCount = users.length - adminCount;
  const suspendedCount = users.filter((u) => u.is_suspended === 1).length;

  const filteredUsers = users.filter((u) => {
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    const matchesSearch =
      !searchTerm ||
      (u.email && u.email.toLowerCase().includes(searchTerm.trim().toLowerCase()));
    return matchesRole && matchesSearch;
  });

  return (
    <section className="view view-wide" aria-label="Users">
      <div className="paper">
        <div className="sheet-pad">
          <p className="summary">
            <b>{users.length} {users.length === 1 ? 'account' : 'accounts'}</b>: {adminCount}{' '}
            {adminCount === 1 ? 'administrator' : 'administrators'} and {normalCount} standard{' '}
            {normalCount === 1 ? 'user' : 'users'}.{' '}
            {suspendedCount > 0
              ? `${suspendedCount} ${suspendedCount === 1 ? 'is' : 'are'} suspended.`
              : 'None are suspended.'}
          </p>
        </div>

        <div className="toolbar">
          <div className="search">
            <Icon name="search" />
            <input
              type="search"
              className="input input-sm"
              placeholder="Search by email"
              aria-label="Search users"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="seg" role="group" aria-label="Filter by role">
            {[
              { id: 'all', label: 'All' },
              { id: 'admin', label: 'Admins' },
              { id: 'normal', label: 'Standard' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={roleFilter === f.id}
                onClick={() => setRoleFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <span className="grow" />

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              fetchUsers();
              showToast('User list refreshed');
            }}
            disabled={loading}
          >
            <Icon name="refresh" />
            <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => setShowAddModal(true)}
          >
            <Icon name="plus" />
            <span>Add user</span>
          </button>
        </div>

        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Account</th>
                <th>Role</th>
                <th>Bypass maintenance</th>
                <th>Status</th>
                <th className="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.length === 0 ? (
                <tr className="tbl-empty">
                  <td colSpan={5}>
                    {loading ? 'Loading accounts…' : 'No accounts match. Clear the search or choose All.'}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isSelf = u.email === currentUser?.email || u.id === currentUser?.id;
                  const isArmed = armedDeleteId === u.id;
                  return (
                    <tr key={u.id}>
                      <td>
                        <div className="who-cell">
                          <b>{u.email}</b>
                          <small>Joined {formatJoined(u.created_at)}</small>
                        </div>
                      </td>
                      <td>
                        {u.role === 'admin' ? (
                          <span className="tag tag-ink">Administrator</span>
                        ) : (
                          <span className="tag">Standard</span>
                        )}
                        {isSelf && (
                          <>
                            {' '}
                            <span className="tag tag-mark">You</span>
                          </>
                        )}
                      </td>
                      <td>
                        {isSelf ? (
                          <span className="t-dim t-small">Not needed</span>
                        ) : (
                          <span className="switch">
                            <input
                              type="checkbox"
                              checked={u.bypass_maintenance === 1}
                              onChange={() => handleToggleBypass(u)}
                              aria-label={`Bypass maintenance for ${u.email}`}
                            />
                            <span />
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`status ${u.is_suspended === 1 ? 'status-err' : 'status-ok'}`}>
                          {u.is_suspended === 1 ? 'Suspended' : 'Active'}
                        </span>
                      </td>
                      <td>
                        {isSelf ? (
                          <div className="row-acts">
                            <span className="t-dim t-small">Protected</span>
                          </div>
                        ) : (
                          <div className="row-acts">
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleToggleSuspend(u)}
                            >
                              {u.is_suspended === 1 ? 'Unsuspend' : 'Suspend'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleToggleRole(u)}
                            >
                              {u.role === 'admin' ? 'Make standard' : 'Make admin'}
                            </button>
                            <button
                              type="button"
                              className={`btn btn-sm ${isArmed ? 'btn-danger' : 'btn-quiet'}`}
                              onClick={() => handleDeleteUser(u)}
                              aria-label={isArmed ? `Confirm delete ${u.email}` : `Delete ${u.email}`}
                              title={isArmed ? 'Click again to delete permanently' : 'Delete account'}
                            >
                              {isArmed ? 'Delete?' : <Icon name="trash" />}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add User Dialog */}
      <dialog
        ref={addDlgRef}
        className="dlg dlg-sm"
        aria-labelledby="dlg-add-user-title"
        onCancel={(e) => {
          e.preventDefault();
          setShowAddModal(false);
        }}
        onClick={(e) => {
          if (e.target === addDlgRef.current) setShowAddModal(false);
        }}
      >
        <form onSubmit={handleProvisionSubmit}>
          <div className="dlg-head">
            <h2 className="t-head" id="dlg-add-user-title">Add a user</h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
              onClick={() => setShowAddModal(false)}
            >
              <Icon name="close" />
            </button>
          </div>
          <div className="dlg-body" style={{ display: 'grid', gap: '16px' }}>
            <p className="t-small t-muted">
              They can sign in with this email using a one-time code or set a password.
            </p>
            {provisionError && (
              <div className="field-error" role="alert">
                <Icon name="warn" />
                <span>{provisionError}</span>
              </div>
            )}
            <div className="field">
              <label htmlFor="add-email">Email</label>
              <input
                id="add-email"
                type="email"
                className="input"
                placeholder="name@example.com"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                disabled={provisionLoading}
                autoFocus
              />
            </div>
            <div className="field">
              <label htmlFor="add-role">Role</label>
              <select
                id="add-role"
                className="select"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                disabled={provisionLoading}
              >
                <option value="normal">Standard user</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
          </div>
          <div className="dlg-foot">
            <button
              type="button"
              className="btn"
              onClick={() => setShowAddModal(false)}
              disabled={provisionLoading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={provisionLoading}
            >
              {provisionLoading ? 'Adding…' : 'Add user'}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
