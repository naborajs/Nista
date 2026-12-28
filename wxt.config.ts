import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  manifest: {
    name: 'Nista — Instagram Privacy & Power Suite',
    short_name: 'Nista',
    description:
      'Local-first Ghost Mode (Stories, DMs, Typing, Reels watch history), Anti-Delete DM Vault, Scheduled DMs (/schedule), Story Studio, Max-Quality Carousel & Story Downloader, Reel Loop Guard & Multi-Account Switcher for Instagram Web.',
    version: '1.0.0',
    permissions: [
      'storage',
      'unlimitedStorage',
      'cookies',
      'declarativeNetRequest',
      'downloads',
      'alarms',
      'idle',
      'tabCapture',
    ],
    host_permissions: [
      'https://www.instagram.com/*',
      'https://i.instagram.com/*',
      'https://*.cdninstagram.com/*',
      'https://*.fbcdn.net/*',
    ],
    icons: {
      '16': 'icons/icon-16.png',
      '32': 'icons/icon-32.png',
      '48': 'icons/icon-48.png',
      '128': 'icons/icon-128.png',
    },
    action: {
      default_title: 'Nista',
      default_icon: {
        '16': 'icons/icon-16.png',
        '32': 'icons/icon-32.png',
        '48': 'icons/icon-48.png',
        '128': 'icons/icon-128.png',
      },
    },
    web_accessible_resources: [
      {
        resources: ['icons/*.png'],
        matches: ['https://www.instagram.com/*'],
      },
    ],
  },
});
