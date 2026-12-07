// Mənim Toyum — look & feel (Toy Olsun brand: warm ivory, gold, deep ink).
import { Platform } from 'react-native';
import { Type } from '@/lib/typography';

export const C = {
    bg: '#FAF7F2',
    card: '#FFFFFF',
    ink: '#2C2623',
    ink2: '#5C5047',
    muted: '#8A7E75',
    line: '#EFE8DD',
    gold: '#C9A24A',
    goldBright: '#D4AF37',
    goldSoft: '#F7EDD3',
    goldFaint: '#FCF7EA',
    floor: '#F4EEE5',
    green: '#3E8E5E',
    greenSoft: '#E5F2EA',
    red: '#C0493B',
    redSoft: '#FBE7E4',
    blue: '#3B6EA8',
    amber: '#C88A1E',
    rose: '#C2667A',
};

export const F = Type;

export const shadow = (level: 1 | 2 | 3 = 1) =>
    Platform.select({
        ios: { shadowColor: '#3A2A14', shadowOpacity: 0.06 + level * 0.03, shadowRadius: 4 + level * 4, shadowOffset: { width: 0, height: level * 2 } },
        default: { elevation: level * 2 },
    });

export const STATUS_COLOR = {
    invited: { fg: '#6F6359', bg: '#F1ECE6' },
    pending: { fg: C.amber, bg: '#FBF0DC' },
    confirmed: { fg: C.green, bg: C.greenSoft },
    declined: { fg: C.red, bg: C.redSoft },
    arrived: { fg: C.blue, bg: '#E4EDF7' },
} as const;

export const SIDE_COLOR = { groom: C.blue, bride: C.rose, common: C.gold } as const;
