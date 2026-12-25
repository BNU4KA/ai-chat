const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// Keep the SIL Open Font License with the font files in the distributed APK.
module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    async (mod) => {
      const { platformProjectRoot, projectRoot } = mod.modRequest;
      const directory = path.join(platformProjectRoot, 'app/src/main/assets/licenses');
      await fs.mkdir(directory, { recursive: true });
      await fs.copyFile(
        path.join(projectRoot, 'assets/fonts/OFL.txt'),
        path.join(directory, 'Inter.txt'),
      );
      return mod;
    },
  ]);
