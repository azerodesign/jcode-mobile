import React, {useEffect, useRef, useState} from 'react';
import {
  Alert, AppState, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import Animated, {FadeInDown, FadeOut, ReduceMotion} from 'react-native-reanimated';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {Action, colors, groupChatMessages, IconAction, JcodeMark, MenuRow, MessageView, PromptInput, ToolActivity, ui} from './src/chat-elements';
import type {DraftAttachment, Message} from './src/chat-elements';
import * as relay from './src/relay';
import type {Frame, RelayProfile, Session} from './src/relay';
import {launchImageLibrary} from 'react-native-image-picker';
import {pick} from '@react-native-documents/picker';
import {frameToChatEvents} from './src/ai-sdk-transport';
import {checkAppUpdate, installAppUpdate} from './src/app-updates';
import type {AppUpdate, UpdateProgress} from './src/app-updates';
import {version as appVersion} from './package.json';
import {githubRepository, mentionSuffix, resolveHostCommand, requiresCommandConfirmation} from './src/composer-context';
import type {HostCommand} from './src/composer-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

type ActiveTurn = {id: string; session?: string; segment: number};
type Artifact = {id: string; sessionId?: string; name: string; summary: string; detail: string};
type Pending = {resolve: (frame: Frame) => void; reject: (error: Error) => void};
type Mode = 'offline' | 'demo' | 'live';
type AgentMode = 'plan' | 'execute';

const lastSessionKey = (profile: string) => `jcode.last-session.${profile}`;
const draftStorageKey = (profile: string, session: string) => `jcode.draft.${profile}.${session}`;

async function readLastSession(profile: string): Promise<Session | undefined> {
  const raw = await AsyncStorage.getItem(lastSessionKey(profile)).catch(() => null);
  if (!raw) return;
  try {
    const value = JSON.parse(raw) as Session;
    if (typeof value.session_id === 'string' && value.session_id) return value;
  } catch {
    // An unreadable local pointer can be replaced by opening a session.
  }
}

function historyMessages(history: Frame): Message[] {
  return (history.messages ?? []).flatMap((item, index): Message[] => {
    if (typeof item.content !== 'string') return [];
    if (item.role === 'user' || item.role === 'assistant') {
      return [{id: `history:${index}`, role: item.role, content: item.content}];
    }
    if (item.role === 'tool' && item.tool) {
      return [{id: `history:tool:${index}`, role: 'tool', content: item.content,
        tool: {name: item.tool.name, status: /^error:/i.test(item.content) ? 'error' : 'done'}}];
    }
    return [];
  });
}

function Chat() {
  const [mode, setMode] = useState<Mode>('offline');
  const [server, setServer] = useState('');
  const [panel, setPanel] = useState<'chat' | 'sessions' | 'pairing' | 'artifacts' | 'settings' | 'models'>('chat');
  const [profiles, setProfiles] = useState<RelayProfile[]>([]);
  const [profileId, setProfileId] = useState<string>();
  const [relayName, setRelayName] = useState('');
  const [profileAuto, setProfileAuto] = useState(true);
  const [relayNotice, setRelayNotice] = useState('');
  const connectedProfile = useRef<string | undefined>(undefined);
  const attachedSession = useRef<string | undefined>(undefined);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('7331');
  const [token, setToken] = useState('');
  const [savedToken, setSavedToken] = useState(false);
  const [reconnectWanted, setReconnectWanted] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const recovery = useRef<{id: string; frames: Frame[]} | undefined>(undefined);
  const [reconnecting, setReconnecting] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const endpoint = useRef<string | undefined>(undefined);
  const manualConnect = useRef(false);
  const [update, setUpdate] = useState<AppUpdate>();
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateStatus, setUpdateStatus] = useState('');
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress>();
  const [working, setWorking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState('');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [session, setSession] = useState<Session>();
  const [thread, setThread] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [away, setAway] = useState(false);
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [capabilities, setCapabilities] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>([]);
  const [routes, setRoutes] = useState<NonNullable<Frame['routes']>>([]);
  const [modelSearch, setModelSearch] = useState('');
  const [providers, setProviders] = useState<Record<string, string>>({});
  const [hostCommands, setHostCommands] = useState<HostCommand[]>([]);
  const [github, setGithub] = useState<{repo?: string; account?: string; repos: string[]; hasMore: boolean; unavailable?: boolean}>({repos: [], hasMore: false});
  const [githubPage, setGithubPage] = useState(1);
  const [activeModels, setActiveModels] = useState<Record<string, string>>({});
  const [modelSession, setModelSession] = useState<string>();
  const [githubInput, setGithubInput] = useState('');
  const [mentionPaths, setMentionPaths] = useState<string[]>([]);
  const [artifactDetail, setArtifactDetail] = useState<string>();
  const [agentMode, setAgentMode] = useState<AgentMode>('execute');
  const [fullApprove, setFullApprove] = useState(false);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const turn = useRef<ActiveTurn | undefined>(undefined);
  const nextTurn = useRef(0);
  const pending = useRef(new Map<number, Pending>());
  const following = useRef(true);
  const scroll = useRef<ScrollView>(null);
  const drafts = useRef(new Map<string, string>());
  const draftKey = session?.session_id ?? (mode === 'demo' ? 'demo' : 'new');

  function changeDraft(value: string, key = draftKey) {
    drafts.current.set(key, value);
    const id = connectedProfile.current ?? endpoint.current;
    if (id && mode !== 'demo') AsyncStorage.setItem(draftStorageKey(id, key), value).catch(() => undefined);
    setDraft(value);
  }

  function finish() {
    const active = turn.current;
    turn.current = undefined;
    if (active) setThread(items => items.map(item =>
      item.tool?.status === 'running' && item.id.startsWith(`${active.id}:tool:`)
        ? {...item, tool: {...item.tool, status: 'interrupted'}} : item));
    setBusy(false);
    setStopping(false);
  }

  function appendText(active: ActiveTurn, text: string) {
    const id = `${active.id}:text:${active.segment}`;
    setThread(items => {
      const last = items.at(-1);
      if (last?.id === id) {
        return [...items.slice(0, -1), {...last, content: last.content + text}];
      }
      return [...items, {id, role: 'assistant', content: text}];
    });
  }

  function onFrame(frame: Frame) {
    if (frame.ev === 'hello_ok') setCapabilities(frame.capabilities ?? []);
    if (frame.ev === 'session_renamed') {
      setSession(current => current && current.session_id === frame.session_id
        ? {...current, title: frame.title || frame.display_title} : current);
    }
    if (frame.ev === 'model_info' && frame.session_id && frame.model) {
      const {session_id: id, model} = frame;
      setActiveModels(current => ({...current, [id]: model}));
      const provider = frame.provider;
      if (provider) setProviders(current => ({...current, [id]: provider}));
    }
    if (frame.reply_to !== undefined) {
      const request = pending.current.get(frame.reply_to);
      if (request) {
        if (frame.ev === 'error') request.reject(Object.assign(
          new Error(frame.message || 'Server menolak permintaan.'), {code: frame.code}));
        else request.resolve(frame);
      }
    }
    const restoringSession = recovery.current;
    if (!frame.reply_to && restoringSession && frame.session_id === restoringSession.id &&
      ['session_status', 'text_delta', 'tool_start', 'tool_done', 'permission_request', 'turn_done'].includes(frame.ev)) {
      restoringSession.frames.push(frame);
      return;
    }
    if (frame.session_id && frame.session_id === attachedSession.current && !turn.current &&
      ((frame.ev === 'session_status' && /^(running|generating|tool_running|waiting.*approval)$/.test(frame.status ?? '')) ||
        frame.ev === 'permission_request' || frame.ev === 'text_delta')) {
      turn.current = {id: String(++nextTurn.current), session: frame.session_id, segment: 0};
      setBusy(true);
    }
    const active = turn.current;
    if (!active?.session || (frame.session_id && frame.session_id !== active.session)) return;
    for (const event of frameToChatEvents(frame, `${active.id}:text:${active.segment}`)) {
      switch (event.type) {
        case 'text-delta': appendText(active, event.delta); break;
        case 'tool-input-start': {
          active.segment++;
          const id = `${active.id}:tool:${event.toolCallId}`;
          setThread(items => items.some(item => item.id === id) ? items : [...items, {
            id, role: 'tool', content: '', tool: {name: event.toolName || 'Tool', status: 'running'},
          }]);
          break;
        }
        case 'tool-output-available': {
          const id = `${active.id}:tool:${event.toolCallId}`;
          const content = event.output ?? '';
          const status = frame.success === false || frame.is_error === true || /^\s*error:/i.test(content)
            ? 'error' : 'done';
          setThread(items => {
            const previous = items.find(item => item.id === id);
            const message: Message = {id, role: 'tool', content,
              tool: {name: frame.name || previous?.tool?.name || 'Tool', status}};
            return previous ? items.map(item => item.id === id ? message : item) : [...items, message];
          });
          if (event.output) setArtifacts(items => [...items, {id: `${active.id}:tool:${event.toolCallId}`,
            sessionId: active.session, name: frame.path || frame.name || 'Output tool',
            summary: 'Output tool diterima dari jcode', detail: event.output!}]);
          break;
        }
        case 'approval-requested':
          active.segment++;
          setThread(items => {
            const id = `${active.id}:approval:${event.requestId}`;
            return items.some(item => item.id === id) ? items : [...items, {id, role: 'approval',
              content: event.description || event.toolName || 'Izin tool', requestId: event.requestId}];
          });
          if (event.description) setArtifacts(items => [...items, {id: `${active.id}:approval:${event.requestId}`,
            sessionId: active.session, name: frame.path || event.toolName || 'Perubahan',
            summary: 'Diff atau referensi menunggu approval', detail: event.description!}]);
          break;
        case 'error': setError(event.error); finish(); break;
        case 'finish': finish(); if (!event.success) setError('Tugas berhenti atau gagal.'); break;
        case 'start': break;
      }
    }
  }

  useEffect(() => {
    const requests = pending.current;
    let mounted = true;
    const appState = AppState.addEventListener('change', state => setForeground(state === 'active'));
    const stopListening = relay.listen(onFrame, message => {
      setMode('offline');
      setCapabilities([]);
      setError(message);
      finish();
      requests.forEach(request => request.reject(new Error(message)));
    });
    relay.loadProfiles().then(async config => {
      if (!mounted) return;
      setProfiles(config.profiles);
      const last = config.profiles.find(profile => profile.id === config.lastProfileId);
      endpoint.current = last?.id;
      if (last) {
        const previous = await readLastSession(last.id);
        const cachedDraft = await AsyncStorage.getItem(draftStorageKey(last.id, previous?.session_id ?? 'new'));
        if (!mounted) return;
        attachedSession.current = previous?.session_id;
        setSession(previous);
        setDraft(cachedDraft ?? '');
        if (last.autoReconnect) setReconnectWanted(true);
      }
      editRelay(last ?? config.profiles[0]);
    }).catch(() => setError('Profil relay gagal dibaca.'));
    AsyncStorage.getItem('jcode.preferences').then(value => {
      if (!value) return;
      const preferences = JSON.parse(value) as {reduceMotion?: boolean; fullApprove?: boolean; githubInput?: string};
      if (preferences.reduceMotion !== undefined) setReduceMotion(preferences.reduceMotion);
      if (preferences.fullApprove !== undefined) setFullApprove(preferences.fullApprove);
      if (typeof preferences.githubInput === 'string') setGithubInput(preferences.githubInput);
    }).catch(() => undefined).finally(() => setPreferencesReady(true));
    return () => {
      mounted = false;
      appState.remove();
      stopListening();
      relay.disconnect();
      requests.forEach(request => request.reject(new Error('Koneksi ditutup.')));
    };
  }, []);

  useEffect(() => {
    if (!preferencesReady) return;
    AsyncStorage.setItem('jcode.preferences', JSON.stringify({reduceMotion, fullApprove, githubInput})).catch(() => undefined);
  }, [preferencesReady, reduceMotion, fullApprove, githubInput]);

  useEffect(() => {
    attachedSession.current = session?.session_id;
    const id = connectedProfile.current;
    if (id && mode === 'live' && session) {
      AsyncStorage.setItem(lastSessionKey(id), JSON.stringify(session)).catch(() => undefined);
    }
  }, [session, mode]);

  useEffect(() => {
    const saved = endpoint.current;
    if (!foreground || mode !== 'offline' || !reconnectWanted || !saved || manualConnect.current) return;

    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function reconnect() {
      if (cancelled || manualConnect.current || !saved) return;
      setReconnecting(true);
      try {
        const name = await relay.connectProfile(saved);
        if (cancelled || manualConnect.current) return;
        setServer(name);
        connectedProfile.current = saved;
        setError('');
        await restoreLastSession(saved, () => cancelled || manualConnect.current);
        if (cancelled) return;
        setMode('live');
      } catch (reason) {
        if (cancelled) return;
        showError(reason);
        timer = setTimeout(reconnect, Math.min(30_000, 1500 * 2 ** Math.min(attempts++, 5)));
      } finally {
        if (!cancelled) setReconnecting(false);
      }
    }

    reconnect();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [foreground, mode, reconnectWanted, working]);

  useEffect(() => {
    if (!foreground || mode !== 'live' || working) return;
    let cancelled = false;

    async function checkConnection() {
      if (turn.current || manualConnect.current) return;
      try {
        await request('ping');
      } catch {
        if (cancelled || turn.current || manualConnect.current) return;
        relay.disconnect();
        setMode('offline');
        setError('Koneksi ke relay terputus.');
      }
    }

    const wake = setTimeout(checkConnection, 1000);
    const heartbeat = setInterval(checkConnection, 25_000);
    return () => {
      cancelled = true;
      clearTimeout(wake);
      clearInterval(heartbeat);
    };
  }, [foreground, mode, working]);

  async function disconnectRelay(disable = true) {
    const id = connectedProfile.current ?? endpoint.current;
    relay.disconnect();
    connectedProfile.current = undefined;
    setReconnectWanted(false);
    setReconnecting(false);
    setMode('offline');
    setCapabilities([]);
    if (id && disable) {
      try {
        await relay.disableReconnect(id);
        setProfiles(items => items.map(profile => profile.id === id ? {...profile, autoReconnect: false} : profile));
        if (profileId === id) setProfileAuto(false);
      } catch (reason) {
        showError(reason);
      }
    }
  }

  async function checkUpdate() {
    setUpdateBusy(true);
    setUpdate(undefined);
    setUpdateStatus('Memeriksa GitHub Releases…');
    try {
      const available = await checkAppUpdate();
      setUpdate(available);
      setUpdateStatus(available ? `Versi ${available.version} tersedia.` : 'Versi aplikasi sudah terbaru.');
    } catch (reason) {
      setUpdateStatus(reason instanceof Error ? reason.message : 'Pemeriksaan pembaruan gagal.');
    } finally {
      setUpdateBusy(false);
    }
  }

  async function installUpdate() {
    if (!update) return;
    setUpdateBusy(true);
    setUpdateStatus('Menyiapkan unduhan APK…');
    try {
      const result = await installAppUpdate(update, progress => {
        setUpdateProgress(progress);
        setUpdateStatus(progress.stage === 'verifying' ? 'Memeriksa APK…' : 'Mengunduh APK…');
      });
      setUpdateStatus(result === 'permission'
        ? 'Izinkan instalasi dari jcode-mobile di Android, lalu ketuk Unduh dan pasang lagi.'
        : 'Lanjutkan di installer Android.');
    } catch (reason) {
      setUpdateStatus(reason instanceof Error ? reason.message : 'Pembaruan gagal.');
    } finally {
      setUpdateProgress(undefined);
      setUpdateBusy(false);
    }
  }

  function request(req: string, fields: Record<string, unknown> = {}): Promise<Frame> {
    const {id, written} = relay.send(req, fields);
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => settle(new Error('Relay belum merespons.')), 12_000);
      function settle(result: Frame | Error) {
        clearTimeout(timeout);
        pending.current.delete(id);
        if (result instanceof Error) reject(result);
        else resolve(result);
      }
      pending.current.set(id, {resolve: settle, reject: settle});
      written.catch(() => settle(new Error('Gagal mengirim permintaan ke relay.')));
    });
  }

  function showError(reason: unknown) {
    setError(reason instanceof Error ? reason.message : 'Terjadi kesalahan.');
  }

  function resetConversation(next?: Session, nextMode = mode) {
    const id = connectedProfile.current ?? endpoint.current;
    if (!next && id && nextMode !== 'demo') AsyncStorage.removeItem(lastSessionKey(id)).catch(() => undefined);
    attachedSession.current = next?.session_id;
    setSession(next);
    setThread([]);
    following.current = true;
    setAway(false);
    setDraft(drafts.current.get(next?.session_id ?? (nextMode === 'demo' ? 'demo' : 'new')) ?? '');
    setAttachments([]);
  }

  async function addAttachment(kind: 'photo' | 'file') {
    let attachmentUri: string | undefined;
    try {
      const picked = kind === 'photo'
        ? (await launchImageLibrary({mediaType: 'photo', selectionLimit: 1})).assets?.[0]
        : (await pick({allowMultiSelection: false}))[0];
      if (!picked?.uri) return;
      const pickedValue = picked as {uri: string; fileName?: string; name?: string; fileSize?: number; size?: number; type?: string};
      const item: DraftAttachment = {
        uri: pickedValue.uri,
        name: pickedValue.fileName || pickedValue.name || 'lampiran',
        size: pickedValue.fileSize || pickedValue.size || 0,
        type: pickedValue.type || 'application/octet-stream',
        status: 'Membaca…',
      };
      attachmentUri = item.uri;
      setAttachments(current => current.some(value => value.uri === item.uri) ? current : [...current, item]);
      const base64 = await relay.readFileBase64(item.uri);
      setAttachments(current => current.map(value => value.uri === item.uri ? {...value, base64, status: 'Siap dikirim'} : value));
    } catch (reason) {
      if (attachmentUri) {
        setAttachments(current => current.map(item => item.uri === attachmentUri
          ? {...item, status: 'File gagal dibaca. Hapus dan pilih ulang.'} : item));
      }
      if ((reason as {code?: string})?.code !== 'DOCUMENT_PICKER_CANCELED') showError(reason);
    }
  }

  function editRelay(profile?: RelayProfile) {
    setProfileId(profile?.id);
    setRelayName(profile?.name ?? '');
    setHost(profile?.host ?? '');
    setPort(String(profile?.port ?? 7331));
    setToken('');
    setSavedToken(profile?.hasToken ?? false);
    setProfileAuto(profile?.autoReconnect ?? true);
    setRelayNotice('');
  }

  async function saveRelay(connect = false) {
    const address = host.trim();
    const number = Number(port);
    if (!address || !Number.isInteger(number) || number < 1 || number > 65535) {
      setError('Masukkan alamat relay dan port yang valid.');
      return;
    }
    if (manualConnect.current) return;
    manualConnect.current = true;
    setReconnecting(false);
    setWorking(true);
    setError('');
    setRelayNotice('');
    const previous = profiles.find(profile => profile.id === profileId);
    const endpointChanged = previous && (previous.host !== address || previous.port !== number);
    try {
      const id = await relay.saveProfile(profileId ?? null, relayName.trim() || address, address, number, profileAuto, token.trim());
      const snapshot = await relay.loadProfiles();
      setProfiles(snapshot.profiles);
      const profile = snapshot.profiles.find(item => item.id === id);
      editRelay(profile);
      setRelayNotice('Profil relay tersimpan.');

      if (endpointChanged && connectedProfile.current === id) {
        await disconnectRelay(false);
        resetConversation();
      }
      endpoint.current = snapshot.lastProfileId ?? undefined;
      setReconnectWanted(Boolean(snapshot.profiles.find(item => item.id === snapshot.lastProfileId)?.autoReconnect));

      if (connect) {
        const old = connectedProfile.current;
        if (mode === 'live') setMode('offline');
        connectedProfile.current = undefined;
        const name = await relay.connectProfile(id);
        connectedProfile.current = id;
        endpoint.current = id;
        setReconnectWanted(profileAuto);
        setServer(name);
        if (old !== id || endpointChanged) {
          drafts.current.clear();
          setThread([]);
          setArtifacts([]);
        }
        try {
          await restoreLastSession(id);
        } catch (reason) {
          await disconnectRelay(false);
          setReconnectWanted(profileAuto);
          throw reason;
        }
        setMode('live');
        setPanel('chat');
      }
    } catch (reason) {
      showError(reason);
    } finally {
      manualConnect.current = false;
      setWorking(false);
    }
  }

  async function deleteRelay(id: string) {
    setWorking(true);
    try {
      await relay.deleteProfile(id);
      if (connectedProfile.current === id || endpoint.current === id) {
        await disconnectRelay(false);
        endpoint.current = undefined;
        resetConversation();
      }
      const snapshot = await relay.loadProfiles();
      setProfiles(snapshot.profiles);
      editRelay(snapshot.profiles[0]);
    } catch (reason) {
      showError(reason);
    } finally {
      setWorking(false);
    }
  }

  async function openSessions() {
    setPanel('sessions');
    if (mode !== 'live') return;
    setWorking(true);
    setError('');
    try {
      const frame = await request('list_sessions', {limit: 50});
      setSessions(frame.sessions ?? []);
    } catch (reason) {
      showError(reason);
    } finally {
      setWorking(false);
    }
  }

  async function restoreLastSession(profile: string, cancelled = () => false) {
    const selected = await readLastSession(profile);
    if (cancelled()) return;
    if (!selected) {
      setSession(undefined);
      const cached = await AsyncStorage.getItem(draftStorageKey(profile, 'new'));
      if (!cancelled()) setDraft(cached ?? '');
      return;
    }
    await loadSession(selected, profile, cancelled);
  }

  async function loadSession(selected: Session, profile: string | undefined, cancelled = () => false) {
    const id = selected.session_id;
    const buffer = {id, frames: [] as Frame[]};
    recovery.current = buffer;
    setRestoring(true);
    try {
      const attached = await request('attach_session', {session_id: id});
      if (cancelled()) return;
      const next = attached.session ?? selected;
      let history = await request('get_history', {session_id: id});
      // A turn completed during recovery. Refresh once so its final text
      // comes from history, rather than replaying the same streamed text.
      let start = 0;
      const finished = buffer.frames.map(frame => frame.ev).lastIndexOf('turn_done');
      if (finished >= 0) {
        start = finished + 1;
        history = await request('get_history', {session_id: id});
      }
      if (cancelled()) return;
      if (history.ev !== 'history') throw new Error('Riwayat sesi belum tersedia.');
      const previousId = attachedSession.current;
      const cached = profile ? await AsyncStorage.getItem(draftStorageKey(profile, id)) : null;
      if (cancelled()) return;
      attachedSession.current = id;
      setSession(next);
      setThread(historyMessages(history));
      if (previousId !== id) setAttachments([]);
      setDraft(drafts.current.get(id) ?? cached ?? '');
      if (profile) AsyncStorage.setItem(lastSessionKey(profile), JSON.stringify(next)).catch(() => undefined);
      if (recovery.current === buffer) recovery.current = undefined;
      for (const frame of buffer.frames.slice(start)) onFrame(frame);
    } catch (reason) {
      if (cancelled()) return;
      if ((reason as {code?: string})?.code === 'unknown_session') {
        if (profile) await AsyncStorage.removeItem(lastSessionKey(profile)).catch(() => undefined);
        attachedSession.current = undefined;
        setSession(undefined);
        setThread([]);
        setDraft('');
        setPanel('sessions');
        setError('Sesi sebelumnya sudah tidak tersedia. Pilih sesi lain.');
      } else {
        throw reason;
      }
    } finally {
      if (recovery.current === buffer) {
        recovery.current = undefined;
        setRestoring(false);
      } else if (!recovery.current) {
        setRestoring(false);
      }
    }
  }

  async function selectSession(selected: Session) {
    setWorking(true);
    setError('');
    setPanel('chat');
    try {
      await loadSession(selected, connectedProfile.current);
    } catch (reason) {
      const autoReconnect = reconnectWanted;
      await disconnectRelay(false);
      setReconnectWanted(autoReconnect);
      showError(reason);
    } finally {
      setWorking(false);
    }
  }

  const catalogSupported = capabilities.includes('mobile_command_catalog');
  const githubSupported = capabilities.includes('mobile_github_context');
  const sessionId = session?.session_id;

  useEffect(() => {
    let current = true;
    setHostCommands([]);
    if (mode === 'live' && catalogSupported) {
      request('mobile_command_catalog').then(reply => {
        if (current && reply.ev === 'mobile_command_catalog') {
          setHostCommands((reply.commands ?? []).filter(item =>
            typeof item.name === 'string' && item.name.startsWith('/') && typeof item.help === 'string'));
        }
      }).catch(() => undefined);
    }
    return () => {current = false;};
  }, [mode, catalogSupported]);

  useEffect(() => {
    setGithub({repos: [], hasMore: false});
    setGithubPage(1);
  }, [mode, githubSupported, sessionId]);

  useEffect(() => {
    if (mode !== 'live' || !githubSupported) return;
    let current = true;
    request('mobile_github_context', {session_id: sessionId, page: githubPage}).then(reply => {
      if (!current || reply.ev !== 'mobile_github_context') return;
      setGithub(old => ({
        repo: reply.repo || undefined, account: reply.account || undefined,
        repos: [...new Set([...(githubPage > 1 ? old.repos : []), ...(reply.repos ?? [])])],
        hasMore: reply.has_more === true, unavailable: reply.unavailable,
      }));
    }).catch(() => {if (current) setGithub(old => ({...old, unavailable: true}));});
    return () => {current = false;};
  }, [mode, githubSupported, sessionId, githubPage]);

  const mentionQuery = mentionSuffix(draft);
  useEffect(() => {
    const id = session?.session_id;
    setMentionPaths([]);
    if (mode !== 'live' || busy || !id || !mentionQuery ||
      mentionQuery.startsWith('github')) return;

    let current = true;
    const timer = setTimeout(() => {
      request('find_files', {session_id: id, query: mentionQuery, limit: 6})
        .then(frame => {
          if (current && frame.ev === 'files' && Array.isArray(frame.paths)) {
            setMentionPaths(frame.paths.filter(path => typeof path === 'string').slice(0, 6));
          }
        }).catch(() => undefined);
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [mentionQuery, mode, busy, session?.session_id]);

  async function ensureControlSession() {
    if (session?.session_id) return session.session_id;
    const reply = await request('create_session', agentMode === 'plan' ? {read_only: true} : {});
    if (!reply.session?.session_id) throw new Error('jcode tidak mengembalikan ID sesi.');
    drafts.current.set(reply.session.session_id, draft);
    const profile = connectedProfile.current;
    if (profile) {
      AsyncStorage.setItem(draftStorageKey(profile, reply.session.session_id), draft).catch(() => undefined);
    }
    setSession(reply.session);
    return reply.session.session_id;
  }

  async function openModels() {
    setPanel('models');
    setModels([]);
    setRoutes([]);
    setModelSearch('');
    setModelSession(undefined);
    setError('');
    if (mode !== 'live') return;
    setWorking(true);
    try {
      const id = await ensureControlSession();
      const [reply, runtime] = await Promise.all([
        request('list_models', {session_id: id}),
        request('get_runtime_info', {session_id: id}).catch(() => undefined),
      ]);
      if (reply.ev !== 'models' || !Array.isArray(reply.models)) {
        throw new Error('API jcode tidak mengembalikan daftar model.');
      }
      setModels(reply.models.filter(model => typeof model === 'string'));
      if (runtime?.ev === 'runtime_info') setRoutes((runtime.routes ?? []).filter(route => route.available === true));
      const provider = runtime?.provider;
      if (provider) setProviders(items => ({...items, [id]: provider}));
      const current = runtime?.model || reply.current;
      if (current) {
        setActiveModels(items => ({...items, [id]: current}));
      }
      setModelSession(id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Daftar model gagal dimuat.');
    } finally {
      setWorking(false);
    }
  }

  async function selectModel(model: string) {
    if (!modelSession || working) return;
    setWorking(true);
    setError('');
    try {
      const reply = await request('set_model', {session_id: modelSession, model});
      if (reply.ev !== 'ok' && reply.ev !== 'model_info') {
        throw new Error('jcode belum mengonfirmasi perubahan model.');
      }
      setActiveModels(items => ({...items, [modelSession]: reply.model || model}));
      setPanel('chat');
    } catch (reason) {
      showError(reason);
    } finally {
      setWorking(false);
    }
  }

  function runSlash(draftText: string) {
    const {entry, command, args} = resolveHostCommand(draftText, hostCommands);
    if (!command) {
      setError(entry ? 'Perintah ini perlu dijalankan di terminal jcode.' : 'Perintah tidak dikenal. Ketik / untuk melihat daftar.');
      return;
    }
    if (command.group === 'local') {
      changeDraft('');
      setError('');
      switch (command.name) {
        case 'help':
          setThread(items => [...items, {id: `help:${++nextTurn.current}`, role: 'assistant',
            content: 'Ketik `/` untuk melihat perintah yang tersedia, atau `@` untuk menambahkan referensi.'}]);
          break;
        case 'model': openModels(); break;
        case 'new': resetConversation(); setPanel('chat'); break;
        case 'sessions': openSessions(); break;
        case 'artifacts': setPanel('artifacts'); break;
        case 'settings': setPanel('settings'); break;
        case 'relay': setPanel('pairing'); break;
        case 'plan': setAgentMode('plan'); break;
        case 'execute': setAgentMode('execute'); break;
      }
      return;
    }
    if (mode !== 'live') {
      setError('Hubungkan relay dulu untuk menjalankan perintah ini.');
      return;
    }
    if (command.group === 'runtime' && !capabilities.includes('runtime_commands')) {
      setError('Bridge relay ini belum mendukung perintah runtime.');
      return;
    }
    if (command.group === 'session' && !session?.session_id) {
      setError('Buka sesi dulu untuk menjalankan perintah ini.');
      return;
    }
    if (command.group === 'session' && (command.name === 'rename' ? !args.length : args.length > 0)) {
      setError(`Gunakan /${command.name}${command.name === 'rename' ? ' <judul>' : ''}.`);
      return;
    }
    const execute = async () => {
      setWorking(true);
      setError('');
      try {
        const id = command.group === 'session' ? session!.session_id : await ensureControlSession();
        const fields = command.group === 'runtime'
          ? {command: command.name.replace(/-/g, '_'), args}
          : command.name === 'rename' ? {title: args.join(' ')}
          : command.name === 'bookmark' || command.name === 'unbookmark' ? {saved: command.name === 'bookmark'} : {};
        const reply = await request(command.group === 'runtime' ? 'runtime_command' : command.req,
          {session_id: id, ...fields});
        if (reply.ev !== (command.group === 'runtime' ? 'runtime_command_result' : command.reply)) {
          throw new Error('Respons perintah tidak dikenali.');
        }
        if (command.name === 'fork' && !reply.session) throw new Error('jcode tidak mengembalikan sesi hasil fork.');
        changeDraft('', id);
        if (command.name === 'rename') {
          const title = reply.title || args.join(' ');
          setSession(current => current?.session_id === id ? {...current, title} : current);
        }
        if (command.name === 'fork' && reply.session) {
          await selectSession(reply.session);
          return;
        }
        if (command.name === 'archive') {
          resetConversation();
          await openSessions();
          return;
        }
        following.current = true;
        setAway(false);
        const result = command.name === 'tools'
          ? (reply.tools ?? []).map(tool => tool.name).filter(Boolean).join('\n') || 'Belum ada tool.'
          : command.name === 'todo' ? `\`\`\`json
${JSON.stringify(reply.state ?? {}, null, 2)}
\`\`\``
          : command.name === 'compact' ? reply.message || 'Peringkasan konteks dijadwalkan.'
          : reply.message || `/${command.name} selesai.`;
        setThread(items => [...items, {id: `command:${++nextTurn.current}`, role: 'assistant', content: result}]);
      } catch (reason) {
        showError(reason);
      } finally {
        setWorking(false);
      }
    };
    const confirm = command.group === 'runtime'
      ? requiresCommandConfirmation(command.name, args)
      : command.name !== 'tools' && command.name !== 'todo';
    if (confirm) {
      Alert.alert(`Jalankan /${command.name}?`, command.label, [
        {text: 'Batal', style: 'cancel'}, {text: 'Jalankan', onPress: execute},
      ]);
    } else {
      execute();
    }
  }

  async function submit() {
    const content = draft.trim();
    if (working || restoring) return;
    if (/^\/(?:[a-z][a-z0-9-]*|\?)(?:\s|$)/i.test(content) || content === '/') {
      if (attachments.length) setError('Lepas lampiran sebelum menjalankan perintah.');
      else if (!turn.current) runSlash(content);
      return;
    }
    if ((!content && !attachments.length) || attachments.some(item => !item.base64) ||
      turn.current || mode === 'offline') return;

    const active: ActiveTurn = {id: String(++nextTurn.current), session: session?.session_id, segment: 0};
    turn.current = active;
    setBusy(true);
    setError('');
    following.current = true;
    setAway(false);
    const attachmentSummary = attachments.length ? `\n\n${attachments.map(item => `📎 ${item.name}`).join('\n')}` : '';
    setThread(items => [...items, {id: `${active.id}:user`, role: 'user', content: `${content}${attachmentSummary}`}]);
    changeDraft('');
    if (mode === 'demo') {
      const chunks = ['Ini contoh balasan dari demo lokal. ', 'Permintaan lo: ', content];
      chunks.forEach((chunk, i) => setTimeout(() => {
        if (turn.current === active) appendText(active, chunk);
      }, (i + 1) * 250));
      setTimeout(() => {
        if (turn.current !== active) return;
        setThread(items => [...items, {id: `${active.id}:approval`, role: 'approval',
          content: 'Pratinjau demo · src/auth.ts\n- sameSite: "strict"\n+ sameSite: "lax"'}]);
      }, 1050);
      return;
    }

    try {
      if (!active.session) {
        const created = await request('create_session', agentMode === 'plan' ? {read_only: true} : {});
        if (!created.session?.session_id) throw new Error('Server tidak mengembalikan ID sesi.');
        if (turn.current !== active) return;
        active.session = created.session.session_id;
        drafts.current.delete(active.session);
        setSession(created.session);
      }
      const images = attachments.filter(item => item.type.startsWith('image/') && item.base64).map(item => [item.type, item.base64] as [string, string]);
      const files = attachments.filter(item => !item.type.startsWith('image/') && item.base64).map(item => ({
        name: item.name, media_type: item.type, data: item.base64,
      }));
      const finalContent = agentMode === 'plan'
        ? `${content}\n\n[MODE: PLAN] Analyze and propose steps only. Do not modify files or run mutating tools.`
        : content;
        const sendFrame = relay.send('send_message', {session_id: active.session, content: finalContent, images, attachments: files});
        await sendFrame.written;
      setAttachments([]);
    } catch (reason) {
      if (turn.current !== active) return;
      finish();
      showError(reason);
    }
  }

  function markDecision(id: string, decision: string | undefined) {
    setThread(items => items.map(item => item.id === id ? {...item, decision} : item));
  }

  async function decide(id: string, allow: boolean) {
    const active = turn.current;
    if (!active) return;
    const item = thread.find(message => message.id === id);
    if (!item || item.decision) return;
    markDecision(id, 'Mengirim keputusan…');
    try {
      if (mode === 'live' && active.session && item.requestId) {
        await request('permission_response', {session_id: active.session,
          request_id: item.requestId, decision: allow ? (fullApprove ? 'allow_always' : 'allow') : 'deny'});
      } else if (mode === 'demo') {
        active.segment++;
        appendText(active, allow ? 'Perubahan demo disetujui.' : 'Perubahan demo ditolak.');
        finish();
      }
      markDecision(id, allow ? 'Diizinkan sekali' : 'Ditolak');
    } catch (reason) {
      markDecision(id, undefined);
      showError(reason);
    }
  }

  async function stop() {
    const active = turn.current;
    if (!active || stopping) return;
    if (mode === 'demo') {
      finish();
      return;
    }
    if (!active.session) return;
    setStopping(true);
    try {
      const cancelFrame = relay.send('cancel', {session_id: active.session});
      await cancelFrame.written;
    } catch (reason) {
      setStopping(false);
      showError(reason);
    }
  }

  function demo() {
    disconnectRelay(false);
    setMode('demo');
    setError('');
    resetConversation(undefined, 'demo');
    setPanel('chat');
  }

  useEffect(() => {
    if (panel !== 'chat') Keyboard.dismiss();
  }, [panel]);

  const activeModel = session ? activeModels[session.session_id] : undefined;
  const activeProvider = session ? providers[session.session_id] : undefined;
  const modelRows = [...new Set([...models, ...(activeModel ? [activeModel] : [])])].flatMap(model => {
    const matching = routes.filter(route => route.model === model);
    if (!matching.length) return model === activeModel
      ? [{model, provider: activeProvider ?? '', method: '', currentOnly: true}] : [];
    return [...new Set(matching.map(route => route.provider))].map(provider => {
      const entries = matching.filter(route => route.provider === provider);
      return {model, provider, method: [...new Set(entries.map(route => route.api_method))].join(' / '),
        currentOnly: false};
    });
  }).filter(item => `${item.model} ${item.provider}`.toLowerCase().includes(modelSearch.trim().toLowerCase()));
  const modelProviders = [...new Set(modelRows.map(item => item.provider))];
  const updatePercent = updateProgress?.stage === 'downloading' && updateProgress.total > 0
    ? Math.min(100, Math.floor(updateProgress.bytes * 100 / updateProgress.total)) : undefined;
  const activeArtifact = artifacts.find(item => item.id === artifactDetail);
  const status = restoring ? 'Memulihkan sesi…' : mode === 'live' ? 'Terhubung' : mode === 'demo' ? 'Demo lokal' : reconnecting ? 'Menyambungkan ulang…' : 'Belum terhubung';

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView style={styles.layout} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.header}>
          <IconAction label={panel === 'chat' ? 'Sesi' : 'Kembali'} icon={panel === 'chat' ? 'menu' : 'back'}
            disabled={busy || working}
            onPress={() => panel === 'chat' ? openSessions() : setPanel('chat')} />
          <JcodeMark />
          <View style={styles.heading}>
            <Text numberOfLines={1} style={styles.title}>{panel === 'pairing' ? 'Koneksi' :
              panel === 'sessions' ? 'Riwayat sesi' : panel === 'artifacts' ? 'Artifacts' :
              panel === 'settings' ? 'Pengaturan' : panel === 'models' ? 'Pilih model' : session?.title || 'Chat baru'}</Text>
            <View style={styles.status}>
              <View style={[styles.dot, mode === 'live' && styles.liveDot,
                mode === 'demo' && styles.demoDot]} />
              <Text numberOfLines={1} style={[ui.muted, styles.statusText]}>{activeModel && panel === 'chat' ? `${status} · ${activeProvider ? `${activeProvider} / ` : ''}${activeModel}` : status}</Text>
            </View>
          </View>
          {panel === 'chat' && <IconAction label="Artifacts" icon="artifacts" disabled={busy || working}
            onPress={() => {setArtifactDetail(undefined); setPanel('artifacts');}} />}
          {panel === 'chat' && <IconAction label="Pengaturan" icon="settings" disabled={busy || working}
            onPress={() => setPanel('settings')} />}
        </View>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <View style={styles.stretch}>
        <View style={styles.stretch} pointerEvents={panel === 'chat' ? 'auto' : 'none'}
          importantForAccessibility={panel === 'chat' ? 'auto' : 'no-hide-descendants'}
          accessibilityElementsHidden={panel !== 'chat'}>
          <ScrollView ref={scroll} style={styles.stretch} contentContainerStyle={styles.thread}
            keyboardShouldPersistTaps="handled" scrollEventThrottle={32}
            onScroll={({nativeEvent: {contentOffset, contentSize, layoutMeasurement}}) => {
              const nearEnd = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
              following.current = nearEnd;
              setAway(!nearEnd);
            }}
            onContentSizeChange={() => {
              if (following.current) scroll.current?.scrollToEnd({animated: false});
            }}>
            {thread.length === 0 && session && (restoring || mode === 'offline') ? (
              <View style={styles.empty}>
                <Text style={styles.lead}>{session.title || 'Sesi terakhir'}</Text>
                <Text style={ui.muted}>{restoring ? 'Memulihkan riwayat…' : 'Hubungkan relay untuk membuka riwayat.'}</Text>
                {mode === 'offline' && !reconnecting &&
                  <Action label="Buka pengaturan relay" onPress={() => setPanel('pairing')} />}
              </View>
            ) : thread.length === 0 ? <View style={styles.empty}>
              <JcodeMark large />
              <Text style={styles.lead}>Mau kerjain apa?</Text>
              <Text style={[ui.muted, styles.intro]}>{mode === 'offline' ?
                'Hubungkan jcode di komputer lo untuk mulai.' :
                mode === 'demo' ? 'Coba alur chat dan review perubahan.' : 'Tanyakan soal kode, tes, atau perubahan terakhir.'}</Text>
              {mode === 'offline' ? <View style={styles.choices}>
                <Action label="Hubungkan relay" primary onPress={() => setPanel('pairing')} />
                <Action label="Coba demo" onPress={demo} />
              </View> : null}
            </View> : groupChatMessages(thread).map(group => {
              const message = group.messages[0];
              return message.role === 'tool'
                ? <ToolActivity key={group.id} messages={group.messages} reduceMotion={reduceMotion} />
                : <MessageView key={group.id} message={message}
                    canDecide={busy && !stopping && Boolean(turn.current && message.id.startsWith(`${turn.current.id}:`))}
                    onDecision={decide} />;
            })}
            {busy && (stopping || !thread.some(item => item.tool?.status === 'running')) && <Text accessibilityLiveRegion="polite" style={ui.muted}>
              {stopping ? 'Menghentikan…' : 'Agent bekerja…'}
            </Text>}
          </ScrollView>
          <View style={styles.footer}>
            {thread.length === 0 && mode !== 'offline' && !draft && <View style={styles.suggestions}>
              {['Review perubahan', 'Ringkas hasil tes'].map(suggestion => (
                <Pressable key={suggestion} accessibilityRole="button" onPress={() => changeDraft(suggestion)}
                  style={styles.suggestion}><Text style={ui.muted}>{suggestion}</Text></Pressable>
              ))}
            </View>}
            {away && <Action label="Ke pesan terbaru" onPress={() => {
              following.current = true;
              setAway(false);
              scroll.current?.scrollToEnd({animated: !reduceMotion});
            }} />}
            <PromptInput draft={draft} onChange={changeDraft} onSend={submit} onStop={stop} busy={busy}
              canStop={!stopping && (mode === 'demo' || Boolean(turn.current?.session))} disabled={working || restoring || (mode === 'offline' && !draft.trimStart().startsWith('/'))} attachments={attachments}
              agentMode={agentMode} onMode={setAgentMode} active={panel === 'chat'}
              onModels={mode === 'live' && !working ? openModels : undefined} activeModel={activeModel}
              allowSession={mode === 'live' && Boolean(session)}
              allowRuntime={mode === 'live' && capabilities.includes('runtime_commands')}
              githubRepo={github.repo ?? (!githubSupported ? githubRepository(githubInput) : undefined)}
              githubRepos={github.repos} hostCommands={hostCommands} mentionPaths={mentionPaths}
              onRemove={uri => setAttachments(items => items.filter(item => item.uri !== uri))}
              onPick={addAttachment} reduceMotion={reduceMotion} />
            {mode === 'live' && fullApprove && <Text style={styles.approveOn}>Full approve aktif</Text>}
          </View>
        </View>
        {panel !== 'chat' && <Animated.View key={panel} collapsable={false} style={styles.panelOverlay}
          entering={reduceMotion ? undefined : FadeInDown.duration(180).reduceMotion(ReduceMotion.System)}
          exiting={reduceMotion ? undefined : FadeOut.duration(100).reduceMotion(ReduceMotion.System)}>
          {panel === 'models' ?
          <ScrollView contentContainerStyle={styles.form}>
            <TextInput accessibilityLabel="Cari model atau provider" value={modelSearch} onChangeText={setModelSearch}
              style={styles.field} placeholder="Cari model atau provider" placeholderTextColor={colors.secondary} />
            {working ? <Text style={ui.muted}>Memuat model…</Text> :
              modelRows.length === 0 ? <Text style={ui.muted}>{modelSearch.trim()
                ? 'Tidak ada model yang cocok.' : 'Host jcode belum melaporkan model yang siap dipakai.'}</Text> :
              modelProviders.map(provider => <View key={provider} style={styles.settingsCard}>
                <Text style={styles.fieldLabel}>{provider || 'Provider belum dilaporkan'}</Text>
                {modelRows.filter(item => item.provider === provider).map(item => (
                  <MenuRow key={`${item.model}:${item.method}`} icon="model" label={item.model}
                    detail={item.method || (item.currentOnly ? 'Model aktif di host' : undefined)}
                    selected={item.model === activeModel && (!activeProvider || activeProvider === provider)}
                    disabled={item.currentOnly} onPress={() => selectModel(item.model)} />
                ))}
              </View>)}
          </ScrollView> : panel === 'artifacts' ?
          <ScrollView contentContainerStyle={styles.form}>
            {activeArtifact ? <>
              <MenuRow label="Semua artifacts" icon="back" onPress={() => setArtifactDetail(undefined)} />
              <Text style={styles.formTitle}>{activeArtifact.name}</Text>
              <Text style={ui.muted}>{activeArtifact.summary}{activeArtifact.sessionId ? ` · Sesi ${activeArtifact.sessionId}` : ''}</Text>
              <Text selectable style={styles.artifactDetail}>{activeArtifact.detail}</Text>
            </> : artifacts.length === 0 ? (
              <View style={styles.settingsCard}>
                <Text style={styles.formTitle}>Belum ada artifacts</Text>
                <Text style={ui.muted}>Diff dan output tool akan muncul setelah diterima dari jcode.</Text>
              </View>
            ) : (
              <View style={styles.settingsCard}>{artifacts.map(item => <MenuRow key={item.id}
                icon="artifacts" label={item.name} detail={item.summary} onPress={() => setArtifactDetail(item.id)} />)}</View>
            )}
          </ScrollView> : panel === 'settings' ?
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel}>Koneksi dan sesi</Text>
            <View style={styles.settingsCard}>
              <MenuRow label="Pengaturan koneksi relay" icon="relay" detail={status} onPress={() => setPanel('pairing')} />
              <MenuRow label="Sesi dan riwayat" icon="menu" onPress={openSessions} />
              <MenuRow label="Artifacts sesi" icon="artifacts" onPress={() => {setArtifactDetail(undefined); setPanel('artifacts');}} />
            </View>
            <Text style={styles.fieldLabel}>Konteks GitHub</Text>
            <View style={styles.settingsCard}>
              {!githubSupported ? <Text style={ui.muted}>Perbarui bridge untuk sinkronisasi GitHub otomatis.</Text> : <>
                <Text style={ui.muted}>Repo sesi: {github.repo || 'Belum terdeteksi'}</Text>
                <Text style={ui.muted}>{github.account ? `Akun host: ${github.account}` : 'GitHub CLI belum login di host'}</Text>
                {github.unavailable && <Text style={ui.muted}>Daftar repo belum bisa dibaca.</Text>}
                {github.repos.map(repo => <Text key={repo} style={ui.muted}>{repo}</Text>)}
                {github.hasMore && <Action label="Repo lainnya" onPress={() => setGithubPage(page => page + 1)} />}
                <Action label="Muat ulang GitHub" onPress={() => {
                  setGithubPage(1);
                  request('mobile_github_context', {session_id: sessionId, page: 1}).then(reply => {
                    setGithub({repo: reply.repo || undefined, account: reply.account || undefined,
                      repos: reply.repos ?? [], hasMore: reply.has_more === true, unavailable: reply.unavailable});
                  }).catch(showError);
                }} />
              </>}
            </View>
            <Text style={styles.fieldLabel}>Preferensi</Text>
            <View style={styles.settingsCard}>
              <MenuRow label={reduceMotion ? 'Animasi: dikurangi' : 'Animasi: normal'} icon="motion"
                onPress={() => setReduceMotion(value => !value)} />
              <MenuRow label={fullApprove ? 'Full approve aktif' : 'Full approve mati'} icon="execute"
                onPress={() => Alert.alert('Full approve', 'Perubahan izin harus dikonfirmasi setiap kali.', [
                  {text: 'Batal', style: 'cancel'},
                  {text: fullApprove ? 'Matikan' : 'Aktifkan', onPress: () => setFullApprove(value => !value)},
                ])} />
            </View>
            <Text style={styles.fieldLabel}>Aplikasi · {appVersion}</Text>
            <View style={styles.settingsCard}>
              <Action label="Cek pembaruan" icon="update" onPress={checkUpdate} disabled={updateBusy} />
              {!!updateStatus && <Text accessibilityLiveRegion="polite" style={ui.muted}>{updateStatus}</Text>}
              {updateProgress?.stage === 'downloading' && <View accessibilityRole="progressbar"
                accessibilityLabel="Unduhan APK" accessibilityValue={updatePercent === undefined
                  ? {text: `${(updateProgress.bytes / 1048576).toFixed(1)} MiB`}
                  : {min: 0, max: 100, now: updatePercent}}>
                {updatePercent !== undefined && <View style={styles.updateTrack}>
                  <View style={[styles.updateFill, {width: `${updatePercent}%`}]} />
                </View>}
                <Text style={ui.muted}>{(updateProgress.bytes / 1048576).toFixed(1)} MiB{updatePercent !== undefined
                  ? ` / ${(updateProgress.total / 1048576).toFixed(1)} MiB · ${updatePercent}%` : ''}</Text>
              </View>}
              {update && <Action label="Unduh dan pasang" primary icon="update" onPress={installUpdate} disabled={updateBusy} />}
            </View>
          </ScrollView> : panel === 'pairing' ?
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            <Text style={styles.formTitle}>Relay jcode</Text>
            {mode === 'live' && (!catalogSupported || !githubSupported) &&
              <Text style={ui.muted}>Perbarui bridge untuk menyinkronkan GitHub dan katalog CLI.</Text>}
            {mode === 'live' && !!server && <Text style={ui.muted}>{server}</Text>}
            <Text style={ui.muted}>Gunakan alamat relay di jaringan privat, misalnya Tailscale atau WireGuard.</Text>
            <View style={styles.settingsCard}>
              {profiles.map(profile => <MenuRow key={profile.id} icon="relay" label={profile.name}
                detail={`${profile.host}:${profile.port}${connectedProfile.current === profile.id && mode === 'live' ? ' · Terhubung' : ''}`}
                selected={profile.id === profileId} onPress={() => {if (!working) editRelay(profile);}} />)}
              <Action label="Profil baru" icon="add" disabled={working} onPress={() => editRelay()} />
            </View>
            <Text style={styles.fieldLabel}>Nama profil</Text>
            <TextInput accessibilityLabel="Nama profil relay" value={relayName} onChangeText={setRelayName}
              placeholder="Contoh: VPS kerja" placeholderTextColor={colors.secondary} style={styles.field} />
            <Text style={styles.fieldLabel}>Alamat relay</Text>
            <TextInput accessibilityLabel="Alamat relay" autoCapitalize="none" autoCorrect={false}
              style={styles.field} value={host} onChangeText={setHost} placeholder="Alamat relay" placeholderTextColor={colors.secondary} />
            <Text style={styles.fieldLabel}>Port</Text>
            <TextInput accessibilityLabel="Port" keyboardType="number-pad" style={styles.field}
              value={port} onChangeText={setPort} placeholder="Port" placeholderTextColor={colors.secondary} />
            <Text style={styles.fieldLabel}>Token relay</Text>
            <TextInput accessibilityLabel="Token relay" secureTextEntry autoCapitalize="none" autoCorrect={false}
              style={styles.field} value={token} onChangeText={setToken}
              placeholder={savedToken ? 'Token tersimpan' : 'Token relay'} placeholderTextColor={colors.secondary} />
            <MenuRow label="Sambungkan otomatis" icon="relay" selected={profileAuto}
              detail="Dipakai setelah profil berhasil terhubung" onPress={() => {if (!working) setProfileAuto(value => !value);}} />
            <Action label="Simpan profil" disabled={working} onPress={() => saveRelay()} />
            <Action label={working ? 'Memproses…' : 'Hubungkan'} primary disabled={working} onPress={() => saveRelay(true)} />
            {!!relayNotice && <Text accessibilityLiveRegion="polite" style={ui.muted}>{relayNotice}</Text>}
            {(reconnectWanted || mode === 'live') &&
              <Action label="Putuskan koneksi" disabled={working} onPress={() => disconnectRelay()} />}
            {profileId && <Action label="Hapus profil" disabled={working} onPress={() => {
              const id = profileId;
              Alert.alert('Hapus profil relay?', 'Konfigurasi dan token profil ini akan dihapus.', [
                {text: 'Batal', style: 'cancel'}, {text: 'Hapus', style: 'destructive', onPress: () => deleteRelay(id)},
              ]);
            }} />}
            <Action label="Coba demo lokal" disabled={working} onPress={demo} />
            <Action label="Pengaturan chat dan animasi" disabled={working} onPress={() => setPanel('settings')} />
          </ScrollView> :
          <ScrollView contentContainerStyle={styles.form}>
            <Action label="Chat baru" primary disabled={working} onPress={() => {
              resetConversation();
              setError('');
              setPanel('chat');
            }} />
            {working ? <Text style={ui.muted}>Memuat sesi…</Text> :
              mode !== 'live' ? <Text style={ui.muted}>Hubungkan relay untuk membuka sesi dari server.</Text> :
              sessions.length === 0 ? <Text style={ui.muted}>Belum ada sesi.</Text> :
              sessions.map(item => <Action key={item.session_id}
                label={item.title || item.working_dir || item.session_id} onPress={() => selectSession(item)} />)}
          </ScrollView>}
        </Animated.View>}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function App() {
  return <SafeAreaProvider><Chat /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  updateTrack: {height: 5, borderRadius: 3, backgroundColor: colors.bg, overflow: 'hidden', marginBottom: 8},
  updateFill: {height: 5, backgroundColor: colors.accent},
  safe: {flex: 1, backgroundColor: colors.bg},
  layout: {flex: 1},
  stretch: {flex: 1},
  panelOverlay: {...StyleSheet.absoluteFillObject, backgroundColor: colors.bg},
  header: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, gap: 8,
    borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth},
  heading: {flex: 1},
  status: {flexDirection: 'row', alignItems: 'center', gap: 5},
  statusText: {fontSize: 12, flexShrink: 1},
  dot: {width: 6, height: 6, borderRadius: 3, backgroundColor: colors.secondary},
  liveDot: {backgroundColor: colors.success},
  demoDot: {backgroundColor: colors.accent},
  title: {color: colors.text, fontSize: 17, fontWeight: '700'},
  empty: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingVertical: 32},
  lead: {color: colors.text, fontSize: 28, fontWeight: '700', textAlign: 'center'},
  intro: {textAlign: 'center', maxWidth: 300},
  suggestions: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  suggestion: {borderColor: colors.border, borderWidth: 1, borderRadius: 24,
    paddingHorizontal: 12, minHeight: 48, justifyContent: 'center'},
  choices: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8},
  thread: {padding: 16, gap: 18, flexGrow: 1},
  footer: {zIndex: 1, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10, gap: 6},
  approveOn: {color: colors.success, fontWeight: '700'},
  error: {padding: 12, color: colors.danger, backgroundColor: '#351e22'},
  form: {padding: 16, gap: 12},
  formTitle: {color: colors.text, fontSize: 23, fontWeight: '700'},
  fieldLabel: {color: colors.text, fontSize: 14, fontWeight: '600'},
  field: {borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.panel,
    minHeight: 48, color: colors.text, paddingHorizontal: 13, fontSize: 16},
  settingsCard: {gap: 5, backgroundColor: colors.panel, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 10},
  artifactDetail: {color: colors.text, backgroundColor: colors.bg, borderRadius: 8, padding: 10, fontFamily: 'monospace', fontSize: 12, lineHeight: 18},
});
