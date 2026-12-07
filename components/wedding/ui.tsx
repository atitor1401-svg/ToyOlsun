// Small shared building blocks for Mənim Toyum screens.
import React from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, F, shadow } from './theme';

export type IconName = keyof typeof Ionicons.glyphMap;

export const initials = (name: string) =>
    name.trim().split(/\s+/).map(p => p[0] || '').join('').slice(0, 2).toUpperCase();

export function Avatar({ name, color, size = 38 }: { name: string; color: string; size?: number }) {
    return (
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color + '22', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: F.bodySemi, fontSize: size * 0.36, color }}>{initials(name)}</Text>
        </View>
    );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[] }) {
    return <View style={[ui.card, style]}>{children}</View>;
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
    return (
        <View style={ui.sectionRow}>
            <Text style={ui.section}>{children}</Text>
            {action}
        </View>
    );
}

export function GoldButton({ label, icon, onPress, style, outline }: { label: string; icon?: IconName; onPress: () => void; style?: ViewStyle; outline?: boolean }) {
    return (
        <Pressable onPress={onPress} style={({ pressed }) => [outline ? ui.btnOutline : ui.btn, pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] }, style]}>
            {icon ? <Ionicons name={icon} size={18} color={outline ? C.ink : '#fff'} /> : null}
            <Text style={outline ? ui.btnOutlineTxt : ui.btnTxt}>{label}</Text>
        </Pressable>
    );
}

export function Chip({ label, active, onPress, color, count }: { label: string; active?: boolean; onPress?: () => void; color?: string; count?: number }) {
    return (
        <Pressable onPress={onPress} style={[ui.chip, active && { backgroundColor: color || C.ink, borderColor: color || C.ink }]}>
            <Text style={[ui.chipTxt, active && { color: '#fff' }]}>{label}</Text>
            {count != null ? <Text style={[ui.chipCount, active && { color: '#fff' }]}>{count}</Text> : null}
        </Pressable>
    );
}

export function Field({ label, ...rest }: { label: string } & TextInputProps) {
    return (
        <View style={{ marginBottom: 14 }}>
            <Text style={ui.label}>{label}</Text>
            <TextInput placeholderTextColor={C.muted} style={ui.input} {...rest} />
        </View>
    );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
    return (
        <View style={ui.seg}>
            {options.map(o => (
                <Pressable key={o.key} onPress={() => onChange(o.key)} style={[ui.segItem, value === o.key && ui.segOn]}>
                    <Text style={[ui.segTxt, value === o.key && { color: C.ink, fontFamily: F.bodySemi }]} numberOfLines={1}>{o.label}</Text>
                </Pressable>
            ))}
        </View>
    );
}

export function Stepper({ value, onChange, min = 0, max = 9 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
    return (
        <View style={ui.stepper}>
            <Pressable onPress={() => onChange(Math.max(min, value - 1))} style={ui.stepBtn} hitSlop={6}><Ionicons name="remove" size={18} color={C.ink} /></Pressable>
            <Text style={ui.stepVal}>{value}</Text>
            <Pressable onPress={() => onChange(Math.min(max, value + 1))} style={ui.stepBtn} hitSlop={6}><Ionicons name="add" size={18} color={C.ink} /></Pressable>
        </View>
    );
}

/** Bottom sheet built on Modal (works the same on iOS and Android). */
export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={ui.sheetWrap}>
                <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
                <View style={ui.sheet}>
                    <View style={ui.grab} />
                    <View style={ui.sheetHead}>
                        <Text style={ui.sheetTitle}>{title}</Text>
                        <Pressable onPress={onClose} hitSlop={10} style={ui.close}><Ionicons name="close" size={20} color={C.ink} /></Pressable>
                    </View>
                    {children}
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

export const ui = StyleSheet.create({
    card: { backgroundColor: C.card, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: C.line, ...shadow(1) },
    sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
    section: { fontFamily: F.displaySemi, fontSize: 22, color: C.ink },
    btn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: C.ink, borderRadius: 16, paddingVertical: 15, paddingHorizontal: 18 },
    btnTxt: { color: '#fff', fontFamily: F.bodySemi, fontSize: 15 },
    btnOutline: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 18, borderWidth: 1, borderColor: C.line },
    btnOutlineTxt: { color: C.ink, fontFamily: F.bodySemi, fontSize: 15 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
    chipTxt: { fontFamily: F.bodyMedium, fontSize: 13, color: C.ink },
    chipCount: { fontFamily: F.bodySemi, fontSize: 12, color: C.muted },
    label: { fontFamily: F.bodyMedium, fontSize: 12, color: C.muted, marginBottom: 6, letterSpacing: 0.3 },
    input: { height: 48, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, color: C.ink, backgroundColor: C.card, fontFamily: F.body, fontSize: 15 },
    seg: { flexDirection: 'row', backgroundColor: '#F1ECE4', borderRadius: 14, padding: 3 },
    segItem: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 11 },
    segOn: { backgroundColor: C.card, ...shadow(1) },
    segTxt: { fontFamily: F.bodyMedium, fontSize: 13, color: C.muted },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    stepBtn: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
    stepVal: { fontFamily: F.bodySemi, fontSize: 17, color: C.ink, minWidth: 20, textAlign: 'center' },
    sheetWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(28,20,12,0.45)' },
    sheet: { backgroundColor: C.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingBottom: 34, paddingTop: 8, maxHeight: '88%' },
    grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#DDD3C6', marginBottom: 8 },
    sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
    sheetTitle: { fontFamily: F.displaySemi, fontSize: 24, color: C.ink },
    close: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
});
