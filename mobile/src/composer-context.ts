const localCommands = {
  help: 'Buka daftar perintah',
  model: 'Pilih model jcode',
  new: 'Mulai chat baru',
  sessions: 'Buka daftar sesi',
  artifacts: 'Buka hasil kerja agent',
  settings: 'Buka pengaturan',
  relay: 'Buka setelan koneksi',
  plan: 'Pilih mode Plan',
  execute: 'Pilih mode Execute',
} as const;

const runtimeCommands = {
  info: 'Info sesi dan runtime', skills: 'Skill yang tersedia', context: 'Konteks sesi',
  cache: 'Info cache', memory: 'Memori agent', swarm: 'Status swarm', agents: 'Daftar agent',
  'subagent-model': 'Model subagent', autoreview: 'Atur review otomatis', autojudge: 'Atur penilaian otomatis',
  transport: 'Info transport', fast: 'Mode cepat', telemetry: 'Setelan telemetri',
  subscription: 'Info langganan', overnight: 'Pengaturan overnight', productivity: 'Info produktivitas',
  initiatives: 'Tampilkan inisiatif', premium: 'Setelan premium', 'provider-test-coverage': 'Cakupan provider',
  'refresh-model-list': 'Muat ulang model', continue: 'Lanjutkan tugas', 'resume-all': 'Lanjutkan semua tugas',
  remote: 'Pengaturan remote', 'server-reload': 'Muat ulang server', review: 'Jalankan review',
  judge: 'Jalankan penilaian', subagent: 'Kontrol subagent', auth: 'Status autentikasi',
  logout: 'Keluar dari akun provider', usage: 'Penggunaan akun',
} as const;

export type LocalCommand = keyof typeof localCommands;
type RuntimeCommand = keyof typeof runtimeCommands;
const allCommands = [
  ...(Object.keys(localCommands) as LocalCommand[]).map(name => ({
    name, group: 'local' as const, label: localCommands[name],
  })),
  ...(Object.keys(runtimeCommands) as RuntimeCommand[]).map(name => ({
    name, group: 'runtime' as const, label: runtimeCommands[name],
  })),
];

const readOnlyRuntimeCommands = new Set<RuntimeCommand>([
  'info', 'skills', 'context', 'cache', 'memory', 'swarm', 'agents', 'subscription',
  'productivity', 'initiatives', 'provider-test-coverage', 'usage',
]);

export function commandSuggestions(query: string) {
  return allCommands.filter(command => command.name.startsWith(query.toLowerCase()));
}

export function parseSlashCommand(draft: string) {
  const [name, ...args] = draft.trim().slice(1).split(/\s+/);
  return {command: allCommands.find(item => item.name === name.toLowerCase()), args};
}

export function requiresCommandConfirmation(name: RuntimeCommand, args: string[]) {
  return args.length > 0 || !readOnlyRuntimeCommands.has(name);
}

export function mentionSuffix(draft: string) {
  return /(?:^|\s)@([^\s@]*)$/.exec(draft)?.[1];
}

export function insertMention(draft: string, reference: string) {
  return draft.replace(/(^|\s)@[^\s@]*$/, (_, spacing: string) => `${spacing}${reference} `);
}

export function githubRepository(value: string) {
  const repo = value.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\.git$/, '').replace(/\/$/, '');
  return /^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i.test(repo) ? repo : undefined;
}
