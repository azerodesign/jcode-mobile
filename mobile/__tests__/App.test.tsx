import React from 'react';
import ReactTestRenderer, {act} from 'react-test-renderer';
import App from '../App';
import {Action, PromptInput} from '../src/chat-elements';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('../src/relay', () => ({
  listen: () => () => {},
  loadPairing: async () => ({host: '', port: '7331', hasToken: false}),
  disconnect: () => {},
}));

test('chat opens with a prompt and supports a local streaming review', async () => {
  jest.useFakeTimers();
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
    await act(async () => jest.advanceTimersByTime(1100));
    expect(action('Izinkan sekali')).toBeDefined();
    await act(async () => action('Izinkan sekali')?.props.onPress());
    expect(prompt().props.busy).toBe(false);
    expect(action('Izinkan sekali')).toBeUndefined();
  } finally {
    if (app) await act(async () => app.unmount());
    jest.useRealTimers();
  }
});
