import React, { useState, useEffect, useCallback } from 'react';
import {
    StyleSheet, Text, View, TextInput, TouchableOpacity,
    ScrollView, Modal, Platform, ActivityIndicator,
    KeyboardAvoidingView, Alert, 
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { metaEvents } from '@/lib/metaEvents';
import { supabase } from '../../lib/supabase';
import { useAuth } from '@/lib/auth/AuthProvider';
import { reviewsResource } from '@/lib/catalog';
import { useOnForeground } from '@/lib/useOnForeground';
import { syncPushToken, sendLocalTestNotification, getNotificationPermissionStatus } from '../../lib/notifications';
import type { PortalTarget } from '@/lib/pushRoute';
import { AdBanner } from '@/components/AdBanner';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Feather } from '@expo/vector-icons';
import { getAppleCodeForDeletion, signOutGoogle } from '@/lib/socialAuth';
import SocialSignIn from '@/components/auth/SocialSignIn';
import ConversationList from '@/components/chat/ConversationList';
import { CHAT_TEXT } from '@/components/chat/chatText';
import { useUnreadCount } from '@/lib/chat';
import { MAX_REVIEW_PHOTOS, pickAndUploadReviewPhotos } from '@/lib/reviewPhotos';
import { Image } from 'expo-image';
import ThumbImage from '@/components/ThumbImage';
import { Colors as Brand } from '@/constants/brand';
import PackageBuilder, { catLabel, catEmoji } from '@/components/PackageBuilder';
import { getMyRequests, acceptOffer, deleteRequest, subscribeToRequests, type MyRequest } from '@/lib/marketplace';
import type { Language } from './index';

import { premiumStyles } from '@/lib/typography';
import { scaled } from '@/lib/responsive';
import AuthHero from '@/components/ui/AuthHero';
import { openLink } from '@/lib/openLink';
// ---------- Simple client-side profanity filter ----------
// The list is intentionally kept empty here; the user will supply the actual words.
const BANNED_WORDS: string[] = [
    // TODO: istifadəçi söyüş siyahısını buraya əlavə edəcək
];

const containsBannedWords = (text: string): boolean => {
    if (BANNED_WORDS.length === 0) return false;
    const lowerText = text.toLowerCase();
    return BANNED_WORDS.some(word => lowerText.includes(word.toLowerCase()));
};

const CUSTOMER_TEXT = {
    az: {
        login: 'Daxil ol', signup: 'Qeydiyyatdan keç', email: 'Email', password: 'Şifrə',
        loginBtn: 'DAXİL OL', signupBtn: 'QEYDİYYATDAN KEÇ',
        fullName: 'Ad Soyad', fullNamePh: 'Adınızı və soyadınızı yazın',
        phone: 'Telefon', phonePh: '+994 XX XXX XX XX',
        myOrders: 'Müraciətlərim', logout: 'Çıxış', accountSettings: 'Hesab Ayarları',
        notifEnable: 'Bildirişləri aktivləşdir', notifGranted: 'Bildirişlər aktivdir ✅', notifDenied: 'İcazə verilmədi. Telefon ayarlarından aktivləşdirin.',
        noOrders: 'Hələ heç bir müraciətiniz yoxdur',
        noOrdersSub: 'Kataloqdan bir xidmət seçib sifariş verdikdə, burada görünəcək',
        orderNew: 'Gözləyir', orderContacted: 'Əlaqə saxlanıldı', orderCancelled: 'Ləğv edildi',
        orderGuests: 'qonaq', orderCancel: 'Sifarişi Ləğv Et', orderCancelConfirmTitle: 'Ləğv edilsin?',
        orderCancelConfirmMsg: 'Bu sifarişi ləğv etmək istədiyinizə əminsiniz?',
        orderCancelYes: 'Bəli, ləğv et', orderCancelNo: 'Xeyr',
        emailInvalid: 'Düzgün email daxil edin', passwordShort: 'Şifrə ən azı 6 simvol olmalıdır',
        nameRequired: 'Ad Soyad daxil edin', authError: 'Xəta baş verdi. Yenidən cəhd edin.',
        privacyAgreePrefix: 'Şəxsi məlumatlarımın işlənməsinə razıyam.', privacyPolicyLink: 'Məxfilik Siyasəti',
        privacyRequired: 'Davam etmək üçün Məxfilik Siyasətini qəbul edin',
        confirmSignupTitle: 'Emaili Təsdiqləyin', confirmSignupDesc: 'Email ünvanınıza göndərilən 6 rəqəmli kodu daxil edin.',
        confirmBtn: 'TƏSDİQLƏ', otpCode: 'Təsdiq Kodu', otpRequired: 'Kodu daxil edin',
        forgotPasswordLink: 'Şifrəni unutmusunuz?', forgotPasswordTitle: 'Şifrəni Bərpa Et',
        forgotPasswordDesc: 'Email ünvanınızı daxil edin, sizə təsdiq kodu göndərəcəyik.',
        sendResetCode: 'KOD GÖNDƏR', resetCodeSent: 'Kod email ünvanınıza göndərildi. Aşağıya daxil edin.',
        newPassword: 'Yeni Şifrə', resetPasswordBtn: 'ŞİFRƏNİ YENİLƏ', backToLogin: '‹ Girişə qayıt',
        deleteAccount: 'Hesabı Sil', deleteAccountDesc: 'Hesabınızı, müraciətlərinizi və rəylərinizi həmişəlik silər.',
        deleteAccountConfirmMsg: 'Hesabınızı silmək istədiyinizə əminsiniz? Bu geri qaytarıla bilməz.',
        deletePwPrompt: 'Təsdiq üçün parolunuzu daxil edin', deletePwWrong: 'Parol yanlışdır',
        deleteConfirmYes: 'Bəli, sil', deleteConfirmNo: 'Xeyr', cancel: 'Ləğv et',
        logoutConfirmTitle: 'Çıxış', logoutConfirmMsg: 'Hesabdan çıxmaq istədiyinizə əminsiniz?',
        logoutYes: 'Çıx', logoutNo: 'Ləğv et',
        writeReview: 'Rəy Yaz', reviewPlaceholder: 'Fikrinizi bölüşün...', reviewSubmit: 'GÖNDƏR',
        reviewDelete: 'Sil', reviewDeleteConfirm: 'Bu rəyi silmək istədiyinizə əminsiniz?',
        reviewBanned: 'Rəyinizdə uyğunsuz söz aşkarlandı, zəhmət olmasa düzəldin.',
        noReviews: 'Hələ heç bir rəy yoxdur. İlk rəyi siz yazın!',
        loginRequiredForReview: 'Rəy yazmaq üçün daxil olun',
    },
    ru: {
        login: 'Войти', signup: 'Регистрация', email: 'Email', password: 'Пароль',
        loginBtn: 'ВОЙТИ', signupBtn: 'ЗАРЕГИСТРИРОВАТЬСЯ',
        fullName: 'Имя Фамилия', fullNamePh: 'Введите имя и фамилию',
        phone: 'Телефон', phonePh: '+994 XX XXX XX XX',
        myOrders: 'Мои заявки', logout: 'Выйти', accountSettings: 'Настройки аккаунта',
        notifEnable: 'Включить уведомления', notifGranted: 'Уведомления включены ✅', notifDenied: 'Доступ не предоставлен. Включите в настройках телефона.',
        noOrders: 'У вас пока нет заявок',
        noOrdersSub: 'Когда вы выберете услугу и оформите заказ, он появится здесь',
        orderNew: 'Ожидает', orderContacted: 'Связались', orderCancelled: 'Отменено',
        orderGuests: 'гостей', orderCancel: 'Отменить заказ', orderCancelConfirmTitle: 'Отменить?',
        orderCancelConfirmMsg: 'Вы уверены, что хотите отменить этот заказ?',
        orderCancelYes: 'Да, отменить', orderCancelNo: 'Нет',
        emailInvalid: 'Введите корректный email', passwordShort: 'Пароль должен быть не менее 6 символов',
        nameRequired: 'Введите имя и фамилию', authError: 'Произошла ошибка. Попробуйте снова.',
        privacyAgreePrefix: 'Я согласен(на) на обработку персональных данных.', privacyPolicyLink: 'Политика конфиденциальности',
        privacyRequired: 'Для продолжения примите Политику конфиденциальности',
        confirmSignupTitle: 'Подтвердите Email', confirmSignupDesc: 'Введите 6-значный код, отправленный на ваш email.',
        confirmBtn: 'ПОДТВЕРДИТЬ', otpCode: 'Код подтверждения', otpRequired: 'Введите код',
        forgotPasswordLink: 'Забыли пароль?', forgotPasswordTitle: 'Восстановление пароля',
        forgotPasswordDesc: 'Введите email, мы отправим вам код подтверждения.',
        sendResetCode: 'ОТПРАВИТЬ КОД', resetCodeSent: 'Код отправлен на ваш email. Введите его ниже.',
        newPassword: 'Новый пароль', resetPasswordBtn: 'ОБНОВИТЬ ПАРОЛЬ', backToLogin: '‹ Назад ко входу',
        deleteAccount: 'Удалить аккаунт', deleteAccountDesc: 'Безвозвратно удалит аккаунт, заказы и отзывы.',
        deleteAccountConfirmMsg: 'Вы уверены, что хотите удалить аккаунт? Это нельзя отменить.',
        deletePwPrompt: 'Введите пароль для подтверждения', deletePwWrong: 'Неверный пароль',
        deleteConfirmYes: 'Да, удалить', deleteConfirmNo: 'Нет', cancel: 'Отмена',
        logoutConfirmTitle: 'Выход', logoutConfirmMsg: 'Вы уверены, что хотите выйти из аккаунта?',
        logoutYes: 'Выйти', logoutNo: 'Отмена',
        writeReview: 'Написать отзыв', reviewPlaceholder: 'Поделитесь мнением...', reviewSubmit: 'ОТПРАВИТЬ',
        reviewDelete: 'Удалить', reviewDeleteConfirm: 'Вы уверены, что хотите удалить этот отзыв?',
        reviewBanned: 'В вашем отзыве обнаружено недопустимое слово, пожалуйста исправьте.',
        noReviews: 'Пока нет отзывов. Будьте первым!',
        loginRequiredForReview: 'Войдите, чтобы оставить отзыв',
    },
    en: {
        login: 'Log In', signup: 'Sign Up', email: 'Email', password: 'Password',
        loginBtn: 'LOG IN', signupBtn: 'SIGN UP',
        fullName: 'Full Name', fullNamePh: 'Enter your full name',
        phone: 'Phone', phonePh: '+994 XX XXX XX XX',
        myOrders: 'My Orders', logout: 'Log Out', accountSettings: 'Account Settings',
        notifEnable: 'Enable notifications', notifGranted: 'Notifications enabled ✅', notifDenied: 'Permission denied. Enable it in phone settings.',
        noOrders: "You don't have any orders yet",
        noOrdersSub: 'Once you choose a service and place an order, it will appear here',
        orderNew: 'Pending', orderContacted: 'Contacted', orderCancelled: 'Cancelled',
        orderGuests: 'guests', orderCancel: 'Cancel Order', orderCancelConfirmTitle: 'Cancel?',
        orderCancelConfirmMsg: 'Are you sure you want to cancel this order?',
        orderCancelYes: 'Yes, cancel', orderCancelNo: 'No',
        emailInvalid: 'Please enter a valid email', passwordShort: 'Password must be at least 6 characters',
        nameRequired: 'Please enter your full name', authError: 'An error occurred. Please try again.',
        privacyAgreePrefix: 'I agree to the processing of my personal data.', privacyPolicyLink: 'Privacy Policy',
        privacyRequired: 'Please accept the Privacy Policy to continue',
        confirmSignupTitle: 'Confirm Your Email', confirmSignupDesc: 'Enter the 6-digit code sent to your email.',
        confirmBtn: 'CONFIRM', otpCode: 'Verification Code', otpRequired: 'Please enter the code',
        forgotPasswordLink: 'Forgot password?', forgotPasswordTitle: 'Reset Password',
        forgotPasswordDesc: 'Enter your email, we will send you a verification code.',
        sendResetCode: 'SEND CODE', resetCodeSent: 'A code was sent to your email. Enter it below.',
        newPassword: 'New Password', resetPasswordBtn: 'UPDATE PASSWORD', backToLogin: '‹ Back to login',
        deleteAccount: 'Delete Account', deleteAccountDesc: 'Permanently deletes your account, orders, and reviews.',
        deleteAccountConfirmMsg: 'Are you sure you want to delete your account? This cannot be undone.',
        deletePwPrompt: 'Enter your password to confirm', deletePwWrong: 'Wrong password',
        deleteConfirmYes: 'Yes, delete', deleteConfirmNo: 'No', cancel: 'Cancel',
        logoutConfirmTitle: 'Log Out', logoutConfirmMsg: 'Are you sure you want to log out?',
        logoutYes: 'Log Out', logoutNo: 'Cancel',
        writeReview: 'Write a Review', reviewPlaceholder: 'Share your thoughts...', reviewSubmit: 'SUBMIT',
        reviewDelete: 'Delete', reviewDeleteConfirm: 'Are you sure you want to delete this review?',
        reviewBanned: 'Your review contains inappropriate language, please revise it.',
        noReviews: 'No reviews yet. Be the first!',
        loginRequiredForReview: 'Log in to write a review',
    },
};

interface CustomerOrder {
    id: string;
    created_at: string;
    service_title: string;
    event_date: string;
    guests_count: number;
    item_price: number;
    status: 'new' | 'contacted' | 'cancelled';
}

// ============================================================
// AUTH SCREEN (signup with OTP, login, forgot password with OTP)
// ============================================================
function CustomerAuthScreen({ lang, onAuthed }: { lang: Language; onAuthed: () => void }) {
    const t = CUSTOMER_TEXT[lang];
    const { signInAs } = useAuth();
    const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset' | 'confirm'>('login');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [fullName, setFullName] = useState('');
    const [phone, setPhone] = useState('+994 ');
    const [otpCode, setOtpCode] = useState('');
    const [confirmCode, setConfirmCode] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');
    const [privacyAccepted, setPrivacyAccepted] = useState(false);

    const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

    const handleSubmit = async () => {
        setErrorMsg('');
        if (!emailValid) { setErrorMsg(t.emailInvalid); return; }
        if (password.length < 6) { setErrorMsg(t.passwordShort); return; }
        if (mode === 'signup') {
            if (!fullName.trim()) { setErrorMsg(t.nameRequired); return; }
            if (!privacyAccepted) { setErrorMsg(t.privacyRequired); return; }
        }
        setLoading(true);
        try {
            if (mode === 'signup') {
                const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
                if (error) throw error;
                // Save profile info; will be inserted fully once the session exists (after OTP confirm)
                setLoading(false);
                setMode('confirm');
                return;
            } else {
                                const result = await signInAs({
                    role: 'customer',
                    email: email.trim(),
                    run: () => supabase.auth.signInWithPassword({ email: email.trim(), password }),
                });
                if (!result.ok) {
                    if (result.reason === 'wrongRole') {
                        setErrorMsg('Bu hesab, partnyor kimi qeydiyyatdan keçib. Müştəri girişi üçün, ayrı hesab yaradın.');
                        setLoading(false);
                        return;
                    }
                    throw result.error ?? new Error(t.authError);
                }
            }
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onAuthed();
        } catch (e: any) {
            setErrorMsg(e?.message || t.authError);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
            setLoading(false);
        }
    };

    const handleVerifySignup = async () => {
        setErrorMsg('');
        if (!confirmCode.trim()) {
            setErrorMsg(t.otpRequired);
            return;
        }
        setLoading(true);
        try {
            // The profile is created by the AuthProvider with this role.
            const result = await signInAs({
                role: 'customer',
                email: email.trim(),
                fullName: fullName.trim(),
                phone: phone.trim(),
                run: () => supabase.auth.verifyOtp({ email: email.trim(), token: confirmCode.trim(), type: 'signup' }),
            });
            if (!result.ok) {
                if (result.reason === 'wrongRole') {
                    setErrorMsg('Bu hesab, partnyor kimi qeydiyyatdan keçib. Müştəri girişi üçün, ayrı hesab yaradın.');
                    setLoading(false);
                    return;
                }
                throw result.error ?? new Error(t.authError);
            }
            metaEvents.completeRegistration('customer');

            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onAuthed();
        } catch (e: any) {
            setErrorMsg(e?.message || t.authError);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
            setLoading(false);
        }
    };

    const handleSendResetCode = async () => {
        setErrorMsg('');
        if (!emailValid) { setErrorMsg(t.emailInvalid); return; }
        setLoading(true);
        try {
            const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
            if (error) throw error;
            setMode('reset');
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (e: any) {
            setErrorMsg(e?.message || t.authError);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyAndReset = async () => {
        setErrorMsg('');
        if (!otpCode.trim()) { setErrorMsg(t.otpRequired); return; }
        if (newPassword.length < 6) { setErrorMsg(t.passwordShort); return; }
        setLoading(true);
        try {
            const result = await signInAs({
                role: 'customer',
                email: email.trim(),
                run: async () => {
                    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: otpCode.trim(), type: 'recovery' });
                    if (error) return { error };
                    return supabase.auth.updateUser({ password: newPassword });
                },
            });
            if (!result.ok) {
                if (result.reason === 'wrongRole') {
                    setErrorMsg('Bu hesab, partnyor kimi qeydiyyatdan keçib. Müştəri girişi üçün, ayrı hesab yaradın.');
                    setLoading(false);
                    return;
                }
                throw result.error ?? new Error(t.authError);
            }
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onAuthed();
        } catch (e: any) {
            setErrorMsg(e?.message || t.authError);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
            setLoading(false);
        }
    };

    if (mode === 'confirm') {
        return (
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
                <ScrollView contentContainerStyle={styles.authContainer} keyboardShouldPersistTaps="handled">
                    <Text style={styles.authTitle}>{t.confirmSignupTitle}</Text>
                    <Text style={styles.authSubtext}>{t.confirmSignupDesc}</Text>
                    <Text style={styles.inputLabel}>{t.otpCode}</Text>
                    <TextInput style={styles.input} value={confirmCode} onChangeText={setConfirmCode} keyboardType="number-pad" placeholder="123456" placeholderTextColor="#A0968E" />
                    {errorMsg ? <Text style={styles.authError}>{errorMsg}</Text> : null}
                    <Button label={t.confirmBtn} variant="gold" fullWidth loading={loading} onPress={handleVerifySignup} style={{ marginTop: 18 }} />
                </ScrollView>
            </KeyboardAvoidingView>
        );
    }

    if (mode === 'forgot' || mode === 'reset') {
        return (
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
                <ScrollView contentContainerStyle={styles.authContainer} keyboardShouldPersistTaps="handled">
                    <Text style={styles.authTitle}>{t.forgotPasswordTitle}</Text>
                    {mode === 'forgot' ? (
                        <>
                            <Text style={styles.authSubtext}>{t.forgotPasswordDesc}</Text>
                            <Text style={styles.inputLabel}>{t.email}</Text>
                            <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="name@example.com" placeholderTextColor="#A0968E" />
                            {errorMsg ? <Text style={styles.authError}>{errorMsg}</Text> : null}
                            <Button label={t.sendResetCode} variant="gold" fullWidth loading={loading} onPress={handleSendResetCode} style={{ marginTop: 18 }} />
                        </>
                    ) : (
                        <>
                            <Text style={styles.authSubtext}>{t.resetCodeSent}</Text>
                            <Text style={styles.inputLabel}>{t.otpCode}</Text>
                            <TextInput style={styles.input} value={otpCode} onChangeText={setOtpCode} keyboardType="number-pad" placeholder="123456" placeholderTextColor="#A0968E" />
                            <Text style={styles.inputLabel}>{t.newPassword}</Text>
                            <TextInput style={styles.input} value={newPassword} onChangeText={setNewPassword} secureTextEntry autoCapitalize="none" placeholder="••••••••" placeholderTextColor="#A0968E" />
                            {errorMsg ? <Text style={styles.authError}>{errorMsg}</Text> : null}
                            <Button label={t.resetPasswordBtn} variant="gold" fullWidth loading={loading} onPress={handleVerifyAndReset} style={{ marginTop: 18 }} />
                        </>
                    )}
                    <TouchableOpacity style={{ marginTop: 16, alignItems: 'center' }} onPress={() => { setMode('login'); setErrorMsg(''); }}>
                        <Text style={styles.switchText}>{t.backToLogin}</Text>
                    </TouchableOpacity>
                </ScrollView>
            </KeyboardAvoidingView>
        );
    }

    return (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={styles.authContainer} keyboardShouldPersistTaps="handled">
                <AuthHero kicker={({ az: 'Şəxsi kabinet', ru: 'Личный кабинет', en: 'Your account' } as const)[lang]} subtitle={({ az: 'Sifarişləriniz, smetanız və rəyləriniz bir yerdə.', ru: 'Ваши заказы, смета и отзывы в одном месте.', en: 'Your orders, estimate and reviews in one place.' } as const)[lang]} />
                <View style={styles.modeSwitcher}>
                    <TouchableOpacity style={[styles.modeTab, mode === 'login' && styles.modeTabActive]} onPress={() => { setMode('login'); setErrorMsg(''); }}>
                        <Text style={[styles.modeTabText, mode === 'login' && styles.modeTabTextActive]}>{t.login}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.modeTab, mode === 'signup' && styles.modeTabActive]} onPress={() => { setMode('signup'); setErrorMsg(''); }}>
                        <Text style={[styles.modeTabText, mode === 'signup' && styles.modeTabTextActive]}>{t.signup}</Text>
                    </TouchableOpacity>
                </View>

                {mode === 'signup' && (
                    <>
                        <Text style={styles.inputLabel}>{t.fullName}</Text>
                        <TextInput style={styles.input} value={fullName} onChangeText={setFullName} placeholder={t.fullNamePh} placeholderTextColor="#A0968E" />
                        <Text style={styles.inputLabel}>{t.phone}</Text>
                        <TextInput
                            style={styles.input}
                            value={phone}
                            onChangeText={(text) => { if (!text.startsWith('+994 ')) setPhone('+994 '); else setPhone(text); }}
                            keyboardType="phone-pad"
                            placeholder={t.phonePh}
                            placeholderTextColor="#A0968E"
                        />
                    </>
                )}

                <Text style={styles.inputLabel}>{t.email}</Text>
                <TextInput style={styles.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="name@example.com" placeholderTextColor="#A0968E" />

                <Text style={styles.inputLabel}>{t.password}</Text>
                <TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" placeholder="••••••••" placeholderTextColor="#A0968E" />

                {mode === 'login' && (
                    <TouchableOpacity style={{ marginTop: 8, alignItems: 'flex-end' }} onPress={() => { setMode('forgot'); setErrorMsg(''); }}>
                        <Text style={styles.forgotText}>{t.forgotPasswordLink}</Text>
                    </TouchableOpacity>
                )}

                {mode === 'signup' && (
                    <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', marginTop: 16 }} onPress={() => setPrivacyAccepted(!privacyAccepted)} activeOpacity={0.7}>
                        <View style={{
                            width: 20, height: 20, borderRadius: 4, borderWidth: 1.5,
                            borderColor: privacyAccepted ? '#D4AF37' : '#8A7E75',
                            backgroundColor: privacyAccepted ? '#D4AF37' : 'transparent',
                            justifyContent: 'center', alignItems: 'center', marginRight: 8,
                        }}>
                            {privacyAccepted && <Text style={{ color: '#FFF', fontSize: 12, fontWeight: '700' }}>✓</Text>}
                        </View>
                        <Text style={{ fontSize: 12, color: '#6A625C', flex: 1 }}>{t.privacyAgreePrefix}</Text>
                    </TouchableOpacity>
                )}

                {errorMsg ? <Text style={styles.authError}>{errorMsg}</Text> : null}

                <Button
                    label={mode === 'login' ? t.loginBtn : t.signupBtn}
                    variant="gold"
                    fullWidth
                    loading={loading}
                    onPress={handleSubmit}
                    style={{ marginTop: 18 }}
                />

                <SocialSignIn lang={lang} role="customer" disabled={loading} onAuthed={onAuthed} />

                <AdBanner />
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

// ============================================================
// CUSTOMER DASHBOARD (My Orders with cancel + Account Settings)
// ============================================================
const DELETE_FAILED = {
    az: { title: 'Hesab silinmədi', msg: 'Xəta baş verdi. İnterneti yoxlayıb yenidən cəhd edin.' },
    ru: { title: 'Аккаунт не удалён', msg: 'Произошла ошибка. Проверьте интернет и попробуйте ещё раз.' },
    en: { title: 'Account not deleted', msg: 'Something went wrong. Check your connection and try again.' },
} as const;

const PK_T = {
    az: { tab: 'Paketlərim', newBtn: '＋ Yeni paket yığ', empty: 'Hələ paket sorğun yoxdur', emptySub: 'Öz paketini yığ — uyğun partnyorlar sənə təklif göndərəcək.', waiting: 'Təklif gözlənilir…', none: 'Təklif yoxdur', offer: 'təklif', accepted: '✓ Qəbul edildi', accept: 'Qəbul et', max: 'maks.', del: 'Sorğunu sil', delC: 'Paket sorğusu silinsin?', cancel: 'Ləğv et', open: 'Açıq', closed: 'Bağlı' },
    ru: { tab: 'Мои пакеты', newBtn: '＋ Собрать пакет', empty: 'Пока нет запросов', emptySub: 'Собери свой пакет — подходящие партнёры пришлют предложения.', waiting: 'Ожидание предложений…', none: 'Нет предложений', offer: 'предл.', accepted: '✓ Принято', accept: 'Принять', max: 'макс.', del: 'Удалить запрос', delC: 'Удалить запрос?', cancel: 'Отмена', open: 'Открыт', closed: 'Закрыт' },
    en: { tab: 'My packages', newBtn: '＋ Build a package', empty: 'No requests yet', emptySub: 'Build your package — matching partners will send offers.', waiting: 'Waiting for offers…', none: 'No offers', offer: 'offers', accepted: '✓ Accepted', accept: 'Accept', max: 'max', del: 'Delete request', delC: 'Delete this request?', cancel: 'Cancel', open: 'Open', closed: 'Closed' },
};

function CustomerDashboard({ lang, onClose, target }: { lang: Language; onClose: () => void; target?: PortalTarget | null }) {
    const { userId, user, signOut } = useAuth();
    const t = CUSTOMER_TEXT[lang];
    const [tab, setTab] = useState<'orders' | 'messages' | 'requests'>((target?.tab as 'orders' | 'messages' | 'requests') ?? 'requests');
    // A tapped notification switches the tab (state adjusted during render).
    const [seenTarget, setSeenTarget] = useState(target?.nonce);
    if (target && target.nonce !== seenTarget) {
        setSeenTarget(target.nonce);
        setTab(target.tab as 'orders' | 'messages' | 'requests');
    }
    const [showBuilder, setShowBuilder] = useState(false);
    const [myRequests, setMyRequests] = useState<MyRequest[]>([]);
    const [reqLoading, setReqLoading] = useState(false);
    const loadRequests = useCallback(() => {
        setReqLoading(true);
        getMyRequests().then(setMyRequests).catch((e) => console.warn('Requests not loaded:', e)).finally(() => setReqLoading(false));
    }, []);
    useEffect(() => { if (tab === 'requests') loadRequests(); }, [tab, loadRequests, target?.nonce]);
    // New offers appear without restarting (silent refresh, no spinner).
    useEffect(() => subscribeToRequests(() => {
        getMyRequests().then(setMyRequests).catch((e) => console.warn('Requests not refreshed:', e));
    }), []);
    const pk = PK_T[lang];
    const onAcceptOffer = (o: MyRequest['offers'][number]) => {
        acceptOffer(o)
            .then(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
            .catch((e) => { console.warn('Offer not accepted:', e); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); })
            .finally(loadRequests);
    };
    const onDeleteRequest = (id: number) => {
        Alert.alert(pk.delC, '', [
            { text: pk.cancel, style: 'cancel' },
            { text: pk.del, style: 'destructive', onPress: () => deleteRequest(id).then(loadRequests).catch((e) => { console.warn('Request not deleted:', e); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); }) },
        ]);
    };
    const unreadMessages = useUnreadCount('customer', userId);
    const [orders, setOrders] = useState<CustomerOrder[]>([]);
    const [loading, setLoading] = useState(true);
    const [showSettings, setShowSettings] = useState(false);
    const [cancelTarget, setCancelTarget] = useState<CustomerOrder | null>(null);
    const [deletingAccount, setDeletingAccount] = useState(false);
    const [deletePassword, setDeletePassword] = useState('');
    const [notifStatus, setNotifStatus] = useState<'idle' | 'loading' | 'granted' | 'denied'>('idle');

    useEffect(() => {
        getNotificationPermissionStatus().then(status => {
            if (status === 'granted') setNotifStatus('granted');
        });
    }, []);

    const handleEnableNotifications = async () => {
        setNotifStatus('loading');
        try {
            await syncPushToken();
            if (await getNotificationPermissionStatus() !== 'granted') { setNotifStatus('denied'); return; }
            await sendLocalTestNotification();
            setNotifStatus('granted');
        } catch (e) {
            console.error('Enable notifications error:', e);
            setNotifStatus('denied');
        }
    };

    const loadOrders = useCallback(async (quiet?: boolean) => {
        if (!quiet) setLoading(true);
        if (!userId) { setOrders([]); setLoading(false); return; }
        const { data, error } = await supabase.from('orders').select('*').eq('customer_id', userId).order('created_at', { ascending: false });
        if (!error && data) setOrders(data as CustomerOrder[]);
        setLoading(false);
    }, [userId]);

    useEffect(() => { loadOrders(); }, [loadOrders, target?.nonce]);
    useOnForeground(() => { loadOrders(true); });

    const handleCancelOrder = async () => {
        if (!cancelTarget) return;
        const { error } = await supabase.from('orders').update({ status: 'cancelled' }).eq('id', cancelTarget.id);
        if (!error) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setOrders(prev => prev.map(o => o.id === cancelTarget.id ? { ...o, status: 'cancelled' } : o));
        } else {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
        setCancelTarget(null);
    };

    const handleDeleteAccount = async () => {
        setDeletingAccount(true);
        try {
            const email = user?.email;
            const provider = user?.provider;
            // Email/password accounts must re-enter their password. Apple/Google
            // accounts have no password, so the confirmation itself is enough.
            if (provider === 'email') {
                if (!email || !deletePassword) { setDeletingAccount(false); Alert.alert(t.deleteAccount, t.deletePwPrompt); return; }
                const { error: pwErr } = await supabase.auth.signInWithPassword({ email, password: deletePassword });
                if (pwErr) { setDeletingAccount(false); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); Alert.alert(t.deleteAccount, t.deletePwWrong); return; }
            }
            const apple = await getAppleCodeForDeletion();
            if (apple.cancelled) { setDeletingAccount(false); return; }
            const { error } = await supabase.functions.invoke('smooth-responder', {
                body: apple.code ? { appleAuthorizationCode: apple.code } : {},
            });
            if (error) throw error;
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            await supabase.auth.signOut({ scope: 'local' });
            await signOutGoogle();
        } catch (e) {
            console.error('Delete account error:', e);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert(DELETE_FAILED[lang].title, DELETE_FAILED[lang].msg);
        } finally {
            setDeletingAccount(false);
        }
    };

    const handleLogoutPress = () => {
        Alert.alert(t.logoutConfirmTitle, t.logoutConfirmMsg, [
            { text: t.logoutNo, style: 'cancel' },
            { text: t.logoutYes, style: 'destructive', onPress: async () => { await signOut(); } },
        ]);
    };

    return (
        <View style={{ flex: 1 }}>
            <View style={styles.dashHeader}>
                <Text style={styles.dashTitle}>{tab === 'orders' ? t.myOrders : tab === 'requests' ? pk.tab : CHAT_TEXT[lang].messages}</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                    <IconButton icon="settings" onPress={() => setShowSettings(true)} />
                    <IconButton icon="log-out" onPress={handleLogoutPress} />
                    <IconButton icon="x" onPress={onClose} />
                </View>
            </View>

            <View style={styles.dashTabRow}>
                <TouchableOpacity style={[styles.dashTab, tab === 'requests' && styles.dashTabActive]} onPress={() => setTab('requests')}>
                    <Text style={[styles.dashTabText, tab === 'requests' && styles.dashTabTextActive]} maxFontSizeMultiplier={1.2} numberOfLines={1}>{pk.tab}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.dashTab, tab === 'orders' && styles.dashTabActive]} onPress={() => setTab('orders')}>
                    <Text style={[styles.dashTabText, tab === 'orders' && styles.dashTabTextActive]}>{t.myOrders}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.dashTab, tab === 'messages' && styles.dashTabActive]} onPress={() => setTab('messages')}>
                    <Text style={[styles.dashTabText, tab === 'messages' && styles.dashTabTextActive]}>{CHAT_TEXT[lang].messages}</Text>
                    {unreadMessages > 0 && (
                        <View style={styles.badgeContainer}>
                            <Text style={styles.badgeText}>{unreadMessages > 99 ? '99+' : unreadMessages}</Text>
                        </View>
                    )}
                </TouchableOpacity>
            </View>

            {tab === 'messages' ? (
                <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
                    {userId ? <ConversationList role="customer" userId={userId} lang={lang} showTitle={false} open={target?.conversationId ? { id: target.conversationId, nonce: target.nonce } : null} /> : <ActivityIndicator color="#D4AF37" style={{ marginTop: 30 }} />}
                </ScrollView>
            ) : tab === 'requests' ? (
                <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
                    <Button label={pk.newBtn} variant="gold" fullWidth onPress={() => setShowBuilder(true)} style={{ marginBottom: 16 }} />
                    {reqLoading ? (
                        <ActivityIndicator color="#D4AF37" style={{ marginTop: 20 }} />
                    ) : myRequests.length === 0 ? (
                        <View style={styles.emptyBox}>
                            <Text style={styles.emptyTitle}>{pk.empty}</Text>
                            <Text style={styles.emptySub}>{pk.emptySub}</Text>
                        </View>
                    ) : (
                        myRequests.map((req) => (
                            <View key={req.id} style={styles.orderCard}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                    <Text style={styles.orderTitle}>📦 {req.event_date ? req.event_date.split('-').reverse().join('.') : '—'}</Text>
                                    <View style={[styles.statusBadge, req.status === 'open' ? styles.statusBadgeNew : styles.statusBadgeApproved]}>
                                        <Text style={styles.statusBadgeText}>{req.status === 'open' ? pk.open : pk.closed}</Text>
                                    </View>
                                </View>
                                {req.items.map((it) => {
                                    const offers = req.offers.filter((o) => o.item_id === it.id && o.status !== 'declined');
                                    const accepted = offers.find((o) => o.status === 'accepted');
                                    return (
                                        <View key={it.id} style={styles.reqItem}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                                <Text style={{ fontSize: 16, width: 26 }}>{catEmoji(it.category)}</Text>
                                                <Text style={styles.reqItemLabel}>{catLabel(it.category, lang)}</Text>
                                                <Text style={styles.reqItemMax}>{pk.max} {it.max_price} AZN</Text>
                                            </View>
                                            {offers.length === 0 ? (
                                                <Text style={styles.reqWaiting}>{it.recipients_count === 0 ? pk.none : pk.waiting}</Text>
                                            ) : (
                                                offers.map((o) => (
                                                    <View key={o.id} style={[styles.offerRow, o.status === 'accepted' && styles.offerRowAccepted]}>
                                                        {o.service?.img ? <Image source={{ uri: o.service.img }} style={styles.offerThumb} contentFit="cover" /> : <View style={[styles.offerThumb, { backgroundColor: '#EFECE6' }]} />}
                                                        <View style={{ flex: 1 }}>
                                                            <Text style={styles.offerName} numberOfLines={1}>{o.service?.title || '—'}</Text>
                                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 1 }}>
                                                                <Text style={styles.offerPrice}>{o.price} AZN</Text>
                                                                {!!o.service?.rating && <Text style={styles.offerRating}>★ {o.service.rating}</Text>}
                                                            </View>
                                                            {!!o.message && <Text style={styles.offerMsg} numberOfLines={2}>{o.message}</Text>}
                                                            {!!o.service?.phone && (
                                                                <TouchableOpacity onPress={() => openLink(`tel:${o.service!.phone}`)} style={{ marginTop: 4 }}>
                                                                    <Text style={styles.offerCall}>📞 {o.service.phone}</Text>
                                                                </TouchableOpacity>
                                                            )}
                                                        </View>
                                                        {o.status === 'accepted' ? (
                                                            <Text style={styles.offerAccepted}>{pk.accepted}</Text>
                                                        ) : !accepted ? (
                                                            <TouchableOpacity style={styles.offerAcceptBtn} onPress={() => onAcceptOffer(o)}>
                                                                <Text style={styles.offerAcceptText}>{pk.accept}</Text>
                                                            </TouchableOpacity>
                                                        ) : null}
                                                    </View>
                                                ))
                                            )}
                                        </View>
                                    );
                                })}
                                <TouchableOpacity onPress={() => onDeleteRequest(req.id)} style={{ marginTop: 10, alignSelf: 'flex-start' }}>
                                    <Text style={{ color: Brand.danger, fontWeight: '700', fontSize: 13 }}>{pk.del}</Text>
                                </TouchableOpacity>
                            </View>
                        ))
                    )}
                </ScrollView>
            ) : (
            <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
                {loading ? (
                    <ActivityIndicator color="#D4AF37" style={{ marginTop: 30 }} />
                ) : orders.length === 0 ? (
                    <View style={styles.emptyBox}>
                        <Text style={styles.emptyTitle}>{t.noOrders}</Text>
                        <Text style={styles.emptySub}>{t.noOrdersSub}</Text>
                    </View>
                ) : (
                    orders.map(o => (
                        <View key={o.id} style={styles.orderCard}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                <Text style={styles.orderTitle}>{o.service_title}</Text>
                                <View style={[
                                    styles.statusBadge,
                                    o.status === 'new' && styles.statusBadgeNew,
                                    o.status === 'contacted' && styles.statusBadgeApproved,
                                    o.status === 'cancelled' && styles.statusBadgeRejected,
                                ]}>
                                    <Text style={styles.statusBadgeText}>
                                        {o.status === 'new' ? t.orderNew : o.status === 'contacted' ? t.orderContacted : t.orderCancelled}
                                    </Text>
                                </View>
                            </View>
                            <View style={styles.orderDetailRow}>
                                <Feather name="calendar" size={12} color={Brand.textMuted} style={styles.orderDetailIcon} />
                                <Text style={styles.orderDetail}>{o.event_date} · {o.guests_count} {t.orderGuests}</Text>
                            </View>
                            <Text style={styles.orderPrice}>{o.item_price} AZN</Text>
                            {o.status === 'new' && (
                                <Button label={t.orderCancel} variant="danger" size="sm" fullWidth onPress={() => setCancelTarget(o)} style={{ marginTop: 10 }} />
                            )}
                        </View>
                    ))
                )}
            </ScrollView>
            )}

            <PackageBuilder visible={showBuilder} onClose={() => setShowBuilder(false)} lang={lang} onCreated={loadRequests} />

            <Modal visible={!!cancelTarget} transparent animationType="fade" onRequestClose={() => setCancelTarget(null)}>
                <View style={styles.modalOverlay}>
                    <View style={styles.confirmBox}>
                        <Text style={styles.confirmTitle}>{t.orderCancelConfirmTitle}</Text>
                        <Text style={styles.confirmMsg}>{t.orderCancelConfirmMsg}</Text>
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                            <Button label={t.orderCancelNo} variant="secondary" onPress={() => setCancelTarget(null)} style={{ flex: 1 }} />
                            <Button label={t.orderCancelYes} variant="danger" onPress={handleCancelOrder} style={{ flex: 1 }} />
                        </View>
                    </View>
                </View>
            </Modal>

            <Modal visible={showSettings} transparent animationType="fade" onRequestClose={() => setShowSettings(false)}>
                <View style={styles.modalOverlay}>
                    <View style={styles.confirmBox}>
                        <Text style={styles.confirmTitle}>{t.accountSettings}</Text>

                        <Button
                            label={notifStatus === 'granted' ? t.notifGranted : notifStatus === 'denied' ? t.notifDenied : t.notifEnable}
                            variant="secondary"
                            icon="bell"
                            loading={notifStatus === 'loading'}
                            disabled={notifStatus === 'loading' || notifStatus === 'granted'}
                            onPress={handleEnableNotifications}
                            style={{ marginTop: 4 }}
                        />

                        <Text style={[styles.confirmTitle, { marginTop: 24 }]}>{t.deleteAccount}</Text>
                        <Text style={styles.confirmMsg}>{t.deleteAccountDesc}</Text>
                        {user?.provider === 'email' && (
                            <TextInput
                                style={[styles.input, { marginTop: 12 }]}
                                placeholder={t.deletePwPrompt}
                                placeholderTextColor="#A0968E"
                                secureTextEntry
                                autoCapitalize="none"
                                value={deletePassword}
                                onChangeText={setDeletePassword}
                            />
                        )}
                        <Button
                            label={t.deleteAccount}
                            variant="danger"
                            icon="trash-2"
                            loading={deletingAccount}
                            disabled={deletingAccount}
                            onPress={() => {
                                Alert.alert(t.deleteAccount, t.deleteAccountConfirmMsg, [
                                    { text: t.deleteConfirmNo, style: 'cancel' },
                                    { text: t.deleteConfirmYes, style: 'destructive', onPress: handleDeleteAccount },
                                ]);
                            }}
                            style={{ marginTop: 16 }}
                        />
                        <Button label={t.cancel} variant="ghost" onPress={() => setShowSettings(false)} style={{ marginTop: 8 }} />
                    </View>
                </View>
            </Modal>
        </View>
    );
}

// ============================================================
// REVIEW SECTION — used inside the service detail modal in index.tsx
// Exported so index.tsx can render it under a service's photos/description.
// ============================================================
interface ReviewItem {
    id: string;
    customer_id: string;
    customer_name: string;
    comment: string;
    created_at: string;
    like_count: number;
    liked_by_me: boolean;
    images?: string[];
}

export function ServiceReviews({ serviceId, lang }: { serviceId: string | number; lang: Language }) {
    const t = CUSTOMER_TEXT[lang];
    const [reviews, setReviews] = useState<ReviewItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [newComment, setNewComment] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const sendingReview = React.useRef(false); // a double tap must not post twice
    const liking = React.useRef(new Set<string>());
    const [loadFailed, setLoadFailed] = useState(false);
    const auth = useAuth();
    const userId = auth.status === 'authed' ? auth.userId : null;
    const [errorMsg, setErrorMsg] = useState('');
    const [photos, setPhotos] = useState<string[]>([]);
    const [uploadingPhotos, setUploadingPhotos] = useState(false);
    const [viewer, setViewer] = useState<string | null>(null);

    const handleAddPhotos = async () => {
        setErrorMsg('');
        if (!userId) { setErrorMsg(t.loginRequiredForReview); return; }
        setUploadingPhotos(true);
        try {
            const urls = await pickAndUploadReviewPhotos(userId, photos.length);
            if (urls.length) setPhotos(prev => [...prev, ...urls].slice(0, MAX_REVIEW_PHOTOS));
        } catch {
            setErrorMsg(t.authError);
        } finally {
            setUploadingPhotos(false);
        }
    };

    const loadReviews = useCallback(async () => {
        setLoading(true);
        const { data: reviewRows, error: loadError } = await supabase
            .from('customer_reviews')
            .select('*') // '*' so older databases without the images column still work
            .eq('service_id', serviceId)
            .order('created_at', { ascending: false });

        // A failure is not "no comments": say so and offer another try.
        if (loadError || !reviewRows) { console.warn('Reviews not loaded:', loadError?.message); setLoadFailed(true); setLoading(false); return; }
        setLoadFailed(false);

        const { data: likeRows } = await supabase
            .from('review_likes')
            .select('review_id, customer_id')
            .in('review_id', reviewRows.map(r => r.id));

        const withLikes: ReviewItem[] = reviewRows.map(r => {
            const likesForThis = (likeRows || []).filter(l => l.review_id === r.id);
            return {
                ...r,
                like_count: likesForThis.length,
                liked_by_me: userId ? likesForThis.some(l => l.customer_id === userId) : false,
            };
        });
        setReviews(withLikes);
        setLoading(false);
    }, [serviceId, userId]);

    useEffect(() => { loadReviews(); }, [loadReviews]);

    const handleSubmitReview = async () => {
        setErrorMsg('');
        if (!userId) { setErrorMsg(t.loginRequiredForReview); return; }
        if (!newComment.trim()) return;
        if (containsBannedWords(newComment)) { setErrorMsg(t.reviewBanned); return; }
        if (sendingReview.current) return;
        sendingReview.current = true;

        setSubmitting(true);
        try {
            const { data: profileData } = await supabase.from('profiles').select('full_name').eq('id', userId).maybeSingle();
            const { error } = await supabase.from('customer_reviews').insert({
                service_id: serviceId,
                customer_id: userId,
                customer_name: profileData?.full_name || 'İstifadəçi',
                comment: newComment.trim(),
                ...(photos.length ? { images: photos } : {}),
            });
            if (error) throw error;
            setNewComment('');
            setPhotos([]);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            loadReviews();
            reviewsResource.invalidate(); // the preview and counter on the card
        } catch (e) {
            console.error('Review submit error:', e);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
            sendingReview.current = false;
            setSubmitting(false);
        }
    };

    const handleDeleteReview = (reviewId: string) => {
        Alert.alert('', t.reviewDeleteConfirm, [
            { text: t.deleteConfirmNo, style: 'cancel' },
            {
                text: t.deleteConfirmYes, style: 'destructive', onPress: async () => {
                    if (!userId) return;
                    const { error } = await supabase.from('customer_reviews').delete().eq('id', reviewId).eq('customer_id', userId);
                    if (!error) {
                        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                        setReviews(prev => prev.filter(r => r.id !== reviewId));
                        reviewsResource.invalidate();
                    } else {
                        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                    }
                },
            },
        ]);
    };

    // One like request per comment at a time; the card preview is refreshed after.
    const handleToggleLike = async (review: ReviewItem) => {
        if (!userId || liking.current.has(review.id)) return;
        liking.current.add(review.id);
        try {
            await toggleLike(review);
            reviewsResource.invalidate();
        } finally {
            liking.current.delete(review.id);
        }
    };

    const toggleLike = async (review: ReviewItem) => {
        if (!userId) return;
        if (review.liked_by_me) {
            setReviews(prev => prev.map(r => r.id === review.id ? { ...r, liked_by_me: false, like_count: r.like_count - 1 } : r));
            const { error } = await supabase.from('review_likes').delete().eq('review_id', review.id).eq('customer_id', userId);
            if (error) {
                setReviews(prev => prev.map(r => r.id === review.id ? { ...r, liked_by_me: true, like_count: r.like_count + 1 } : r));
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                return;
            }
        } else {
            setReviews(prev => prev.map(r => r.id === review.id ? { ...r, liked_by_me: true, like_count: r.like_count + 1 } : r));
            const { error } = await supabase.from('review_likes').insert({ review_id: review.id, customer_id: userId });
            if (error) {
                setReviews(prev => prev.map(r => r.id === review.id ? { ...r, liked_by_me: false, like_count: r.like_count - 1 } : r));
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                return;
            }
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    };

    return (
        <View style={{ marginTop: 20 }}>
            <Text style={styles.reviewsSectionTitle}>{t.writeReview}</Text>

            <View style={styles.reviewInputRow}>
                <TextInput
                    style={[styles.input, { flex: 1 }]}
                    value={newComment}
                    onChangeText={setNewComment}
                    placeholder={t.reviewPlaceholder}
                    placeholderTextColor="#A0968E"
                    multiline
                />
                <Button label={t.reviewSubmit} variant="gold" size="sm" loading={submitting} onPress={handleSubmitReview} style={styles.reviewSubmitBtn} />
            </View>
            <View style={styles.photoRow}>
                {photos.map(uri => (
                    <View key={uri}>
                        <ThumbImage uri={uri} style={styles.photoThumb} contentFit="cover" />
                        <TouchableOpacity style={styles.photoRemove} onPress={() => setPhotos(prev => prev.filter(p => p !== uri))} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                            <Feather name="x" size={12} color="#FFF" />
                        </TouchableOpacity>
                    </View>
                ))}
                {photos.length < MAX_REVIEW_PHOTOS && (
                    <TouchableOpacity style={styles.photoAdd} onPress={handleAddPhotos} disabled={uploadingPhotos}>
                        {uploadingPhotos ? <ActivityIndicator color="#D4AF37" size="small" /> : <Feather name="camera" size={18} color={Brand.textMuted} />}
                    </TouchableOpacity>
                )}
            </View>
            {errorMsg ? <Text style={styles.authError}>{errorMsg}</Text> : null}

            {loading ? (
                <ActivityIndicator color="#D4AF37" style={{ marginTop: 16 }} />
            ) : loadFailed ? (
                <TouchableOpacity onPress={loadReviews}>
                    <Text style={styles.noReviewsText}>{t.authError} ↻</Text>
                </TouchableOpacity>
            ) : reviews.length === 0 ? (
                <Text style={styles.noReviewsText}>{t.noReviews}</Text>
            ) : (
                reviews.map(r => (
                    <View key={r.id} style={styles.reviewCard}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                            <Text style={styles.reviewAuthor}>{r.customer_name}</Text>
                            {userId === r.customer_id && (
                                <TouchableOpacity onPress={() => handleDeleteReview(r.id)}>
                                    <Text style={styles.reviewDeleteText}>{t.reviewDelete}</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                        <Text style={styles.reviewComment}>{r.comment}</Text>
                        {!!r.images?.length && (
                            <View style={styles.photoRow}>
                                {r.images.map(uri => (
                                    <TouchableOpacity key={uri} onPress={() => setViewer(uri)} activeOpacity={0.85}>
                                        <ThumbImage uri={uri} style={styles.photoThumb} contentFit="cover" />
                                    </TouchableOpacity>
                                ))}
                            </View>
                        )}
                        <TouchableOpacity style={styles.likeRow} onPress={() => handleToggleLike(r)} disabled={!userId}>
                            <Feather name="heart" size={15} color={r.liked_by_me ? Brand.danger : Brand.textPlaceholder} />
                            <Text style={styles.likeCount}>{r.like_count}</Text>
                        </TouchableOpacity>
                    </View>
                ))
            )}
            <Modal visible={!!viewer} transparent animationType="fade" onRequestClose={() => setViewer(null)}>
                <TouchableOpacity style={styles.viewerOverlay} activeOpacity={1} onPress={() => setViewer(null)}>
                    {viewer && <Image source={{ uri: viewer }} style={styles.viewerImg} contentFit="contain" />}
                </TouchableOpacity>
            </Modal>
        </View>
    );
}

// ============================================================
// ROOT EXPORT — modal wrapper (mirrors PartnerPortal's pattern)
// ============================================================
export default function CustomerPortal({ lang, visible, onClose, target }: { lang: Language; visible: boolean; onClose: () => void; target?: PortalTarget | null }) {
    const auth = useAuth();
    const inCabinet = auth.status === 'authed' && auth.role === 'customer';
    // Session or role not known yet: neutral screen, no sign-in form, no cabinet.
    const checking = auth.status === 'initializing' || auth.status === 'error';
    // Android draws the modal edge-to-edge, so keep content clear of the
    // status bar and the gesture/navigation bar. iOS keeps its old spacing.
    const insets = useSafeAreaInsets();
    const isAndroid = Platform.OS === 'android';

    return (
        <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
            <View style={{ flex: 1, backgroundColor: '#F7F3EE', paddingTop: isAndroid ? insets.top + 8 : 50, paddingBottom: isAndroid ? insets.bottom : 0 }}>
                {!inCabinet && (
                    <IconButton icon="x" onPress={onClose} style={[styles.rootCloseBtn, isAndroid && { top: insets.top + 12 }]} />
                )}
                {checking ? (
                    <View>
                        <ActivityIndicator color="#D4AF37" style={{ marginTop: 60 }} />
                        {auth.status === 'error' && auth.userId && (
                            <IconButton icon="log-out" onPress={auth.signOut} style={{ alignSelf: 'center', marginTop: 24 }} />
                        )}
                    </View>
                ) : inCabinet ? (
                    <CustomerDashboard key={auth.userId} lang={lang} onClose={onClose} target={target} />
                ) : (
                    <CustomerAuthScreen lang={lang} onAuthed={() => { /* session listener updates state */ }} />
                )}
            </View>
        </Modal>
    );
}

// Sign-in screens and the shared form fields shrink on small phones; other dashboard parts keep their sizes.
const SCALED_STYLES = /^(auth|modeSwitcher|modeTab|inputLabel|input$|switchText|forgotText|partnerLabel|partnerInput|rootCloseBtn)/;
const styles = StyleSheet.create(premiumStyles(scaled({
    authContainer: { paddingHorizontal: 24, paddingTop: 36, paddingBottom: 40 },
    authTitle: { fontSize: 32, fontFamily: 'Georgia', fontWeight: '600', color: '#1F1A17', marginBottom: 14, textAlign: 'center', lineHeight: 38 },
    authSubtext: { fontSize: 13.5, color: '#7A6F66', marginBottom: 18, lineHeight: 20, textAlign: 'center' },
    authError: { color: '#A6372B', fontSize: 12.5, marginTop: 12, backgroundColor: '#FBEDEA', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, overflow: 'hidden' },
    switchText: { fontSize: 13, color: '#8A7E75', fontWeight: '600', textAlign: 'center', letterSpacing: 0.3 },
    forgotText: { fontSize: 12.5, color: '#A8893E', fontWeight: '600' },
    modeSwitcher: { flexDirection: 'row', backgroundColor: '#ECE6DE', borderRadius: 999, padding: 4, marginBottom: 14 },
    modeTab: { flex: 1, paddingVertical: 11, borderRadius: 999, alignItems: 'center' },
    modeTabActive: { backgroundColor: '#1F1A17', shadowColor: '#1F1A17', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
    modeTabText: { fontSize: 13, fontWeight: '600', color: '#8A7E75', letterSpacing: 0.4 },
    modeTabTextActive: { color: '#E3C77A' },
    inputLabel: { fontSize: 10.5, fontWeight: '600', color: '#8A7E75', textTransform: 'uppercase', letterSpacing: 1.4, marginBottom: 8, marginTop: 16 },
    input: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E6DFD5', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, fontSize: 15, color: '#1F1A17' },
    primaryBtn: { backgroundColor: '#D4AF37', paddingVertical: 12, width: '100%', borderRadius: 8, alignItems: 'center' },
    primaryBtnText: { color: '#2C2623', fontWeight: '700', fontSize: 13, letterSpacing: 1 },
    secondaryBtn: { backgroundColor: '#EFECE6', paddingVertical: 12, borderRadius: 8 },
    secondaryBtnText: { color: '#2C2623', fontWeight: '600', fontSize: 13 },
    dangerBtn: { backgroundColor: '#B0392C', paddingVertical: 12, borderRadius: 8 },
    dangerBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
    dashHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#EFECE6' },
    dashTitle: { fontSize: 18, fontWeight: '700', color: '#2C2623' },
    iconBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#EFECE6', justifyContent: 'center', alignItems: 'center' },
    iconBtnText: { fontSize: 14, color: '#2C2623' },
    rootCloseBtn: { position: 'absolute', top: Platform.OS === 'ios' ? 54 : 24, right: 16, zIndex: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: '#EFECE6', justifyContent: 'center', alignItems: 'center' },
    rootCloseBtnText: { fontSize: 16, color: '#8A7E75' },
    orderCard: { backgroundColor: '#FFF', borderRadius: 14, borderWidth: 1, borderColor: '#EFECE6', padding: 14, marginBottom: 14 },
    reqItem: { backgroundColor: '#FAF8F5', borderRadius: 12, padding: 10, marginBottom: 8 },
    reqItemLabel: { flex: 1, fontSize: 14, fontWeight: '700', color: '#2C2623' },
    reqItemMax: { fontSize: 12, fontWeight: '700', color: '#8A7E75' },
    reqWaiting: { fontSize: 12.5, color: '#A0968E', fontStyle: 'italic', marginTop: 6, marginLeft: 26 },
    offerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFF', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginTop: 6, marginLeft: 26, borderWidth: 1, borderColor: '#EFECE6' },
    offerRowAccepted: { borderColor: '#2F7D5C', backgroundColor: '#F2FAF5' },
    offerPrice: { fontSize: 15, fontWeight: '800', color: '#2C2623' },
    offerMsg: { flex: 1, fontSize: 12, color: '#6A625C' },
    offerAccepted: { fontSize: 12.5, fontWeight: '800', color: '#2F7D5C' },
    offerAcceptBtn: { backgroundColor: '#2C2623', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6 },
    offerAcceptText: { color: '#FFF', fontSize: 12.5, fontWeight: '700' },
    offerThumb: { width: 44, height: 44, borderRadius: 9 },
    offerName: { fontSize: 13.5, fontWeight: '800', color: '#2C2623' },
    offerRating: { fontSize: 12, fontWeight: '700', color: '#D4AF37' },
    offerCall: { fontSize: 13, fontWeight: '800', color: '#2F7D5C' },
    orderTitle: { fontSize: 14, fontWeight: '700', color: '#2C2623', flex: 1, marginRight: 8 },
    orderDetail: { fontSize: 12, color: '#8A7E75' },
    orderDetailRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
    orderDetailIcon: { marginRight: 6 },
    orderPrice: { fontSize: 14, fontWeight: '700', color: '#D4AF37', marginTop: 6 },
    statusBadge: { backgroundColor: '#F0E4C0', paddingVertical: 3, paddingHorizontal: 8, borderRadius: 10 },
    statusBadgeApproved: { backgroundColor: '#DCEEDC' },
    statusBadgeRejected: { backgroundColor: '#F5DCD9' },
    statusBadgeNew: { backgroundColor: '#D4AF37' },
    statusBadgeText: { fontSize: 10, fontWeight: '700', color: '#6A5A2A' },
    cancelBtn: { backgroundColor: '#F5DCD9', paddingVertical: 8, borderRadius: 8, alignItems: 'center', marginTop: 10 },
    cancelBtnText: { color: '#B0392C', fontSize: 12, fontWeight: '700' },
    emptyBox: { backgroundColor: '#FFF', padding: 30, borderRadius: 16, alignItems: 'center', borderWidth: 1, borderColor: '#EFECE6', marginTop: 20 },
    emptyTitle: { fontSize: 16, fontWeight: '700', color: '#2C2623', marginBottom: 6 },
    emptySub: { fontSize: 12, color: '#8A7E75', textAlign: 'center' },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
    confirmBox: { width: '100%', maxWidth: 340, backgroundColor: '#FFF', borderRadius: 16, padding: 20 },
    confirmTitle: { fontSize: 16, fontWeight: '700', color: '#2C2623', marginBottom: 8 },
    confirmMsg: { fontSize: 13, color: '#6A625C', lineHeight: 18 },
    reviewsSectionTitle: { fontSize: 14, fontWeight: '700', color: '#2C2623', marginBottom: 10 },
    reviewInputRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
    reviewSubmitBtn: { backgroundColor: '#D4AF37', paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center' },
    reviewSubmitBtnText: { color: '#2C2623', fontWeight: '700', fontSize: 12 },
    noReviewsText: { fontSize: 12, color: '#8A7E75', marginTop: 12, textAlign: 'center' },
    photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    photoThumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: '#EFECE6' },
    photoRemove: { position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: 10, backgroundColor: '#2C2623', alignItems: 'center', justifyContent: 'center' },
    photoAdd: { width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: '#CFC5BB', alignItems: 'center', justifyContent: 'center' },
    viewerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
    viewerImg: { width: '100%', height: '80%' },
    dashTabRow: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 12, gap: 8 },
    dashTab: { flex: 1, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: '#EFECE6', alignItems: 'center', flexDirection: 'row', justifyContent: 'center' },
    dashTabActive: { backgroundColor: '#2C2623' },
    dashTabText: { fontSize: 12, fontWeight: '700', color: '#6A625C' },
    dashTabTextActive: { color: '#D4AF37' },
    badgeContainer: { backgroundColor: '#E53E3E', borderRadius: 10, minWidth: 18, height: 18, paddingHorizontal: 4, marginLeft: 4, justifyContent: 'center', alignItems: 'center' },
    badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: 'bold', textAlign: 'center' },
    reviewCard: { backgroundColor: '#FFF', borderRadius: 12, borderWidth: 1, borderColor: '#EFECE6', padding: 12, marginTop: 10 },
    reviewAuthor: { fontSize: 13, fontWeight: '700', color: '#2C2623' },
    reviewDeleteText: { fontSize: 11, color: '#B0392C', fontWeight: '600' },
    reviewComment: { fontSize: 13, color: '#6A625C', marginTop: 4, lineHeight: 18 },
    likeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 4 },
    likeIcon: { fontSize: 14 },
    likeIconActive: {},
    likeCount: { fontSize: 12, color: '#8A7E75', fontWeight: '600' },
}, key => SCALED_STYLES.test(key))));
