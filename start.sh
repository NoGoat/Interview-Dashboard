#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

api_port=${API_PORT:-8080}
web_port=${WEB_PORT:-5173}
export API_PORT="$api_port"

for port in "$api_port" "$web_port"; do
  if ( : > /dev/tcp/127.0.0.1/"$port") 2>/dev/null; then
    echo "Port $port is already in use. Stop the existing server first." >&2
    exit 1
  fi
done

(cd frontend && npm ci --include=dev)
(cd backend && sh mvnw -B -ntp clean package)

java -jar backend/target/*.jar --server.address=127.0.0.1 --server.port="$api_port" &
backend=$!
trap 'kill "$backend" 2>/dev/null || true; wait "$backend" 2>/dev/null || true' EXIT
trap 'exit 130' INT TERM

for ((i=0; i<90; i++)); do
  kill -0 "$backend" || exit 1
  if ( : > /dev/tcp/127.0.0.1/"$api_port") 2>/dev/null; then
    cd frontend
    node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$web_port" --strictPort
    exit
  fi
  sleep 1
done
echo "Backend startup timed out." >&2
exit 1
