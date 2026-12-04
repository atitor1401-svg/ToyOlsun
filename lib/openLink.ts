// Opens a web, phone or WhatsApp link. A phone without a matching app must not
// cause an unhandled error.
import { Linking } from 'react-native';

export function openLink(url: string): Promise<void> {
    return Linking.openURL(url).then(() => {}, (e: unknown) => console.warn('Link not opened:', e));
}
