# Raspberry Pi scanner over Tailscale

The Pi runs the scanner (camera, load cell, YOLO + MobileNet, saved plates, meal backup) on port 8000.
The laptop runs the AI gateway on port 8100. Both join the same Tailscale account and use one pairing token.

Paths below assume user `pi` and the repo at `/home/pi/PlateGo`; edit `platego-scanner.service` if yours differ.

## 1. Join Tailscale (once)

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up          # open the printed link, sign in with the same account as the laptop and phone
tailscale ip -4            # note this 100.x address
```

## 2. Give the Pi the laptop's token (once)

On the laptop, the token is in `ai_gateway/.pairing_token`. On the Pi:

```bash
echo "PLATEGO_AI_TOKEN=<paste token>" | sudo tee /etc/platego.env
sudo chmod 600 /etc/platego.env
```

## 3. Start at boot

```bash
chmod +x deploy/pi/start-scanner.sh
sudo cp deploy/pi/platego-scanner.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now platego-scanner
journalctl -u platego-scanner -f      # shows "Address for the app : http://100.x.y.z:8000"
```

## 4. Point the app at the Pi

In `DietaryApp/.env.local` on the laptop, set `EXPO_PUBLIC_PLATEGO_SCANNER_HOST=http://<Pi's 100.x address>`
and restart Expo. On the laptop, start only the AI: `start-platego.ps1 -AiOnly`.
