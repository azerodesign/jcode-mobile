# jcode-mobile React Native preview

Android client written in React Native and TypeScript. The chat layout adapts
the Prompt Input, Chat, Message, Tool, and Confirmation patterns from
[shadcn AI Elements](https://ui.shadcn.com/docs/ai-elements) to native views.
The Android Kotlin module connects to the existing jcode TCP relay and stores
the relay token using Android Keystore.

Use **Coba demo** for an offline turn with a sample approval. For a live session,
choose **Koneksi** and enter the address, port, and token of a relay on your
private network. The app opens the chat first and exposes remote session history
through **Sesi**.

## Build

Use Node 22, JDK 17, and the Android SDK/NDK versions in `android/build.gradle`.

```sh
npm ci
npm run check
npm test -- --runInBand
cd android
./gradlew :app:assembleRelease
```

The GitHub Actions workflow uploads a standalone APK with the JS bundle inside.
Preview builds use the template debug key and the package
`com.azerostudio.jcodemobile.preview`, so the installed Compose app and its data
can coexist. The preview has its own pairing configuration.
