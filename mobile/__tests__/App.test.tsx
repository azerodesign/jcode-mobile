import React from 'react';
import {TextInput} from 'react-native';
import ReactTestRenderer, {act} from 'react-test-renderer';
import App from '../App';
import * as relay from '../src/relay';
import {Action, IconAction, PromptInput} from '../src/chat-elements';

jest.setTimeout(15000);

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('react-native-image-picker', () => ({launchImageLibrary: jest.fn()}));

jest.mock('@react-native-documents/picker', () => ({pick: jest.fn()}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {View: 'Animated.View'},
  useSharedValue: (value: number) => ({value}),
  useAnimatedStyle: (factory: () => unknown) => factory(),
  withTiming: (value: number) => value,
}));

jest.mock('../src/relay', () => ({
  listen: () => () => {},
  loadPairing: async () => ({host: '', port: '7331', hasToken: false}),
  disconnect: () => {},
  connect: jest.fn(),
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
  const connect = jest.mocked(relay.connect);
  connect.mockRejectedValueOnce(new Error('Token ditolak relay.')).mockResolvedValueOnce('jcode');
  let app!: ReactTestRenderer.ReactTestRenderer;
  try {
    await act(async () => {
      app = ReactTestRenderer.create(<App />);
    });
    const action = (label: string) => app.root.findAllByType(Action).find(button => button.props.label === label)!;
    const connection = app.root.findAllByType(IconAction).find(button => button.props.label === 'Pengaturan')!;
    await act(async () => connection.props.onPress());
    await act(async () => action('Pengaturan koneksi relay').props.onPress());
    const input = (label: string) => app.root.findAllByType(TextInput)
      .find(field => field.props.accessibilityLabel === label)!;
    await act(async () => input('Alamat relay').props.onChangeText('relay.example'));
    await act(async () => input('Token relay').props.onChangeText('wrong'));
    await act(async () => action('Hubungkan').props.onPress());
    expect(JSON.stringify(app.toJSON())).toContain('Token ditolak relay.');
    await act(async () => input('Token relay').props.onChangeText('correct'));
    await act(async () => action('Hubungkan').props.onPress());
    expect(connect).toHaveBeenLastCalledWith('relay.example', 7331, 'correct', false);
    expect(app.root.findByType(PromptInput).props.disabled).toBe(false);
  } finally {
    if (app) await act(async () => app.unmount());
    connect.mockReset();
  }
});
