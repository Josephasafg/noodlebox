import type { CapacitorConfig } from '@capacitor/cli'

/**
 * The iPhone app is the website's own build, bundled inside it (`npm run
 * app:sync`) and served from capacitor://localhost. `appId` is the App Store
 * bundle id: it cannot change once a build has been uploaded.
 */
const config: CapacitorConfig = {
  appId: 'com.josephasafg.noodlebox',
  appName: 'noodlebox',
  webDir: 'dist',
}

export default config
