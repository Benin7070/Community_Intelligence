import React, { useRef, useEffect } from 'react';
import Icon from '../common/Icon';

export default function ChatInputBar({
  query,
  setQuery,
  onSubmit,
  loading,
}) {
  const textareaRef = useRef(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [query]);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (query.trim() && !loading) {
        onSubmit();
      }
    }
  };

  return (
    <div className="composer">
      <div className="paper paper-flat composer-box">
        <label htmlFor="console-prompt" className="sr-only">
          Ask a technical question
        </label>
        <textarea
          ref={textareaRef}
          id="console-prompt"
          className="textarea"
          rows={1}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={loading}
          placeholder="Ask a follow-up or a new technical question…"
        />
        <div className="composer-bar">
          <span className="kbd-hint">
            <kbd>Enter</kbd> to send · <kbd>Shift + Enter</kbd> for new line
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onSubmit}
            disabled={loading || !query.trim()}
          >
            {loading ? (
              <span>Running both answers…</span>
            ) : (
              <>
                <Icon name="compare" />
                <span>Compare answers</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
