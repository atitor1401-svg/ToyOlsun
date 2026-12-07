// Mənim Toyum — PROTOTYPE route. Open in Expo Go via  exp://<your-ip>:8081/--/wedding-studio
// Not linked from anywhere in the app yet, so it cannot affect existing screens.
import React from 'react';
import { Stack, useRouter } from 'expo-router';
import WeddingStudio from '@/components/wedding/WeddingStudio';

export default function WeddingStudioScreen() {
    const router = useRouter();
    return (
        <>
            <Stack.Screen options={{ headerShown: false }} />
            <WeddingStudio onClose={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        </>
    );
}
