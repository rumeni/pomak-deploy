import type { CapacitorConfig } from '@capacitor/cli'

// Za razvoj (APK koji priča sa backend-om na računaru preko http) pokreni sa CAP_DEV=1.
// Produkcijski API je na https, pa mešani sadržaj tada nije dozvoljen.
const dev = process.env.CAP_DEV === '1'

const config: CapacitorConfig = {
  appId: 'rs.pomak.app',
  appName: 'POMAK',
  webDir: 'dist',
  android: {
    allowMixedContent: dev,
  },
  server: {
    cleartext: dev,
  },
  plugins: {
    // Show incoming push notifications while the app is in the foreground too.
    PushNotifications: { presentationOptions: ['alert'] },
    // Only Google sign-in: the other providers' SDKs (and Facebook's advertising ID permission) stay out of the APK.
    SocialLogin: {
      providers: { google: true, facebook: false, apple: false, twitter: false },
      logLevel: 1,
    },
  },
}

export default config
