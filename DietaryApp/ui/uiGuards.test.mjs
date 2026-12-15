import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { glass } from './theme.js';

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

test('Bug #1: Pressable/Press never receive function-valued style props (NativeWind v4 compat) and primary states keep emerald fills', () => {
  const sources = readUiSources();
  const offenders = [];
  // Match style={(...) => ...} or style={function ...} anywhere inside a <Pressable ...> or <Press ...> opening tag.
  const fnStyleRe = /<(?:Pressable|Press)\b[\s\S]*?\bstyle=\{\s*(?:\(|function\b)/g;

  for (const { name, src } of sources) {
    let match;
    while ((match = fnStyleRe.exec(src)) !== null) {
      // Ensure we didn't cross a tag boundary `>` before `style=`
      const snippet = match[0];
      const closedAt = snippet.indexOf('>');
      if (closedAt === -1) {
        const line = src.slice(0, match.index).split('\n').length;
        offenders.push(`${name}:${line}`);
      }
    }
  }

  // Also run a direct line-by-line check for `style={({` or `style={( ` on Pressable/Press files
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
  assert.match(glassSrc, /primary:\s*\{[^}]*bg:\s*color\.emerald/);
  assert.match(glassSrc, /dockPrimary:\s*\{[^}]*backgroundColor:\s*color\.emerald/);
  assert.match(glassSrc, /chipOn:\s*\{[^}]*backgroundColor:\s*color\.emerald/);
});

test('Bug #2: Home Plates button meets 48dp touch target, Icon Svg ignores pointer events, and App wires Plates modal', () => {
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
  assert.match(glassSrc, /<Svg[^>]*pointerEvents="none"/, 'Icon <Svg> must set pointerEvents="none" so it does not swallow taps on Android');
  assert.match(appSrc, /onManagePlates=\{\(\)\s*=>\s*setPlatesOpen\(true\)\}/);
  assert.match(appSrc, /<Modal[^>]*visible=\{platesOpen\}[\s\S]*?<PlatesScreen/);
});

test('Bug #3: Dock solid background is opaque and App SectionList clears dynamic dock height + safe area', () => {
  const solid = glass.bar.solid.trim();
  const isOpaqueHex = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(solid);
  const rgbaMatch = solid.match(/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*([0-9.]+)\s*)?\)$/i);
  const isOpaqueRgb = rgbaMatch && (rgbaMatch[1] === undefined || Number(rgbaMatch[1]) === 1);
  assert.ok(isOpaqueHex || isOpaqueRgb, `glass.bar.solid must be fully opaque, got "${solid}"`);

  const glassSrc = fs.readFileSync(path.join(UI_DIR, 'glass.js'), 'utf8');
  const dockConst = glassSrc.match(/export\s+const\s+DOCK_HEIGHT\s*=\s*(\d+)/);
  assert.ok(dockConst && Number(dockConst[1]) >= 72, 'ui/glass.js must export DOCK_HEIGHT >= 72');

  const appSrc = fs.readFileSync(path.join(ROOT, 'App.js'), 'utf8');
  assert.match(appSrc, /DOCK_HEIGHT/);
  assert.match(appSrc, /dockHeight/);
  assert.match(appSrc, /paddingBottom:\s*dockClearance/);
  assert.match(appSrc, /scrollIndicatorInsets=\{\{\s*bottom:\s*dockClearance\s*\}\}/);
});
