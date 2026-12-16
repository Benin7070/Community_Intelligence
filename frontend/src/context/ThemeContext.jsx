import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import Icon from '../components/common/Icon';

const ThemeContext = createContext({
  theme: 'paper',
  setTheme: () => {},
  toggleTheme: () => {},
  showToast: () => {},
});

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('ci-theme');
      return saved === 'night' ? 'night' : 'paper';
    } catch {
      return 'paper';
    }
  });

  const [toastMsg, setToastMsg] = useState(null);
  const timerRef = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.body.dataset.theme = theme;
    try {
      localStorage.setItem('ci-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'night' ? 'paper' : 'night'));
  }, []);

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setToastMsg(null);
    }, 2800);
  }, []);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme, showToast }}>
      {children}
      {toastMsg && (
        <div className="toast" role="status" aria-live="polite">
          <Icon name="check" />
          <span>{toastMsg}</span>
        </div>
      )}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
