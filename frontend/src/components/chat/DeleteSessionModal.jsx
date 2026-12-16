import React, { useEffect, useRef } from 'react';
import { usePipeline } from '../../context/PipelineContext';
import { useTheme } from '../../context/ThemeContext';
import Icon from '../common/Icon';

export default function DeleteSessionModal() {
  const {
    pendingDeleteChat,
    deletingChat,
    deleteError,
    cancelDeleteChat,
    confirmDeleteChat,
  } = usePipeline();
  const { showToast } = useTheme();
  const dialogRef = useRef(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (pendingDeleteChat && !dlg.open) {
      dlg.showModal();
    } else if (!pendingDeleteChat && dlg.open) {
      dlg.close();
    }
  }, [pendingDeleteChat]);

  const handleConfirm = async () => {
    const res = await confirmDeleteChat();
    if (res?.ok) {
      showToast('Session deleted permanently.');
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="dlg dlg-sm"
      aria-labelledby="dlg-delete-session-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!deletingChat) cancelDeleteChat();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !deletingChat) {
          cancelDeleteChat();
        }
      }}
    >
      <div className="dlg-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--red)' }}>
          <Icon name="warn" size="lg" />
          <h2 className="t-head" id="dlg-delete-session-title" style={{ color: 'var(--ink)' }}>
            Delete session?
          </h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close"
          disabled={deletingChat}
          onClick={cancelDeleteChat}
        >
          <Icon name="close" />
        </button>
      </div>

      <div className="dlg-body" style={{ display: 'grid', gap: '14px' }}>
        {pendingDeleteChat && (
          <div>
            <p className="t-small t-muted">Selected session</p>
            <p style={{ fontWeight: 600, marginTop: '3px' }}>
              {pendingDeleteChat.title || 'Untitled session'}
            </p>
            <span className="tag code" style={{ marginTop: '6px' }}>
              {pendingDeleteChat.id}
            </span>
          </div>
        )}

        <div className="field-error" role="alert">
          <Icon name="warn" />
          <span>
            <strong>Warning:</strong> Deleting this session cannot be undone. Your session data and
            conversation history will be permanently removed from your workspace and are not
            recoverable.
          </span>
        </div>

        {deleteError && (
          <div className="field-error" role="alert">
            <span>Database update failed: {deleteError}</span>
          </div>
        )}
      </div>

      <div className="dlg-foot">
        <button
          type="button"
          className="btn btn-sm"
          disabled={deletingChat}
          onClick={cancelDeleteChat}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          disabled={deletingChat}
          onClick={handleConfirm}
        >
          {deletingChat ? 'Deleting…' : 'Delete session'}
        </button>
      </div>
    </dialog>
  );
}
