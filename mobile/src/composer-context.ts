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

const sessionCommands = {
  rename: {label: 'Ganti judul sesi', req: 'rename_session', argument: '<judul>', reply: 'ok'},
  bookmark: {label: 'Tandai sesi', req: 'set_session_saved', reply: 'ok'},
  unbookmark: {label: 'Hapus tanda sesi', req: 'set_session_saved', reply: 'ok'},
  fork: {label: 'Salin sesi menjadi sesi baru', req: 'fork_session', reply: 'session_forked'},
  archive: {label: 'Arsipkan sesi', req: 'archive_session', reply: 'ok'},
  compact: {label: 'Jadwalkan peringkasan konteks', req: 'compact', reply: 'compacted'},
  tools: {label: 'Lihat tool sesi', req: 'list_tools', reply: 'tools'},
  todo: {label: 'Lihat daftar tugas sesi', req: 'get_todo_state', reply: 'todo_state'},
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
type SessionCommand = keyof typeof sessionCommands;
type RuntimeCommand = keyof typeof runtimeCommands;
const allCommands = [
  ...(Object.keys(localCommands) as LocalCommand[]).map(name => ({
    name, group: 'local' as const, label: localCommands[name],
  })),
  ...(Object.keys(sessionCommands) as SessionCommand[]).map(name => ({
    name, group: 'session' as const, ...sessionCommands[name],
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
  const needle = query.toLowerCase();
  return allCommands.filter(command => command.name.includes(needle) || command.label.toLowerCase().includes(needle));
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

export type HostCommand = {name: string; help: string; alias?: string};
export type CommandSuggestion = {name: string; label: string; group: 'local' | 'session' | 'runtime' | 'terminal'; argument?: string};

export function discoveredCommands(query: string, host: HostCommand[], allowSession: boolean,
  allowRuntime: boolean): CommandSuggestion[] {
  const needle = query.toLowerCase();
  const local = allCommands.filter(item => item.group === 'local' || (allowSession && item.group === 'session'));
  const commands = new Map<string, CommandSuggestion>();
  for (const item of host) {
    const name = item.name.replace(/^\//, '');
    const target = item.alias?.replace(/^\//, '') ?? name;
    const known = allCommands.find(command => command.name === target);
    const usable = known && (known.group === 'local' || (known.group === 'session' ? allowSession : allowRuntime));
    commands.set(name, {name, label: item.help, group: usable ? known.group : 'terminal',
      argument: known && 'argument' in known ? known.argument : undefined});
  }
  for (const item of local) {
    if (!commands.has(item.name)) commands.set(item.name, item);
  }
  if (!host.length && allowRuntime) {
    for (const item of allCommands.filter(command => command.group === 'runtime')) commands.set(item.name, item);
  }
  return [...commands.values()].filter(item => item.name.toLowerCase().includes(needle)
    || item.label.toLowerCase().includes(needle));
}

export function resolveHostCommand(draft: string, host: HostCommand[]) {
  const [name] = draft.trim().split(/\s+/);
  const entry = host.find(item => item.name === name);
  const expanded = entry?.alias ? entry.alias + draft.trim().slice(name.length) : draft;
  return {entry, ...parseSlashCommand(expanded)};
}
