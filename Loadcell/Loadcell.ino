// PlateGo load cell: stability detection and removal-based reset
// Library: "HX711" by Bogdan Necula (bogde), install via Library Manager
// Keep scale_logic.h in the same sketch folder as this file.
//
// Serial output (115200 baud):
//   Machine-readable events, one per line, no prefix:
//       WEIGHT_STABLE:150.5
//       SCALE_EMPTY
//   Diagnostics, always start with "# " so a parser can skip them.
// Serial input: 'r' prints the raw reading; 'z' zeroes the scale now (empty platform);
//   "c481" calibrates against a known weight (grams) on the platform and saves the factor.

#include <Arduino.h>
#include <HX711.h>
#include <Preferences.h>
#include "scale_logic.h"

// HX711 pin configuration (unchanged)
const int HX711_DT  = 18;  // DT  -> GPIO 18
const int HX711_SCK = 4;   // SCK -> GPIO 4

// Default calibration factor (raw units per gram), used until you calibrate. Calibrate with a known weight on the
// platform: send "c481" (its grams). The factor is averaged over ~4 s and saved on the ESP32, so no reflash is needed.
const float CAL_FACTOR = 725.0;
float calFactor = CAL_FACTOR;
Preferences prefs;

// Load direction: +1 if the raw reading rises when weight is added, -1 if it falls. Flip only this if grams go the wrong way.
const int LOAD_SIGN = -1;

// Startup zero (unchanged behavior: 10 s warm-up, then average 20 readings)
const uint32_t WARMUP_MS   = 10000;
const int      TARE_SAMPLES = 20;

// Diagnostic print interval
const uint32_t DIAG_INTERVAL_MS = 1000;

// Idle mode: while EMPTY and quiet, read once a second instead of every conversion.
// A jump of WAKE_G or more (or a total of WAKE_G on the platform) wakes full-rate reading; anything smaller is zeroed out.
const uint32_t IDLE_POLL_MS   = 1000;
const float    WAKE_G         = 50.0f;
const uint32_t AWAKE_HOLD_MS  = 3000;  // stay at full rate this long after a wake or any non-EMPTY state

// One rule everywhere: at or below WAKE_G the platform counts as empty (and gets zeroed); a plate must exceed WAKE_G + 10.
// band_g: the reading must stay within +/- this of its window mean to count as stable (scale_logic.h default is 3).
PlateConfig makeConfig() { PlateConfig c; c.empty_g = WAKE_G; c.detect_g = WAKE_G + 10.0f; c.band_g = 2.0f; return c; }
const PlateConfig CFG = makeConfig();

HX711 scale;
ScaleLogic fsm(CFG);        // the median filter and state machine live in scale_logic.h
ZeroTracker zero(CFG);

enum BootPhase { BOOT_WARMUP, BOOT_TARING, BOOT_RUN };
BootPhase phase = BOOT_WARMUP;

long offsetRaw = 0;         // startup zero; after boot only ZeroTracker moves it, and only while EMPTY
long tareSum = 0;
int  tareCount = 0;
long lastRaw = 0;

uint32_t lastDiag = 0;
ScaleState lastState = EMPTY;

uint32_t lastIdlePoll = 0;
uint32_t awakeUntil = 0;
float    lastIdleGrams = 0;

void setup() {
  Serial.begin(115200);
  scale.begin(HX711_DT, HX711_SCK);
  prefs.begin("loadcell", false);
  calFactor = prefs.getFloat("cal", CAL_FACTOR);

  Serial.println("# PlateGo load cell");
  Serial.printf("# cal=%.2f (%s)\n", calFactor, prefs.isKey("cal") ? "saved" : "default");
  Serial.println("# Warming up, keep the platform empty");
}

void loop() {
  uint32_t now = millis();

  while (Serial.available()) {
    char c = Serial.read();
    if (c == 'r') {
      Serial.printf("# raw=%ld offset=%ld delta=%ld grams=%.2f cal=%.1f\n",
                    lastRaw, offsetRaw, LOAD_SIGN * (lastRaw - offsetRaw), LOAD_SIGN * (lastRaw - offsetRaw) / calFactor, calFactor);
    } else if (c == 'c' && phase == BOOT_RUN) {
      // "c481": rescale the last reported WEIGHT_STABLE to this known weight (grams) and save the factor.
      // It reuses the reported value, so calibration and weighing share the same filter, timing and averaging.
      float known = Serial.parseFloat();
      bool reported = fsm.state() == WEIGHT_STABLE || fsm.state() == WAITING_FOR_REMOVAL;
      if (known < 50 || !reported || !fsm.hasStableWeight()) {
        Serial.println("# usage: put the weight on, wait for WEIGHT_STABLE, then send c<grams> (50 or more)");
      } else {
        float cal = calFactor * fsm.stableGrams() / known;
        Serial.printf("# cal saved: %.2f (was %.2f; read %.1f g for %.1f g). Remove and replace the weight to check.\n",
                      cal, calFactor, fsm.stableGrams(), known);
        calFactor = cal;
        prefs.putFloat("cal", cal);
      }
    } else if (c == 'z') {  // zero now, without a reboot (the platform must be empty)
      phase = BOOT_TARING;
      tareSum = 0;
      tareCount = 0;
      Serial.println("# Re-zeroing, keep the platform empty");
    }
  }

  // Non-blocking warm-up
  if (phase == BOOT_WARMUP) {
    if (now >= WARMUP_MS) phase = BOOT_TARING;
    return;
  }

  // Idle: EMPTY and nothing happened for AWAKE_HOLD_MS. Signed diff keeps millis() wraparound safe.
  bool quiet = phase == BOOT_RUN && (int32_t)(now - awakeUntil) >= 0;
  bool idle = quiet && fsm.state() == EMPTY;
  // Held: the weight was reported, so poll once a second and print nothing until it changes by WAKE_G (plate removed).
  bool held = quiet && (fsm.state() == WEIGHT_STABLE || fsm.state() == WAITING_FOR_REMOVAL);
  if ((idle || held) && now - lastIdlePoll < IDLE_POLL_MS) { delay(20); return; }

  // Only read when a new sample is ready, so the loop never blocks
  if (!scale.is_ready()) return;
  long raw = lastRaw = scale.read();

  // Non-blocking startup zero
  if (phase == BOOT_TARING) {
    tareSum += raw;
    tareCount++;
    if (tareCount >= TARE_SAMPLES) {
      offsetRaw = tareSum / tareCount;
      phase = BOOT_RUN;
      Serial.println("# Tared. Ready");
    }
    return;
  }

  // Signed on purpose: fabs() turned negative drift into fake weight.
  // LOAD_SIGN (top of file) sets which way the raw reading moves under load.
  float grams = LOAD_SIGN * (raw - offsetRaw) / calFactor;

  if (idle) {
    lastIdlePoll = now;
    if (grams - lastIdleGrams >= WAKE_G || grams >= WAKE_G) {  // upward only: a negative of any size is just a bad zero
      awakeUntil = now + AWAKE_HOLD_MS;
      Serial.printf("# wake %.1f g\n", grams);
    } else {
      // shortcut: anything under WAKE_G (even a real 40 g object) is zeroed while idle, upgrade if light items must register
      offsetRaw = raw;
      lastIdleGrams = 0;
      return;
    }
  }
  if (held) {
    lastIdlePoll = now;
    if (fabsf(grams - fsm.stableGrams()) < WAKE_G) return;  // same plate: no state machine, no print
    awakeUntil = now + AWAKE_HOLD_MS;
    Serial.printf("# wake %.1f g (was %.1f g)\n", grams, fsm.stableGrams());
  }
  lastIdleGrams = grams;

  // State machine (filters internally)
  ScaleEvent evt = fsm.update(grams, now);
  ScaleState st = fsm.state();
  if (st == WEIGHT_DETECTED || st == STABILIZING) awakeUntil = now + AWAKE_HOLD_MS;  // measuring: keep full rate
  if (evt == EV_WEIGHT_STABLE) awakeUntil = now;                                    // reported: stop reading at full rate
  // An empty platform can't weigh less than nothing: zero any negative reading right away (e.g. zeroed with a plate on).
  if (fsm.state() == EMPTY && grams < 0) { offsetRaw = raw; grams = 0; }
  float w = fsm.filtered();

  // Machine-readable events (no prefix, one per line)
  if (evt == EV_WEIGHT_STABLE) {
    Serial.printf("WEIGHT_STABLE:%.1f\n", fsm.stableGrams());
  } else if (evt == EV_SCALE_EMPTY) {
    Serial.println("SCALE_EMPTY");
  }

  float corr = zero.update(w, fsm.state() == EMPTY, now);
  if (corr != 0) {
    offsetRaw += LOAD_SIGN * lroundf(corr * calFactor);
    if (fabsf(corr) >= 0.5f) Serial.printf("# rezero %.2f g\n", corr);  // tiny noise corrections stay silent
  }

  // Diagnostics (prefixed with "# ")
  if (fsm.state() != lastState) {
    Serial.printf("# state %s -> %s\n", stateName(lastState), stateName(fsm.state()));
    lastState = fsm.state();
  }

  if (now - lastDiag >= DIAG_INTERVAL_MS) {
    lastDiag = now;
    Serial.printf("# state=%s weight=%.1f g", stateName(fsm.state()), w);
    if (fsm.state() == STABILIZING) {
      Serial.printf(" stable=%.1f/%.1f s",
                    fsm.stabilityElapsedMs(now) / 1000.0f,
                    fsm.config().stable_ms / 1000.0f);
    }
    if (fsm.hasStableWeight()) {
      Serial.printf(" last_stable=%.1f g", fsm.stableGrams());
    }
    Serial.println();
  }
}
