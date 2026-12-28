import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  THEME_MODES, THEME_STORAGE_KEY, normalizeThemeMode, resolveColorScheme,
} from './themeLogic.js';
import { TAB_KEYS, TABS, clampTabOffset, resolveBackAction, resolveDraggedTabIndex } from './navLogic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UI_DIR = path.join(ROOT, 'ui');

const readUiSources = () => {
  const files = [path.join(ROOT, 'App.js')];
  for (const name of fs.readdirSync(UI_DIR)) {
    if (name.endsWith('.js')) files.push(path.join(UI_DIR, name));
  }
  return files.map((file) => ({
    name: path.relative(ROOT, file).replace(/\\/g, '/'),
    src: fs.readFileSync(file, 'utf8'),
  }));
};

test('Bug #1: Pressable/Press never receive function-valued style props (NativeWind v4 compat) and primary states keep green/black contrast', () => {
  const sources = readUiSources();
  const offenders = [];
  const fnStyleRe = /<(?:Pressable|Press)\b[\s\S]*?\bstyle=\{\s*(?:\(|function\b)/g;

  for (const { name, src } of sources) {
    let match;
    while ((match = fnStyleRe.exec(src)) !== null) {
      const snippet = match[0];
      if (!snippet.includes('>')) {
        const line = src.slice(0, match.index).split('\n').length;
        offenders.push(`${name}:${line}`);
      }
    }
  }

  const fnStyleLineRe = /\bstyle=\{\s*(?:\(\s*\{|\(\s*[a-zA-Z_$]|function\b)/;
  for (const { name, src } of sources) {
    src.split('\n').forEach((lineText, idx) => {
      if (/^\s*\/\//.test(lineText)) return;
      if (fnStyleLineRe.test(lineText) && !offenders.includes(`${name}:${idx + 1}`)) {
        offenders.push(`${name}:${idx + 1}`);
      }
    });
  }

  assert.deepEqual(offenders, [], `Function-valued style props found (dropped by NativeWind cssInterop): ${offenders.join(', ')}`);

  const glassSrc = sources.find((s) => s.name === 'ui/glass.js')?.src ?? '';
  assert.match(glassSrc, /primary:\s*\{[^}]*bg:\s*colors\.primary,\s*pressed:\s*colors\.primaryPressed,\s*fg:\s*colors\.onPrimary/);
  assert.match(glassSrc, /selected \? colors\.primary : colors\.surface/);
  assert.match(glassSrc, /selected \? colors\.onPrimary : colors\.text/);
});

test('Bug #2: Home Plates button meets 48dp touch target, Icon Svg ignores pointer events, and App wires Plates tab', () => {
  const homeParts = fs.readFileSync(path.join(UI_DIR, 'HomeParts.js'), 'utf8');
  const glassSrc = fs.readFileSync(path.join(UI_DIR, 'glass.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'App.js'), 'utf8');

  const platesStyleMatch = homeParts.match(/platesBtn:\s*\{([^}]+)\}/);
  assert.ok(platesStyleMatch, 'platesBtn style definition must exist in ui/HomeParts.js');
  const minW = platesStyleMatch[1].match(/minWidth:\s*(\d+)/);
  const minH = platesStyleMatch[1].match(/minHeight:\s*(\d+)/);
  assert.ok(minW && Number(minW[1]) >= 48, `platesBtn minWidth must be a numeric literal >= 48 (got ${minW?.[1]})`);
  assert.ok(minH && Number(minH[1]) >= 48, `platesBtn minHeight must be a numeric literal >= 48 (got ${minH?.[1]})`);

  assert.match(homeParts, /onPress=\{onManagePlates\}/, 'ScaleCard Plates button must wire onPress={onManagePlates}');
  assert.match(homeParts, /hitSlop/, 'ScaleCard Plates button should define hitSlop');
  assert.match(glassSrc, /<Svg[\s\S]*?pointerEvents="none"/, 'Icon <Svg> must set pointerEvents="none" so it does not swallow taps on Android');
  assert.match(appSrc, /onOpenPlates=\{\(\)\s*=>\s*setActiveTab\('plates'\)\}/);
  assert.match(appSrc, /activeTab\s*===\s*'plates'[\s\S]*?<PlatesScreen/);
});

test('Bug #3: Theme elevated surfaces, dark-first near-black palette, and fixed flush icon-only TabBar with clearance tokens', () => {
  const themeSrc = fs.readFileSync(path.join(UI_DIR, 'theme.js'), 'utf8');
  assert.match(themeSrc, /lightTheme\s*=\s*\{[\s\S]*?elevated:\s*'#FFFFFF'/);
  assert.match(themeSrc, /darkTheme\s*=\s*\{[\s\S]*?background:\s*'#050505'/);
  assert.match(themeSrc, /darkTheme\s*=\s*\{[\s\S]*?elevated:\s*'#1B1B1B'/);

  const glassSrc = fs.readFileSync(path.join(UI_DIR, 'glass.js'), 'utf8');
  const dockConst = glassSrc.match(/export\s+const\s+DOCK_HEIGHT\s*=\s*(\d+)/);
  const tabConst = glassSrc.match(/export\s+const\s+TAB_BAR_HEIGHT\s*=\s*(\d+)/);
  const clearConst = glassSrc.match(/export\s+const\s+TAB_BAR_CLEARANCE\s*=\s*(\d+)/);
  assert.ok(dockConst && Number(dockConst[1]) >= 72, 'ui/glass.js must export DOCK_HEIGHT >= 72');
  assert.ok(tabConst && Number(tabConst[1]) >= 56, 'ui/glass.js must export TAB_BAR_HEIGHT >= 56');
  assert.ok(clearConst && Number(clearConst[1]) >= 72, 'ui/glass.js must export TAB_BAR_CLEARANCE >= 72');
  assert.match(glassSrc, /<BlurView\b[\s\S]*?colors\.glass\.intensity/);
  assert.match(glassSrc, /tabFixedWrap[\s\S]*?backgroundColor:\s*colors\.background/, 'TabBar must sit flush with colors.background');
  assert.match(glassSrc, /colors\.tabBar\.activePill/, 'TabBar active pill must use colors.tabBar.activePill');
  const tabItemBlock = glassSrc.match(/const TabItem\s*=[\s\S]*?export const TabBar\b/)?.[0] ?? '';
  assert.doesNotMatch(tabItemBlock, /<Text\b/, 'TabItem must be icons-only with no text labels');
  const tabBarBlock = glassSrc.match(/export const TabBar\s*=[\s\S]*?export const Dock\b/)?.[0] ?? '';
  assert.doesNotMatch(tabBarBlock, /<GlassSurface\b/, 'TabBar must not use GlassSurface');
  for (const { name, src } of readUiSources()) {
    assert.doesNotMatch(
      src,
      /\b(?:useTabBarAutoHide|useTabBarSwipe|useTabBarHidden|TAB_BAR_SLIDE|nextTabBarHidden|swipeTabBarHidden)\b/,
      `Removed auto-hide/swipe tab bar symbol found in ${name}`,
    );
  }

  const appSrc = fs.readFileSync(path.join(ROOT, 'App.js'), 'utf8');
  assert.match(appSrc, /<TabBar[\s\S]*?active=\{activeTab\}[\s\S]*?onSelect=\{setActiveTab\}/);
});

test('Redesign Phase 3 guard: BlurView/LinearGradient scoped to ui/glass.js and rgba scoped to ui/theme.js', () => {
  const sources = readUiSources();
  const glassDepRe = /\b(?:expo-blur|BlurView|expo-linear-gradient|LinearGradient)\b/;
  const blurOffenders = [];
  const rgbaOffenders = [];
  for (const { name, src } of sources) {
    src.split('\n').forEach((lineText, idx) => {
      if (/^\s*\/\//.test(lineText)) return;
      if (name !== 'ui/glass.js' && glassDepRe.test(lineText)) blurOffenders.push(`${name}:${idx + 1}`);
      if (name !== 'ui/theme.js' && /\brgba?\s*\(/.test(lineText)) rgbaOffenders.push(`${name}:${idx + 1}`);
    });
  }
  assert.deepEqual(blurOffenders, [], `BlurView/LinearGradient must stay encapsulated in ui/glass.js: ${blurOffenders.join(', ')}`);
  assert.deepEqual(rgbaOffenders, [], `rgb/rgba literals must live only in ui/theme.js: ${rgbaOffenders.join(', ')}`);
});

test('Redesign guard: no hex colours outside ui/theme.js', () => {
  const sources = readUiSources();
  // Temporary allowlist for Architect-owned Charts.js until Architect migrates it to useTheme() in Phase 2.
  const allowTemporary = new Set(['ui/theme.js']);
  const hexRe = /#[0-9a-fA-F]{3,8}\b/;
  const offenders = [];
  for (const { name, src } of sources) {
    if (allowTemporary.has(name)) continue;
    src.split('\n').forEach((lineText, idx) => {
      if (/^\s*\/\//.test(lineText)) return;
      if (hexRe.test(lineText)) offenders.push(`${name}:${idx + 1}`);
    });
  }
  assert.deepEqual(offenders, [], `Hardcoded hex colours found outside ui/theme.js: ${offenders.join(', ')}`);
});

test('Redesign palette & theme logic: light/dark tokens, BLACK on green buttons, Deep green on light text, iOS system materials, AsyncStorage key', () => {
  assert.equal(THEME_STORAGE_KEY, 'platego.theme');
  assert.deepEqual(THEME_MODES, ['system', 'light', 'dark']);
  assert.equal(normalizeThemeMode('dark'), 'dark');
  assert.equal(normalizeThemeMode('light'), 'light');
  assert.equal(normalizeThemeMode('invalid'), 'system');
  assert.equal(resolveColorScheme('system', 'dark'), 'dark');
  assert.equal(resolveColorScheme('system', 'light'), 'light');
  assert.equal(resolveColorScheme('light', 'dark'), 'light');
  assert.equal(resolveColorScheme('dark', 'light'), 'dark');

  const themeSrc = fs.readFileSync(path.join(UI_DIR, 'theme.js'), 'utf8');
  for (const hex of [
    '#22C55E', '#16A34A', '#4ADE80', '#F0FDF4', '#166534', '#000000',
    '#FFFFFF', '#F7F7F8', '#F4F4F5', '#171717', '#737373', '#E5E5E5',
    '#050505', '#141414', '#1B1B1B', '#252525', '#A3A3A3', '#052E16',
    '#EF4444', '#EAB308', '#3B82F6', '#22A06B', '#EC4899', '#8B5CF6',
  ]) {
    assert.ok(themeSrc.includes(hex), `Missing palette hex ${hex} in ui/theme.js`);
  }
  for (const oldHex of ['#F97316', '#EA580C', '#FB923C', '#FFF7ED', '#9A3412', '#431F0D']) {
    assert.equal(themeSrc.includes(oldHex), false, `Leftover orange palette hex ${oldHex} found in ui/theme.js`);
  }
  assert.match(themeSrc, /glow:\s*\{/);
  assert.match(themeSrc, /glass:\s*\{/);
  assert.match(themeSrc, /iosTint:\s*'systemUltraThinMaterialLight'/);
  assert.match(themeSrc, /iosTint:\s*'systemUltraThinMaterialDark'/);
  assert.match(themeSrc, /onPrimary:\s*'#000000'/);
  assert.match(themeSrc, /accentText:\s*'#166534'/);
  assert.match(themeSrc, /outerShadow:\s*\[/);
  assert.match(themeSrc, /insetShadow:\s*\[/);
  assert.match(themeSrc, /liquid:\s*\{/);
  assert.match(themeSrc, /cardInset:\s*\[/);
  assert.match(themeSrc, /controlInset:\s*\[/);
  assert.match(themeSrc, /primaryInset:\s*\[/);
  assert.match(themeSrc, /pillActive:/);
  assert.match(themeSrc, /tabBar:\s*\{/);
  assert.match(themeSrc, /activePill:/);
  assert.match(themeSrc, /activeIcon:/);
  assert.match(themeSrc, /inactiveIcon:/);
  assert.match(themeSrc, /tabIcon:\s*\d+/);
  assert.match(themeSrc, /tabPress:\s*\d+/);
  assert.match(themeSrc, /nutritionText:/);
  assert.match(themeSrc, /export const lightNutritionText\b/);
  assert.match(themeSrc, /export const darkNutritionText\b/);
  assert.match(themeSrc, /pressIn:\s*\d+/);
  assert.match(themeSrc, /pressOut:\s*\d+/);
  assert.match(themeSrc, /export const ThemeProvider\b/);
  assert.match(themeSrc, /export const useTheme\b/);
  assert.match(fs.readFileSync(path.join(ROOT, 'App.js'), 'utf8'), /<ThemeProvider>/);
});

test('Redesign Phase 3 shared motion & components: exports FadeInUp, SpringPress, Expandable, SegmentedControl, AnimatedRing, AnimatedBar, GlassSurface', () => {
  const motionSrc = fs.readFileSync(path.join(UI_DIR, 'motion.js'), 'utf8');
  for (const name of [
    'useMotionReduced', 'FadeInUp', 'SpringPress', 'Expandable', 'SegmentedControl', 'AnimatedRing', 'AnimatedBar',
  ]) {
    assert.match(motionSrc, new RegExp(`export const ${name}\\b`), `Missing export ${name} in ui/motion.js`);
  }
  assert.match(motionSrc, /useReducedMotion\(/);
  assert.match(motionSrc, /isReduceMotionEnabled/);
  assert.match(motionSrc, /colors\.glow\.ringCore/, 'AnimatedRing must pass solid hex ringCore to SVG RadialGradient');
  assert.doesNotMatch(motionSrc, /stopColor=\{colors\.glow\.ringHalo\}/, 'SVG Stop must not pass rgba() ringHalo directly');
  assert.match(motionSrc, /export const SegmentedControl[\s\S]*?segW\.value <= 0[\s\S]*?withTiming\(/, 'SegmentedControl must snap on mount and glide with withTiming');
  assert.doesNotMatch(motionSrc, /export const SegmentedControl[\s\S]*?withSpring\(/, 'SegmentedControl must not bounce with withSpring');
  assert.match(motionSrc, /export const SpringPress[\s\S]*?withTiming\(/, 'SpringPress must use non-bouncing ease-out withTiming');
  assert.doesNotMatch(motionSrc, /\bwithSpring\(/, 'Everyday motion primitives must not bounce with withSpring');
  assert.match(motionSrc, /segBtn:\s*\{[\s\S]*?minHeight:\s*44/, 'SegmentedControl buttons must be >= 44dp tall');

  const glassSrc = fs.readFileSync(path.join(UI_DIR, 'glass.js'), 'utf8');
  for (const name of [
    'Press', 'Button', 'Chip', 'SheetHeader', 'GlassSurface', 'GlassIconButton', 'Card', 'Glass',
    'ProgressBar', 'Ring', 'StatTile', 'StatusPill', 'TabBar', 'Screen', 'useReduceTransparency',
  ]) {
    assert.match(glassSrc, new RegExp(`export const ${name}\\b`), `Missing export ${name} in ui/glass.js`);
  }
  for (const name of ['FadeInUp', 'Expandable', 'SegmentedControl', 'SpringPress', 'AnimatedRing', 'AnimatedBar', 'BlurTargetView']) {
    assert.match(glassSrc, new RegExp(`\\b${name}\\b`), `Missing re-export ${name} in ui/glass.js`);
  }
  assert.match(glassSrc, /isReduceTransparencyEnabled/);
  assert.match(glassSrc, /borderCurve:\s*'continuous'/);
  assert.match(glassSrc, /colors\.glass\.iosTint/);
  assert.match(glassSrc, /colors\.glass\.outerShadow/);
  assert.match(glassSrc, /colors\.glass\.insetShadow/);
  assert.match(glassSrc, /colors\.liquid\.cardInset/);
  assert.match(glassSrc, /colors\.liquid\.controlInset/);
  assert.match(glassSrc, /translateX:\s*tx\.value/, 'TabBar must use smooth translateX sliding pill instead of icon scaling');
  assert.doesNotMatch(glassSrc, /withSpring\(1\.06/, 'TabItem must not scale icon up/down on selection');
  assert.match(glassSrc, /PanResponder\.create\(/, 'TabBar must support PanResponder hold-and-drag-and-drop');
  assert.match(glassSrc, /onPanResponderTerminate:/, 'TabBar drag must clean up on gesture interruption');
  assert.match(glassSrc, /tabActiveSlide:\s*\{[\s\S]*?top:\s*2,[\s\S]*?bottom:\s*2,/, 'tabActiveSlide must have symmetric top/bottom inset');
  const animTabBlock = glassSrc.match(/const AnimatedTabIcon\s*=[\s\S]*?export const TabBar\b/)?.[0] ?? '';
  assert.match(animTabBlock, /1 - activeProg\.value/, 'AnimatedTabIcon must cross-fade outline and filled layers');
  assert.match(animTabBlock, /prevActiveRef/, 'AnimatedTabIcon must skip icon animation on first mount');
  assert.match(animTabBlock, /motion\.pressScale/, 'TabItem must scale icon to 0.97 on press');
  assert.match(animTabBlock, /useMotionReduced\(/, 'Tab icons must honour reduce motion');
  assert.match(animTabBlock, /withTiming\(/, 'Tab icons must animate with ease-out withTiming');
  assert.doesNotMatch(animTabBlock, /\b(?:withSpring|withRepeat)\(/, 'Tab icons must not bounce or loop');
  assert.match(glassSrc, /variant === 'hero'\s*\?\s*\{[\s\S]*?borderColor:\s*colors\.border,/, 'Hero Card must use neutral borderColor without green border');
  assert.doesNotMatch(glassSrc, /variant === 'hero'\s*\?\s*\{[^}]*colors\.glow\.heroBorder/, 'Hero Card must not use green heroBorder');
  const compSrc = fs.readFileSync(path.join(UI_DIR, 'components.js'), 'utf8');
  assert.match(compSrc, /export \* from '\.\/glass'/);
});

test('Redesign Phase 2: 5 bottom tabs, Android BackHandler stack priority, and excluded-feature guard', () => {
  assert.deepEqual(TAB_KEYS, ['dashboard', 'meals', 'plates', 'assistant', 'profile']);
  assert.equal(TABS.length, 5);

  // Drag-and-drop selector math helpers
  assert.equal(clampTabOffset(-20, 60, 5), 0);
  assert.equal(clampTabOffset(150, 60, 5), 150);
  assert.equal(clampTabOffset(320, 60, 5), 240);
  assert.equal(clampTabOffset(100, 0, 5), 0);
  assert.equal(resolveDraggedTabIndex(-10, 60, 5), 0);
  assert.equal(resolveDraggedTabIndex(92, 60, 5), 2);
  assert.equal(resolveDraggedTabIndex(230, 60, 5), 4);
  assert.equal(resolveDraggedTabIndex(400, 60, 5), 4);
  assert.equal(resolveDraggedTabIndex(100, 0, 5), 0);

  assert.equal(resolveBackAction({ scanOpen: true, formOpen: true, detailOpen: true, activeTab: 'meals' }), 'close_scan');
  assert.equal(resolveBackAction({ formOpen: true, detailOpen: true, activeTab: 'meals' }), 'close_form');
  assert.equal(resolveBackAction({ mealMicrosOpen: true, detailOpen: true, activeTab: 'meals' }), 'close_meal_micros');
  assert.equal(resolveBackAction({ detailOpen: true, activeTab: 'meals' }), 'close_detail');
  assert.equal(resolveBackAction({ microsOpen: true, insightsOpen: true, activeTab: 'meals' }), 'close_micros');
  assert.equal(resolveBackAction({ insightsOpen: true, activeTab: 'meals' }), 'close_insights');
  assert.equal(resolveBackAction({ activeTab: 'meals' }), 'go_dashboard');
  assert.equal(resolveBackAction({ activeTab: 'plates' }), 'go_dashboard');
  assert.equal(resolveBackAction({ activeTab: 'assistant' }), 'go_dashboard');
  assert.equal(resolveBackAction({ activeTab: 'profile' }), 'go_dashboard');
  assert.equal(resolveBackAction({ activeTab: 'dashboard' }), 'stay');

  const appSrc = fs.readFileSync(path.join(ROOT, 'App.js'), 'utf8');
  assert.match(appSrc, /BackHandler\.addEventListener\('hardwareBackPress'/);
  assert.match(appSrc, /resolveBackAction\(/);
  assert.match(appSrc, /return true;/);
  assert.match(appSrc, /loggedAt:\s*m\.loggedAt/);
  assert.match(appSrc, /totals:\s*m\.totals/);
  assert.match(appSrc, /<PlatesScreen[\s\S]*?getClient=\{getScanClient\}[\s\S]*?\/>/);
  // The connection is preset (Tailscale address + token from .env.local): no scanner settings form in the app.
  assert.doesNotMatch(fs.readFileSync(path.join(UI_DIR, 'PlatesScreen.js'), 'utf8'), /Scanner connection|Scanner settings|pairing token/i);
  assert.doesNotMatch(appSrc, /<PlatesScreen[^>]*onClose=/);
  assert.match(appSrc, /<PreferencesForm[\s\S]*?prefs=\{prefs\}[\s\S]*?\/>/);
  assert.doesNotMatch(appSrc, /<PreferencesForm[^>]*onClose=/);
  assert.doesNotMatch(appSrc, /\bblurTarget\b/, 'App must not pass blurTarget to fixed TabBar');
  assert.match(appSrc, /<TabBar[\s\S]*?bottom=\{insets\.bottom\}/, 'App must pass insets.bottom to TabBar');
  assert.match(appSrc, /HoldWhileClosing/, 'App must preserve HoldWhileClosing wrapper');
  assert.match(appSrc, /shouldShowOnboarding[\s\S]*?shouldOfferSetupBanner/, 'App must wire FR-01 onboarding gate and existing-user banner');
  const onboardingSrc = fs.readFileSync(path.join(UI_DIR, 'OnboardingScreen.js'), 'utf8');
  assert.match(onboardingSrc, /useMotionReduced\(/, 'OnboardingScreen must honour reduce motion');
  assert.match(onboardingSrc, /<OnboardingGlow\b/, 'OnboardingScreen must use OnboardingGlow');
  assert.match(onboardingSrc, /What should we call you\?/, 'OnboardingScreen must include the Your name step');
  assert.match(onboardingSrc, /validateDisplayName/, 'OnboardingScreen must validate preferred name');

  const dashSrc = fs.readFileSync(path.join(UI_DIR, 'DashboardScreen.js'), 'utf8');
  const mealsSrc = fs.readFileSync(path.join(UI_DIR, 'MealsScreen.js'), 'utf8');
  const platesSrc = fs.readFileSync(path.join(UI_DIR, 'PlatesScreen.js'), 'utf8');
  const prefsSrc = fs.readFileSync(path.join(UI_DIR, 'PreferencesForm.js'), 'utf8');
  const asstSrc = fs.readFileSync(path.join(UI_DIR, 'AssistantScreen.js'), 'utf8');
  const glassSrc = fs.readFileSync(path.join(UI_DIR, 'glass.js'), 'utf8');
  const themeSrc = fs.readFileSync(path.join(UI_DIR, 'theme.js'), 'utf8');

  assert.match(platesSrc, /TAB_BAR_CLEARANCE/, 'PlatesScreen must clear fixed TabBar in tab mode');
  assert.match(platesSrc, /plateImageSource\?\.\(p\.image_url\)/, 'PlatesScreen must resolve saved plate image_url via scanClient');
  assert.match(platesSrc, /plateImageSource\?\.\(reg\.plate\.image_url\)/, 'PlatesScreen must show finished registration plate image');
  assert.match(platesSrc, /resizeMode="contain"/, 'PlateThumbnail must contain cutout PNGs without cropping');
  assert.match(platesSrc, /onError=\{/, 'PlateThumbnail must handle failed image loads');
  assert.match(platesSrc, /<Icon\b[^>]*\bname="plate"/, 'PlateThumbnail must fall back to plate icon');
  assert.match(platesSrc, /accessibilityRole="image"[\s\S]*?accessibilityLabel=/, 'PlateThumbnail must expose an accessible image label');
  assert.doesNotMatch(platesSrc, /diameterCm|Diameter in cm|mode === 'form'/, 'PlatesScreen must not include upfront form or diameter input');
  assert.match(platesSrc, /client\.startPlateRegistration\(\)/, 'PlatesScreen must start registration directly without upfront payload');
  assert.match(platesSrc, /client\.renamePlate\(/, 'PlatesScreen must save plate name via renamePlate PATCH');
  assert.match(platesSrc, /Turn off scanner/, 'PlatesScreen must expose the Turn off scanner action');
  assert.match(platesSrc, /requestScannerShutdown/, 'PlatesScreen must confirm before shutting down scanner');
  assert.match(platesSrc, /client\.shutdownScanner\(\)/, 'PlatesScreen must call client.shutdownScanner()');
  assert.match(prefsSrc, /TAB_BAR_CLEARANCE/, 'PreferencesForm must clear fixed TabBar in tab mode');

  assert.doesNotMatch(dashSrc, /\bgreeting\(\s*\)/, 'DashboardScreen must pass current hour to greeting()');
  assert.match(dashSrc, /\bgreeting\([^\n]*displayName/);
  assert.match(prefsSrc, /Preferred name/, 'Profile screen must allow editing preferred name');
  assert.match(dashSrc, /<Screen\b[^>]*\bpadded\b/, 'DashboardScreen must enable padded Screen (16 px horizontal padding)');
  assert.match(dashSrc, /<Screen\b[^>]*\btabSafe\b/, 'DashboardScreen must enable tabSafe bottom clearance');
  assert.match(dashSrc, /<Expandable\b[^>]*title="See details"/, 'DashboardScreen must hide details behind Expandable');
  assert.doesNotMatch(dashSrc, /Set daily calorie & macro goals/, 'DashboardScreen must not render the inline set goals link');
  assert.doesNotMatch(dashSrc, /<StatTile[\s\S]*?fraction=/, 'DashboardScreen macro tiles must not render bar visuals below macros');
  assert.match(mealsSrc, /<Screen\b[^>]*\bpadded\b/, 'MealsScreen must enable padded Screen (16 px horizontal padding)');
  assert.match(mealsSrc, /<Screen\b[^>]*\btabSafe\b/, 'MealsScreen must enable tabSafe bottom clearance');
  assert.doesNotMatch(mealsSrc, /<SegmentedControl\b/, 'MealsScreen uses the day stepper only (no Yesterday/Today/28 days bar)');
  assert.match(mealsSrc, /variant="dashed"/, 'MealsScreen must use dashed card for empty sections');
  assert.match(mealsSrc, /sec\.meals\.length >= 2/, 'MealsScreen section header must show kcal total only for 2+ meals');
  assert.doesNotMatch(mealsSrc, /'0 kcal'/, 'MealsScreen empty section header must not show 0 kcal');
  assert.match(asstSrc, /TAB_BAR_HEIGHT/, 'AssistantScreen must clear fixed TabBar in embedded mode');
  assert.match(asstSrc, /isStatusBarTranslucentAndroid:\s*true[\s\S]*?isNavigationBarTranslucentAndroid:\s*true/, 'AssistantScreen must pass edge-to-edge Android flags to useAnimatedKeyboard');
  assert.match(asstSrc, /Math\.max\(0,\s*k - restingOffset\)/, 'AssistantScreen must push input rigidly 1:1 once keyboard reaches resting position');
  assert.doesNotMatch(asstSrc, /2 \* p - p \* p/, 'AssistantScreen must not use an elastic ramp during keyboard rise');
  assert.doesNotMatch(asstSrc, /\btailStyle\b/, 'AssistantScreen must not animate ScrollView spacer height per keyboard frame');
  assert.match(asstSrc, /keyboardWillShow[\s\S]*?keyboardWillHide/, 'AssistantScreen must track iOS keyboardWillShow/Hide synchronously');
  assert.doesNotMatch(asstSrc, /onContentSizeChange=\{\(\)\s*=>\s*scrollRef\.current\?\.scrollToEnd/, 'AssistantScreen must not fire animated scrollToEnd on every keyboard frame');
  const homePartsSrc = fs.readFileSync(path.join(UI_DIR, 'HomeParts.js'), 'utf8');
  const mealDetailsSrc = fs.readFileSync(path.join(UI_DIR, 'MealDetails.js'), 'utf8');
  const mealFormSrc = fs.readFileSync(path.join(UI_DIR, 'MealForm.js'), 'utf8');
  assert.match(homePartsSrc, /colors\.nutritionText\.carbs/, 'MealRow must use WCAG AA nutritionText tokens');
  const mealRowBlock = homePartsSrc.match(/export const MealRow[\s\S]*?export const MealCard/)?.[0] ?? '';
  assert.doesNotMatch(mealRowBlock, /<Card\b/, 'MealRow must not render a filled Card container');
  assert.match(mealRowBlock, /s\.mealRowBox[\s\S]*?borderColor:\s*colors\.liquid\.border/, 'MealRow must use outlined mealRowBox with theme border token');
  assert.match(homePartsSrc, /mealRowBox:\s*\{[\s\S]*?minHeight:\s*MIN_TOUCH[\s\S]*?backgroundColor:\s*'transparent'[\s\S]*?borderWidth:\s*StyleSheet\.hairlineWidth/, 'mealRowBox must use transparent fill, hairline border, and MIN_TOUCH height');
  assert.match(homePartsSrc, /kcalBox:\s*\{[\s\S]*?alignItems:\s*'center'[\s\S]*?minWidth:/, 'kcalBox must center kcal unit under the calorie value');
  assert.match(mealDetailsSrc, /<Screen[^>]*edges=\{[^}]*'bottom'/, 'MealDetails modal must respect bottom safe-area inset');
  assert.doesNotMatch(mealDetailsSrc, /<Card\b/, 'MealDetails must not render gradient/gray Card containers');
  assert.match(mealDetailsSrc, /macroBars[\s\S]*?'Protein'[\s\S]*?'Carbs'[\s\S]*?'Fat'/, 'MealDetails must render Protein, Carbs, and Fat ProgressBars');
  assert.doesNotMatch(mealDetailsSrc, /\bfiberTotal\b|\['Fiber'/, 'MealDetails macro bars and macroSum must exclude Fiber');
  assert.match(mealDetailsSrc, /outlineBox:\s*\{[\s\S]*?backgroundColor:\s*'transparent'[\s\S]*?borderWidth:\s*StyleSheet\.hairlineWidth/, 'MealDetails sections must use transparent hairline outlineBox');
  assert.doesNotMatch(mealDetailsSrc, /Eaten at|waiting to back up|label="Done"/, 'MealDetails must omit Eaten at prefix, pending backup status, and Done button');
  assert.match(mealDetailsSrc, /month:\s*'long'[\s\S]*?hour:\s*'numeric'/, 'MealDetails date must format as Month Day, Year H:MM AM/PM');
  assert.match(mealDetailsSrc, /export const syncLabel[\s\S]*?if \(conflict\)[\s\S]*?return null/, 'MealDetails syncLabel must only surface conflict problems');

  const microsSrc = fs.readFileSync(path.join(UI_DIR, 'MicronutrientsScreen.js'), 'utf8');
  assert.doesNotMatch(microsSrc, /<Card\b/, 'MicronutrientsScreen must not use gray Card containers');
  assert.match(microsSrc, /entry\?\.total != null && entry\.total > 0/, 'MicronutrientsScreen must list only nutrients present (> 0)');
  assert.match(microsSrc, /visibleGroups\.length === 0/, 'MicronutrientsScreen must show a short empty message when no nutrients are present');
  assert.match(microsSrc, /colors\.divider[\s\S]*?StyleSheet\.hairlineWidth|StyleSheet\.hairlineWidth[\s\S]*?colors\.divider/, 'MicronutrientsScreen must use hairline dividers at most');
  assert.doesNotMatch(microsSrc, /A total is shown only when every food|colors\.tone\.warn\.fg/, 'MicronutrientsScreen must not show old never-partial warning copy');
  assert.match(mealFormSrc, /<Screen[^>]*edges=\{[^}]*'bottom'/, 'MealForm modal must respect bottom safe-area inset');
  assert.match(mealFormSrc, /androidKbH/, 'MealForm must adjust scroll bottom padding for Android edge-to-edge keyboard');
  assert.match(mealFormSrc, /assessScanFood/, 'MealForm must highlight conflicting or uncertain scan foods for 1-tap resolution');
  assert.doesNotMatch(mealsSrc, /SectionList|groupMealsByDay/, 'MealsScreen no longer has the 28-day history list');
  const chartsSrc = fs.readFileSync(path.join(UI_DIR, 'Charts.js'), 'utf8');
  const insightsSrc = fs.readFileSync(path.join(UI_DIR, 'NutritionDashboard.js'), 'utf8');
  const homeViewSrc = fs.readFileSync(path.join(ROOT, 'domain/homeView.js'), 'utf8');
  assert.match(chartsSrc, /niceAxisMax[\s\S]*?chartTickLabels/, 'Charts must use niceAxisMax and non-overlapping chartTickLabels');
  assert.match(insightsSrc, /'7d'[\s\S]*?'14d'[\s\S]*?'28d'/, 'NutritionDashboard must offer 7, 14, and 28-day ranges');
  assert.doesNotMatch(insightsSrc, /\b(?:meal|day|name)\(s\)/, 'NutritionDashboard must use proper singular/plural copy');
  assert.doesNotMatch(homePartsSrc, /\bfibre\b/i, 'HomeParts must use consistent US spelling (fiber)');
  assert.doesNotMatch(homeViewSrc, /same Wi-Fi/, 'homeView offline copy must reference Tailscale rather than local Wi-Fi');
  assert.match(asstSrc, /formatToolsUsed/, 'AssistantScreen must show the human-readable tool used');
  assert.doesNotMatch(asstSrc, /Laptop AI|Built-in answer from your diary|\(no AI\)|m\.model/i, 'AssistantScreen must not show technical buzzwords or model names');
  assert.doesNotMatch(asstSrc, /\b(?:openKbH|keyboardDidShow|keyboardDidHide)\b/, 'AssistantScreen must not snap chat height on keyboardDidShow/Hide');
  assert.match(asstSrc, /overflow:\s*'hidden'[\s\S]*?<Animated\.View style=\{\[\{\s*flex:\s*1\s*\},\s*liftStyle\]\}>[\s\S]*?<ScrollView/, 'AssistantScreen chat viewport must move in lockstep with input via liftStyle inside clipped container');
  assert.doesNotMatch(asstSrc, /repo\.getConversation\(/, 'AssistantScreen must start a fresh empty conversation on mount instead of loading prior history');
  assert.match(asstSrc, /useState\(\(\)\s*=>\s*newId\(\)\)/, 'AssistantScreen must initialize a fresh conversationId on mount');
  assert.match(asstSrc, /repo\.appendAssistantMessage\(/, 'AssistantScreen must keep saving messages locally');
  assert.match(asstSrc, /repo\.clearConversations\(/, 'AssistantScreen must keep Clear history working');
  assert.doesNotMatch(asstSrc, /\blast\.followUps\b/, 'AssistantScreen shows suggestion chips only before first message');

  // Verify every literal <Icon name="..."> and TabBar icon resolves to a key in ICON (ui/glass.js).
  const iconBlock = glassSrc.match(/const ICON = \{([\s\S]*?)\n\};/)?.[1] ?? '';
  const definedIcons = new Set([...iconBlock.matchAll(/^\s*([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
  for (const tab of TABS) {
    assert.ok(definedIcons.has(tab.icon), `Tab "${tab.key}" icon "${tab.icon}" is missing from ICON in ui/glass.js`);
  }
  for (const { name, src } of readUiSources()) {
    for (const m of src.matchAll(/<Icon\b[^>]*\bname="([^"]+)"/g)) {
      assert.ok(definedIcons.has(m[1]), `<Icon name="${m[1]}"> in ${name} is missing from ICON in ui/glass.js`);
    }
  }

  // Verify every type.<token> reference exists on export const type in ui/theme.js.
  const typeBlock = themeSrc.match(/export const type = \{([\s\S]*?)\n\};/)?.[1] ?? '';
  const definedTypes = new Set([...typeBlock.matchAll(/^\s*([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
  for (const { name, src } of readUiSources()) {
    for (const m of src.matchAll(/(?:\.{3}|[\[,{:\s])type\.([a-zA-Z0-9_]+)\b/g)) {
      assert.ok(definedTypes.has(m[1]), `type.${m[1]} in ${name} is missing from type in ui/theme.js`);
    }
  }

  const frontendScreens = [
    'App.js',
    'ui/DashboardScreen.js',
    'ui/MealsScreen.js',
    'ui/HomeParts.js',
    'ui/MealDetails.js',
    'ui/MealForm.js',
    'ui/AssistantScreen.js',
  ];
  const forbiddenFeatures = /\b(?:Tomorrow|Burned|Water tracker|Glycemic|Health score|Voice log|Servings)\b/i;
  for (const rel of frontendScreens) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(forbiddenFeatures.test(src), false, `Excluded reference feature found in ${rel}`);
    assert.equal(/\brgba?\s*\(/.test(src), false, `Hardcoded rgb/rgba colour found in ${rel}; use useTheme() tokens`);
    assert.equal(/import\s*\{[^}]*\b(?:color|tone)\b[^}]*\}\s*from\s*'\.\/theme'/.test(src), false, `Legacy static color/tone import found in ${rel}; use useTheme()`);
  }
});
