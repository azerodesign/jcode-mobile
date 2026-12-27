import {DeviceEventEmitter, NativeModules} from 'react-native';
import {version as installedVersion} from '../package.json';

const repository = 'azerodesign/jcode-mobile';

export type AppUpdate = {version: string; url: string};

export function findAppUpdate(release: {
  draft?: boolean;
  prerelease?: boolean;
  tag_name?: string;
  assets?: {name?: string; browser_download_url?: string}[];
}, currentVersion = installedVersion): AppUpdate | undefined {
  const tag = release.tag_name;
  if (release.draft || release.prerelease || !tag || !/^v\d+\.\d+\.\d+$/.test(tag)) return;
  const version = tag.slice(1);
  const installedParts = currentVersion.split('.').map(Number);
  const difference = version.split('.').map((part, index) => Number(part) - installedParts[index])
    .find(part => part !== 0);
  if (!difference || difference < 0) return;
  const name = `jcode-mobile-${tag}.apk`;
  const url = `https://github.com/${repository}/releases/download/${tag}/${name}`;
  if (release.assets?.some(asset => asset.name === name && asset.browser_download_url === url)) {
    return {version, url};
  }
  throw new Error('Rilis terbaru belum memiliki APK yang bisa dipasang dari aplikasi.');
}

export async function checkAppUpdate() {
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    headers: {Accept: 'application/vnd.github+json'},
  });
  if (!response.ok) throw new Error('Rilis GitHub tidak bisa diperiksa. Coba lagi nanti.');
  return findAppUpdate(await response.json());
}

export type UpdateProgress = {stage: 'downloading' | 'verifying'; bytes: number; total: number};

export async function installAppUpdate(
  update: AppUpdate, onProgress: (progress: UpdateProgress) => void,
): Promise<'permission' | 'installer'> {
  const subscription = DeviceEventEmitter.addListener('JcodeUpdateProgress', onProgress);
  try {
    return await NativeModules.JcodeAppUpdate.installRelease(update.url);
  } finally {
    subscription.remove();
  }
}
