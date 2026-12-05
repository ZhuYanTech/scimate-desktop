// Inherit the upstream shell and native payload, with SciMate's distribution identity.
const brand = require('../brand/brand.json');
const { desktopBuildConfig } = require('./build-config.cjs');
const { name } = brand;
const { kind, version, preview } = desktopBuildConfig();
const release = kind === 'release';
const icon = '../../../app/brand/desktop/icon.png';

module.exports = {
  extends: './electron-builder.yml',
  appId: kind === 'fixture' ? 'com.zhuyan.scimate.update-fixture'
    : preview ? 'com.zhuyan.scimate.onboarding-preview' : 'com.zhuyan.scimate',
  productName: name,
  extraMetadata: {
    name: 'zhuyan-scimate',
    version,
    productName: name,
    description: brand.description,
    homepage: 'https://github.com/ZhuYanTech/scimate-desktop',
  },
  publish: null,
  forceCodeSigning: release && process.platform !== 'linux',
  electronDist: 'node_modules/electron/dist',
  mac: {
    ...(release ? {} : { identity: '-' }),
    notarize: release,
    target: release ? ['dmg'] : ['dir'],
    artifactName: 'scimate-desktop-darwin-${arch}.${ext}',
    icon,
    extraResources: [{ from: 'build/generated/replace-bundle', to: 'replace-bundle' }],
    extendInfo: {
      NSMicrophoneUsageDescription: `${name} uses your microphone when you dictate a chat message.`,
      NSDesktopFolderUsageDescription: `${name} needs access to Desktop when you choose a workspace there.`,
      NSDocumentsFolderUsageDescription: `${name} needs access to Documents when you choose a workspace there.`,
      NSDownloadsFolderUsageDescription: `${name} needs access to Downloads when you choose a workspace there.`,
      NSRemovableVolumesUsageDescription: `${name} needs access to a removable volume when you choose a workspace on it.`,
      NSNetworkVolumesUsageDescription: `${name} needs access to a network volume when you choose a workspace on it.`,
    },
  },
  dmg: { sign: release },
  win: {
    target: ['nsis'],
    icon,
    artifactName: 'scimate-desktop-win32-${arch}.${ext}',
    signExts: ['Zhuyan SciMate.exe', 'elevate.exe', 'scimate-desktop-win32-x64.exe', '.__uninstaller.exe', '!.exe'],
    signtoolOptions: {
      sign: null,
      publisherName: null,
      signingHashAlgorithms: ['sha256'],
    },
  },
  linux: {
    target: ['AppImage'],
    icon,
    executableName: 'zhuyan-scimate',
    artifactName: 'scimate-desktop-linux-${arch}.${ext}',
    maintainer: 'ZhuYanTech',
  },
};
