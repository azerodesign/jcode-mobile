import type {HostCommand} from './composer-context';
import {NativeEventEmitter, NativeModules} from 'react-native';

type Fields = Record<string, unknown>;
export type Session = {session_id: string; title?: string; working_dir?: string};
export type Frame = {
  ev: string;
  reply_to?: number;
  session_id?: string;
  capabilities?: string[];
  commands?: HostCommand[];
  repo?: string | null;
  account?: string | null;
  repos?: string[];
  has_more?: boolean;
  unavailable?: boolean;
  current?: string;
  model?: string;
  models?: string[];
  paths?: string[];
  message?: string;
  code?: string;
  status?: string;
  provider?: string;
  routes?: {model: string; provider: string; api_method: string; available: boolean}[];
  title?: string;
  display_title?: string;
  tools?: {name?: string}[];
  state?: unknown;
  sessions?: Session[];
  session?: Session;
  messages?: {role: string; content: string; tool?: {id: string; name: string}}[];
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
export type RelayProfile = {id: string; name: string; host: string; port: number; autoReconnect: boolean; hasToken: boolean};
export type RelayProfiles = {profiles: RelayProfile[]; lastProfileId: string | null};
export const loadProfiles = (): Promise<RelayProfiles> => native.loadProfiles();
export const saveProfile = (id: string | null, name: string, host: string, port: number,
  autoReconnect: boolean, token: string): Promise<string> =>
  native.saveProfile(id, name, host, port, autoReconnect, token);
export const connectProfile = (id: string): Promise<string> => native.connectProfile(id);
export const deleteProfile = (id: string): Promise<void> => native.deleteProfile(id);
export const disableReconnect = (id: string): Promise<void> => native.disableReconnect(id);
export const disconnect = () => native.disconnect();
export const copyText = (text: string): Promise<void> => native.copyText(text);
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
