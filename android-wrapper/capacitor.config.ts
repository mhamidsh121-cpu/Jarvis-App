// Capacitor configuration for packaging the Jarvis web/PWA app into a native Android APK
// Place this file at project root when initializing Capacitor: `npx cap init` -> `npx cap add android`
const config = {
  appId: 'com.jarvis.assistant',
  appName: 'Jarvis Assistant',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // Set to your deployed HTTPS backend URL when pointing the APK to your hosted Jarvis API server:
    // url: 'https://your-jarvis-server.example.com',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
