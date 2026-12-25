import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test('launcher and splash use high-resolution artwork with the correct alpha channels', () => {
  const root = new URL('../apps/client/', import.meta.url);
  const { expo } = JSON.parse(readFileSync(new URL('app.json', root), 'utf8'));
  const [, splash] = expo.plugins.find(
    (plugin: unknown) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
  );
  expect(splash.backgroundColor).toBe('#000000');
  expect(expo.android.adaptiveIcon.backgroundColor).toBe(splash.backgroundColor);
  expect(splash.imageWidth).toBe(160);
  // PNG IHDR stores width, height and color type at offsets 16, 20 and 25.
  function checkImage(path: string, width: number, alpha: boolean) {
    const png = readFileSync(new URL(path, root));
    expect(png.readUInt32BE(16)).toBe(width);
    expect(png.readUInt32BE(20)).toBe(width);
    expect(png[25]).toBe(alpha ? 6 : 2);
  }
  checkImage(expo.icon, 1024, false);
  checkImage(expo.android.adaptiveIcon.foregroundImage, 1024, true);
  checkImage(splash.image, splash.imageWidth * 4, true);
});

test('prebuild installs two native stars with matching timing and keeps the static fallback', async () => {
  const require = createRequire(import.meta.url);
  const { expo } = require('../apps/client/app.json');
  const plugin = './plugins/with-launch-stars';
  expect(expo.plugins).toContain(plugin);
  const { mods } = require('../apps/client/plugins/with-launch-stars.js')(expo);
  const platformProjectRoot = mkdtempSync(join(tmpdir(), 'launch-stars-'));
  const modRequest = { platformProjectRoot, nextMod: (mod: unknown) => mod };
  try {
    await mods.android.dangerous({ modRequest });
    const vector = readFileSync(
      join(platformProjectRoot, 'app/src/main/res/drawable-anydpi-v31/splashscreen_logo.xml'),
      'utf8',
    );
    expect(vector.match(/<target android:name=/g)).toHaveLength(2);
    expect(vector.match(/android:duration="860"/g)).toHaveLength(2);
    const activity = { contents: 'super.onCreate(null)' };
    await mods.android.mainActivity({ modRequest, modResults: activity });
    await mods.android.mainActivity({ modRequest, modResults: activity });
    expect(activity.contents.match(/decor.addView/g)).toHaveLength(1);
    expect(activity.contents).toContain('launch-content-ready');
    const modResults = { contents: 'class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {}' };
    await mods.ios.appDelegate({ modRequest, modResults });
    await mods.ios.appDelegate({ modRequest, modResults });
    expect(modResults.contents.match(/sparkle\(\d/g)).toHaveLength(2);
    expect(modResults.contents).toContain('animation.duration = 0.86');
    expect(modResults.contents).toContain('UIAccessibility.isReduceMotionEnabled');
  } finally {
    rmSync(platformProjectRoot, { recursive: true, force: true });
  }
});

test('Android bundles both Inter faces for each UI weight and ships the font notice', async () => {
  const require = createRequire(import.meta.url);
  const root = new URL('../apps/client/', import.meta.url);
  const { expo } = require('../apps/client/app.json');
  const [, fonts] = expo.plugins.find(
    (plugin: unknown) => Array.isArray(plugin) && plugin[0] === 'expo-font',
  );
  expect(fonts.ios).toBeUndefined();
  const [family] = fonts.android.fonts;
  expect(family.fontFamily).toBe('ChatInter');
  for (const weight of [400, 500, 600, 700, 800]) {
    expect(family.fontDefinitions).toContainEqual({ path: './assets/fonts/inter.ttf', weight });
    expect(family.fontDefinitions).toContainEqual({
      path: './assets/fonts/inter_italic.ttf',
      weight,
      style: 'italic',
    });
  }
  for (const face of family.fontDefinitions) {
    expect(readFileSync(new URL(face.path, root)).readUInt32BE(0)).toBe(0x00010000);
  }
  const platformProjectRoot = mkdtempSync(join(tmpdir(), 'font-notice-'));
  try {
    expect(expo.plugins).toContain('./plugins/with-font-notice');
    const { mods } = require('../apps/client/plugins/with-font-notice.js')(expo);
    await mods.android.dangerous({
      modRequest: {
        platformProjectRoot,
        projectRoot: fileURLToPath(root),
        nextMod: (mod: unknown) => mod,
      },
    });
    expect(
      readFileSync(join(platformProjectRoot, 'app/src/main/assets/licenses/Inter.txt'), 'utf8'),
    ).toContain('SIL Open Font License');
  } finally {
    rmSync(platformProjectRoot, { recursive: true, force: true });
  }
});
