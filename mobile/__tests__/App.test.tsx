import AsyncStorage from '@react-native-async-storage/async-storage';
import React from 'react';
import {Alert, TextInput} from 'react-native';
import ReactTestRenderer, {act} from 'react-test-renderer';
import App from '../App';
import * as relay from '../src/relay';
import {Action, IconAction, MenuRow, PromptInput, ToolActivity} from '../src/chat-elements';

jest.setTimeout(15000);

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('react-native-image-picker', () => ({launchImageLibrary: jest.fn()}));

jest.mock('@react-native-documents/picker', () => ({pick: jest.fn()}));

jest.mock('../src/chat-icons', () => {
  const names = ['Activity', 'Archive', 'ArrowLeft', 'ArrowUp', 'Check', 'ChevronDown', 'ChevronRight',
    'CircleAlert', 'ClipboardList', 'Copy', 'ShieldCheck', 'Cpu', 'Download', 'Github', 'Play', 'Wifi', 'Zap', 'FileText', 'Image', 'Menu', 'Plus', 'Settings', 'Square', 'Terminal', 'X'];
  return Object.fromEntries(names.map(name => [name, name]));
});

jest.mock('react-native-reanimated', () => {
  const motion = {
    duration: () => motion,
    delay: () => motion,
    reduceMotion: () => motion,
  };
  return {
  __esModule: true,
  default: {View: 'Animated.View', Text: 'Animated.Text'},
  FadeIn: motion, FadeInDown: motion, FadeOut: motion, FadeOutDown: motion, LinearTransition: motion,
  useSharedValue: (value: number) => ({value}),
  useAnimatedStyle: (factory: () => unknown) => factory(),
  withTiming: (value: number) => value,
  ReduceMotion: {System: 'system'},
  };
});

jest.mock('../src/relay', () => ({
  listen: jest.fn(() => () => {}),
  send: jest.fn(),
  loadProfiles: jest.fn(async () => ({profiles: [], lastProfileId: null})),
  saveProfile: jest.fn(async () => 'relay-1'),
  deleteProfile: jest.fn(async () => {}),
  disableReconnect: jest.fn(async () => {}),
  copyText: jest.fn(async () => {}),
  disconnect: () => {},
  connectProfile: jest.fn(),
}));

test('chat opens with a prompt and supports a local streaming review', async () => {
  let app!: ReactTestRenderer.ReactTestRenderer;
  try {
    await act(async () => {
      app = ReactTestRenderer.create(<App />);
    });
    const prompt = () => app.root.findByType(PromptInput);
    const action = (label: string) => app.root.findAllByType(Action).find(button => button.props.label === label);
    expect(prompt().props.disabled).toBe(true);
    await act(async () => action('Coba demo')?.props.onPress());
    expect(prompt().props.disabled).toBe(false);
    await act(async () => prompt().props.onChange('Review auth'));
    await act(async () => prompt().props.onSend());
    expect(prompt().props.busy).toBe(true);
    await act(async () => {
      await new Promise<void>(resolve => setTimeout(resolve, 1200));
    });
    expect(action('Izinkan sekali')).toBeDefined();
    await act(async () => action('Izinkan sekali')?.props.onPress());
    expect(prompt().props.busy).toBe(false);
    expect(action('Izinkan sekali')).toBeUndefined();
  } finally {
    if (app) await act(async () => app.unmount());
  }
});

test('pairing preserves the relay error and can succeed when retried', async () => {
  const connect = jest.mocked(relay.connectProfile);
  connect.mockRejectedValueOnce(new Error('Token ditolak relay.')).mockResolvedValueOnce('jcode');
  const saved = {id: 'relay-1', name: 'relay.example', host: 'relay.example', port: 7331, hasToken: true, autoReconnect: true};
  const load = jest.mocked(relay.loadProfiles);
  load.mockResolvedValueOnce({profiles: [], lastProfileId: null});
  load.mockResolvedValueOnce({profiles: [saved], lastProfileId: null});
  load.mockResolvedValueOnce({profiles: [saved], lastProfileId: null});
  let app!: ReactTestRenderer.ReactTestRenderer;
  try {
    await act(async () => {
      app = ReactTestRenderer.create(<App />);
    });
    const action = (label: string) => app.root.findAllByType(Action).find(button => button.props.label === label)!;
    const connection = app.root.findAllByType(IconAction).find(button => button.props.label === 'Pengaturan')!;
    await act(async () => connection.props.onPress());
    await act(async () => app.root.findAllByType(MenuRow).find(row => row.props.label === 'Pengaturan koneksi relay')!.props.onPress());
    const input = (label: string) => app.root.findAllByType(TextInput)
      .find(field => field.props.accessibilityLabel === label)!;
    await act(async () => input('Alamat relay').props.onChangeText('relay.example'));
    await act(async () => input('Token relay').props.onChangeText('wrong'));
    await act(async () => action('Simpan profil').props.onPress());
    expect(connect).not.toHaveBeenCalled();
    expect(relay.saveProfile).toHaveBeenLastCalledWith(null, 'relay.example', 'relay.example', 7331, true, 'wrong');
    load.mockResolvedValueOnce({profiles: [saved], lastProfileId: null});
    await act(async () => action('Hubungkan').props.onPress());
    expect(JSON.stringify(app.toJSON())).toContain('Token ditolak relay.');
    expect(JSON.stringify(app.toJSON())).toContain('Profil relay tersimpan.');
    await act(async () => input('Token relay').props.onChangeText('correct'));
    await act(async () => action('Hubungkan').props.onPress());
    expect(relay.saveProfile).toHaveBeenLastCalledWith('relay-1', 'relay.example', 'relay.example', 7331, true, 'correct');
    expect(connect).toHaveBeenLastCalledWith('relay-1');
    expect(app.root.findByType(PromptInput).props.disabled).toBe(false);
  } finally {
    if (app) await act(async () => app.unmount());
    connect.mockReset();
  }
});

test('the attachment button opens the photo and file choices', async () => {
  let app: ReactTestRenderer.ReactTestRenderer | undefined;
  try {
    await act(async () => {
      app = ReactTestRenderer.create(<App />);
    });
    const root = app!.root;
    const choices = () => root.findAllByType(MenuRow).filter(button => ['Foto', 'File'].includes(button.props.label));
    expect(choices()).toHaveLength(0);
    const add = root.findAllByType(IconAction).find(button => button.props.label === 'Tambah lampiran')!;
    const send = root.findAllByType(IconAction).find(button => button.props.label === 'Kirim')!;
    expect(send.parent).toBe(add.parent);
    expect(add.parent?.children.at(-1)).toBe(send);
    await act(async () => add.props.onPress());
    expect(choices().map(button => button.props.label)).toEqual(['Foto', 'File']);
    await act(async () => add.props.onPress());
    expect(choices()).toHaveLength(0);
  } finally {
    if (app) await act(async () => app?.unmount());
  }
});

test('launch reuses an enabled pairing and does not reconnect an explicitly disconnected relay', async () => {
  const load = jest.mocked(relay.loadProfiles);
  const connect = jest.mocked(relay.connectProfile);
  const saved = {id: 'relay-1', name: 'VPS', host: 'relay.example', port: 7331, hasToken: true};
  load.mockResolvedValueOnce({profiles: [{...saved, autoReconnect: true}], lastProfileId: saved.id})
    .mockResolvedValueOnce({profiles: [{...saved, autoReconnect: false}], lastProfileId: saved.id});
  connect.mockResolvedValueOnce('jcode');

  let app: ReactTestRenderer.ReactTestRenderer | undefined;
  try {
    await act(async () => {
      app = ReactTestRenderer.create(<App />);
    });
    expect(connect).toHaveBeenCalledWith('relay-1');
    expect(app!.root.findByType(PromptInput).props.disabled).toBe(false);
    await act(async () => app!.unmount());
    app = undefined;
    connect.mockClear();

    await act(async () => {
      app = ReactTestRenderer.create(<App />);
    });
    expect(connect).not.toHaveBeenCalled();
    expect(app!.root.findByType(PromptInput).props.disabled).toBe(true);
  } finally {
    if (app) await act(async () => app?.unmount());
    connect.mockReset();
  }
});

test('tool activity keeps raw output hidden until its row is opened', async () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<ToolActivity reduceMotion messages={[
      {id: 'one', role: 'tool', content: 'Error: search limit exceeded',
        tool: {name: 'agentgrep', status: 'error'}},
      {id: 'two', role: 'tool', content: '',
        tool: {name: 'agentgrep', status: 'running'}},
    ]} />);
  });
  try {
    const rendered = () => JSON.stringify(tree.toJSON());
    expect(rendered()).toContain('1 berjalan · 1 gagal');
    expect(rendered()).not.toContain('search limit exceeded');
    const header = tree.root.findAllByProps({accessibilityLabel: 'Aktivitas tool, 1 berjalan · 1 gagal'})[0];
    await act(async () => header.props.onPress());
    expect(rendered()).not.toContain('search limit exceeded');
    await act(async () => tree.root.findAllByProps({accessibilityLabel: 'agentgrep, Gagal'})[0].props.onPress());
    expect(rendered()).toContain('search limit exceeded');
  } finally {
    await act(async () => tree.unmount());
  }
});

test('model picker creates a session, lists models, and waits for set_model acknowledgement', async () => {
  const load = jest.mocked(relay.loadProfiles);
  const connect = jest.mocked(relay.connectProfile);
  const listen = jest.mocked(relay.listen);
  const send = jest.mocked(relay.send);
  let deliver!: (frame: relay.Frame) => void;
  let sequence = 0;
  load.mockResolvedValueOnce({profiles: [{id: 'relay-1', name: 'VPS',
    host: 'relay.example', port: 7331, hasToken: true, autoReconnect: true}], lastProfileId: 'relay-1'});
  connect.mockResolvedValueOnce('jcode');
  listen.mockImplementationOnce(onFrame => {deliver = onFrame; return () => {};});
  send.mockImplementation(req => {
    const id = ++sequence;
    const written = Promise.resolve().then(() => {
      const replies: Record<string, relay.Frame> = {
        create_session: {ev: 'attached', session: {session_id: 'session-1', title: 'Chat baru'}},
        list_models: {ev: 'models', models: ['model-a', 'model-b', 'model-unavailable', 'model-unverified'], current: 'model-a'},
        get_runtime_info: {ev: 'runtime_info', model: 'model-a', provider: 'Provider A', routes: [
          {model: 'model-b', provider: 'Provider B', api_method: 'api', available: true},
          {model: 'model-unavailable', provider: 'Provider B', api_method: 'api', available: false},
        ]},
        set_model: {ev: 'ok'},
        rename_session: {ev: 'ok'},
        ping: {ev: 'pong'},
      };
      deliver({...replies[req], reply_to: id});
    });
    return {id, written};
  });
  let app: ReactTestRenderer.ReactTestRenderer | undefined;
  try {
    await act(async () => {app = ReactTestRenderer.create(<App />);});
    const button = app!.root.findAllByType(IconAction).find(item => item.props.label === 'Pilih model')!;
    await act(async () => button.props.onPress());
    expect(send).toHaveBeenCalledWith('list_models', {session_id: 'session-1'});
    const rows = app!.root.findAllByType(MenuRow);
    expect(rows.some(item => ['model-unavailable', 'model-unverified'].includes(item.props.label))).toBe(false);
    const next = rows.find(item => item.props.label === 'model-b')!;
    await act(async () => next.props.onPress());
    expect(send).toHaveBeenCalledWith('set_model', {session_id: 'session-1', model: 'model-b'});
    expect(app!.root.findAllByType(IconAction).some(item => item.props.label === 'Model, saat ini model-b')).toBe(true);
    const prompt = app!.root.findByType(PromptInput);
    const confirm = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    try {
      await act(async () => prompt.props.onChange('/rename Review mobile'));
      await act(async () => prompt.props.onSend());
      expect(send).not.toHaveBeenCalledWith('rename_session', expect.anything());
      await act(async () => confirm.mock.calls[0][2]?.[1]?.onPress?.());
      expect(send).toHaveBeenCalledWith('rename_session', {session_id: 'session-1', title: 'Review mobile'});
    } finally {
      confirm.mockRestore();
    }
  } finally {
    if (app) await act(async () => app?.unmount());
    send.mockReset();
    connect.mockReset();
  }
});

test('restores saved history and draft without resending a prompt on cold launch', async () => {
  const load = jest.mocked(relay.loadProfiles);
  const connect = jest.mocked(relay.connectProfile);
  const listen = jest.mocked(relay.listen);
  const send = jest.mocked(relay.send);
  const storage = jest.mocked(AsyncStorage.getItem);
  const session = {session_id: 'previous', title: 'Perbaiki build'};
  const profile = {id: 'relay-1', name: 'VPS', host: 'relay.example', port: 7331,
    hasToken: true, autoReconnect: true};
  load.mockResolvedValueOnce({profiles: [profile], lastProfileId: profile.id});
  connect.mockResolvedValueOnce('jcode');
  storage.mockImplementation(async key => {
    if (key === 'jcode.last-session.relay-1') return JSON.stringify(session);
    if (key === 'jcode.draft.relay-1.previous') return 'Draf tersimpan';
    return null;
  });
  let deliver!: (frame: relay.Frame) => void;
  let sequence = 0;
  listen.mockImplementationOnce(onFrame => {deliver = onFrame; return () => {};});
  send.mockImplementation(req => {
    const id = ++sequence;
    const replies: Record<string, relay.Frame> = {
      attach_session: {ev: 'attached', session},
      get_history: {ev: 'history', messages: [{role: 'assistant', content: 'Riwayat pulih'}]},
      ping: {ev: 'pong'},
    };
    return {id, written: Promise.resolve().then(() => {
      deliver({...replies[req], reply_to: id});
      if (req === 'attach_session') deliver({ev: 'session_status', session_id: session.session_id, status: 'running'});
    })};
  });
  let app: ReactTestRenderer.ReactTestRenderer | undefined;
  try {
    await act(async () => {app = ReactTestRenderer.create(<App />);});
    expect(send).toHaveBeenCalledWith('attach_session', {session_id: session.session_id});
    expect(send).toHaveBeenCalledWith('get_history', {session_id: session.session_id});
    expect(send).not.toHaveBeenCalledWith('prompt', expect.anything());
    expect(JSON.stringify(app!.toJSON())).toContain('Riwayat pulih');
    expect(JSON.stringify(app!.toJSON())).toContain('Draf tersimpan');
    expect(app!.root.findByType(PromptInput).props.busy).toBe(true);
  } finally {
    if (app) await act(async () => app?.unmount());
    storage.mockImplementation(async () => null);
    send.mockReset();
    connect.mockReset();
  }
});
