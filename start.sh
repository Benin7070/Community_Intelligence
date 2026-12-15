#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starting Community Intelligence Platform..."

# Locate Python virtual environment (.venv, backend/.venv, or venv)
VENV_DIR=""
for candidate in "$ROOT_DIR/.venv" "$ROOT_DIR/backend/.venv" "$ROOT_DIR/venv"; do
  if [ -x "$candidate/bin/python" ] && [ -x "$candidate/bin/uvicorn" ]; then
    VENV_DIR="$candidate"
    break
  fi
done

if [ -z "$VENV_DIR" ]; then
  echo "Error: Python virtual environment with uvicorn not found (.venv, backend/.venv, or venv)."
  echo "Run: python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt"
  exit 1
fi

BACKEND_PID=""
cleanup() {
  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo ""
    echo "Stopping FastAPI backend (PID: $BACKEND_PID)..."
    kill "$BACKEND_PID" 2>/dev/null || true
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

# Start Backend
echo "Starting FastAPI server on http://localhost:8000 ..."
(
  cd "$ROOT_DIR/backend"
  exec "$VENV_DIR/bin/uvicorn" main:app --host 0.0.0.0 --port 8000 --reload
) &
BACKEND_PID=$!

# Setup & Start Frontend
echo ""
echo "==================================="
echo "Starting Frontend Environment..."
echo "==================================="
cd "$ROOT_DIR/frontend"
if [ ! -d node_modules ]; then
  echo "Installing npm dependencies..."
  npm ci
fi

echo "Starting Vite dev server on http://localhost:5173 ..."
npm run dev
