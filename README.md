# PlateGo

A food tracking system that combines computer vision with weight sensing. A camera and an ESP32 load cell capture a plate of food, a YOLO11s model separates the foods on it, and a mobile app keeps a diary of calories and nutrients.

**Status:** in progress, about 70% complete.  
**My role:** project lead, full-stack and ML engineer.

<p>
  <img src="docs/screenshots/app_onboarding.png" alt="PlateGo welcome screen" width="200">
  <img src="docs/screenshots/app_dashboard.png" alt="Dashboard with calories, protein, carbs and fat" width="200">
  <img src="docs/screenshots/app_meals.png" alt="Meal diary grouped by breakfast, lunch, dinner and snacks" width="200">
  <img src="docs/screenshots/app_assistant.png" alt="Nutrition assistant with suggested questions" width="200">
</p>

## What it does

- **Scans a plate.** When the ESP32 load cell reports a stable weight, the scanner captures one image and runs it through the vision pipeline.
- **Identifies foods.** YOLO11s segmentation finds each food region. A MobileNetV3 classifier trained on Food-101 is available for comparison. Predictions are suggestions that the user confirms.
- **Estimates portions.** The measured weight is split across foods in proportion to their visible area. This is an estimate, because area is not volume.
- **Looks up nutrition.** Confirmed foods are matched to USDA reference values.
- **Keeps a diary.** The app stores meals in SQLite on the phone and backs them up to the scanner server.
- **Answers questions.** A local model served by Ollama explains the diary. The app computes the numbers and checks the model's answers against them.

## Architecture

```mermaid
flowchart LR
    S["ESP32 + HX711<br/>load cell"] -->|serial| B["Scanner server<br/>FastAPI :8000"]
    C["Camera"] --> B
    B --> V["YOLO11s segmentation"]
    B --> N["USDA nutrition<br/>SQLite"]
    P["Mobile app<br/>Expo, SQLite"] <--> B
    P <--> G["AI gateway :8100"]
    G <--> O["Ollama"]
```

## Tech stack

| Area | Technologies |
| --- | --- |
| Mobile app | React Native, Expo, NativeWind, SQLite |
| Backend | Python, FastAPI |
| AI and ML | Ultralytics YOLO11s, PyTorch, MobileNetV3, Ollama, OpenCV |
| Hardware | ESP32, HX711 load cell, camera, Raspberry Pi (deployment) |

## Model results

The MobileNetV3-Large classifier reaches 83.13% top-1 and 95.02% top-5 accuracy on 25,250 Food-101 validation images. Training graphs for both models are in [`Graph and Results`](Graph%20and%20Results).

## Running it

Requires Python with PyTorch, Ultralytics, NumPy, Pillow, OpenCV, httpx and scikit-learn, plus Node.js and [Ollama](https://ollama.com). The commands are for Windows.

```powershell
python -m venv venv
.\venv\Scripts\python.exe -m pip install torch torchvision ultralytics numpy pillow opencv-python httpx scikit-learn
.\venv\Scripts\python.exe -m pip install -r testbench\requirements-testbench.txt
cd DietaryApp; npm install; cd ..
ollama pull qwen2.5-coder:3b
```

With [Tailscale](https://tailscale.com) connected, this starts the scanner, the AI gateway and the app:

```powershell
powershell -ExecutionPolicy Bypass -File .\start-platego.ps1
```

To run the scanner on a Raspberry Pi, see [`deploy/pi`](deploy/pi/README.md).

## Tests

```powershell
.\venv\Scripts\python.exe -m pytest -c testbench/pytest.ini testbench/tests -m "not live"
.\venv\Scripts\python.exe -m pytest ai_gateway
cd DietaryApp; npm test
```

## Repository layout

| Folder | Contents |
| --- | --- |
| `DietaryApp` | Mobile app |
| `testbench` | Scanner server, vision pipeline and nutrition lookup |
| `ai_gateway` | Authenticated gateway to the local model |
| `Loadcell` | ESP32 firmware |
| `yolo_pipeline`, `mobilenet_pipeline` | Model training scripts |
| `weights` | Trained models |

## Limitations

- Portion weights split by area are estimates and their accuracy has not been validated.
- The phone and laptop talk over plain HTTP, so use a private network or Tailscale.
