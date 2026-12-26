import {NativeEventEmitter, NativeModules} from 'react-native';

type Fields = Record<string, unknown>;
export type Session = {session_id: string; title?: string; working_dir?: string};
export type Frame = {
  ev: string;
  reply_to?: number;
  session_id?: string;
  capabilities?: string[];
  current?: string;
  model?: string;
  models?: string[];
  paths?: string[];
  message?: string;
  sessions?: Session[];
  session?: Session;
  messages?: {role: string; content: string}[];
  text?: string;
  description?: string;
  name?: string;
  tool_name?: string;
  request_id?: string;
  call_id?: string;
  output?: string;
  path?: string;
  artifact?: {name?: string; path?: string; content?: string; kind?: string};
  success?: boolean;
  is_error?: boolean;
};

const native = NativeModules.JcodeRelay;
export const loadPairing = (): Promise<{host: string; port: string; hasToken: boolean; autoReconnect?: boolean}> =>
  native.loadPairing();
export const connect = (host: string, port: number, token: string, reuse: boolean): Promise<string> =>
  native.connect(host, port, token, reuse);
export const disconnect = () => native.disconnect();
export const setAutoReconnect = (enabled: boolean) => native.setAutoReconnect(enabled);
export const readFileBase64 = (uri: string): Promise<string> => native.readFileBase64(uri);

let requestId = 1;
export function listen(onFrame: (frame: Frame) => void, onClose: (message: string) => void) {
  const emitter = new NativeEventEmitter(native);
  const frame = emitter.addListener('jcodeFrame', (line: string) => {
    let parsed: Frame;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof parsed?.ev === 'string') onFrame(parsed);
  });
  const close = emitter.addListener('jcodeClosed', onClose);
  return () => {
    frame.remove();
    close.remove();
  };
}

export function send(req: string, fields: Fields = {}) {
  const id = ++requestId;
  const written: Promise<void> = native.send(JSON.stringify({v: 1, id, req, ...fields}));
  return {id, written};
}
