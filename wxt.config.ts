import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  manifest: {
    name: 'Nista — Instagram Ghost Mode, Vault & Downloader',
    short_name: 'Nista',
    description:
      'Open-source local-first Instagram Web extension: Ghost Mode (anonymous Stories, DMs, Typing, Reels history), Anti-Delete DM Vault, Auto-Save MP4 Stories, Story Looping, Single-Folder Bulk Downloader, Screen-Share Blur Mode, Scheduled DMs & Multi-Account Switcher.',
    version: '1.1.0',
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
