import { useCallback, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PWAInstallState {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isVivoBrowser: boolean;
  isInAppWebView: boolean;
  install: () => Promise<boolean>;
}

export function usePWAInstall(): PWAInstallState {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() =>
    Capacitor.isNativePlatform()
  );

  const envFlags = useMemo(() => {
    const isNativeApk =
      Capacitor.isNativePlatform() ||
      (typeof window !== 'undefined' &&
        Boolean(window.AndroidOSBridge?.isNativeBridgeAvailable?.()));
    if (typeof navigator === 'undefined') {
      return {
        isIOS: false,
        isAndroid: false,
        isVivoBrowser: false,
        isInAppWebView: false,
      };
    }
    const ua = navigator.userAgent || '';
    const isIOS =
      /iPad|iPhone|iPod/.test(ua) &&
      !(window as unknown as { MSStream?: unknown }).MSStream;
    const isAndroid = /Android/i.test(ua);
    const isVivoBrowser = /VivoBrowser/i.test(ua);
    const isInAppWebView =
      !isNativeApk &&
      /FBAN|FBAV|Instagram|WhatsApp|Line\/|Telegram|; wv\)/i.test(ua);
    return { isIOS, isAndroid, isVivoBrowser, isInAppWebView };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      Capacitor.isNativePlatform() ||
      Boolean(window.AndroidOSBridge?.isNativeBridgeAvailable?.())
    ) {
      setIsInstalled(true);
      return;
    }

    const standaloneMatch = window.matchMedia('(display-mode: standalone)');
    const checkStandalone = () => {
      const navStandalone = (
        window.navigator as unknown as { standalone?: boolean }
      ).standalone;
      if (standaloneMatch.matches || navStandalone === true) {
        setIsInstalled(true);
      }
    };
    checkStandalone();

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    standaloneMatch.addEventListener?.('change', checkStandalone);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
      standaloneMatch.removeEventListener?.('change', checkStandalone);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    ...envFlags,
    install,
  };
}
