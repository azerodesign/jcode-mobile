import {DeviceEventEmitter, NativeModules} from 'react-native';
import {findAppUpdate, installAppUpdate} from './app-updates';

test('offers the official APK from a newer stable release', () => {
  const url = 'https://github.com/azerodesign/jcode-mobile/releases/download/v0.3.10/jcode-mobile-v0.3.10.apk';
  const release = {tag_name: 'v0.3.10', assets: [{name: 'jcode-mobile-v0.3.10.apk', browser_download_url: url}]};
  expect(findAppUpdate(release, '0.3.4')).toEqual({version: '0.3.10', url});
  expect(findAppUpdate(release, '0.3.10')).toBeUndefined();
  expect(findAppUpdate({...release, prerelease: true}, '0.3.4')).toBeUndefined();
  expect(() => findAppUpdate({...release, assets: []}, '0.3.4')).toThrow('belum memiliki APK');
});

test('delivers native download progress and removes the listener on failure', async () => {
  const onProgress = jest.fn();
  const progress = {stage: 'downloading', bytes: 20, total: 40};
  NativeModules.JcodeAppUpdate = {installRelease: jest.fn(async () => {
    DeviceEventEmitter.emit('JcodeUpdateProgress', progress);
    throw new Error('download failed');
  })};
  try {
    await expect(installAppUpdate({version: '0.3.10', url: 'test'}, onProgress)).rejects.toThrow('download failed');
    expect(onProgress).toHaveBeenCalledWith(progress);
    DeviceEventEmitter.emit('JcodeUpdateProgress', progress);
    expect(onProgress).toHaveBeenCalledTimes(1);
  } finally {
    delete NativeModules.JcodeAppUpdate;
  }
});
