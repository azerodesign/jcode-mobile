import React, {useEffect, useRef, useState} from 'react';
import {
  Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {Action, colors, IconAction, JcodeMark, MessageView, PromptInput, ui} from './src/chat-elements';
import type {DraftAttachment, Message} from './src/chat-elements';
import * as relay from './src/relay';
import type {Frame, Session} from './src/relay';
import {launchImageLibrary} from 'react-native-image-picker';
import {pick} from '@react-native-documents/picker';

type ActiveTurn = {id: string; session?: string; segment: number};
type Pending = {resolve: (frame: Frame) => void; reject: (error: Error) => void};
type Mode = 'offline' | 'demo' | 'live';
type AgentMode = 'plan' | 'execute';

function Chat() {
  const [mode, setMode] = useState<Mode>('offline');
  const [server, setServer] = useState('');
  const [panel, setPanel] = useState<'chat' | 'sessions' | 'pairing'>('chat');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('7331');
  const [token, setToken] = useState('');
  const [savedToken, setSavedToken] = useState(false);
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
  const [agentMode, setAgentMode] = useState<AgentMode>('execute');
  const [fullApprove, setFullApprove] = useState(false);
  const turn = useRef<ActiveTurn | undefined>(undefined);
  const nextTurn = useRef(0);
  const pending = useRef(new Map<number, Pending>());
  const following = useRef(true);
  const scroll = useRef<ScrollView>(null);
  const drafts = useRef(new Map<string, string>());
  const draftKey = session?.session_id ?? (mode === 'demo' ? 'demo' : 'new');

  function changeDraft(value: string, key = draftKey) {
    drafts.current.set(key, value);
    setDraft(value);
  }

  function finish() {
    turn.current = undefined;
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
    if (frame.reply_to !== undefined) {
      const request = pending.current.get(frame.reply_to);
      if (request) {
        if (frame.ev === 'error') request.reject(new Error('Server menolak permintaan.'));
        else request.resolve(frame);
      }
    }
    const active = turn.current;
    if (!active?.session || (frame.session_id && frame.session_id !== active.session)) return;

    switch (frame.ev) {
      case 'text_delta':
        if (frame.text) appendText(active, frame.text);
        break;
      case 'tool_start':
        active.segment++;
        setThread(items => [...items, {
          id: `${active.id}:tool:${frame.call_id ?? active.segment}`,
          role: 'tool', content: `Menjalankan ${frame.name || 'tool'}…`,
        }]);
        break;
      case 'tool_done':
        setThread(items => items.map(item => item.id === `${active.id}:tool:${frame.call_id ?? active.segment}`
          ? {...item, content: `${frame.name || 'Tool'} selesai${frame.output ? '\n' + frame.output : ''}`}
          : item));
        break;
      case 'permission_request':
        if (!frame.request_id) break;
        active.segment++;
        setThread(items => {
          const id = `${active.id}:approval:${frame.request_id}`;
          return items.some(item => item.id === id) ? items : [...items, {
            id, role: 'approval', content: frame.description || frame.tool_name || 'Izin tool',
            requestId: frame.request_id,
          }];
        });
        break;
      case 'turn_done':
        finish();
        if (frame.success === false) setError('Tugas berhenti atau gagal.');
        break;
    }
  }

  useEffect(() => {
    const requests = pending.current;
    const stopListening = relay.listen(onFrame, message => {
      setMode('offline');
      setError(message);
      finish();
      requests.forEach(request => request.reject(new Error(message)));
    });
    relay.loadPairing().then(config => {
      setHost(config.host);
      setPort(config.port);
      setSavedToken(config.hasToken);
    }).catch(() => setError('Setelan koneksi gagal dibaca.'));
    return () => {
      stopListening();
      relay.disconnect();
      requests.forEach(request => request.reject(new Error('Koneksi ditutup.')));
    };
  }, []);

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
    setSession(next);
    setThread([]);
    following.current = true;
    setAway(false);
    setDraft(drafts.current.get(next?.session_id ?? (nextMode === 'demo' ? 'demo' : 'new')) ?? '');
    setAttachments([]);
  }

  async function addAttachment(kind: 'photo' | 'file') {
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
      setAttachments(current => [...current, item]);
      const base64 = await relay.readFileBase64(item.uri);
      setAttachments(current => current.map(value => value.uri === item.uri ? {...value, base64, status: 'Siap dikirim'} : value));
    } catch (reason) {
      if ((reason as {code?: string})?.code !== 'DOCUMENT_PICKER_CANCELED') showError(reason);
    }
  }

  async function pair() {
    const number = Number(port);
    if (!host.trim() || !Number.isInteger(number) || number < 1 || number > 65535) {
      setError('Masukkan alamat relay dan port yang valid.');
      return;
    }
    setWorking(true);
    setError('');
    try {
      if (mode === 'live') setMode('offline');
      const name = await relay.connect(host.trim(), number, token.trim(), savedToken && !token.trim());
      setServer(name);
      setMode('live');
      setSavedToken(savedToken || Boolean(token.trim()));
      setToken('');
      resetConversation(undefined, 'live');
      setPanel('chat');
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

  async function selectSession(selected: Session) {
    setWorking(true);
    setError('');
    try {
      await request('attach_session', {session_id: selected.session_id});
      const history = await request('get_history', {session_id: selected.session_id});
      resetConversation(selected);
      setThread((history.messages ?? []).flatMap((item, index) =>
        typeof item.content === 'string' && (item.role === 'user' || item.role === 'assistant')
          ? [{id: `history:${index}`, content: item.content, role: item.role}] : []));
      setPanel('chat');
    } catch (reason) {
      showError(reason);
    } finally {
      setWorking(false);
    }
  }

  async function submit() {
    const content = draft.trim();
    if ((!content && !attachments.length) || turn.current || mode === 'offline') return;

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
      await request('send_message', {session_id: active.session, content: finalContent, images, attachments: files});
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
      await request('cancel', {session_id: active.session});
    } catch (reason) {
      setStopping(false);
      showError(reason);
    }
  }

  function demo() {
    relay.disconnect();
    setMode('demo');
    setError('');
    resetConversation(undefined, 'demo');
    setPanel('chat');
  }

  const status = mode === 'live' ? (server || 'Terhubung') : mode === 'demo' ? 'Demo lokal' : 'Belum terhubung';

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView style={styles.layout} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.header}>
          <IconAction label={panel === 'chat' ? 'Sesi' : 'Kembali'} icon={panel === 'chat' ? '☰' : '‹'}
            disabled={busy || working}
            onPress={() => panel === 'chat' ? openSessions() : setPanel('chat')} />
          <JcodeMark />
          <View style={styles.heading}>
            <Text numberOfLines={1} style={styles.title}>{panel === 'pairing' ? 'Koneksi' :
              panel === 'sessions' ? 'Riwayat sesi' : session?.title || 'Chat baru'}</Text>
            <View style={styles.status}>
              <View style={[styles.dot, mode === 'live' && styles.liveDot,
                mode === 'demo' && styles.demoDot]} />
              <Text numberOfLines={1} style={[ui.muted, styles.statusText]}>{status}</Text>
            </View>
          </View>
          {panel !== 'pairing' && <IconAction label="Koneksi" icon="⚙" disabled={busy || working}
            onPress={() => {setError(''); setPanel('pairing');}} />}
        </View>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        {panel === 'chat' ? <>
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
            {thread.length === 0 ? <View style={styles.empty}>
              <JcodeMark large />
              <Text style={styles.lead}>Mau kerjain apa?</Text>
              <Text style={[ui.muted, styles.intro]}>{mode === 'offline' ?
                'Hubungkan jcode di komputer lo untuk mulai.' :
                mode === 'demo' ? 'Coba alur chat dan review perubahan.' : 'Tanyakan soal kode, tes, atau perubahan terakhir.'}</Text>
              {mode === 'offline' ? <View style={styles.choices}>
                <Action label="Hubungkan relay" primary onPress={() => setPanel('pairing')} />
                <Action label="Coba demo" onPress={demo} />
              </View> : null}
            </View> : thread.map(message => <MessageView key={message.id} message={message}
              canDecide={busy && !stopping && Boolean(turn.current && message.id.startsWith(`${turn.current.id}:`))}
              onDecision={decide} />)}
            {busy && <Text accessibilityLiveRegion="polite" style={ui.muted}>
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
              scroll.current?.scrollToEnd({animated: true});
            }} />}
            <PromptInput draft={draft} onChange={changeDraft} onSend={submit} onStop={stop} busy={busy}
              canStop={!stopping && (mode === 'demo' || Boolean(turn.current?.session))} disabled={mode === 'offline'} attachments={attachments}
              agentMode={agentMode} onMode={setAgentMode} onRemove={uri => setAttachments(items => items.filter(item => item.uri !== uri))}
              onAdd={() => addAttachment('photo')} />
            <View style={styles.attachmentActions}><Pressable accessibilityRole="button" accessibilityLabel="Pilih foto" onPress={() => addAttachment('photo')}><Text style={ui.muted}>Foto</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Pilih file" onPress={() => addAttachment('file')}><Text style={ui.muted}>File</Text></Pressable>{mode === 'live' && <Pressable accessibilityRole="button" accessibilityLabel="Izin agent" onPress={() => Alert.alert('Full approve', fullApprove ? 'Matikan izin penuh untuk giliran berikutnya?' : 'Izinkan agent menyetujui semua permintaan tool pada giliran berikutnya?', [{text: 'Batal', style: 'cancel'}, {text: fullApprove ? 'Matikan' : 'Aktifkan', onPress: () => setFullApprove(value => !value)}])}><Text style={[ui.muted, fullApprove && styles.approveOn]}>{fullApprove ? 'Full approve aktif' : 'Full approve mati'}</Text></Pressable>}</View>
          </View>
        </> : panel === 'pairing' ?
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            <Text style={styles.formTitle}>Hubungkan jcode</Text>
            <Text style={ui.muted}>Gunakan alamat relay di jaringan privat, misalnya Tailscale atau WireGuard.</Text>
            <TextInput accessibilityLabel="Alamat relay" autoCapitalize="none" autoCorrect={false}
              style={styles.field} value={host} onChangeText={setHost} placeholder="Alamat relay" placeholderTextColor={colors.secondary} />
            <TextInput accessibilityLabel="Port" keyboardType="number-pad" style={styles.field}
              value={port} onChangeText={setPort} placeholder="Port" placeholderTextColor={colors.secondary} />
            <TextInput accessibilityLabel="Token relay" secureTextEntry autoCapitalize="none" autoCorrect={false}
              style={styles.field} value={token} onChangeText={setToken}
              placeholder={savedToken ? 'Token tersimpan' : 'Token relay'} placeholderTextColor={colors.secondary} />
            <Action label={working ? 'Menghubungkan…' : 'Hubungkan'} primary disabled={working} onPress={pair} />
            {mode === 'live' && <Action label="Putuskan koneksi" disabled={working} onPress={() => {
              relay.disconnect();
              setMode('offline');
            }} />}
            <Action label="Coba demo lokal" disabled={working} onPress={demo} />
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
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function App() {
  return <SafeAreaProvider><Chat /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  safe: {flex: 1, backgroundColor: colors.bg},
  layout: {flex: 1},
  stretch: {flex: 1},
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
  footer: {paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10, gap: 6},
  attachmentActions: {flexDirection: 'row', gap: 18, paddingHorizontal: 8}, approveOn: {color: colors.success, fontWeight: '700'},
  error: {padding: 12, color: colors.danger, backgroundColor: '#351e22'},
  form: {padding: 16, gap: 12},
  formTitle: {color: colors.text, fontSize: 23, fontWeight: '700'},
  field: {borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.panel,
    minHeight: 48, color: colors.text, paddingHorizontal: 13, fontSize: 16},
});
