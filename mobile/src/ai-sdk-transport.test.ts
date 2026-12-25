import {encodeChatRequest, encodeStopRequest, frameToChatEvents} from './ai-sdk-transport';

test('maps relay streaming, tool, approval and completion events', () => {
  expect(frameToChatEvents({ev: 'text_delta', text: 'hi'})).toEqual([
    {type: 'text-delta', id: 'assistant:text', delta: 'hi'},
  ]);
  expect(frameToChatEvents({ev: 'tool_start', call_id: 'c1', name: 'edit'})).toEqual([
    {type: 'tool-input-start', toolCallId: 'c1', toolName: 'edit'},
  ]);
  expect(frameToChatEvents({ev: 'permission_request', request_id: 'p1', tool_name: 'edit', description: 'diff'})).toEqual([
    {type: 'approval-requested', requestId: 'p1', toolName: 'edit', description: 'diff'},
  ]);
  expect(frameToChatEvents({ev: 'turn_done', success: true})).toEqual([{type: 'finish', success: true}]);
});

test('encodes relay send and stop requests', () => {
  expect(encodeChatRequest('s1', 'hello', [{name: 'a.txt'}])).toEqual({
    req: 'send_message', session_id: 's1', content: 'hello', attachments: [{name: 'a.txt'}],
  });
  expect(encodeStopRequest('s1')).toEqual({req: 'cancel', session_id: 's1'});
});
