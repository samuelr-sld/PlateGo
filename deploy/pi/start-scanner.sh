#!/usr/bin/env bash
# Starts the PlateGo scanner (testbench, port 8000) on this Pi's Tailscale address, so the phone reaches it from any network.
# Run from the repo root. Token: PLATEGO_AI_TOKEN must equal the laptop's pairing token (set in /etc/platego.env).
set -euo pipefail
cd "$(dirname "$0")/../.."

# Tailscale may still be connecting at boot: wait up to 60 s for the 100.x address.
for _ in $(seq 1 30); do
  ip=$(tailscale ip -4 2>/dev/null | head -n1 || true)
  [[ $ip == 100.* ]] && break
  sleep 2
done
[[ ${ip:-} == 100.* ]] || { echo "Tailscale is not connected: run  sudo tailscale up" >&2; exit 1; }
[[ -n ${PLATEGO_AI_TOKEN:-} ]] || { echo "PLATEGO_AI_TOKEN is not set (copy the laptop's token into /etc/platego.env)" >&2; exit 1; }

export TESTBENCH_HOST=$ip
export TESTBENCH_ALLOW_SHUTDOWN=1
export TESTBENCH_YOLO_WEIGHTS=${TESTBENCH_YOLO_WEIGHTS:-weights/yolo11s_food_best_ncnn_model}
exec ./venv/bin/python -m testbench
