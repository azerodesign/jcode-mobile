import {commandSuggestions, githubRepository, insertMention, mentionSuffix, parseSlashCommand, requiresCommandConfirmation} from './composer-context';

test('runtime slash commands resolve to protocol commands and unknown commands stay unavailable', () => {
  expect(commandSuggestions('mod').map(item => item.name)).toContain('model');
  expect(parseSlashCommand('/refresh-model-list').command?.group).toBe('runtime');
  expect(parseSlashCommand('/fake').command).toBeUndefined();
  expect(requiresCommandConfirmation('server-reload', [])).toBe(true);
  expect(requiresCommandConfirmation('skills', [])).toBe(false);
});

test('references replace only the trailing mention token', () => {
  expect(githubRepository('https://github.com/azerodesign/jcode-mobile')).toBe('azerodesign/jcode-mobile');
  expect(mentionSuffix('cek @src')).toBe('src');
  expect(insertMention('cek @src', '`src/App.tsx`')).toBe('cek `src/App.tsx` ');
});
