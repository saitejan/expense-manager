import { useState, useEffect, useCallback } from 'react';

interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type Platform = 'ios' | 'android' | 'windows' | 'mac' | 'other';

interface UsePWAInstallReturn {
    platform: Platform;
    isInstallable: boolean;
    isInstalled: boolean;
    isDismissed: boolean;
    showPrompt: boolean;
    handleInstall: () => Promise<void>;
    handleDismiss: () => void;
}

const DISMISS_KEY = 'pwa-install-dismissed';
const DISMISS_DURATION = 7 * 24 * 60 * 60 * 1000; // 7 days in milliseconds

const isStandalone = (): boolean =>
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true; // iOS Safari

const detectPlatform = (): Platform => {
    const userAgent = navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod/.test(userAgent)) return 'ios';
    if (/android/.test(userAgent)) return 'android';
    if (/windows/.test(userAgent)) return 'windows';
    if (/mac/.test(userAgent)) return 'mac';
    return 'other';
};

/** True for 7 days after the user closed the prompt */
const wasDismissed = (): boolean => {
    try {
        const { timestamp } = JSON.parse(localStorage.getItem(DISMISS_KEY) || '{}');
        return Date.now() - timestamp < DISMISS_DURATION;
    } catch {
        return false;
    }
};

export const usePWAInstall = (): UsePWAInstallReturn => {
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
    const [platform] = useState<Platform>(detectPlatform);
    const [isInstalled, setIsInstalled] = useState(isStandalone);
    const [isDismissed, setIsDismissed] = useState(wasDismissed);

    // Listen for beforeinstallprompt event (Chrome, Edge, Samsung Internet)
    useEffect(() => {
        const handleBeforeInstallPrompt = (e: Event) => {
            e.preventDefault();
            setDeferredPrompt(e as BeforeInstallPromptEvent);
        };

        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

        // Check if app was installed
        const handleAppInstalled = () => {
            setIsInstalled(true);
            setDeferredPrompt(null);
        };

        window.addEventListener('appinstalled', handleAppInstalled);

        return () => {
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
            window.removeEventListener('appinstalled', handleAppInstalled);
        };
    }, []);

    // Handle install button click
    const handleInstall = useCallback(async () => {
        if (!deferredPrompt) {
            return;
        }

        try {
            await deferredPrompt.prompt();
            const choiceResult = await deferredPrompt.userChoice;

            if (choiceResult.outcome === 'accepted') {
                console.log('User accepted the install prompt');
                setIsInstalled(true);
            } else {
                console.log('User dismissed the install prompt');
            }

            setDeferredPrompt(null);
        } catch (error) {
            console.error('Error during install prompt:', error);
        }
    }, [deferredPrompt]);

    // Handle dismiss button click
    const handleDismiss = useCallback(() => {
        const dismissData = {
            timestamp: Date.now(),
        };
        localStorage.setItem(DISMISS_KEY, JSON.stringify(dismissData));
        setIsDismissed(true);
    }, []);

    // Determine if we should show the prompt
    const isInstallable = platform === 'ios' || !!deferredPrompt;
    const showPrompt = !isInstalled && !isDismissed && isInstallable;

    return {
        platform,
        isInstallable,
        isInstalled,
        isDismissed,
        showPrompt,
        handleInstall,
        handleDismiss,
    };
};
