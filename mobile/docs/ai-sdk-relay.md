# AI SDK UI relay adapter

React Native tidak memakai `fetch` untuk chat karena relay yang sudah dipairing
berjalan lewat native Kotlin/TCP. `src/ai-sdk-transport.ts` menerapkan vocabulary
yang sama dengan AI SDK UI stream protocol sebagai adapter tipis:

- `text_delta` menjadi `text-delta`
- `tool_start` dan `tool_done` menjadi tool input/output
- `permission_request` menjadi approval request
- `turn_done` menjadi finish
- `error` menjadi error
- `encodeChatRequest` meneruskan session ID dan attachment base64
- `encodeStopRequest` meneruskan pembatalan ke jcode

`App.tsx` tetap memakai `relay.send` agar pairing, riwayat, streaming, approval,
dan izin jcode tidak berpindah ke client. Ini sengaja dependency-free dan
kompatibel dengan React Native CLI, sehingga tidak menambah server HTTP atau
mengubah instalasi relay. Tes `src/ai-sdk-transport.test.ts` memberi bukti
pemetaan event, send, dan stop. Tes E2E `tools/e2e_mock_test.py` tetap menjadi
verifikasi relay TCP yang paling dekat dengan relay asli.

Jalankan dari `mobile/`:

```sh
npm ci
npm run check
npm test -- --runInBand
```
