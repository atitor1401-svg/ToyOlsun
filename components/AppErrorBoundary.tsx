// The last line of defence: a screen that crashes while drawing reports the
// real error to Sentry and offers to start again, instead of closing the app.
// Plain styles and system fonts on purpose: nothing here may fail.
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Sentry from '@sentry/react-native';

type Props = { children: React.ReactNode };

export default class AppErrorBoundary extends React.Component<Props, { failed: boolean; attempt: number }> {
    state = { failed: false, attempt: 0 };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        console.error('Screen crashed:', error);
        Sentry.captureException(error, { extra: { componentStack: info.componentStack } });
    }

    render() {
        if (!this.state.failed) return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
        return (
            <View style={styles.root}>
                <Text style={styles.title}>Xəta baş verdi. Yenidən cəhd edin.</Text>
                <TouchableOpacity style={styles.button} onPress={() => this.setState(s => ({ failed: false, attempt: s.attempt + 1 }))}>
                    <Text style={styles.buttonText}>Yenidən cəhd et</Text>
                </TouchableOpacity>
            </View>
        );
    }
}

const styles = StyleSheet.create({
    root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: '#F7F3EE' },
    title: { fontSize: 16, color: '#2C2623', textAlign: 'center', marginBottom: 20 },
    button: { backgroundColor: '#2C2623', paddingVertical: 12, paddingHorizontal: 28, borderRadius: 999 },
    buttonText: { color: '#D4AF37', fontSize: 14, fontWeight: '700' },
});
