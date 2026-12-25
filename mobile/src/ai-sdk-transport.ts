import type {Frame} from './relay';

/**
 * Relay transport adapter for the AI SDK UI stream protocol.
 *
 * The relay remains the authority for sessions, tools, permissions and cancel.
 * This small dependency-free adapter lets a RN `useChat`-style controller use
 * the same message/event vocabulary without requiring fetch or an HTTP server.
 */
export type ChatStreamEvent =
  | {type: 'start'; sessionId?: string}
  | {type: 'text-delta'; id: string; delta: string}
  | {type: 'tool-input-start'; toolCallId: string; toolName?: string}
  | {type: 'tool-output-available'; toolCallId: string; output?: string}
  | {type: 'approval-requested'; requestId: string; description?: string; toolName?: string}
  | {type: 'error'; error: string}
  | {type: 'finish'; success: boolean};

export function frameToChatEvents(frame: Frame, textId = 'assistant:text'): ChatStreamEvent[] {
  switch (frame.ev) {
    case 'text_delta':
      return frame.text ? [{type: 'text-delta', id: textId, delta: frame.text}] : [];
    case 'tool_start':
      return frame.call_id ? [{type: 'tool-input-start', toolCallId: frame.call_id, toolName: frame.name}] : [];
    case 'tool_done':
      return frame.call_id ? [{type: 'tool-output-available', toolCallId: frame.call_id, output: frame.output}] : [];
    case 'permission_request':
      return frame.request_id ? [{type: 'approval-requested', requestId: frame.request_id,
        description: frame.description, toolName: frame.tool_name}] : [];
    case 'turn_done':
      return [{type: 'finish', success: frame.success !== false}];
    case 'error':
      return [{type: 'error', error: frame.description || 'Relay mengembalikan error.'}];
    default:
      return frame.ev === 'attached' || frame.ev === 'session_created'
        ? [{type: 'start', sessionId: frame.session_id}] : [];
  }
}

export function encodeChatRequest(sessionId: string, text: string, attachments: unknown[] = []) {
  return {req: 'send_message', session_id: sessionId, content: text, attachments};
}

export function encodeStopRequest(sessionId: string) {
  return {req: 'cancel', session_id: sessionId};
}
