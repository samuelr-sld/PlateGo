# PlateGo
## Functional and Non-Functional Requirements Specification

**Project model:** Local-first. No Internet, cloud backend, hosted database, or hosted AI. Devices talk only over the user's own Wi-Fi.
**Distribution model:** Open-source software for developers and hobbyists
**Target platform:** Android phone app (Expo / React Native; iOS builds possible but untested) + a scanner hub (laptop now, Raspberry Pi 4 planned)
**Document status:** Revised baseline, updated to match the implementation
**Last updated:** 12 December 2026

**Status legend used in every requirement table:**
- **Implemented**: built and covered by automated tests
- **Partial**: some of it is built; the Notes column says what is missing
- **Planned**: not built yet

---

## 1. Purpose

PlateGo is a personal nutrition tracker built around a weighing-and-camera **scanner**. You put a plate of food on the scale. The scanner weighs it, recognises the plate and the food, and looks up the nutrition. The phone app receives the result and keeps the user's food diary, totals, insights, and an optional AI assistant.

PlateGo works **without an Internet connection, cloud backend, remote database, or hosted AI API**. User records stay on the user's own devices: the phone and the user's own scanner hub. All calculations, charts, and AI inference run on those devices.

The project will be open source so interested developers and hobbyists can inspect, build, modify, and extend it.

## 2. System architecture and operating assumptions

### 2.1 Components

PlateGo has three parts, all on the user's own local network:

| Component | Runs on | Responsibilities |
|---|---|---|
| **Scanner hub** | A laptop today; a Raspberry Pi 4 (4 GB) is planned | Python/FastAPI service (`testbench/`). Reads the ESP32 load cell over USB serial and the fixed USB camera. Runs YOLO11s-seg food segmentation (FoodSeg103, 103 classes) and MobileNetV3-Large dish classification (Food-101, 101 classes). Recognises saved plates and looks up nutrition in a local USDA database. Holds a backup copy of the phone's diary. |
| **Load cell** | ESP32 + HX711 (`Loadcell/`) | Zeroes at power-on with the scale empty. Sends `WEIGHT_STABLE:<grams>` and `SCALE_EMPTY` events over USB serial at 115200 baud. |
| **Phone app** | Android phone (`DietaryApp/`, Expo SDK 58, React Native 0.88.1) | **Tracking only; the phone never scans food.** Keeps the food diary in on-device SQLite (the source of truth). Shows Home, meal details, Insights, saved plates, preferences/goals, and the AI assistant. Receives scans from the hub and backs the diary up to the hub. |
| **AI gateway** (optional) | The user's laptop (`ai_gateway/`) | Small HTTP service in front of a local Ollama model (default `qwen2.5-coder:3b`, configurable with `PLATEGO_AI_MODEL`). The phone sends it short computed summaries, never the whole diary. |

### 2.2 Operating assumptions

1. **No Internet dependency:** Every feature works with the Internet disconnected. The phone needs Wi-Fi only to reach the user's own scanner hub and laptop. Without them, the diary, totals, Insights, and built-in (non-AI) assistant answers still work.
2. **Local source of truth:** The phone's SQLite database is the authority for meals, preferences/goals, and assistant history. Saved plates and the nutrition database live on the scanner hub.
3. **No cloud accounts:** There is no registration, email, or hosted identity provider. Each phone creates a random local owner ID. Firebase was removed from the project in December 2026.
4. **Local backup, no cloud sync:** The phone backs its diary up to the user's own scanner hub (`/api/sync`) over local Wi-Fi. It never uses a cloud provider. File export/import is planned (FR-07.6).
5. **Food recognition happens on the scanner hub, not the phone:** The phone receives finished results. Today it opens a review form; automatic logging is planned (FR-08.10).
6. **Local connections:**
   - Scale to hub: USB serial.
   - Camera to hub: USB.
   - Phone to hub and phone to AI gateway: HTTP over local Wi-Fi, authenticated with a pairing token (`Authorization: Bearer`).
   - The hub and the AI gateway each have their own address and token.
7. **AI runs on the user's own laptop:** The assistant uses Ollama through `ai_gateway/`. Android AICore/Gemini Nano is **not** used. There is no cloud fallback; without the gateway the assistant gives built-in, non-AI answers.
8. **Model provisioning:** The user downloads the Ollama model once (`ollama pull <model>`). After that, no connectivity is needed. YOLO and MobileNet weights ship in `weights/`. A YOLO NCNN export for the Raspberry Pi is in `weights/yolo11s_food_best_ncnn_model/`.
9. **Data portability:** File export/import (JSON/CSV) is planned. Today the backup copy lives on the user's own hub.
10. **Initial target audience:** Adults. Supporting minors would need separate nutrition calculations, safeguards, and requirements.

> **Definition of offline:** "Offline" means no dependency on Internet-hosted services or remote processing. Traffic between the user's own phone, scanner hub, and laptop over their own Wi-Fi is allowed, provided it never passes through an external server.

## 3. Product modules

| Module | Purpose | Status |
|---|---|---|
| Onboarding and local profile | Collect personal details and estimate calorie and nutrient targets. | Planned (today the user types goals by hand) |
| Main dashboard (Home) | Today's calories and macronutrients, scale status, and the meal list. | Implemented |
| Meals | Meal history, items, weights, and nutrition breakdowns. | Implemented |
| Vitamins & minerals | A dedicated page for fiber, sugars, saturated fat, cholesterol, 6 minerals, and 7 vitamins. | Partial (data is on the scanner; the phone page is in progress) |
| Insights | Day/week/month totals, comparisons, trends, and charts. | Implemented |
| Saved plates | Register, recognise, list, and delete plates whose weight is subtracted automatically. | Implemented (rename and edit are planned) |
| AI nutrition assistant | Answers and charts from locally computed diary data. | Implemented |
| Profile and settings | Goals, dietary preferences, scanner and AI connection settings. | Partial |
| Local data management | Persist, back up to the hub, migrate, export/import. | Partial |
| Scanner hub | Weighing, plate and food recognition, nutrition lookup. | Implemented (whole-dish routing and auto-log are planned) |

---

# 4. Functional Requirements (FR)

Functional requirements define what the system shall do. Each requirement has a unique identifier for use in design documents, implementation tracking, and acceptance testing.

## FR-01 — Onboarding and local profile

| ID | Requirement | Status | Notes |
|---|---|---|---|
| FR-01.1 | The system shall allow a user to create a local profile without online registration or an external identity provider. | Partial | A random local owner ID is created on first start. There is no profile screen yet. |
| FR-01.2 | The system shall collect the user's age, height, weight, and the sex input required by the selected energy-estimation equation. | Planned | |
| FR-01.3 | The system shall explain why each required profile field is collected and how it is used. | Planned | |
| FR-01.4 | The system shall allow the user to select a physical activity level. | Planned | |
| FR-01.5 | The system shall allow the user to select a goal: weight loss, maintenance, or gain. | Planned | |
| FR-01.6 | The system shall calculate and display the user's Body Mass Index (BMI). | Planned | |
| FR-01.7 | The system shall estimate Basal Metabolic Rate (BMR) using a documented equation. | Planned | |
| FR-01.8 | The system shall estimate daily energy requirements by applying a documented activity adjustment and goal rule to the BMR estimate. | Planned | |
| FR-01.9 | The system shall calculate recommended daily calorie and macronutrient targets from the profile and goal. | Partial | Today the user enters their own daily calorie, protein, carb, and fat goals (each optional, with sanity bounds). Nothing is calculated. |
| FR-01.10 | The system shall allow users to review and edit their profile information and goals. | Partial | Goals, diets (vegetarian, vegan, pescatarian, halal, kosher, dairy-free, gluten-free), and excluded foods are editable. There is no profile yet. |
| FR-01.11 | The system shall save profile information and targets in the local database. | Partial | Goals and preferences are saved in SQLite. |
| FR-01.12 | The system shall explain that BMI, BMR, and calorie requirements are estimates, not medical diagnoses. | Planned | |

**Design notes:** BMI, BMR, and daily calorie needs are separate outputs. Mifflin–St Jeor is one possible adult equation; the project must document the equation it chooses and its inputs. Adult equations must not be applied to children or adolescents.

## FR-02 — Main nutrition dashboard

| ID | Requirement | Status | Notes |
|---|---|---|---|
| FR-02.1 | The system shall display total calories for the selected day. | Implemented | |
| FR-02.2 | The system shall display a circular calorie-progress indicator against the daily calorie target. | Implemented | Progress appears once a goal is set; otherwise it prompts "Set daily goals to see your progress". |
| FR-02.3 | The system shall display remaining calories or the amount over target. | Partial | |
| FR-02.4 | The system shall display consumed carbohydrates, protein, and fat. | Implemented | |
| FR-02.5 | The system shall display a separate daily target for each tracked macronutrient. | Implemented | |
| FR-02.6 | The system shall display dietary fiber and its target separately from the macro indicators. | Partial | Fiber is on the scanner and goes on the dedicated Vitamins & minerals page (in progress). Fiber targets are planned. |
| FR-02.7 | The system shall display selected micronutrients such as sodium, potassium, calcium, iron, and vitamins. | Partial | The full set is on the scanner: sodium, potassium, calcium, iron, magnesium, zinc; vitamins A (RAE), C, D, E, K, B12, folate (DFE). The phone page is in progress. |
| FR-02.8 | The system shall calculate daily totals from locally stored meal records. | Implemented | |
| FR-02.9 | The system shall display progress indicators comparing consumed nutrients with their targets. | Implemented | Calories and macros. |
| FR-02.10 | The system shall allow users to navigate between dates and review historical totals. | Implemented | Insights: day/week/month with previous/next. |
| FR-02.11 | The system shall update the dashboard when meals are added, edited, synced, or deleted. | Implemented | |
| FR-02.12 | The system shall display an empty state when no meals are recorded. | Implemented | "No meals yet", with an option to load sample data stored on that phone only. |
| FR-02.13 | The system shall distinguish unavailable nutrient information from a real zero. | Implemented | Unknown values are never shown as 0. |
| FR-02.14 | The system shall show the scanner connection status (unpaired, online, offline). | Implemented | Scale card on Home. |
| FR-02.15 | The system shall show the backup status (backing up, backed up, waiting, scanner offline). | Implemented | Status pill on Home. |

## FR-03 — Meals and nutritional history

| ID | Requirement | Status | Notes |
|---|---|---|---|
| FR-03.1 | The system shall display meal records in chronological order. | Implemented | Grouped by day. |
| FR-03.2 | The system shall display the date and time of each meal. | Implemented | |
| FR-03.3 | The system shall display total calories per meal. | Implemented | |
| FR-03.4 | The system shall display the foods in each meal. | Implemented | |
| FR-03.5 | The system shall display each food's weight. | Implemented | Weighed by the scale or entered by hand. |
| FR-03.6 | The system shall display each food's calorie contribution. | Implemented | |
| FR-03.7 | The system shall display macronutrients per food and per meal. | Implemented | |
| FR-03.8 | The system shall display micronutrients per food and per meal. | Partial | Data comes from the scanner; the phone view is in progress. |
| FR-03.9 | The system shall calculate meal totals as value per 100 g × grams ÷ 100, summed over foods. | Implemented | Tested on both the scanner and the phone. |
| FR-03.10 | The system shall allow users to open a meal and view its full breakdown. | Implemented | |
| FR-03.11 | The system shall allow filtering by date and meal category. | Partial | Categories are breakfast, lunch, dinner, snack, unknown. Date browsing is in Insights; there is no category filter. |
| FR-03.12 | The system shall allow users to correct or delete a meal. | Implemented | Deletion keeps a hidden record so the backup copy also learns of it. |
| FR-03.13 | The system shall recalculate totals after an edit or delete. | Implemented | |
| FR-03.14 | The system shall identify where values came from. | Implemented | Source: camera (scanner), manual, legacy, sample. |
| FR-03.15 | The system shall not display missing nutrient values as zero. | Implemented | |
| FR-03.16 | The system shall show the plate's food-area breakdown (pie chart, cm²) for scanned meals when the plate rim was found. | Implemented | |

## FR-04 — Saved plates (automatic tare)

A saved plate lets the scanner subtract the plate's weight automatically, so the user never has to tare.

| ID | Requirement | Status | Notes |
|---|---|---|---|
| FR-04.1 | The system shall display saved plates. | Implemented | Plates screen on the phone. Plates are stored on the scanner hub. |
| FR-04.2 | The system shall display each plate's name and weight, and its image when available. | Partial | Name, weight, and diameter are shown. No image is stored, only a colour signature of the rim. |
| FR-04.3 | The system shall allow users to register a plate through the scanner. | Implemented | Start registration from the phone or hub, then place the **empty** plate. The hub records its stable weight, rim colour signature (hue × saturation histogram of the rim ring), and rim size under the fixed camera. Registration expires after 120 s. |
| FR-04.4 | The system shall allow users to rename a plate. | Planned | |
| FR-04.5 | The system shall allow editing a plate's weight only through a validated operation. | Planned | Today: delete and register again. |
| FR-04.6 | The system shall allow users to remove a saved plate. | Implemented | |
| FR-04.7 | The system shall give saved plate information to the tare step through a documented local interface. | Implemented | `GET/DELETE /api/plates`, `POST/GET/DELETE /api/plates/registration`. |
| FR-04.8 | The system shall show the plate used for a scanned meal. | Implemented | The scan result includes the plate and its match status; the meal form has a plate picker. |
| FR-04.9 | The system shall display the net food weight after the plate weight is subtracted. | Implemented | |
| FR-04.10 | The system shall say when a plate is unidentified or its weight was not subtracted. | Implemented | Status: `matched` / `uncertain` / `none`. |
| FR-04.11 | The system shall not apply an assumed plate weight when the plate is not confidently identified. | Implemented | Weight is subtracted **only** when the status is `matched`. Weight is used only to rule plates out, never to identify them. Food over the rim never picks a wrong plate (tested). |
| FR-04.12 | The system shall recognise a saved plate even with food on it. | Implemented | Thresholds: colour distance ≤ 0.35, size difference ≤ 5%, and a margin of 0.10 over the runner-up. They were tuned on synthetic plates only; re-tuning on real plates is pending. |

## FR-05 — AI nutrition assistant

| ID | Requirement | Status | Notes |
|---|---|---|---|
| FR-05.1 | The system shall provide a conversational assistant when the user's local AI gateway is reachable. | Implemented | Ollama on the laptop. Status, Test, and Settings controls are in the assistant. |
| FR-05.2 | The system shall answer questions about the user's recorded nutrition. | Implemented | |
| FR-05.3 | The system shall use only local diary data for user-specific answers. | Implemented | The phone computes the answer and sends the gateway only short summaries, never the whole diary. |
| FR-05.4 | The system shall provide daily, weekly, and monthly summaries. | Implemented | Insights (works without AI). |
| FR-05.5 | The system shall calculate calories over a period with deterministic local code. | Implemented | |
| FR-05.6 | The system shall calculate macronutrients over a period with deterministic local code. | Implemented | |
| FR-05.7 | The system shall compare intake with the user's targets. | Implemented | When goals are set. |
| FR-05.8 | The system shall identify nutrients consistently below or above target. | Partial | |
| FR-05.9 | The system shall suggest meals based on records, goals, and preferences. | Implemented | "Suggest a meal" respects diets and exclusions. |
| FR-05.10 | The system shall generate charts from locally calculated results. | Implemented | For example "Chart my protein this week". |
| FR-05.11 | The system shall compare calories and macros across periods. | Implemented | For example "Compare this week and last week". |
| FR-05.12 | The system shall state the date range, values, and limits of an insight. | Partial | |
| FR-05.13 | The system shall identify trends when enough data exists. | Partial | |
| FR-05.14 | The system shall say when there is not enough data to answer. | Implemented | |
| FR-05.15 | The system shall store conversation history locally only. | Implemented | |
| FR-05.16 | The system shall let users clear the assistant history. | Implemented | |
| FR-05.17 | The system shall not send prompts or nutrition data to any cloud AI service; only to the user's own gateway on the local network. | Implemented | |
| FR-05.18 | The system shall not fall back to a remote AI service when the gateway is unavailable. | Implemented | It falls back to built-in, non-AI answers. |
| FR-05.19 | The system shall keep non-AI calculations and summaries available without the AI. | Implemented | |

**AI processing flow (implemented):**

1. The user asks a question.
2. The app works out the date range and metric.
3. Local code reads the diary and does the arithmetic.
4. The app sends the gateway the question plus the computed summary, and the local model writes the explanation.
5. Every number in the reply is checked against the diary before it is shown.

The model is never the source of truth for any number. The assistant explains; it does not diagnose or treat.

## FR-06 — Profile and settings

| ID | Requirement | Status | Notes |
|---|---|---|---|
| FR-06.1 | The system shall provide a profile page with locally stored personal information. | Planned | |
| FR-06.2 | The system shall allow users to update height, weight, age, and other profile details. | Planned | |
| FR-06.3 | The system shall allow users to update activity level and weight goal. | Planned | |
| FR-06.4 | The system shall display current BMI and estimated daily calorie needs. | Planned | |
| FR-06.5 | The system shall allow users to review and change daily targets, with validation. | Implemented | Calories, protein, carbs, and fat, with upper bounds. |
| FR-06.6 | The system shall support metric and imperial units. | Planned | Metric only today. |
| FR-06.7 | The system shall allow local reminders. | Planned | |
| FR-06.8 | The system shall offer an optional app lock (device credential or biometrics). | Planned | |
| FR-06.9 | The system shall show the privacy notice, open-source license, and third-party notices. | Planned | The repository has no LICENSE file yet (see NFR-08.5). |
| FR-06.10 | The system shall export local data to a user-chosen location. | Planned | |
| FR-06.11 | The system shall import a PlateGo data file. | Planned | |
| FR-06.12 | The system shall delete all local data after explicit confirmation. | Planned | |
| FR-06.13 | The system shall not require email, phone number, or an online account. | Implemented | |
| FR-06.14 | The system shall let users set the scanner hub address and pairing token. | Implemented | Plates → Scanner connection. |
| FR-06.15 | The system shall let users set the AI gateway address and pairing token, separately from the scanner. | Implemented | Assistant → Settings. |
| FR-06.16 | The system shall store dietary preferences: diets and excluded foods. | Implemented | |

## FR-07 — Local data management and backup

| ID | Requirement | Status | Notes |
|---|---|---|---|
| FR-07.1 | The system shall store meals, goals and preferences, and assistant history on the phone. | Implemented | SQLite. Saved plates and the nutrition database live on the scanner hub. |
| FR-07.2 | The phone database shall be the source of truth for the diary. | Implemented | |
| FR-07.3 | The system shall read and write without an Internet connection. | Implemented | |
| FR-07.4 | The system shall provide a documented local interface for receiving scans from the scanner. | Implemented | The phone checks `/api/scans` for pending scans every 2.5 s and acknowledges each one. |
| FR-07.5 | The system shall validate incoming records before saving them. | Implemented | |
| FR-07.6 | The system shall provide file export and import in a documented format. | Planned | |
| FR-07.7 | The system shall back up the diary and restore it. | Partial | The diary backs up to the user's own hub (`POST /api/sync/{uid}/meals/{id}`, `GET /api/sync/{uid}/meals?after=<seq>`) every 30 s and after changes. A second phone with the same owner ID receives the meals. There is no one-tap restore flow yet. |
| FR-07.8 | The system shall keep data intact during imports, restores, and database migrations. | Implemented | Versioned SQLite migrations. On the switch from Firebase, the existing owner ID was reused and every meal was queued again for upload. |
| FR-07.9 | The system shall handle duplicate records with a documented rule. | Implemented | Each edit has an ID, so a retried upload is applied once. Each scan is saved once. Edits made on two phones are detected and shown as conflicts for the user to resolve. Nothing is overwritten silently. |
| FR-07.10 | The system shall give clear feedback when a connection, import, export, or backup fails. | Implemented | Connection and backup today; import and export are planned. |
| FR-07.11 | The system shall not require a remote database, hosted API, cloud file store, or external sign-in service. | Implemented | Firebase removed. |
| FR-07.12 | The system shall not send user records to analytics, advertising, telemetry, or crash-reporting services. | Implemented | None are included. |
| FR-07.13 | The project shall document how to erase all local data. | Planned | |

## FR-08 — Scanner hub (weighing and food recognition)

| ID | Requirement | Status | Notes |
|---|---|---|---|
| FR-08.1 | The scanner shall start a scan when the scale reports a stable weight, and re-arm when the scale is empty. | Implemented | `WEIGHT_STABLE` and `SCALE_EMPTY` from the ESP32. Below 5 g counts as noise. |
| FR-08.2 | The scale shall zero itself only while empty, so a plate is never treated as part of zero. | Implemented | Firmware zeroes at power-on; re-zeroing happens only while empty. |
| FR-08.3 | The scanner shall photograph the plate with a fixed USB camera. | Implemented | Default 1920×1080. |
| FR-08.4 | The scanner shall find the plate rim. | Implemented | In order: saved calibration, automatic OpenCV detection, manual. |
| FR-08.5 | The scanner shall segment the foods on the plate. | Implemented | YOLO11s-seg trained on FoodSeg103 (103 classes). |
| FR-08.6 | The scanner shall work out each food's share of the plate area (cm², pie chart). | Implemented | |
| FR-08.7 | The scanner shall look up nutrition for each recognised food in a local USDA database. | Implemented | USDA FoodData Central: FNDDS and SR Legacy. Labels with data: YOLO 99/103, Food-101 76/101. Fields: energy, protein, carbs, fat, plus 17 micronutrients. |
| FR-08.8 | The scanner shall mark foods with no nutrition data as unknown, never 0. | Implemented | 30 labels are deliberately unmapped (for example sauce, soup, other ingredients) and listed in `usda_curated.json`. |
| FR-08.9 | The scanner shall classify the whole plate when it holds one dish that segmentation can't split (for example spaghetti). | Planned | MobileNetV3-Large on the plate crop (Food-101, 83.13% top-1, 95.02% top-5). Uncertain results are flagged. |
| FR-08.10 | Scan results shall be logged automatically on the phone, with low-confidence or unmapped foods flagged for a later check. | Planned | Today a review form opens for each scan. |
| FR-08.11 | The scanner shall split the net weight between foods. | Partial | One food gets the whole net weight. With several foods, the user enters the weights; area-based splitting exists on the scanner but is not used for logging. |
| FR-08.12 | The scanner shall run on a Raspberry Pi 4. | Partial | A YOLO NCNN export (384×640, matching 16:9 camera frames) gives the same classes as the original model on 30/30 test frames. Speed on a real Pi 4 has not been measured. MobileNet stays on PyTorch. |
| FR-08.13 | The scanner shall print its address and pairing token at startup for pairing the phone. | Implemented | `python -m testbench` when it is reachable over Wi-Fi. |

---

# 5. Non-Functional Requirements (NFR)

The measurable targets below are proposed project acceptance targets, not limits imposed by the referenced standards. They should be checked on a declared reference phone and a reference scanner hub, and adjusted after prototype testing.

## NFR-01 — Performance efficiency

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-01.1 | The app shall reach a usable first screen within 3 seconds on the reference phone. | Planned (unmeasured) | |
| NFR-01.2 | The dashboard shall show local data within 1.5 seconds for 95% of loads. | Planned (unmeasured) | |
| NFR-01.3 | Meal-history queries on the standard test dataset shall finish within 2 seconds for 95% of requests. | Planned (unmeasured) | |
| NFR-01.4 | Common charts shall render within 2 seconds. | Planned (unmeasured) | |
| NFR-01.5 | The AI assistant shall begin a reply within 10 seconds for 90% of standard queries on the reference laptop. | Planned (unmeasured) | Depends on the laptop and the Ollama model. |
| NFR-01.6 | Database, file, and network work shall run off the main UI thread. | Implemented | |
| NFR-01.7 | The app shall stay responsive while loading history or charts. | Implemented | |
| NFR-01.8 | Performance tests shall run with the Internet disconnected. | Planned | |
| NFR-01.9 | A scan, from stable weight to result, shall finish within 5 seconds on a Raspberry Pi 4 (4 GB). | Planned (unmeasured) | Needs 64-bit OS, cooling, and an official 5 V 3 A supply. If too slow, retrain YOLO11n-seg. |

## NFR-02 — Reliability and local availability

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-02.1 | Profile, dashboard, meal history, saved-plate viewing, and settings shall work with the Internet disabled. | Implemented | Saved plates need the hub to be reachable on Wi-Fi. |
| NFR-02.2 | Startup and navigation shall never wait on a remote service. | Implemented | |
| NFR-02.3 | Saved records shall survive a crash or forced close. | Implemented | |
| NFR-02.4 | Multi-step updates shall run in database transactions. | Implemented | Phone SQLite and hub sync (`BEGIN IMMEDIATE`). |
| NFR-02.5 | Repeated imports or repeated scanner messages shall not create duplicate records. | Implemented | Scans are saved once; uploads are tracked by edit ID. |
| NFR-02.6 | Database, file, model, and connection failures shall show understandable errors. | Implemented | |
| NFR-02.7 | Users shall be able to retry recoverable operations without restarting. | Implemented | Backup retries automatically with backoff. |
| NFR-02.8 | Upgrades shall not lose records during a database migration. | Implemented | |
| NFR-02.9 | An invalid or incomplete import or restore shall have a recovery path. | Planned | |

## NFR-03 — Security

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-03.1 | App data shall be stored in Android's app-private storage. | Implemented | |
| NFR-03.2 | Encryption keys, if used, shall be protected with Android Keystore. | Planned | No encryption at rest yet. |
| NFR-03.3 | No signing keys, credentials, or secrets shall be in the repository or APK. | Partial | Pairing tokens are generated locally and gitignored. **The former Firebase web API key is still in git history** and the Firebase project still exists; it must be deleted or locked before the repository is made public. |
| NFR-03.4 | Imported files and data from the scanner shall be validated. | Implemented | Request validation on the hub (IDs, sizes, body limits); meal validation on the phone. |
| NFR-03.5 | The app shall request only the Android permissions its features need. | Partial | Needs an audit of the built APK. |
| NFR-03.6 | Internet permission shall be used only for the local-network connection to the user's own devices. | Implemented | Android requires the INTERNET permission for any network socket. The app contacts only the addresses the user enters. |
| NFR-03.7 | Local records shall not be exposed through exported Android components. | Planned | Audit pending. |
| NFR-03.8 | An optional local access control shall be offered. | Planned | |
| NFR-03.9 | Diagnostic logs shall not contain personal profile, meal, or prompt content. | Partial | |
| NFR-03.10 | OWASP MASVS shall be used as the mobile security checklist. | Planned | |
| NFR-03.11 | Connections between local devices shall authenticate requests and refuse unauthenticated commands. | Implemented | Requests from Wi-Fi need the pairing token, checked with a constant-time compare. Other Wi-Fi devices can reach only the scan, plates, and sync routes; the rest of the hub is laptop-only. Tokens are at least 16 characters. |
| NFR-03.12 | Traffic between local devices travels as plain HTTP on the user's Wi-Fi. | Known limitation | The token stops strangers from using the hub, but anyone on the same Wi-Fi could read the traffic. Use a trusted network or the phone's hotspot. HTTPS is a future option. |
| NFR-03.13 | The release APK shall be configured to allow plain HTTP to local addresses. | Planned (**blocking for release**) | Android release builds block `http://` by default. Expo Go allows it, so this has not shown up in testing. |

## NFR-04 — Privacy and user data control

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-04.1 | Meals, nutrition data, saved plates, and assistant history shall stay on the user's own devices. | Implemented | The phone, plus a backup copy on the user's own hub. |
| NFR-04.2 | No personal or usage data shall be sent to the project maintainers or third parties. | Implemented | |
| NFR-04.3 | No ad trackers, analytics SDKs, remote crash reporting, or telemetry shall be included. | Implemented | |
| NFR-04.4 | The app shall explain what is stored and why. | Partial | The assistant explains that only short summaries reach the laptop. |
| NFR-04.5 | The app shall warn that exported files may be readable by others, depending on where they are saved. | Planned | Needed together with export (FR-06.10). |
| NFR-04.6 | Backups shall never be placed in cloud-synced folders automatically. | Implemented | Backups go only to the user's own hub. |
| NFR-04.7 | Users shall be able to delete their meals, saved plates, and assistant history. | Partial | Single meals, saved plates, and the assistant history can be deleted. Deleting everything is planned. |
| NFR-04.8 | Prompts and nutrition data shall never go to an external model provider. | Implemented | |
| NFR-04.9 | Documentation shall explain the privacy effects of local connections and file import/export. | Planned | |
| NFR-04.10 | The project shall assess whether the Philippine Data Privacy Act and other laws apply to its actual deployment. | Planned | Working offline does not by itself decide whether a law applies. |

## NFR-05 — Nutritional accuracy and data integrity

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-05.1 | BMI, BMR, energy, and target formulas shall be documented. | Planned | Arrives with FR-01. |
| NFR-05.2 | Units shall be consistent. | Implemented | Weights in grams. Nutrients per 100 g in USDA units: kcal, g, mg, µg. The importer refuses to run if USDA's unit for a nutrient differs from ours. |
| NFR-05.3 | Meal totals shall be computed from weights and per-100 g values by deterministic code. | Implemented | |
| NFR-05.4 | Daily and historical totals shall come from meal records, never from the AI model. | Implemented | |
| NFR-05.5 | Missing nutrient data shall be distinguished from zero. | Implemented | A total that includes an unknown value is itself unknown. |
| NFR-05.6 | Estimated, manual, and measured values shall be distinguishable. | Implemented | Meal source kinds; scanner weights are measured. |
| NFR-05.7 | Rules for deriving targets from goals shall be documented. | Planned | |
| NFR-05.8 | Numbers in AI replies shall match the locally computed values. | Implemented | Each number is checked against the diary before display. |
| NFR-05.9 | Timestamps and day boundaries shall be preserved. | Implemented | Each meal stores its time-zone offset and day. |
| NFR-05.10 | Plate weight shall be subtracted only for a confidently identified plate. | Implemented | |
| NFR-05.11 | Automated tests shall cover formulas, units, aggregation, meal totals, daily summaries, and plate-weight calculations. | Implemented | Scanner and AI gateway: 412 tests. Phone app: 114 tests. |
| NFR-05.12 | Sources of nutrient and reference values shall be documented. | Implemented | Nutrients come from USDA FoodData Central (public domain). Each label's chosen record is recorded with its USDA description in `testbench/usda_curated.json` and rebuilt with `python -m testbench.scripts.usda_import import-bulk`. PDRI reference values are planned for targets. |
| NFR-05.13 | Each label shall map to one USDA record that matches the food as usually served. | Implemented | One record per label (FNDDS "as eaten" foods first). The 10 original demo labels keep a raw/cooked choice. The matches were made by the developer and have not been reviewed by a nutritionist. |

**Nutritional reference guidance:** The Philippine Dietary Reference Intakes (PDRI), published by DOST-FNRI, are the planned source for micronutrient targets for Filipino users. Values must be chosen for the right age and population group, and they are not an individual fitness prescription.

## NFR-06 — Usability and accessibility

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-06.1 | Navigation and interaction shall be consistent across screens. | Implemented | One shared design system (`ui/theme.js`, `ui/glass.js`, gluestack-ui + NativeWind). |
| NFR-06.2 | Nutrition metrics shall have clear labels and explanations. | Implemented | |
| NFR-06.3 | Controls shall show visible feedback when used. | Implemented | Press feedback on every button. |
| NFR-06.4 | Key screens shall support TalkBack. | Partial | Accessibility labels are on controls; not yet tested with TalkBack. |
| NFR-06.5 | System text scaling shall not clip essential content. | Partial | An audit item (text under 12 px) is pending. |
| NFR-06.6 | Touch targets shall be at least 48 × 48 dp. | Partial | Fixed on key buttons; the rest of the audit is pending. |
| NFR-06.7 | Normal text shall meet a 4.5:1 contrast ratio (WCAG 2.2 AA). | Implemented | |
| NFR-06.8 | Colour shall not be the only way status is shown. | Implemented | |
| NFR-06.9 | The interface shall adapt to supported screen sizes and orientations. | Partial | Android safe areas are part of the pending audit. |
| NFR-06.10 | Empty, error, loading, AI-unavailable, and scanner-offline states shall be explained. | Implemented | |
| NFR-06.11 | The app shall respect the system "reduce motion" setting. | Implemented | |

## NFR-07 — Device compatibility

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-07.1 | The project shall declare a minimum Android version and a tested device list. | Planned | So far tested on an Android emulator (Pixel 8) in Expo Go. A test on a Samsung phone is pending. |
| NFR-07.2 | Core features shall work on every device that meets the minimum. | Planned | |
| NFR-07.3 | Layout shall adapt to screen sizes, densities, and font settings. | Partial | |
| NFR-07.4 | Missing or unreachable hardware shall be detected and reported. | Implemented | Scale card states and AI status. |
| NFR-07.5 | The AI shall be optional and enabled only when the user's gateway is set up and reachable. | Implemented | |
| NFR-07.6 | Without AI, dashboards, meals, plates, calculations, and summaries shall still work. | Implemented | |
| NFR-07.7 | AI requests shall never be sent to a cloud service. | Implemented | |
| NFR-07.8 | Requirements for the AI laptop and the scanner hub shall be documented. | Partial | The AI needs a laptop running Ollama plus a pulled model. The scanner hub runs on a laptop with Python; for a Pi 4, see FR-08.12 and NFR-01.9. |

## NFR-08 — Maintainability and open-source readiness

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-08.1 | The code shall separate UI, domain logic, data access, hardware integration, and AI integration. | Implemented | Phone: `ui/`, `domain/`, `data/`, `ai/`. Hub: separate modules per concern. |
| NFR-08.2 | Nutrition calculations shall be independent of the AI and the UI. | Implemented | |
| NFR-08.3 | Naming, formatting, and documentation shall be consistent. | Implemented | |
| NFR-08.4 | Setup and build instructions shall let an independent developer build the system. | Partial | `testbench/README.md` exists; a top-level guide for building the phone app and pairing is needed. |
| NFR-08.5 | The repository shall include a LICENSE file. | Planned (**blocking for public release**) | |
| NFR-08.6 | Third-party libraries, models, and their licenses shall be documented. | Planned | Includes Ultralytics YOLO (AGPL-3.0, which affects the choice of project license), Ollama models, Food-101, FoodSeg103, and USDA data (public domain). |
| NFR-08.7 | Contribution guidance and a code of conduct shall be provided. | Planned | |
| NFR-08.8 | Issue-reporting and security-reporting guidance shall be provided. | Planned | |
| NFR-08.9 | Architecture, database schema, data formats, and migrations shall be documented. | Partial | Agent and architecture notes exist (`AGENTS.md`); API contracts are in code and on the project board. |
| NFR-08.10 | Sample or synthetic test data shall contain no real personal data. | Implemented | Sample meals are marked "SAMPLE"; tests use synthetic plates and images. |
| NFR-08.11 | Automated tests shall cover calculations, data operations, and the local hardware interfaces. | Implemented | 412 hub/gateway tests and 114 phone tests. |
| NFR-08.12 | Continuous integration shall run tests without user data or secrets. | Planned | |
| NFR-08.13 | It shall be documented how to configure, disable, or replace the AI provider. | Partial | Model set with `PLATEGO_AI_MODEL`; built-in answers when the gateway is not set up. |
| NFR-08.14 | No signing keys, credentials, private models, or personal database exports shall be committed. | Partial | `meals.sqlite` is untracked and tokens are gitignored. See NFR-03.3 for the Firebase key still in git history. |

**Open-source release notes:** Choose a license before publishing. Ultralytics YOLO is AGPL-3.0, so check whether that requires PlateGo to use a compatible license or whether an Ultralytics enterprise license is needed. Publishing code without a license does not grant others the right to reuse it.

## NFR-09 — Local data scalability

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-09.1 | The databases shall hold the declared test dataset without data loss. | Implemented | |
| NFR-09.2 | History queries shall meet NFR-01 on the test dataset. | Planned (unmeasured) | |
| NFR-09.3 | Large histories shall use paging or date ranges. | Implemented | Date-range queries; backup pull in pages of 100 (max 500). |
| NFR-09.4 | The app shall not load the entire history into memory unless needed. | Implemented | |
| NFR-09.5 | Running out of storage shall be handled gracefully. | Planned | |
| NFR-09.6 | The data model shall allow new nutrient fields without a redesign. | Implemented | 17 micronutrients were added without changes to the calculation code. |

## NFR-10 — Backup, restore, and portability

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-10.1 | Users shall be able to back up their data. | Implemented | Automatic backup to the user's own hub. File backup is planned. |
| NFR-10.2 | Users shall be able to restore a valid backup. | Partial | A phone with the same owner ID pulls the meals back from the hub; there is no guided restore. |
| NFR-10.3 | There shall be a documented export format (JSON, plus CSV where useful). | Planned | |
| NFR-10.4 | Backup and import files shall be validated before use. | Partial | Hub sync requests are validated; files are planned. |
| NFR-10.5 | A restore shall not overwrite records without confirmation and a documented strategy. | Implemented | Conflicting edits become user-resolved conflicts. |
| NFR-10.6 | Exports shall carry a schema version and support migration. | Planned | |
| NFR-10.7 | An option to encrypt full backups should be offered. | Planned | |
| NFR-10.8 | Android's automatic cloud backup shall be off by default or clearly offered as a choice. | Planned | Check `allowBackup` in the release build. |
| NFR-10.9 | It shall be documented how to remove app data and exported files. | Planned | |

## NFR-11 — Device resource efficiency

| ID | Requirement | Status | Notes |
|---|---|---|---|
| NFR-11.1 | Background work shall be kept to a minimum. | Implemented | Scan checks every 2.5 s and backup every 30 s, only while the app is open. |
| NFR-11.2 | AI shall run only when the user asks. | Implemented | |
| NFR-11.3 | AI models shall load only when needed. | Implemented | The gateway loads the model at startup on the laptop; the phone runs no model. |
| NFR-11.4 | Repeated queries and chart recalculation shall be avoided. | Implemented | |
| NFR-11.5 | Low memory and model failures shall not corrupt records. | Implemented | |
| NFR-11.6 | The app shall explain when the AI is unavailable. | Implemented | |
| NFR-11.7 | Hardware connections shall not drain the battery when not in use. | Implemented | No Bluetooth scanning; the scale and camera connect to the hub, not the phone. |
| NFR-11.8 | The scanner hub shall run models only when a scan is triggered by weight. | Implemented | |

---

# 6. Application navigation

**Current app:**
- **Home:** today's calories ring and macros, the scale card (connection status and **Plates** button), the backup status pill, and the meal list grouped by day. Tap a meal for its details.
- **Bottom dock:** **Assistant** and **Insights**.
- **Plates:** saved plates and the scanner connection settings.
- **Preferences:** daily goals, diets, excluded foods.
- **Vitamins & minerals:** a dedicated page (in progress).
- Scans arrive automatically and open the meal form.

**Target structure:** a five-item bottom navigation with **Dashboard**, **Meals**, **Plates**, **AI Assistant**, and **Profile**, plus a first-run onboarding flow once FR-01 is built.

# 7. Implementation priorities

| Priority | Scope | Status |
|---|---|---|
| Done | Local diary (SQLite); Home dashboard; meal details; Insights (day/week/month); AI assistant via the local gateway, with number checking; goals and preferences; saved plates with automatic tare; scanner hub with YOLO, plate recognition, and USDA nutrition (4 macros + 17 micronutrients); local backup to the hub; Firebase removed. | |
| Next | Vitamins & minerals page; whole-dish classification (FR-08.9); auto-logging of scans (FR-08.10); Pi 4 timing (NFR-01.9); real-plate threshold tuning (FR-04.12); LICENSE (NFR-08.5); release-APK network setting (NFR-03.13); remaining accessibility audit items. | In progress or planned |
| Later | Onboarding and profile with BMI/BMR (FR-01); PDRI-based targets; file export/import and delete-all; app lock; units; reminders; encrypted backup; HTTPS between local devices. | Planned |

Security, privacy, data integrity, accessibility, and offline operation are baseline requirements, not optional extras.

# 8. Out of scope for the baseline release

- A cloud-hosted database or user account service.
- Cloud synchronisation. Backup to the user's own scanner hub on the local network is in scope.
- Remote AI inference or a cloud AI fallback.
- Food recognition on the phone. Recognition runs on the user's scanner hub.
- Online analytics, advertising, tracking, or telemetry.
- Requiring an Internet connection for any feature.
- Medical diagnosis, treatment, or clinical nutrition prescription.

# 9. Acceptance and verification checklist

- [ ] Install and launch the app with mobile data off and no Internet on the Wi-Fi.
- [ ] Confirm goals and preferences persist after the app is closed and reopened.
- [ ] (After FR-01) Check BMI, BMR, energy, and macro calculations against documented cases.
- [ ] Place a plate of food on the scale and confirm a scan reaches the phone with weights and nutrition.
- [ ] Confirm missing nutrients show as unknown, not zero, on the macro screens and the Vitamins & minerals page.
- [ ] Register two real plates; scan each with food over the rim; confirm the right plate is matched and its weight subtracted.
- [ ] Confirm an unrecognised plate gets no assumed weight.
- [ ] Log meals on one phone and confirm they back up to the hub and appear on a second phone with the same owner ID.
- [ ] Generate charts and assistant answers with the Internet disconnected, the AI gateway on the laptop, and Ollama running.
- [ ] Stop the AI gateway; confirm built-in answers and every non-AI feature still work, and no cloud request is made.
- [ ] From another device on the Wi-Fi without the token, confirm the hub refuses the scan, plates, and sync routes, and blocks all other routes.
- [ ] Build a release APK and confirm it reaches the hub over local `http://` (NFR-03.13).
- [ ] Inspect the APK's Android permissions for anything unnecessary.
- [ ] Confirm no analytics, advertising, telemetry, or crash-reporting traffic.
- [ ] Check TalkBack labels, text scaling, touch targets, and contrast on key screens.
- [ ] Time scans on a Raspberry Pi 4 with the NCNN model (NFR-01.9).
- [ ] Build the system from the public repository using the documented instructions.
- [ ] Run `pytest testbench ai_gateway` and `npm test` in `DietaryApp/`; confirm sample data has no real personal information.

# 10. Research basis and standards

These standards and guidelines inform the quality requirements. They do not certify PlateGo, and they do not make every numeric target above mandatory.

| Reference | Relevance to PlateGo |
|---|---|
| ISO/IEC 25010:2023 — Product quality model | Framework for organising quality attributes: performance, reliability, security, usability, maintainability, compatibility. |
| OWASP MASVS | Mobile security checklist. Storage, platform interaction, code, and privacy controls apply; network controls apply to the phone-to-hub connection. |
| Philippine Data Privacy Act of 2012 (RA 10173) | Health-related data can be protected personal information. Whether the law applies depends on the actual processing context. |
| WCAG 2.2 | Benchmark for contrast, use of colour, and understandable interaction, combined with Android's accessibility guidance. |
| Android Developers — Offline-first architecture | Supports a local data source as the source of truth. PlateGo is stricter: no remote sync at all. |
| Android Developers — Accessibility guidance | 48 × 48 dp touch targets and TalkBack support. |
| Android Developers — Network security configuration | How release builds allow plain HTTP only to local addresses (NFR-03.13). |
| USDA FoodData Central (FNDDS, SR Legacy) | Public-domain nutrient values per 100 g used by the scanner. |
| Ultralytics YOLO11 | Food segmentation model and the NCNN export for the Raspberry Pi. Note the AGPL-3.0 license. |
| Food-101 and FoodSeg103 datasets | Training data for the dish classifier and the segmentation model. |
| Ollama | Local runtime for the optional AI assistant. |
| DOST-FNRI — Philippine Dietary Reference Intakes (PDRI) 2015 | Planned source for nutrient targets for Filipino users, by age and population group. |

## 10.1 Source links

1. [ISO/IEC 25010:2023 — Product quality model](https://www.iso.org/standard/78176.html)
2. [OWASP Mobile Application Security Verification Standard (MASVS)](https://mas.owasp.org/MASVS/)
3. [Republic Act No. 10173 — Data Privacy Act of 2012, Official Gazette](https://officialgazette.gov.ph/2012/15/republic-act-no-10173/)
4. [National Privacy Commission — Data Privacy Act](https://privacy.gov.ph/data-privacy-act/)
5. [W3C — Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG22/)
6. [Android Developers — Build an offline-first app](https://developer.android.com/topic/architecture/data-layer/offline-first)
7. [Android Developers — Data layer and source of truth](https://developer.android.com/topic/architecture/data-layer)
8. [Android Developers — Make apps more accessible](https://developer.android.com/guide/topics/ui/accessibility/apps)
9. [Android Developers — Network security configuration](https://developer.android.com/privacy-and-security/security-config)
10. [Android Developers — Security best practices](https://developer.android.com/privacy-and-security/security-best-practices)
11. [USDA FoodData Central — Download datasets](https://fdc.nal.usda.gov/download-datasets)
12. [Ultralytics YOLO documentation](https://docs.ultralytics.com/)
13. [Ultralytics license](https://www.ultralytics.com/license)
14. [Ollama](https://ollama.com/)
15. [DOST-FNRI — Philippine Dietary Reference Intakes 2015 summary tables](https://www.fnri.dost.gov.ph/images/images/news/PDRI-2018.pdf)
16. [DOST-FNRI — Philippine Dietary Reference Intakes information](https://helponline.fnri.dost.gov.ph/help/nutrition_label)

---

# 11. Final product definition

PlateGo is an **open-source, local-first nutrition tracker**. It is a weighing-and-camera **scanner hub** paired with an **Android tracking app**, plus an optional AI assistant on the user's own laptop. Everything runs on the user's own devices and Wi-Fi, with no Internet, cloud accounts, or hosted AI.

Its responsibilities are:

1. **Measurement and recognition (scanner hub):** Weigh the meal, recognise the plate and subtract its weight, identify the foods, and look up their nutrition in a local USDA database.
2. **Nutrition monitoring (phone):** Keep the food diary and show daily and historical calories, macronutrients, and vitamins and minerals.
3. **Nutrition analytics (phone):** Compute totals, compare intake with the user's goals, and draw charts and trends.
4. **AI-assisted insights (optional laptop gateway):** Explain locally computed results in plain language. Every number is checked against the diary, and nothing is sent to a cloud service.

The project keeps a strict separation between the scanner hub, the phone's local data layer, the deterministic nutrition calculations, the AI provider, and the user interface. This keeps PlateGo usable offline, makes it easier for hobbyists to understand and extend, and lets any part (the AI model, the scanner hardware, the recognition models) be replaced without rewriting the rest.
