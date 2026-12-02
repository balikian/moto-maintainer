'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { AppPlatform } from '@/lib/feedbackNote';

const noChanges = () => () => {};

function platformNow(): AppPlatform {
  const platform = Capacitor.getPlatform();
  return platform === 'ios' || platform === 'android' ? platform : 'web';
}

/**
 * Which SwingArm this is: the iPhone app, the Android app or the website ('web' while
 * the server renders, so the page hydrates cleanly), and the app's version once known.
 */
export function useAppPlatform(): { platform: AppPlatform; appVersion: string | null } {
  const platform = useSyncExternalStore(noChanges, platformNow, () => 'web' as const);
  const [appVersion, setAppVersion] = useState<string | null>(null);

  useEffect(() => {
    if (platform === 'web') return;
    let current = true;
    App.getInfo()
      .then((info) => {
        if (current) setAppVersion(info.version);
      })
      .catch(() => {
        // The version only helps a feedback email; carry on without it.
      });
    return () => {
      current = false;
    };
  }, [platform]);

  return { platform, appVersion };
}
