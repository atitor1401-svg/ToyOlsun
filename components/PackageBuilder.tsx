import React, { useState, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, Modal, ScrollView, TextInput, TouchableOpacity, Pressable, Alert, Platform } from 'react-native';
import { Calendar } from 'react-native-calendars';
import * as Haptics from 'expo-haptics';
import Reanimated, { FadeInDown, FadeIn } from 'react-native-reanimated';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '@/constants/brand';
import { Button } from '@/components/ui/Button';
import { createRequest } from '@/lib/marketplace';
import { keyFor, type SendKey } from '@/lib/requestModel';

type Lang = 'az' | 'ru' | 'en';

const CATS: { id: string; emoji: string; az: string; ru: string; en: string }[] = [
  { id: 'venues', emoji: '🏛️', az: 'Məkan', ru: 'Площадка', en: 'Venue' },
  { id: 'dj', emoji: '🎧', az: 'DJ', ru: 'DJ', en: 'DJ' },
  { id: 'artists', emoji: '🎤', az: 'Müğənni', ru: 'Артист', en: 'Artist' },
  { id: 'media', emoji: '📸', az: 'Foto & Video', ru: 'Фото/Видео', en: 'Photo & Video' },
  { id: 'cars', emoji: '🚗', az: 'Avtomobil', ru: 'Авто', en: 'Car' },
  { id: 'wedding_dress', emoji: '👗', az: 'Gəlinlik', ru: 'Платье', en: 'Dress' },
  { id: 'flowers', emoji: '💐', az: 'Güllər', ru: 'Цветы', en: 'Flowers' },
  { id: 'decor', emoji: '✨', az: 'Dekor', ru: 'Декор', en: 'Decor' },
  { id: 'tourism', emoji: '✈️', az: 'Bal ayı', ru: 'Медовый месяц', en: 'Honeymoon' },
];

export const PACKAGE_CATS = CATS;
export const catMeta = (id: string) => CATS.find((c) => c.id === id);
export const catLabel = (id: string, lang: Lang) => { const c = CATS.find((x) => x.id === id); return c ? (c as any)[lang] : id; };
export const catEmoji = (id: string) => CATS.find((x) => x.id === id)?.emoji || '•';

const T = {
  az: { title: 'Öz paketini yığ', intro: 'İstədiyin xidmətləri seç, hər birinə maksimum büdcəni yaz — uyğun partnyorlar sənə təklif göndərəcək.', pick: 'Xidmətləri seç', max: 'Maks. büdcə (AZN)', date: 'Tədbir tarixi', pickDate: 'Tarix seç', note: 'Qeyd (istəyə bağlı)', notePh: 'Məs: 200 nəfər, axşam tədbiri...', total: 'Ümumi maksimum', send: 'Partnyorlara göndər', empty: 'Ən azı bir xidmət seç və büdcə yaz', done: 'Sorğun göndərildi!', doneSub: 'Uyğun partnyorlar təkliflərini göndərəcək. Statusu "Paketlərim"də izlə.', none: 'Təklif yoxdur', err: 'Xəta', errSub: 'Sorğu göndərilmədi, yenidən cəhd et.' },
  ru: { title: 'Собери свой пакет', intro: 'Выбери нужные услуги и укажи максимальный бюджет — подходящие партнёры пришлют предложения.', pick: 'Выбери услуги', max: 'Макс. бюджет (AZN)', date: 'Дата мероприятия', pickDate: 'Выбрать дату', note: 'Заметка (необязательно)', notePh: 'Напр.: 200 гостей, вечер...', total: 'Общий максимум', send: 'Отправить партнёрам', empty: 'Выбери хотя бы одну услугу и бюджет', done: 'Запрос отправлен!', doneSub: 'Подходящие партнёры пришлют предложения. Следи в «Мои пакеты».', none: 'Нет предложений', err: 'Ошибка', errSub: 'Запрос не отправлен, попробуйте снова.' },
  en: { title: 'Build your package', intro: 'Pick the services you want and set a max budget for each — matching partners will send you offers.', pick: 'Pick services', max: 'Max budget (AZN)', date: 'Event date', pickDate: 'Pick date', note: 'Note (optional)', notePh: 'E.g. 200 guests, evening...', total: 'Total maximum', send: 'Send to partners', empty: 'Pick at least one service and a budget', done: 'Request sent!', doneSub: 'Matching partners will send offers. Track it in “My packages”.', none: 'No offers', err: 'Error', errSub: 'Request not sent, please try again.' },
};

export default function PackageBuilder({ visible, onClose, lang, onCreated }: { visible: boolean; onClose: () => void; lang: Lang; onCreated?: () => void }) {
  const t = T[lang];
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<Record<string, string>>({}); // catId -> price string
  const [date, setDate] = useState('');
  const [showCal, setShowCal] = useState(false);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const sendKey = useRef<SendKey | null>(null);

  const total = useMemo(
    () => Object.values(selected).reduce((s, v) => s + (parseInt(v, 10) || 0), 0),
    [selected],
  );
  const count = Object.keys(selected).length;

  const toggle = (id: string) => {
    Haptics.selectionAsync();
    setSelected((prev) => {
      const next = { ...prev };
      if (id in next) delete next[id]; else next[id] = '';
      return next;
    });
  };

  const reset = () => { setSelected({}); setDate(''); setNote(''); sendKey.current = null; };

  const submit = async () => {
    if (submitting) return;
    const items = Object.entries(selected)
      .map(([category, v]) => ({ category, max_price: parseInt(v, 10) || 0 }))
      .filter((i) => i.max_price > 0);
    if (!items.length) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); Alert.alert(t.title, t.empty); return; }
    setSubmitting(true);
    try {
      const form = { event_date: date || null, note: note.trim() || null, items };
      sendKey.current = keyFor(sendKey.current, form);
      const { recipients } = await createRequest({ ...form, idempotencyKey: sendKey.current.key });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(t.done, recipients ? t.doneSub : t.none);
      reset();
      onCreated?.();
      onClose();
    } catch (e) {
      console.warn('Request not sent:', e);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert(t.err, t.errSub);
    } finally {
      setSubmitting(false);
    }
  };

  const prettyDate = date ? date.split('-').reverse().join('.') : '';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent={false}>
      <View style={styles.root}>
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t.title}</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Feather name="x" size={22} color={Colors.ink} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 24 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Text style={styles.intro}>{t.intro}</Text>

          <Text style={styles.section}>{t.pick}</Text>
          <View style={styles.grid}>
            {CATS.map((c, i) => {
              const on = c.id in selected;
              return (
                <Reanimated.View key={c.id} entering={FadeInDown.duration(320).delay(i * 35)} style={styles.cell}>
                  <Pressable onPress={() => toggle(c.id)} style={[styles.card, on && styles.cardOn]}>
                    <Text style={styles.emoji}>{c.emoji}</Text>
                    <Text style={[styles.cardLabel, on && styles.cardLabelOn]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{(c as any)[lang]}</Text>
                    {on && <View style={styles.check}><Feather name="check" size={12} color="#fff" /></View>}
                  </Pressable>
                </Reanimated.View>
              );
            })}
          </View>

          {count > 0 && (
            <Reanimated.View entering={FadeIn.duration(220)} style={styles.budgetBox}>
              <Text style={styles.section}>{t.max}</Text>
              {CATS.filter((c) => c.id in selected).map((c) => (
                <View key={c.id} style={styles.priceRow}>
                  <Text style={styles.priceEmoji}>{c.emoji}</Text>
                  <Text style={styles.priceLabel} numberOfLines={1}>{(c as any)[lang]}</Text>
                  <TextInput
                    style={styles.priceInput}
                    keyboardType="number-pad"
                    placeholder="0"
                    placeholderTextColor={Colors.textPlaceholder}
                    value={selected[c.id]}
                    onChangeText={(v) => setSelected((p) => ({ ...p, [c.id]: v.replace(/[^0-9]/g, '') }))}
                    maxLength={7}
                  />
                  <Text style={styles.azn}>AZN</Text>
                </View>
              ))}
            </Reanimated.View>
          )}

          <Text style={styles.section}>{t.date}</Text>
          <TouchableOpacity style={styles.dateBtn} onPress={() => { Haptics.selectionAsync(); setShowCal((s) => !s); }}>
            <Feather name="calendar" size={16} color={Colors.gold} />
            <Text style={[styles.dateText, !date && { color: Colors.textPlaceholder }]}>{date ? prettyDate : t.pickDate}</Text>
            <Feather name={showCal ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.textMuted} />
          </TouchableOpacity>
          {showCal && (
            <Reanimated.View entering={FadeIn.duration(200)} style={styles.calWrap}>
              <Calendar
                onDayPress={(d: any) => { setDate(d.dateString); setShowCal(false); Haptics.selectionAsync(); }}
                markedDates={date ? { [date]: { selected: true, selectedColor: Colors.gold } } : {}}
                minDate={new Date().toISOString().split('T')[0]}
                theme={{ todayTextColor: Colors.gold, arrowColor: Colors.ink, selectedDayBackgroundColor: Colors.gold } as any}
              />
            </Reanimated.View>
          )}

          <Text style={styles.section}>{t.note}</Text>
          <TextInput
            style={styles.note}
            placeholder={t.notePh}
            placeholderTextColor={Colors.textPlaceholder}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={300}
          />
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: insets.bottom + 14 }]}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>{t.total}</Text>
            <Text style={styles.totalValue}>{total.toLocaleString('en-US').replace(/,/g, ' ')} AZN</Text>
          </View>
          <Button label={t.send} variant="gold" fullWidth loading={submitting} disabled={submitting || total <= 0} onPress={submit} icon="send" />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.cream },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: Platform.OS === 'android' ? 18 : 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: Colors.border, backgroundColor: Colors.white },
  title: { fontSize: 20, fontWeight: '800', color: Colors.ink },
  closeBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: Colors.cream, alignItems: 'center', justifyContent: 'center' },
  intro: { fontSize: 13.5, lineHeight: 19, color: Colors.textSecondary, marginBottom: 18 },
  section: { fontSize: 13, fontWeight: '800', color: Colors.ink, marginBottom: 10, marginTop: 4, letterSpacing: 0.2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 },
  cell: { width: '33.333%', padding: 5 },
  card: { backgroundColor: Colors.white, borderRadius: 18, paddingVertical: 16, paddingHorizontal: 8, alignItems: 'center', borderWidth: 1.5, borderColor: Colors.border },
  cardOn: { borderColor: Colors.gold, backgroundColor: '#FBF6E8' },
  emoji: { fontSize: 28, marginBottom: 6 },
  cardLabel: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  cardLabelOn: { color: Colors.ink, fontWeight: '700' },
  check: { position: 'absolute', top: 7, right: 7, width: 20, height: 20, borderRadius: 10, backgroundColor: Colors.gold, alignItems: 'center', justifyContent: 'center' },
  budgetBox: { backgroundColor: Colors.white, borderRadius: 18, padding: 14, marginTop: 16, marginBottom: 4, borderWidth: 1, borderColor: Colors.border },
  priceRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7 },
  priceEmoji: { fontSize: 18, width: 26 },
  priceLabel: { flex: 1, fontSize: 14, color: Colors.ink, fontWeight: '600' },
  priceInput: { minWidth: 76, textAlign: 'right', fontSize: 16, fontWeight: '700', color: Colors.ink, backgroundColor: Colors.cream, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  azn: { fontSize: 12, fontWeight: '700', color: Colors.textMuted, marginLeft: 6 },
  dateBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.white, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, borderWidth: 1, borderColor: Colors.border },
  dateText: { flex: 1, fontSize: 14.5, fontWeight: '600', color: Colors.ink },
  calWrap: { marginTop: 8, borderRadius: 16, overflow: 'hidden', backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.border },
  note: { backgroundColor: Colors.white, borderRadius: 14, padding: 14, fontSize: 14, color: Colors.ink, minHeight: 72, textAlignVertical: 'top', borderWidth: 1, borderColor: Colors.border },
  footer: { padding: 16, paddingBottom: Platform.OS === 'ios' ? 28 : 16, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.white },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 },
  totalLabel: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary },
  totalValue: { fontSize: 20, fontWeight: '800', color: Colors.ink },
});
