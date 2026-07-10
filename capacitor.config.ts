import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'game.minifactory.app',
  appName: 'Mini Factory',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  plugins: { Haptics: {} }
}

export default config
