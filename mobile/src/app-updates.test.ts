import {findAppUpdate} from './app-updates';

test('offers the official APK from a newer stable release', () => {
  const url = 'https://github.com/azerodesign/jcode-mobile/releases/download/v0.3.10/jcode-mobile-v0.3.10.apk';
  const release = {tag_name: 'v0.3.10', assets: [{name: 'jcode-mobile-v0.3.10.apk', browser_download_url: url}]};
  expect(findAppUpdate(release, '0.3.4')).toEqual({version: '0.3.10', url});
  expect(findAppUpdate(release, '0.3.10')).toBeUndefined();
  expect(findAppUpdate({...release, prerelease: true}, '0.3.4')).toBeUndefined();
  expect(() => findAppUpdate({...release, assets: []}, '0.3.4')).toThrow('belum memiliki APK');
});
