import React, { useState, useEffect, useCallback } from 'react';
import {
    StyleSheet, Text, View, TextInput, TouchableOpacity,
    ScrollView, Image, Modal, Platform, ActivityIndicator,
    KeyboardAvoidingView, Alert, Linking, Switch,
} from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { metaEvents } from '@/lib/metaEvents';
import * as Haptics from 'expo-haptics';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import { supabase } from '../../lib/supabase';
import { useAuth } from '@/lib/auth/AuthProvider';
import { catalogResource } from '@/lib/catalog';
import { useOnForeground } from '@/lib/useOnForeground';
import { SERVICE_COLUMNS } from '@/lib/serviceColumns';
import { syncPushToken, sendLocalTestNotification, getNotificationPermissionStatus } from '../../lib/notifications';
import type { PortalTarget } from '@/lib/pushRoute';
import { uploadServiceVideo, deleteServiceVideo, getServiceVideos, localVideoThumb, ensureCover, MAX_VIDEO_SIZE } from '../../lib/videoUpload';
import { getPartnerRequestItems, answerRequest, subscribeToRequests, type PartnerRequestItem } from '../../lib/marketplace';
import { partnerActions, type PartnerAction } from '@/lib/requestModel';
import { catLabel, catEmoji } from '@/components/PackageBuilder';
import { AdBanner } from '@/components/AdBanner';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Feather } from '@expo/vector-icons';
import { Colors as Brand } from '@/constants/brand';
import type { CategoryFilter, EventType, Language } from './index';

import { premiumStyles } from '@/lib/typography';
import { scaled } from '@/lib/responsive';
import AuthHero from '@/components/ui/AuthHero';
import SocialSignIn from '@/components/auth/SocialSignIn';
import { getAppleCodeForDeletion, signOutGoogle } from '@/lib/socialAuth';
import { useUnreadCount } from '@/lib/chat';
import ConversationList from '@/components/chat/ConversationList';
import { CHAT_TEXT } from '@/components/chat/chatText';
import PartnerStats from '@/components/partner/PartnerStats';
import BusyDaysEditor from '@/components/calendar/BusyDaysEditor';
import { openLink } from '@/lib/openLink';
// ---------- Category tags (kept in sync with index.tsx) ----------
const CATEGORY_TAGS: Record<string, { id: string; az: string; ru: string; en: string }[]> = {
    venues: [
        { id: 'vip_level', az: 'VIP Səviyyə', ru: 'VIP уровень', en: 'VIP Level' },
        { id: 'palace', az: 'Dövlət Sarayı', ru: 'Дворец', en: 'Palace' },
        { id: 'panoramic', az: 'Panoram', ru: 'Панорама', en: 'Panoramic View' },
        { id: 'outdoor', az: 'Açıq Hava', ru: 'На улице', en: 'Outdoor' },
        { id: 'premium_hall', az: 'Premium Zal', ru: 'Премиум зал', en: 'Premium Hall' },
        { id: 'summer_terrace', az: 'Yay Terrası', ru: 'Летняя терраса', en: 'Summer Terrace' },
        { id: 'national_style', az: 'Milli Üslub', ru: 'Нац. стиль', en: 'National Style' },
        { id: 'restaurant_fun', az: 'Restoran & Əyləncə', ru: 'Ресторан и развлечения', en: 'Restaurant & Fun' },
    ],
    artists: [
        { id: 'pop_star', az: 'Pop Ulduzu', ru: 'Поп-звезда', en: 'Pop Star' },
        { id: 'live_vocal', az: 'Canlı Səs', ru: 'Живой вокал', en: 'Live Vocal' },
        { id: 'solo_singer', az: 'Solo Müğənni', ru: 'Солист', en: 'Solo Singer' },
        { id: 'peoples_artist', az: 'Xalq Artisti', ru: 'Народный артист', en: 'People\'s Artist' },
        { id: 'dj', az: 'DJ', ru: 'DJ', en: 'DJ' },
        { id: 'toastmaster', az: 'Toastmaster', ru: 'Тамада', en: 'Toastmaster' },
        { id: 'live_orchestra', az: 'Canlı Orkestr', ru: 'Живой оркестр', en: 'Live Orchestra' },
        { id: 'national_ensemble', az: 'Milli Ansambl', ru: 'Нац. ансамбль', en: 'National Ensemble' },
        { id: 'full_program', az: 'Tam Proqram', ru: 'Полная программа', en: 'Full Program' },
    ],
    dj: [
        { id: 'dj', az: 'DJ', ru: 'DJ', en: 'DJ' },
        { id: 'sound_system', az: 'Səs Sistemi', ru: 'Звуковая система', en: 'Sound System' },
        { id: 'light_show', az: 'İşıq Şousu', ru: 'Световое шоу', en: 'Light Show' },
        { id: 'open_format', az: 'Hər Janr', ru: 'Любой жанр', en: 'Open Format' },
        { id: 'national_music', az: 'Milli Musiqi', ru: 'Нац. музыка', en: 'National Music' },
        { id: 'mc_host', az: 'Aparıcılıq', ru: 'Ведущий', en: 'MC / Host' },
    ],
    media: [
        { id: 'pro_photographer', az: 'Peşəkar Fotoqraf', ru: 'Профессиональный фотограф', en: 'Professional Photographer' },
        { id: '4k_video', az: '4K Kino', ru: '4K видео', en: '4K Video' },
        { id: 'drone_footage', az: 'Aerofoto', ru: 'Аэросъёмка', en: 'Drone Footage' },
        { id: 'studio_shoot', az: 'Studiya Çəkilişi', ru: 'Студийная съёмка', en: 'Studio Shoot' },
        { id: 'photo_album', az: 'Foto Albom', ru: 'Фотоальбом', en: 'Photo Album' },
        { id: 'wedding_shoot', az: 'Toy Çəkilişi', ru: 'Свадебная съёмка', en: 'Wedding Shoot' },
    ],
    cars: [
        { id: 'rolls_royce', az: 'Rolls-Royce', ru: 'Rolls-Royce', en: 'Rolls-Royce' },
        { id: 'with_driver', az: 'Şofer Daxil', ru: 'С водителем', en: 'With Driver' },
        { id: 'decorated_interior', az: 'Bəzədilmiş Salon', ru: 'Украшенный салон', en: 'Decorated Interior' },
        { id: 'white_color', az: 'Ağ Rəng', ru: 'Белый цвет', en: 'White Color' },
        { id: 'premium_brand', az: 'Premium Marka', ru: 'Премиум марка', en: 'Premium Brand' },
    ],
    wedding_dress: [
        { id: 'rental', az: 'Kirayə', ru: 'Аренда', en: 'Rental' },
        { id: 'purchase', az: 'Alqı-satış', ru: 'Продажа', en: 'Purchase' },
        { id: 'designer_model', az: 'Dizayner Model', ru: 'Дизайнерская модель', en: 'Designer Model' },
        { id: 'custom_fitting', az: 'Ölçüyə Uyğunlaşdırma', ru: 'Подгонка по размеру', en: 'Custom Fitting' },
        { id: 'accessories_included', az: 'Aksessuarlar Daxil', ru: 'Аксессуары включены', en: 'Accessories Included' },
    ],
    flowers: [
        { id: 'bridal_bouquet', az: 'Gəlin Buketi', ru: 'Букет невесты', en: 'Bridal Bouquet' },
        { id: 'venue_decoration', az: 'Zal Bəzəyi', ru: 'Оформление зала', en: 'Venue Decoration' },
        { id: 'car_decoration', az: 'Maşın Bəzəyi', ru: 'Оформление авто', en: 'Car Decoration' },
        { id: 'fresh_flowers', az: 'Təzə Güllər', ru: 'Свежие цветы', en: 'Fresh Flowers' },
        { id: 'artificial_flowers', az: 'Süni Güllər', ru: 'Искусственные цветы', en: 'Artificial Flowers' },
    ],
    decor: [
        { id: 'stage_decoration', az: 'Səhnə Dekoru', ru: 'Оформление сцены', en: 'Stage Decoration' },
        { id: 'table_decoration', az: 'Masa Dekoru', ru: 'Оформление столов', en: 'Table Decoration' },
        { id: 'photo_zone', az: 'Foto Zona', ru: 'Фотозона', en: 'Photo Zone' },
        { id: 'balloon_decor', az: 'Şar Dekoru', ru: 'Оформление шарами', en: 'Balloon Decor' },
        { id: 'lighting_decor', az: 'İşıqlandırma', ru: 'Световое оформление', en: 'Lighting' },
        { id: 'khyna_decor', az: 'Xına Dekoru', ru: 'Оформление хны', en: 'Khyna Decor' },
        { id: 'wedding_arch', az: 'Toy Tağı', ru: 'Свадебная арка', en: 'Wedding Arch' },
    ],
    tourism: [
        { id: 'international', az: 'Xarici Ölkə', ru: 'За границей', en: 'International' },
        { id: 'local_tours', az: 'Yerli Turlar', ru: 'Местные туры', en: 'Local Tours' },
        { id: 'all_inclusive', az: 'All Inclusive', ru: 'Всё включено', en: 'All Inclusive' },
        { id: 'beach_vacation', az: 'Sahil İstirahəti', ru: 'Пляжный отдых', en: 'Beach Vacation' },
        { id: 'vip_package', az: 'VIP Paket', ru: 'VIP пакет', en: 'VIP Package' },
    ],
};

const PORTAL_TEXT = {
    az: {
        login: 'Daxil ol', signup: 'Qeydiyyatdan keç', email: 'Email', password: 'Şifrə',
        loginBtn: 'DAXİL OL', signupBtn: 'QEYDİYYATDAN KEÇ', switchToSignup: 'Hesabın yoxdur? Qeydiyyatdan keç',
        switchToLogin: 'Artıq hesabın var? Daxil ol', logout: 'Çıxış', logoutConfirmMsg: 'Hesabdan çıxmaq istədiyinizə əminsiniz?', logoutYes: 'Çıx', logoutNo: 'Ləğv et', myServices: 'Xidmətlərim',
        myOrders: 'Müraciətlər', noOrders: 'Hələ heç bir müraciət yoxdur',
        noOrdersSub: 'Xidmətiniz təsdiqləndikdən sonra müştəri müraciətləri burada görünəcək',
        orderNew: 'Yeni', orderSeen: 'Baxıldı', orderContacted: 'Əlaqə saxlanıldı', orderCompleted: 'Tamamlandı',
        orderGuests: 'qonaq', orderMarkContacted: 'Əlaqə saxlanıldı işarələ', orderCustomer: 'Müştəri',
        promoLabel: 'Promo 5% endirim', orderPromo: 'Promo',
        addNew: '+ Yeni xidmət əlavə et', edit: 'Redaktə et', delete: 'Sil', save: 'SAXLA',
        cancel: 'Ləğv et', deleteConfirmTitle: 'Silinsin?', deleteConfirmMsg: 'Bu xidməti silmək istədiyinizə əminsiniz? Bu geri qaytarıla bilməz.',
        deleteConfirmYes: 'Bəli, sil', deleteConfirmNo: 'Xeyr', statusPending: 'Gözləyir', statusApproved: 'Təsdiqləndi', statusRejected: 'Rədd edildi',
        noServices: 'Hələ heç bir xidmətiniz yoxdur', noServicesSub: 'Aşağıdakı düymə ilə ilk xidmətinizi əlavə edin',
        authError: 'Xəta baş verdi. Yenidən cəhd edin.', emailInvalid: 'Düzgün email daxil edin',
        passwordShort: 'Şifrə ən azı 6 simvol olmalıdır', accountSettings: 'Hesab Ayarları',
        notifEnable: 'Bildirişləri aktivləşdir', notifGranted: 'Bildirişlər aktivdir ✅', notifDenied: 'İcazə verilmədi. Telefon ayarlarından aktivləşdirin.',
        forgotPasswordLink: 'Şifrəni unutmusunuz?', forgotPasswordTitle: 'Şifrəni Bərpa Et',
        privacyAgreePrefix: 'Şəxsi məlumatlarımın işlənməsinə razıyam.', privacyPolicyLink: 'Məxfilik Siyasəti',
        privacyRequired: 'Davam etmək üçün Məxfilik Siyasətini qəbul edin',
        confirmSignupTitle: 'Emaili Təsdiqləyin', confirmSignupDesc: 'Email ünvanınıza göndərilən 6 rəqəmli kodu daxil edin.',
        confirmBtn: 'TƏSDİQLƏ',
        forgotPasswordDesc: 'Email ünvanınızı daxil edin, sizə təsdiq kodu göndərəcəyik.',
        sendResetCode: 'KOD GÖNDƏR', resetCodeSent: 'Kod email ünvanınıza göndərildi. Aşağıya daxil edin.',
        otpCode: 'Təsdiq Kodu', otpRequired: 'Kodu daxil edin', newPassword: 'Yeni Şifrə',
        resetPasswordBtn: 'ŞİFRƏNİ YENİLƏ', backToLogin: '‹ Girişə qayıt',
        deleteAccount: 'Hesabı Sil', deleteAccountDesc: 'Hesabınızı və bütün xidmətlərinizi həmişəlik silər.',
        deleteAccountConfirmMsg: 'Hesabınızı silmək istədiyinizə əminsiniz? Bütün xidmətləriniz həmişəlik silinəcək. Bu geri qaytarıla bilməz.',
        deletePwPrompt: 'Təsdiq üçün parolunuzu daxil edin', deletePwWrong: 'Parol yanlışdır',
        back: '‹ Geri', partnerName: 'Xidmətin adı', partnerNamePh: 'Məs: Elux Event Hall',
        partnerCategory: 'Kateqoriya', partnerPrice: 'Qiymət (AZN)', partnerPricePh: 'Məs: 150',
        partnerUnit: 'Ölçü vahidi', partnerAddress: 'Ünvan', partnerAddressPh: 'Şəhər, küçə',
        partnerPhone: 'Əlaqə telefonu', partnerDescription: 'Təsvir', partnerDescriptionPh: 'Xidmətiniz haqqında qısa məlumat',
        partnerCapacity: 'Tutum (istəyə bağlı)', partnerCapacityPh: 'Məs: 200-500', partnerImageUrl: 'Şəkillər',
        partnerImagePick: '📷 Şəkil seç', partnerImageNeedTitle: 'Şəkil əlavə etməzdən əvvəl xidmətin adını yazın',
        partnerTags: 'Xüsusiyyətlər', partnerEventTypes: 'Hansı tədbirlərə uyğundur', partnerSubmit: 'GÖNDƏR',
        partnerSubmitting: 'GÖNDƏRİLİR...', catVenuesShort: 'Zal', catArtistsShort: 'Artist', catDjShort: 'DJ', catMediaShort: 'Foto/Video', catCarsShort: 'Kortej',
        catWeddingDressShort: 'Gəlinlik', catFlowersShort: 'Gül', catDecorShort: 'Dekor', catTourismShort: 'Bal Ayı',
        wedding: 'Toy', khyna: 'Xına', birthday: 'Ad günü', savedNeedsReview: 'Dəyişiklikləriniz saxlanıldı, yenidən yoxlanışa göndərildi.',
    },
    ru: {
        login: 'Войти', signup: 'Регистрация', email: 'Email', password: 'Пароль',
        loginBtn: 'ВОЙТИ', signupBtn: 'ЗАРЕГИСТРИРОВАТЬСЯ', switchToSignup: 'Нет аккаунта? Зарегистрироваться',
        switchToLogin: 'Уже есть аккаунт? Войти', logout: 'Выйти', logoutConfirmMsg: 'Вы уверены, что хотите выйти из аккаунта?', logoutYes: 'Выйти', logoutNo: 'Отмена', myServices: 'Услуги',
        myOrders: 'Заявки', noOrders: 'Пока нет заявок',
        noOrdersSub: 'После одобрения услуги здесь появятся заявки клиентов',
        orderNew: 'Новая', orderSeen: 'Просмотрено', orderContacted: 'Связались', orderCompleted: 'Завершено',
        orderGuests: 'гостей', orderMarkContacted: 'Отметить как связались', orderCustomer: 'Клиент',
        promoLabel: 'Промо: скидка 5%', orderPromo: 'Промо',
        addNew: '+ Добавить новую услугу', edit: 'Редактировать', delete: 'Удалить', save: 'СОХРАНИТЬ',
        cancel: 'Отмена', deleteConfirmTitle: 'Удалить?', deleteConfirmMsg: 'Вы уверены, что хотите удалить эту услугу? Это нельзя отменить.',
        deleteConfirmYes: 'Да, удалить', deleteConfirmNo: 'Нет', statusPending: 'На проверке', statusApproved: 'Одобрено', statusRejected: 'Отклонено',
        noServices: 'У вас пока нет услуг', noServicesSub: 'Добавьте первую услугу с помощью кнопки ниже',
        authError: 'Произошла ошибка. Попробуйте снова.', emailInvalid: 'Введите корректный email',
        passwordShort: 'Пароль должен быть не менее 6 символов', accountSettings: 'Настройки аккаунта',
        notifEnable: 'Включить уведомления', notifGranted: 'Уведомления включены ✅', notifDenied: 'Доступ не предоставлен. Включите в настройках телефона.',
        forgotPasswordLink: 'Забыли пароль?', forgotPasswordTitle: 'Восстановление пароля',
        privacyAgreePrefix: 'Я согласен(на) на обработку персональных данных.', privacyPolicyLink: 'Политика конфиденциальности',
        privacyRequired: 'Для продолжения примите Политику конфиденциальности',
        confirmSignupTitle: 'Подтвердите Email', confirmSignupDesc: 'Введите 6-значный код, отправленный на ваш email.',
        confirmBtn: 'ПОДТВЕРДИТЬ',
        forgotPasswordDesc: 'Введите email, мы отправим вам код подтверждения.',
        sendResetCode: 'ОТПРАВИТЬ КОД', resetCodeSent: 'Код отправлен на ваш email. Введите его ниже.',
        otpCode: 'Код подтверждения', otpRequired: 'Введите код', newPassword: 'Новый пароль',
        resetPasswordBtn: 'ОБНОВИТЬ ПАРОЛЬ', backToLogin: '‹ Назад ко входу',
        deleteAccount: 'Удалить аккаунт', deleteAccountDesc: 'Безвозвратно удалит аккаунт и все ваши услуги.',
        deleteAccountConfirmMsg: 'Вы уверены, что хотите удалить аккаунт? Все ваши услуги будут удалены безвозвратно. Это нельзя отменить.',
        deletePwPrompt: 'Введите пароль для подтверждения', deletePwWrong: 'Неверный пароль',
        back: '‹ Назад', partnerName: 'Название услуги', partnerNamePh: 'Напр: Elux Event Hall',
        partnerCategory: 'Категория', partnerPrice: 'Цена (AZN)', partnerPricePh: 'Напр: 150',
        partnerUnit: 'Единица измерения', partnerAddress: 'Адрес', partnerAddressPh: 'Город, улица',
        partnerPhone: 'Контактный телефон', partnerDescription: 'Описание', partnerDescriptionPh: 'Краткая информация о вашей услуге',
        partnerCapacity: 'Вместимость (необязательно)', partnerCapacityPh: 'Напр: 200-500', partnerImageUrl: 'Фото',
        partnerImagePick: '📷 Выбрать фото', partnerImageNeedTitle: 'Сначала укажите название услуги',
        partnerTags: 'Особенности', partnerEventTypes: 'Подходит для мероприятий', partnerSubmit: 'ОТПРАВИТЬ',
        partnerSubmitting: 'ОТПРАВКА...', catVenuesShort: 'Зал', catArtistsShort: 'Артист', catDjShort: 'DJ', catMediaShort: 'Фото/Видео', catCarsShort: 'Кортеж',
        catWeddingDressShort: 'Платье', catFlowersShort: 'Цветы', catDecorShort: 'Декор', catTourismShort: 'Медовый месяц',
        wedding: 'Свадьба', khyna: 'Хна', birthday: 'День рождения', savedNeedsReview: 'Изменения сохранены и отправлены на повторную проверку.',
    },
    en: {
        login: 'Log In', signup: 'Sign Up', email: 'Email', password: 'Password',
        loginBtn: 'LOG IN', signupBtn: 'SIGN UP', switchToSignup: "Don't have an account? Sign up",
        switchToLogin: 'Already have an account? Log in', logout: 'Log Out', logoutConfirmMsg: 'Are you sure you want to log out?', logoutYes: 'Log Out', logoutNo: 'Cancel', myServices: 'Services',
        myOrders: 'Orders', noOrders: 'No orders yet',
        noOrdersSub: 'Once your service is approved, customer orders will appear here',
        orderNew: 'New', orderSeen: 'Seen', orderContacted: 'Contacted', orderCompleted: 'Completed',
        orderGuests: 'guests', orderMarkContacted: 'Mark as contacted', orderCustomer: 'Customer',
        promoLabel: 'Promo 5% discount', orderPromo: 'Promo',
        addNew: '+ Add new service', edit: 'Edit', delete: 'Delete', save: 'SAVE',
        cancel: 'Cancel', deleteConfirmTitle: 'Delete?', deleteConfirmMsg: 'Are you sure you want to delete this service? This cannot be undone.',
        deleteConfirmYes: 'Yes, delete', deleteConfirmNo: 'No', statusPending: 'Pending', statusApproved: 'Approved', statusRejected: 'Rejected',
        noServices: "You don't have any services yet", noServicesSub: 'Add your first service using the button below',
        authError: 'An error occurred. Please try again.', emailInvalid: 'Please enter a valid email',
        passwordShort: 'Password must be at least 6 characters', accountSettings: 'Account Settings',
        notifEnable: 'Enable notifications', notifGranted: 'Notifications enabled ✅', notifDenied: 'Permission denied. Enable it in phone settings.',
        forgotPasswordLink: 'Forgot password?', forgotPasswordTitle: 'Reset Password',
        privacyAgreePrefix: 'I agree to the processing of my personal data.', privacyPolicyLink: 'Privacy Policy',
        privacyRequired: 'Please accept the Privacy Policy to continue',
        confirmSignupTitle: 'Confirm Your Email', confirmSignupDesc: 'Enter the 6-digit code sent to your email.',
        confirmBtn: 'CONFIRM',
        forgotPasswordDesc: 'Enter your email, we will send you a verification code.',
        sendResetCode: 'SEND CODE', resetCodeSent: 'A code was sent to your email. Enter it below.',
        otpCode: 'Verification Code', otpRequired: 'Please enter the code', newPassword: 'New Password',
        resetPasswordBtn: 'UPDATE PASSWORD', backToLogin: '‹ Back to login',
        deleteAccount: 'Delete Account', deleteAccountDesc: 'Permanently deletes your account and all your services.',
        deleteAccountConfirmMsg: 'Are you sure you want to delete your account? All your services will be permanently deleted. This cannot be undone.',
        deletePwPrompt: 'Enter your password to confirm', deletePwWrong: 'Wrong password',
        back: '‹ Back', partnerName: 'Service name', partnerNamePh: 'E.g: Elux Event Hall',
        partnerCategory: 'Category', partnerPrice: 'Price (AZN)', partnerPricePh: 'E.g: 150',
        partnerUnit: 'Unit', partnerAddress: 'Address', partnerAddressPh: 'City, street',
        partnerPhone: 'Contact phone', partnerDescription: 'Description', partnerDescriptionPh: 'Brief information about your service',
        partnerCapacity: 'Capacity (optional)', partnerCapacityPh: 'E.g: 200-500', partnerImageUrl: 'Photos',
        partnerImagePick: '📷 Pick a photo', partnerImageNeedTitle: 'Please enter the service name first',
        partnerTags: 'Features', partnerEventTypes: 'Suitable for events', partnerSubmit: 'SUBMIT',
        partnerSubmitting: 'SUBMITTING...', catVenuesShort: 'Venue', catArtistsShort: 'Artist', catDjShort: 'DJ', catMediaShort: 'Photo/Video', catCarsShort: 'Cortege',
        catWeddingDressShort: 'Dress', catFlowersShort: 'Flowers', catDecorShort: 'Decor', catTourismShort: 'Honeymoon',
        wedding: 'Wedding', khyna: 'Khyna', birthday: 'Birthday', savedNeedsReview: 'Your changes were saved and sent for re-review.',
    },
};

interface PartnerService {
    id: string;
    title: string;
    category: CategoryFilter;
    price: number;
    unit: string;
    address: string;
    phone: string;
    description: string;
    capacity: string | null;
    img: string | null;
    images: string[];
    tags: string[];
    event_type: EventType[];
    status: 'pending' | 'approved' | 'rejected';
    owner_id: string;
    promo_active?: boolean;
}

interface PartnerOrder {
    id: string;
    created_at: string;
    service_title: string;
    customer_name: string;
    customer_phone: string;
    event_date: string;
    guests_count: number;
    item_price: number;
    status: 'new' | 'seen' | 'contacted' | 'completed';
    promo_code?: string | null;
    discount_percent?: number;
}

const slugify = (input: string) => {
    return (input.trim() || 'partner')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/ə/g, 'e').replace(/ö/g, 'o').replace(/ü/g, 'u')
        .replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ı/g, 'i')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'partner';
};

// Uploaded photos must stay under ~150 KB. Tries the sharpest setting first
// and steps down only until a version fits; returns the JPEG as base64.
const MAX_UPLOAD_BYTES = 120 * 1024;
const COMPRESS_STEPS = [
    { width: 1000, quality: 0.65 },
    { width: 1000, quality: 0.6 },
    { width: 1000, quality: 0.55 },
    { width: 1000, quality: 0.45 },
    { width: 900, quality: 0.4 },
    { width: 800, quality: 0.35 },
    { width: 720, quality: 0.3 },
];
const compressForUpload = async (uri: string): Promise<string> => {
    let base64 = '';
    for (const step of COMPRESS_STEPS) {
        const out = await ImageManipulator.manipulateAsync(
            uri,
            [{ resize: { width: step.width } }],
            { compress: step.quality, format: ImageManipulator.SaveFormat.JPEG }
        );
        base64 = await FileSystem.readAsStringAsync(out.uri, { encoding: 'base64' });
        // base64 is 4 characters per 3 bytes
        if (base64.length * 0.75 <= MAX_UPLOAD_BYTES) break;
    }
    return base64;
};

// Small ~400px thumbnail (cheap to download & decode) for list/grid tiles.
const makeThumb = async (uri: string): Promise<string> => {
    const out = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: 400 } }],
        { compress: 0.4, format: ImageManipulator.SaveFormat.JPEG }
    );
    return FileSystem.readAsStringAsync(out.uri, { encoding: 'base64' });
};

function NewPasswordScreen({ lang, onDone }: { lang: Language; onDone: () => void }) {
    const t = PORTAL_TEXT[lang];
    const [newPassword, setNewPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');

    const handleUpdate = async () => {
        setErrorMsg('');
        if (newPassword.length < 6) {
            setErrorMsg(t.passwordShort);
            return;
        }
        setLoading(true);
        try {
            const { error } = await supabase.auth.updateUser({ password: newPassword });
            if (error) throw error;
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onDone();
        } catch (e: any) {
            setErrorMsg(e?.message || t.authError);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
            setLoading(false);
        }
    };

    return (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={styles.authContainer} keyboardShouldPersistTaps="handled">
                <Text style={styles.authTitle}>{t.newPassword}</Text>
                <Text style={styles.authSubtext}>{t.forgotPasswordDesc}</Text>
                <TextInput
                    style={styles.partnerInput}
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry
                    autoCapitalize="none"
                    placeholder="••••••••"
                    placeholderTextColor="#A0968E"
                />
                {errorMsg ? <Text style={styles.authError}>{errorMsg}</Text> : null}
                <Button label={t.resetPasswordBtn} variant="gold" fullWidth loading={loading} onPress={handleUpdate} style={{ marginTop: 18 }} />
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

function AuthScreen({ lang, onAuthed }: { lang: Language; onAuthed: () => void }) {
    const t = PORTAL_TEXT[lang];
    const { signInAs } = useAuth();
    const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset' | 'confirm'>('login');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [otpCode, setOtpCode] = useState('');
    const [confirmCode, setConfirmCode] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');
    const [infoMsg, setInfoMsg] = useState('');
    const [privacyAccepted, setPrivacyAccepted] = useState(false);

    const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

    const handleSubmit = async () => {
        setErrorMsg('');
        if (!emailValid) {
            setErrorMsg(t.emailInvalid);
            return;
        }
        if (password.length < 6) {
            setErrorMsg(t.passwordShort);
            return;
        }
        if (mode === 'signup' && !privacyAccepted) {
            setErrorMsg(t.privacyRequired);
            return;
        }
        setLoading(true);
        try {
            if (mode === 'signup') {
                const { error } = await supabase.auth.signUp({ email: email.trim(), password });
                if (error) throw error;
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                setMode('confirm');
                setLoading(false);
                return;
                        } else {
                const result = await signInAs({
                    role: 'partner',
                    email: email.trim(),
                    run: () => supabase.auth.signInWithPassword({ email: email.trim(), password }),
                });
                if (!result.ok) {
                    if (result.reason === 'wrongRole') {
                        setErrorMsg('Bu hesab, müştəri kimi qeydiyyatdan keçib. Partnyor girişi üçün, ayrı hesab yaradın.');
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
                role: 'partner',
                email: email.trim(),
                run: () => supabase.auth.verifyOtp({ email: email.trim(), token: confirmCode.trim(), type: 'signup' }),
            });
            if (!result.ok) {
                if (result.reason === 'wrongRole') {
                    setErrorMsg('Bu hesab, müştəri kimi qeydiyyatdan keçib. Partnyor girişi üçün, ayrı hesab yaradın.');
                    setLoading(false);
                    return;
                }
                throw result.error ?? new Error(t.authError);
            }
            metaEvents.completeRegistration('partner');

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
        setInfoMsg('');
        if (!emailValid) {
            setErrorMsg(t.emailInvalid);
            return;
        }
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
        if (!otpCode.trim()) {
            setErrorMsg(t.otpRequired);
            return;
        }
        if (newPassword.length < 6) {
            setErrorMsg(t.passwordShort);
            return;
        }
        setLoading(true);
        try {
            const result = await signInAs({
                role: 'partner',
                email: email.trim(),
                run: async () => {
                    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: otpCode.trim(), type: 'recovery' });
                    if (error) return { error };
                    return supabase.auth.updateUser({ password: newPassword });
                },
            });
            if (!result.ok) {
                if (result.reason === 'wrongRole') {
                    setErrorMsg('Bu hesab, müştəri kimi qeydiyyatdan keçib. Partnyor girişi üçün, ayrı hesab yaradın.');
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
                    <Text style={styles.partnerLabel}>{t.otpCode}</Text>
                    <TextInput
                        style={styles.partnerInput}
                        value={confirmCode}
                        onChangeText={setConfirmCode}
                        keyboardType="number-pad"
                        placeholder="123456"
                        placeholderTextColor="#A0968E"
                    />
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
                            <Text style={styles.partnerLabel}>{t.email}</Text>
                            <TextInput
                                style={styles.partnerInput}
                                value={email}
                                onChangeText={setEmail}
                                autoCapitalize="none"
                                keyboardType="email-address"
                                placeholder="name@example.com"
                                placeholderTextColor="#A0968E"
                            />
                            {errorMsg ? <Text style={styles.authError}>{errorMsg}</Text> : null}
                            <Button label={t.sendResetCode} variant="gold" fullWidth loading={loading} onPress={handleSendResetCode} style={{ marginTop: 18 }} />
                        </>
                    ) : (
                        <>
                            <Text style={styles.authSubtext}>{t.resetCodeSent}</Text>
                            <Text style={styles.partnerLabel}>{t.otpCode}</Text>
                            <TextInput
                                style={styles.partnerInput}
                                value={otpCode}
                                onChangeText={setOtpCode}
                                keyboardType="number-pad"
                                placeholder="123456"
                                placeholderTextColor="#A0968E"
                            />
                            <Text style={styles.partnerLabel}>{t.newPassword}</Text>
                            <TextInput
                                style={styles.partnerInput}
                                value={newPassword}
                                onChangeText={setNewPassword}
                                secureTextEntry
                                autoCapitalize="none"
                                placeholder="••••••••"
                                placeholderTextColor="#A0968E"
                            />
                            {errorMsg ? <Text style={styles.authError}>{errorMsg}</Text> : null}
                            <Button label={t.resetPasswordBtn} variant="gold" fullWidth loading={loading} onPress={handleVerifyAndReset} style={{ marginTop: 18 }} />
                        </>
                    )}

                    <TouchableOpacity style={{ marginTop: 16, alignItems: 'center' }} onPress={() => { setMode('login'); setErrorMsg(''); setInfoMsg(''); }}>
                        <Text style={styles.authSwitchText}>{t.backToLogin}</Text>
                    </TouchableOpacity>
                </ScrollView>
            </KeyboardAvoidingView>
        );
    }

    return (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={styles.authContainer} keyboardShouldPersistTaps="handled">
                <AuthHero kicker={({ az: 'Partnyor kabineti', ru: 'Кабинет партнёра', en: 'Partner studio' } as const)[lang]} subtitle={({ az: 'Xidmətlərinizi minlərlə cütlüyə təqdim edin.', ru: 'Покажите свои услуги тысячам пар.', en: 'Present your services to thousands of couples.' } as const)[lang]} />
                <View style={styles.authModeSwitcher}>
                    <TouchableOpacity
                        style={[styles.authModeTab, mode === 'login' && styles.authModeTabActive]}
                        onPress={() => { setMode('login'); setErrorMsg(''); }}
                    >
                        <Text style={[styles.authModeTabText, mode === 'login' && styles.authModeTabTextActive]}>{t.login}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.authModeTab, mode === 'signup' && styles.authModeTabActive]}
                        onPress={() => { setMode('signup'); setErrorMsg(''); }}
                    >
                        <Text style={[styles.authModeTabText, mode === 'signup' && styles.authModeTabTextActive]}>{t.signup}</Text>
                    </TouchableOpacity>
                </View>

                <Text style={styles.partnerLabel}>{t.email}</Text>
                <TextInput
                    style={styles.partnerInput}
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    placeholder="name@example.com"
                    placeholderTextColor="#A0968E"
                />

                <Text style={styles.partnerLabel}>{t.password}</Text>
                <TextInput
                    style={styles.partnerInput}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoCapitalize="none"
                    placeholder="••••••••"
                    placeholderTextColor="#A0968E"
                />

                {mode === 'login' && (
                    <TouchableOpacity style={{ marginTop: 8, alignItems: 'flex-end' }} onPress={() => { setMode('forgot'); setErrorMsg(''); }}>
                        <Text style={styles.authForgotText}>{t.forgotPasswordLink}</Text>
                    </TouchableOpacity>
                )}

                {mode === 'signup' && (
                    <TouchableOpacity
                        style={{ flexDirection: 'row', alignItems: 'center', marginTop: 16 }}
                        onPress={() => setPrivacyAccepted(!privacyAccepted)}
                        activeOpacity={0.7}
                    >
                        <View style={{
                            width: 20, height: 20, borderRadius: 4, borderWidth: 1.5,
                            borderColor: privacyAccepted ? '#D4AF37' : '#8A7E75',
                            backgroundColor: privacyAccepted ? '#D4AF37' : 'transparent',
                            justifyContent: 'center', alignItems: 'center', marginRight: 8,
                        }}>
                            {privacyAccepted && <Text style={{ color: '#FFF', fontSize: 12, fontWeight: '700' }}>✓</Text>}
                        </View>
                        <Text style={{ fontSize: 12, color: '#6A625C', flex: 1 }}>
                            {t.privacyAgreePrefix}{' '}
                            <Text
                                style={{ color: '#D4AF37', textDecorationLine: 'underline' }}
                                onPress={() => openLink('https://atitor1401-svg.github.io/ToyOlsun/index.html')}
                            >
                                {t.privacyPolicyLink}
                            </Text>
                        </Text>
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

                <SocialSignIn lang={lang} role="partner" disabled={loading} onAuthed={onAuthed} />

                <AdBanner />
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

function ServiceForm({
    lang, initial, onSaved, onCancel,
}: {
    lang: Language;
    initial: Partial<PartnerService> | null;
    onSaved: () => void;
    onCancel: () => void;
}) {
    const t = PORTAL_TEXT[lang];
    const { userId } = useAuth();
    const [title, setTitle] = useState(initial?.title || '');
    const [category, setCategory] = useState<CategoryFilter>((initial?.category as CategoryFilter) || 'venues');
    const [price, setPrice] = useState(initial?.price ? String(initial.price) : '');
    const [unit, setUnit] = useState(initial?.unit || 'AZN / nəfər');
    const [address, setAddress] = useState(initial?.address || '');
    const [phone, setPhone] = useState(initial?.phone || '+994 ');
    const [description, setDescription] = useState(initial?.description || '');
    const [capacity, setCapacity] = useState(initial?.capacity || '');
    const [images, setImages] = useState<string[]>(initial?.images || []);
    const [videoUris, setVideoUris] = useState<{ uri: string; thumb?: string }[]>([]); // newly picked local videos (not yet uploaded)
    const [existingVideos, setExistingVideos] = useState<{ id: string; status: string; thumbnail_url?: string }[]>([]);
    const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({}); // per-video upload fraction (keyed by uri)
    const MAX_VIDEOS = 3;
    const videoCount = videoUris.length + existingVideos.length;
    useEffect(() => {
        const sid = initial?.id;
        if (sid == null) return;
        let alive = true;
        getServiceVideos(Number(sid)).then(async (videos) => {
            if (!alive) return;
            setExistingVideos(videos);
            // Videos uploaded without a cover get one now, one at a time.
            for (const v of videos.filter(x => x.status === 'ready' && !x.thumbnail_url)) {
                const url = await ensureCover(v.id);
                if (!alive) return;
                if (url) setExistingVideos(prev => prev.map(x => (x.id === v.id ? { ...x, thumbnail_url: url } : x)));
            }
        }).catch((e) => console.warn('Videos not loaded:', e));
        return () => { alive = false; };
    }, [initial?.id]);
    const legacyTagToId = (tagText: string): string | null => {
        for (const catTags of Object.values(CATEGORY_TAGS)) {
            const match = catTags.find(t => t.az === tagText || t.ru === tagText || t.en === tagText);
            if (match) return match.id;
        }
        return null;
    };

    const normalizeInitialTags = (rawTags: string[] | undefined): string[] => {
        if (!rawTags) return [];
        return rawTags
            .map(t => legacyTagToId(t) || t) // convert legacy text tags to id; keep unknown as-is
            .filter((t, idx, arr) => arr.indexOf(t) === idx); // de-duplicate
    };

    const [tags, setTags] = useState<string[]>(normalizeInitialTags(initial?.tags));
    const [eventTypes, setEventTypes] = useState<EventType[]>(initial?.event_type?.length ? initial.event_type : ['wedding']);
    const [uploading, setUploading] = useState(false);
    const [saving, setSaving] = useState(false);

    const toggleTag = (tag: string) => setTags(prev => prev.includes(tag) ? prev.filter(x => x !== tag) : [...prev, tag]);
    const toggleEvt = (evt: EventType) => setEventTypes(prev => {
        if (prev.includes(evt)) {
            if (prev.length === 1) return prev;
            return prev.filter(e => e !== evt);
        }
        return [...prev, evt];
    });
    const changeCategory = (cat: CategoryFilter) => { setCategory(cat); setTags([]); };

    const openPhotoSettings = () => {
        Alert.alert(
            lang === 'ru' ? 'Нет доступа к фото' : lang === 'en' ? 'No photo access' : 'Şəkillərə icazə yoxdur',
            lang === 'ru' ? 'Вы запретили доступ к фото. Чтобы добавить фото, включите доступ в настройках iPhone.' : lang === 'en' ? 'Photo access was denied. To add photos, enable it in iPhone Settings.' : 'Şəkillərə icazəni rədd etmisiniz. Şəkil əlavə etmək üçün iPhone ayarlarından icazə verin.',
            [
                { text: lang === 'ru' ? 'Отмена' : lang === 'en' ? 'Cancel' : 'Ləğv et', style: 'cancel' },
                { text: lang === 'ru' ? 'Открыть настройки' : lang === 'en' ? 'Open Settings' : 'Ayarları aç', onPress: () => Linking.openSettings() },
            ],
        );
    };
    const pickVideo = async () => {
        if (!title.trim()) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); return; }
        if (videoCount >= MAX_VIDEOS) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); return; }
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) { openPhotoSettings(); return; }
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['videos'],
            videoMaxDuration: 60,
            quality: 1,
        });
        if (result.canceled || !result.assets?.length) return;
        const asset = result.assets[0];
        const info = await FileSystem.getInfoAsync(asset.uri);
        const size = (info as any)?.size || 0;
        if (size > MAX_VIDEO_SIZE) {
            Alert.alert(
                lang === 'ru' ? 'Видео слишком большое' : lang === 'en' ? 'Video too large' : 'Video çox böyükdür',
                lang === 'ru' ? 'Максимум 60 МБ. Выберите видео покороче.' : lang === 'en' ? 'Max 60 MB. Pick a shorter video.' : 'Maksimum 60 MB. Daha qısa video seçin.',
            );
            return;
        }
        if (asset.duration && asset.duration > 61000) { // expo-image-picker reports ms; allow 1s slack
            Alert.alert(
                lang === 'ru' ? 'Видео слишком длинное' : lang === 'en' ? 'Video too long' : 'Video çox uzundur',
                lang === 'ru' ? 'Максимум 1 минута. Выберите видео покороче.' : lang === 'en' ? 'Max 1 minute. Pick a shorter video.' : 'Maksimum 1 dəqiqə. Daha qısa video seçin.',
            );
            return;
        }
        const thumb = await localVideoThumb(asset.uri);
        setVideoUris((prev) => [...prev, { uri: asset.uri, thumb }]);
        Haptics.selectionAsync();
    };
    const videoErrorText = (e: any) => e?.message === 'session_ended'
        ? (lang === 'ru' ? 'Сессия завершена. Войдите снова.' : lang === 'en' ? 'Your session ended. Please sign in again.' : 'Sessiya bitib. Yenidən daxil olun.')
        : (lang === 'ru' ? 'Попробуйте ещё раз.' : lang === 'en' ? 'Please try again.' : 'Yenidən cəhd edin.');
    const removeExistingVideo = async (v: { id: string; status: string }) => {
        setExistingVideos((prev) => prev.filter((x) => x.id !== v.id));
        try {
            await deleteServiceVideo(v.id);
            catalogResource.invalidate();
        } catch (e: any) {
            console.warn('Video not deleted:', e);
            setExistingVideos((prev) => [...prev, v]);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            const title = lang === 'ru' ? 'Видео не удалено' : lang === 'en' ? 'Video not deleted' : 'Video silinmədi';
            Alert.alert(title, videoErrorText(e));
        }
    };

    const pickImages = async () => {
        if (!title.trim()) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            return;
        }
        if (images.length >= 6) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            return;
        }
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) { openPhotoSettings(); return; }
        const remaining = 6 - images.length;
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.7,
            allowsMultipleSelection: true,
            selectionLimit: remaining,
            aspect: [4, 5],
        });
        if (result.canceled || !result.assets || result.assets.length === 0) return;

        setUploading(true);
        try {
            const ownerSeg = userId || 'anon'; // each partner gets their OWN folder — never shared by title
            const folderSlug = slugify(title);
            const uploaded: string[] = [];
            for (const asset of result.assets) {
                const base64 = await compressForUpload(asset.uri);
                const fileName = `partners/${ownerSeg}/${folderSlug}/${Date.now()}-${Math.floor(Math.random() * 100000)}.jpg`;
                const contentType = 'image/jpeg';
                const { error } = await supabase.storage.from('images').upload(fileName, decode(base64), { contentType, upsert: false, cacheControl: '31536000' });
                if (error) throw error;
                // Upload a small thumbnail next to it. Best-effort: if this fails
                // (e.g. network), the photo is still saved and ThumbImage falls
                // back to the full image — so the upload is never lost.
                try {
                    const thumb64 = await makeThumb(asset.uri);
                    await supabase.storage.from('images').upload(fileName.replace(/\.jpg$/i, '_t.jpg'), decode(thumb64), { contentType, upsert: false, cacheControl: '31536000' });
                } catch (te) { console.warn('Thumbnail upload failed (non-fatal):', te); }
                const { data } = supabase.storage.from('images').getPublicUrl(fileName);
                if (data?.publicUrl) uploaded.push(data.publicUrl);
            }
            setImages(prev => [...prev, ...uploaded].slice(0, 6));
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch (e) {
            console.error('Image upload error:', e);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
            setUploading(false);
        }
    };

    const removeImage = (url: string) => {
        setImages(prev => prev.filter(u => u !== url));
        // Best-effort: also delete the file from Storage so it doesn't take up space
        try {
            const marker = '/object/public/images/';
            const idx = url.indexOf(marker);
            if (idx !== -1) {
                const path = url.slice(idx + marker.length);
                // remove the full image and its thumbnail together
                supabase.storage.from('images').remove([path, path.replace(/\.jpg$/i, '_t.jpg')]).catch((e: unknown) => console.warn('PartnerPortal:', e));
            }
        } catch {
            // Non-fatal: image is removed from the form either way
        }
    };

    const handleSave = async () => {
        if (!title.trim() || !price.trim() || !address.trim() || phone.trim() === '+994' || !description.trim()) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            Alert.alert(
                lang === 'ru' ? 'Заполните все поля' : lang === 'en' ? 'Fill all fields' : 'Bütün sahələri doldurun',
                lang === 'ru' ? 'Название, цена, адрес, телефон и описание обязательны.' : lang === 'en' ? 'Name, price, address, phone and description are required.' : 'Ad, qiymət, ünvan, telefon və təsvir mütləqdir.',
            );
            return;
        }
        if (images.length === 0) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            Alert.alert(
                lang === 'ru' ? 'Добавьте фото' : lang === 'en' ? 'Add a photo' : 'Şəkil əlavə edin',
                lang === 'ru' ? 'Нужно хотя бы одно фото услуги, иначе услугу нельзя сохранить.' : lang === 'en' ? 'At least one service photo is required to save.' : 'Yadda saxlamaq üçün ən azı bir xidmət şəkli lazımdır.',
            );
            return;
        }
        setSaving(true);
        try {
            const ownerId = userId ?? undefined;
            const priceNum = parseFloat(price.replace(',', '.').replace(/[^0-9.]/g, ''));

            const payload: any = {
                title: title.trim(),
                category,
                price: isNaN(priceNum) ? 0 : priceNum,
                unit,
                address: address.trim(),
                phone: phone.trim(),
                description: description.trim(),
                capacity: capacity.trim() || null,
                img: images.length > 0 ? images[0] : null,
                images,
                tags,
                event_type: eventTypes,
                owner_id: ownerId,
            };
            if (!initial?.id) {
                payload.rating = '0';
                payload.status = 'pending';
            }

            let serviceId: number | undefined = initial?.id != null ? Number(initial.id) : undefined;
            if (initial?.id) {
                const { error } = await supabase.from('service').update(payload).eq('id', initial.id);
                if (error) throw error;
            } else {
                const { data: ins, error } = await supabase.from('service').insert(payload).select('id').single();
                if (error) throw error;
                serviceId = ins?.id != null ? Number(ins.id) : undefined;
            }
            // Upload newly picked videos now that we have a service id.
            if (videoUris.length && serviceId) {
                for (const vu of videoUris) {
                    try {
                        setUploadProgress((p) => ({ ...p, [vu.uri]: 0 }));
                        await uploadServiceVideo(serviceId, vu.uri, { onProgress: (f) => setUploadProgress((p) => ({ ...p, [vu.uri]: f })) });
                    } catch (ve: any) {
                        console.error('Video upload error:', ve);
                        Alert.alert(
                            lang === 'ru' ? 'Видео не загружено' : lang === 'en' ? 'Video not uploaded' : 'Video yüklənmədi',
                            (lang === 'ru' ? 'Услуга сохранена, но одно видео не загрузилось. ' : lang === 'en' ? 'The service was saved, but a video did not upload. ' : 'Xidmət yadda saxlanıldı, amma bir video yüklənmədi. ') + videoErrorText(ve),
                        );
                    }
                }
                setVideoUris([]);
                setUploadProgress({});
            }
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onSaved();
        } catch (e) {
            console.error('Save service error:', e);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } finally {
            setSaving(false);
        }
    };

    return (
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <Text style={styles.requiredHint}>
                <Text style={styles.requiredStar}>*</Text> {lang === 'ru' ? 'Поля со звёздочкой обязательны — заполните их' : lang === 'en' ? 'Fields marked with * are required — please fill them in' : 'Ulduzlu (*) xanalar vacibdir — zəhmət olmasa doldurun'}
            </Text>
            <Text style={styles.partnerLabel}>{t.partnerName} <Text style={styles.requiredStar}>*</Text></Text>
            <TextInput style={styles.partnerInput} value={title} onChangeText={setTitle} placeholder={t.partnerNamePh} placeholderTextColor="#A0968E" />

            <Text style={styles.partnerLabel}>{t.partnerCategory}</Text>
            <View style={styles.partnerCatRow}>
                {([
                    { id: 'venues', label: t.catVenuesShort },
                    { id: 'artists', label: t.catArtistsShort },
                    { id: 'dj', label: t.catDjShort },
                    { id: 'media', label: t.catMediaShort },
                    { id: 'cars', label: t.catCarsShort },
                    { id: 'wedding_dress', label: t.catWeddingDressShort },
                    { id: 'flowers', label: t.catFlowersShort },
                    { id: 'decor', label: t.catDecorShort },
                    { id: 'tourism', label: t.catTourismShort },
                ] as { id: CategoryFilter; label: string }[]).map(c => (
                    <TouchableOpacity key={c.id} style={[styles.partnerCatChip, category === c.id && styles.partnerCatChipActive]} onPress={() => changeCategory(c.id)}>
                        <Text style={[styles.partnerCatChipText, category === c.id && styles.partnerCatChipTextActive]}>{c.label}</Text>
                    </TouchableOpacity>
                ))}
            </View>

            {CATEGORY_TAGS[category] && (
                <>
                    <Text style={styles.partnerLabel}>{t.partnerTags}</Text>
                    <View style={styles.partnerCatRow}>
                        {CATEGORY_TAGS[category].map((tagObj) => {
                            const tagLabel = (tagObj as any)[lang];
                            const selected = tags.includes(tagObj.id);
                            return (
                                <TouchableOpacity key={tagObj.id} style={[styles.partnerTagChip, selected && styles.partnerTagChipActive]} onPress={() => toggleTag(tagObj.id)}>
                                    <Text style={[styles.partnerTagChipText, selected && styles.partnerTagChipTextActive]}>{selected ? '✓ ' : ''}{tagLabel}</Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </>
            )}

            <Text style={styles.partnerLabel}>{t.partnerEventTypes}</Text>
            <View style={styles.partnerCatRow}>
                {([
                    { id: 'wedding', label: t.wedding },
                    { id: 'khyna', label: t.khyna },
                    { id: 'birthday', label: t.birthday },
                ] as { id: EventType; label: string }[]).map(evt => {
                    const selected = eventTypes.includes(evt.id);
                    return (
                        <TouchableOpacity key={evt.id} style={[styles.partnerTagChip, selected && styles.partnerTagChipActive]} onPress={() => toggleEvt(evt.id)}>
                            <Text style={[styles.partnerTagChipText, selected && styles.partnerTagChipTextActive]}>{selected ? '✓ ' : ''}{evt.label}</Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                    <Text style={styles.partnerLabel}>{t.partnerPrice} <Text style={styles.requiredStar}>*</Text></Text>
                    <TextInput style={styles.partnerInput} value={price} onChangeText={setPrice} placeholder={t.partnerPricePh} keyboardType="numeric" placeholderTextColor="#A0968E" />
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={styles.partnerLabel}>{t.partnerUnit}</Text>
                    <TextInput style={styles.partnerInput} value={unit} onChangeText={setUnit} placeholderTextColor="#A0968E" />
                </View>
            </View>

            <Text style={styles.partnerLabel}>{t.partnerAddress} <Text style={styles.requiredStar}>*</Text></Text>
            <TextInput style={styles.partnerInput} value={address} onChangeText={setAddress} placeholder={t.partnerAddressPh} placeholderTextColor="#A0968E" />

            <Text style={styles.partnerLabel}>{t.partnerPhone} <Text style={styles.requiredStar}>*</Text></Text>
            <TextInput style={styles.partnerInput} value={phone} onChangeText={(text) => { if (!text.startsWith('+994 ')) setPhone('+994 '); else setPhone(text); }} keyboardType="phone-pad" placeholderTextColor="#A0968E" />

            <Text style={styles.partnerLabel}>{t.partnerDescription} <Text style={styles.requiredStar}>*</Text></Text>
            <TextInput style={[styles.partnerInput, { height: 80, textAlignVertical: 'top' }]} value={description} onChangeText={setDescription} placeholder={t.partnerDescriptionPh} multiline placeholderTextColor="#A0968E" />

            <Text style={styles.partnerLabel}>{t.partnerCapacity}</Text>
            <TextInput style={styles.partnerInput} value={capacity} onChangeText={setCapacity} placeholder={t.partnerCapacityPh} placeholderTextColor="#A0968E" />

            <Text style={styles.partnerLabel}>
                {lang === 'ru' ? 'Фото и видео' : lang === 'en' ? 'Photos & video' : 'Şəkil və video'} <Text style={styles.requiredStar}>*</Text> ({images.length}/6 · {videoCount}/{MAX_VIDEOS} video)
            </Text>
            {(images.length > 0 || videoCount > 0) && (
                <View style={styles.partnerImageGrid}>
                    {existingVideos.map((v) => (
                        <View key={v.id} style={styles.partnerImageGridItem}>
                            {v.thumbnail_url
                                ? <Image source={{ uri: v.thumbnail_url }} style={styles.partnerImageGridImg} resizeMode="cover" />
                                : <View style={[styles.partnerImageGridImg, { backgroundColor: '#2C2623' }]} />}
                            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
                                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}>
                                    <Feather name="play" size={16} color="#fff" style={{ marginLeft: 2 }} />
                                </View>
                            </View>
                            <IconButton icon="x" size={22} variant="dark" onPress={() => removeExistingVideo(v)} style={styles.partnerImageRemoveBtn} />
                        </View>
                    ))}
                    {videoUris.map((vu) => (
                        <View key={vu.uri} style={styles.partnerImageGridItem}>
                            {vu.thumb
                                ? <Image source={{ uri: vu.thumb }} style={styles.partnerImageGridImg} resizeMode="cover" />
                                : <View style={[styles.partnerImageGridImg, { backgroundColor: '#2C2623' }]} />}
                            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
                                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' }}>
                                    <Feather name="play" size={16} color="#fff" style={{ marginLeft: 2 }} />
                                </View>
                            </View>
                            {uploadProgress[vu.uri] !== undefined ? (
                                <View style={{ position: 'absolute', left: 8, right: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.25)', borderRadius: 12, padding: 6, justifyContent: 'flex-end' }} pointerEvents="none">
                                    <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' }}>
                                        <View style={{ height: 4, borderRadius: 2, backgroundColor: '#fff', width: `${Math.max(4, Math.round(uploadProgress[vu.uri] * 100))}%` }} />
                                    </View>
                                </View>
                            ) : (
                                <IconButton icon="x" size={22} variant="dark" onPress={() => setVideoUris((prev) => prev.filter((u) => u.uri !== vu.uri))} style={styles.partnerImageRemoveBtn} />
                            )}
                        </View>
                    ))}
                    {images.map((url, idx) => (
                        <View key={idx} style={styles.partnerImageGridItem}>
                            <Image source={{ uri: url }} style={styles.partnerImageGridImg} resizeMode="cover" />
                            <IconButton icon="x" size={22} variant="dark" onPress={() => removeImage(url)} style={styles.partnerImageRemoveBtn} />
                        </View>
                    ))}
                </View>
            )}
            <View style={{ flexDirection: 'row', gap: 10 }}>
                {images.length < 6 && (
                    <Button
                        label={lang === 'ru' ? '📷 Фото' : lang === 'en' ? '📷 Photo' : '📷 Şəkil'}
                        variant="ghost"
                        loading={uploading}
                        onPress={pickImages}
                        style={[styles.partnerImagePickBtn, { flex: 1 }]}
                    />
                )}
                {videoCount < MAX_VIDEOS && (
                    <Button
                        label={lang === 'ru' ? '🎬 Видео' : lang === 'en' ? '🎬 Video' : '🎬 Video'}
                        variant="ghost"
                        onPress={pickVideo}
                        style={[styles.partnerImagePickBtn, { flex: 1 }]}
                    />
                )}
            </View>
            {!title.trim() && <Text style={styles.partnerImageHint}>{t.partnerImageNeedTitle}</Text>}
            <Text style={styles.partnerImageHint}>
                {lang === 'ru' ? 'Видео: до 60 сек · 60 МБ · MP4' : lang === 'en' ? 'Video: up to 60s · 60 MB · MP4' : 'Video: 60 san · 60 MB · MP4'}
            </Text>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
                <Button label={t.cancel} variant="secondary" onPress={onCancel} style={{ flex: 1 }} />
                <Button label={t.save} variant="gold" loading={saving} disabled={saving || uploading} onPress={handleSave} style={{ flex: 1 }} />
            </View>
            <View style={{ height: 30 }} />
        </ScrollView>
    );
}

const DELETE_FAILED = {
    az: { title: 'Hesab silinmədi', msg: 'Xəta baş verdi. İnterneti yoxlayıb yenidən cəhd edin.' },
    ru: { title: 'Аккаунт не удалён', msg: 'Произошла ошибка. Проверьте интернет и попробуйте ещё раз.' },
    en: { title: 'Account not deleted', msg: 'Something went wrong. Check your connection and try again.' },
} as const;

const PR_T = {
    az: { tab: 'Sorğular', empty: 'Hələ uyğun sorğu yoxdur', emptySub: 'Müştərilər paket sorğusu göndərəndə burada görünəcək.', max: 'Müştərinin maksimumu', makeOffer: 'Təklif ver', yourOffer: 'Sənin təklifin', edit: 'Dəyiş', withdraw: 'Geri çək', offered: 'Göndərildi', agree: 'Razıyam', own: 'Öz qiymətim', reject: 'Rədd et', accepted: '✓ Qəbul edildi', declined: 'Rədd edildi', title: 'Təklif ver', price: 'Qiymətin (AZN)', msg: 'Qeyd (istəyə bağlı)', send: 'Göndər', cancel: 'Ləğv et' },
    ru: { tab: 'Запросы', empty: 'Пока нет подходящих запросов', emptySub: 'Когда клиенты отправят запрос пакета, он появится здесь.', max: 'Максимум клиента', makeOffer: 'Предложить', yourOffer: 'Ваше предложение', edit: 'Изменить', withdraw: 'Отозвать', offered: 'Отправлено', agree: 'Согласен', own: 'Своя цена', reject: 'Отклонить', accepted: '✓ Принято', declined: 'Отклонено', title: 'Сделать предложение', price: 'Ваша цена (AZN)', msg: 'Заметка (необязательно)', send: 'Отправить', cancel: 'Отмена' },
    en: { tab: 'Requests', empty: 'No matching requests yet', emptySub: 'When customers send a package request, it will appear here.', max: 'Customer max', makeOffer: 'Make offer', yourOffer: 'Your offer', edit: 'Edit', withdraw: 'Withdraw', offered: 'Sent', agree: 'Agree', own: 'My price', reject: 'Decline', accepted: '✓ Accepted', declined: 'Declined', title: 'Make an offer', price: 'Your price (AZN)', msg: 'Note (optional)', send: 'Send', cancel: 'Cancel' },
};

function Dashboard({ lang, onClose, target }: { lang: Language; onClose: () => void; target?: PortalTarget | null }) {
    const { userId, user, signOut } = useAuth();
    const insets = useSafeAreaInsets();
    const t = PORTAL_TEXT[lang];
    type PartnerTab = 'services' | 'orders' | 'messages' | 'requests';
    const [activeTab, setActiveTab] = useState<PartnerTab>((target?.tab as PartnerTab) ?? 'services');
    // A tapped notification switches the tab (state adjusted during render).
    const [seenTarget, setSeenTarget] = useState(target?.nonce);
    if (target && target.nonce !== seenTarget) {
        setSeenTarget(target.nonce);
        setActiveTab(target.tab as PartnerTab);
    }
    const [reqItems, setReqItems] = useState<PartnerRequestItem[]>([]);
    const [reqLoading, setReqLoading] = useState(false);
    const [offerTarget, setOfferTarget] = useState<PartnerRequestItem | null>(null);
    const [offerPrice, setOfferPrice] = useState('');
    const [offerMsg, setOfferMsg] = useState('');
    const [offerSaving, setOfferSaving] = useState(false);
    const loadReqItems = useCallback(() => {
        setReqLoading(true);
        getPartnerRequestItems().then(setReqItems).catch((e) => console.warn('Requests not loaded:', e)).finally(() => setReqLoading(false));
    }, []);
    useEffect(() => { loadReqItems(); }, [loadReqItems, target?.nonce]);
    // The red badge on "Sorğular" updates without restarting (silent refresh).
    useEffect(() => subscribeToRequests(() => {
        getPartnerRequestItems().then(setReqItems).catch((e) => console.warn('Requests not refreshed:', e));
    }), []);
    const pr = PR_T[lang];
    const newReqCount = reqItems.filter((it) => it.response === 'pending').length;
    const answering = React.useRef(false); // one answer at a time
    const answer = async (it: PartnerRequestItem, action: PartnerAction, price?: number, message?: string) => {
        if (answering.current) return false;
        answering.current = true;
        try {
            await answerRequest(it.id, action, price, message);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            return true;
        } catch (e) {
            console.warn('Answer not sent:', e);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            return false;
        } finally {
            answering.current = false;
            loadReqItems();
        }
    };
    const submitOffer = async () => {
        if (!offerTarget) return;
        const price = parseInt(offerPrice, 10) || 0;
        if (price <= 0) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); return; }
        setOfferSaving(true);
        if (await answer(offerTarget, 'counter', price, offerMsg.trim() || undefined)) {
            setOfferTarget(null); setOfferPrice(''); setOfferMsg('');
        }
        setOfferSaving(false);
    };
    const openPrice = (it: PartnerRequestItem) => { setOfferTarget(it); setOfferPrice(it.myOffer ? String(it.myOffer.price) : ''); setOfferMsg(it.myOffer?.message || ''); };
    const [deletePassword, setDeletePassword] = useState('');
    const unreadMessages = useUnreadCount('partner', userId);
    const [services, setServices] = useState<PartnerService[]>([]);
    const [orders, setOrders] = useState<PartnerOrder[]>([]);
    const [ordersLoading, setOrdersLoading] = useState(true);
    const [loading, setLoading] = useState(true);
    const [editing, setEditing] = useState<PartnerService | null | 'new'>(null);
    const [deleteTarget, setDeleteTarget] = useState<PartnerService | null>(null);
    const [showAccountSettings, setShowAccountSettings] = useState(false);
    const [deletingAccount, setDeletingAccount] = useState(false);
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

    // quiet: refresh what is on screen without a spinner.
    const loadServices = useCallback(async (quiet?: boolean) => {
        if (!quiet) setLoading(true);
        if (!userId) { setServices([]); setLoading(false); return; }
        const { data, error } = await supabase.from('service').select(SERVICE_COLUMNS).eq('owner_id', userId).order('created_at', { ascending: false });
        if (!error && data) setServices(data as unknown as PartnerService[]);
        setLoading(false);
    }, [userId]);

    const loadOrders = useCallback(async (quiet?: boolean) => {
        if (!quiet) setOrdersLoading(true);
        if (!userId) { setOrders([]); setOrdersLoading(false); return; }
        const { data, error } = await supabase.from('orders').select('*').eq('service_owner_id', userId).order('created_at', { ascending: false });
        if (!error && data) setOrders(data as PartnerOrder[]);
        setOrdersLoading(false);
    }, [userId]);

    useEffect(() => { loadServices(); loadOrders(); }, [loadServices, loadOrders, target?.nonce]);
    useOnForeground(() => { loadServices(true); loadOrders(true); loadReqItems(); });

    const markOrderContacted = async (orderId: string) => {
        const { error } = await supabase.from('orders').update({ status: 'contacted' }).eq('id', orderId);
        if (!error) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: 'contacted' } : o));
        }
    };

    const togglePromo = async (service: PartnerService, next: boolean) => {
        setServices(prev => prev.map(s => s.id === service.id ? { ...s, promo_active: next } : s));
        const { data, error } = await supabase.from('service').update({ promo_active: next }).eq('id', service.id).select('id');
        if (error || !data || data.length === 0) {
            setServices(prev => prev.map(s => s.id === service.id ? { ...s, promo_active: !next } : s));
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        } else {
            Haptics.selectionAsync();
        }
    };

    const handleDelete = async () => {
        if (!deleteTarget) return;
        // Delete the service's video from R2 FIRST — the service_video rows
        // cascade-delete with the service, which would otherwise orphan the
        // actual file in R2.
        try {
            const vids = await getServiceVideos(Number(deleteTarget.id));
            for (const v of vids) await deleteServiceVideo(v.id);
        } catch (e) { console.error('Video cleanup error:', e); }
        const { error } = await supabase.from('service').delete().eq('id', deleteTarget.id);
        if (!error) {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setServices(prev => prev.filter(s => s.id !== deleteTarget.id));
            catalogResource.invalidate();
            // Best-effort: also remove this service's images from Storage
            try {
                const marker = '/object/public/images/';
                const paths = (deleteTarget.images || [])
                    .map(url => {
                        const idx = url.indexOf(marker);
                        return idx !== -1 ? url.slice(idx + marker.length) : null;
                    })
                    .filter((p): p is string => !!p);
                // include each image's thumbnail (<name>_t.jpg) in the removal
                const allPaths = paths.flatMap(p => [p, p.replace(/\.jpg$/i, '_t.jpg')]);
                console.log('Deleting storage paths:', JSON.stringify(allPaths));
                if (allPaths.length > 0) {
                    const { data: removeData, error: removeError } = await supabase.storage.from('images').remove(allPaths);
                    console.log('Storage remove result:', JSON.stringify({ removeData, removeError }));
                }
            } catch (storageErr) {
                console.error('Storage cleanup error:', storageErr);
            }
        } else {
            console.error('Delete service error:', error);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
        setDeleteTarget(null);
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
            const { data, error } = await supabase.functions.invoke('smooth-responder', {
                body: apple.code ? { appleAuthorizationCode: apple.code } : {},
            });
            console.log('Delete account response:', JSON.stringify({ data, error }, null, 2));
            if (error) throw error;
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            await supabase.auth.signOut({ scope: 'local' });
            await signOutGoogle();
        } catch (e: any) {
            console.error('Delete account error:', e);
            if (e?.context) {
                try {
                    const body = await e.context.json();
                    console.error('Delete account error body:', JSON.stringify(body));
                } catch (parseErr) {
                    console.error('Could not parse error body:', parseErr);
                }
            }
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert(DELETE_FAILED[lang].title, DELETE_FAILED[lang].msg);
        } finally {
            setDeletingAccount(false);
        }
    };

    if (editing) {
        return (
            <View style={{ flex: 1, padding: 16 }}>
                <TouchableOpacity onPress={() => setEditing(null)} style={{ marginBottom: 10 }}>
                    <Text style={styles.authSwitchText}>{t.back}</Text>
                </TouchableOpacity>
                <ServiceForm
                    lang={lang}
                    initial={editing === 'new' ? null : editing}
                    onCancel={() => setEditing(null)}
                    onSaved={() => { setEditing(null); loadServices(); catalogResource.invalidate(); }}
                />
            </View>
        );
    }

    const newOrdersCount = orders.filter(o => o.status === 'new').length;

    return (
        <View style={{ flex: 1 }}>
            <View style={[styles.dashHeader, Platform.OS === 'android' && { paddingTop: insets.top + 12 }]}>
                <Text style={styles.dashTitle}>{activeTab === 'services' ? t.myServices : activeTab === 'orders' ? t.myOrders : activeTab === 'requests' ? pr.tab : CHAT_TEXT[lang].messages}</Text>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                    <IconButton icon="settings" onPress={() => setShowAccountSettings(true)} />
                    <IconButton icon="log-out" onPress={() => {
                        Alert.alert(t.logout, t.logoutConfirmMsg, [
                            { text: t.logoutNo, style: 'cancel' },
                            { text: t.logoutYes, style: 'destructive', onPress: async () => { await signOut(); } },
                        ]);
                    }} />
                    <IconButton icon="x" onPress={onClose} />
                </View>
            </View>

            <View style={styles.dashTabRow}>
                <TouchableOpacity style={[styles.dashTab, activeTab === 'services' && styles.dashTabActive]} onPress={() => setActiveTab('services')}>
                    <Text style={[styles.dashTabText, activeTab === 'services' && styles.dashTabTextActive]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>{t.myServices}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.dashTab, activeTab === 'orders' && styles.dashTabActive]} onPress={() => setActiveTab('orders')}>
                    <Text style={[styles.dashTabText, activeTab === 'orders' && styles.dashTabTextActive]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>
                        {t.myOrders}
                    </Text>
                    {newOrdersCount > 0 && (
                        <View style={styles.badgeContainer}>
                            <Text style={styles.badgeText}>{newOrdersCount}</Text>
                        </View>
                    )}
                </TouchableOpacity>
                <TouchableOpacity style={[styles.dashTab, activeTab === 'requests' && styles.dashTabActive]} onPress={() => setActiveTab('requests')}>
                    <Text style={[styles.dashTabText, activeTab === 'requests' && styles.dashTabTextActive]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>{pr.tab}</Text>
                    {newReqCount > 0 && (
                        <View style={styles.badgeContainer}>
                            <Text style={styles.badgeText}>{newReqCount > 99 ? '99+' : newReqCount}</Text>
                        </View>
                    )}
                </TouchableOpacity>
                <TouchableOpacity style={[styles.dashTab, activeTab === 'messages' && styles.dashTabActive]} onPress={() => setActiveTab('messages')}>
                    <Text style={[styles.dashTabText, activeTab === 'messages' && styles.dashTabTextActive]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.1}>
                        {CHAT_TEXT[lang].messages}
                    </Text>
                    {unreadMessages > 0 && (
                        <View style={styles.badgeContainer}>
                            <Text style={styles.badgeText}>{unreadMessages > 99 ? '99+' : unreadMessages}</Text>
                        </View>
                    )}
                </TouchableOpacity>
            </View>

            {activeTab === 'services' ? (
                <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }} showsVerticalScrollIndicator={false}>
                    {loading ? (
                        <ActivityIndicator color="#D4AF37" style={{ marginTop: 30 }} />
                    ) : services.length === 0 ? (
                        <View style={styles.emptyBox}>
                            <Text style={styles.emptyTitle}>{t.noServices}</Text>
                            <Text style={styles.emptySub}>{t.noServicesSub}</Text>
                        </View>
                    ) : (
                        services.map(s => (
                            <View key={s.id} style={styles.dashCard}>
                                {s.img ? <Image source={{ uri: s.img }} style={styles.dashCardImg} resizeMode="cover" /> : <View style={[styles.dashCardImg, { backgroundColor: '#EFECE6' }]} />}
                                <View style={{ flex: 1, padding: 12 }}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                        <Text style={styles.dashCardTitle}>{s.title}</Text>
                                        <View style={[
                                            styles.statusBadge,
                                            s.status === 'approved' && styles.statusBadgeApproved,
                                            s.status === 'rejected' && styles.statusBadgeRejected,
                                        ]}>
                                            <Text style={styles.statusBadgeText}>
                                                {s.status === 'approved' ? t.statusApproved : s.status === 'rejected' ? t.statusRejected : t.statusPending}
                                            </Text>
                                        </View>
                                    </View>
                                    <Text style={styles.dashCardPrice}>{s.price} {s.unit}</Text>
                                    <View style={styles.promoRow}>
                                        <Feather name="tag" size={13} color={Brand.textMuted} />
                                        <Text style={styles.promoRowLabel}>{t.promoLabel}</Text>
                                        <Switch
                                            value={!!s.promo_active}
                                            onValueChange={(v) => togglePromo(s, v)}
                                            trackColor={{ false: '#D8D2C8', true: '#D4AF37' }}
                                            thumbColor="#FFFFFF"
                                        />
                                    </View>
                                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                                        <Button label={t.edit} variant="primary" size="sm" onPress={() => setEditing(s)} />
                                        <Button label={t.delete} variant="danger" size="sm" onPress={() => setDeleteTarget(s)} />
                                    </View>
                                </View>
                            </View>
                        ))
                    )}
                    {!loading && services.length > 0 && (
                        <>
                            <PartnerStats lang={lang} refreshKey={services.length} />
                            <BusyDaysEditor lang={lang} services={services.filter(s => s.status === 'approved').map(s => ({ id: s.id, title: s.title }))} />
                        </>
                    )}
                </ScrollView>
            ) : activeTab === 'messages' ? (
                <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }} showsVerticalScrollIndicator={false}>
                    {userId ? <ConversationList role="partner" userId={userId} lang={lang} showTitle={false} open={target?.conversationId ? { id: target.conversationId, nonce: target.nonce } : null} /> : <ActivityIndicator color="#D4AF37" style={{ marginTop: 30 }} />}
                </ScrollView>
            ) : activeTab === 'requests' ? (
                <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }} showsVerticalScrollIndicator={false}>
                    {reqLoading ? (
                        <ActivityIndicator color="#D4AF37" style={{ marginTop: 30 }} />
                    ) : reqItems.length === 0 ? (
                        <View style={styles.emptyBox}>
                            <Text style={styles.emptyTitle}>{pr.empty}</Text>
                            <Text style={styles.emptySub}>{pr.emptySub}</Text>
                        </View>
                    ) : (
                        reqItems.map((it) => (
                            <View key={it.id} style={styles.orderCard}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                                    <Text style={{ fontSize: 20, marginRight: 8 }}>{catEmoji(it.category)}</Text>
                                    <Text style={styles.orderServiceTitle}>{catLabel(it.category, lang)}</Text>
                                </View>
                                {!!it.request.customer_name && (
                                    <View style={styles.orderDetailRow}>
                                        <Feather name="user" size={12} color={Brand.textMuted} style={styles.orderDetailIcon} />
                                        <Text style={styles.orderDetail}>{it.request.customer_name}</Text>
                                    </View>
                                )}
                                <View style={styles.orderDetailRow}>
                                    <Feather name="calendar" size={12} color={Brand.textMuted} style={styles.orderDetailIcon} />
                                    <Text style={styles.orderDetail}>{it.request.event_date ? it.request.event_date.split('-').reverse().join('.') : '—'}</Text>
                                </View>
                                {!!it.request.note && <Text style={styles.orderDetail}>“{it.request.note}”</Text>}
                                <Text style={styles.orderPrice}>{pr.max}: {it.max_price} AZN</Text>
                                {it.myOffer && (
                                    <View style={[styles.statusBadge, { alignSelf: 'flex-start', marginTop: 10 }, it.myOffer.status === 'accepted' ? styles.statusBadgeApproved : it.myOffer.status === 'declined' ? styles.statusBadgeRejected : styles.statusBadgeNew]}>
                                        <Text style={styles.statusBadgeText}>{it.myOffer.status === 'accepted' ? pr.accepted : it.myOffer.status === 'declined' ? pr.declined : pr.offered} · {it.myOffer.price} AZN</Text>
                                    </View>
                                )}
                                {it.response === 'pending' && (
                                    <Button label={pr.agree} variant="gold" size="sm" fullWidth onPress={() => answer(it, 'accept')} style={{ marginTop: 10 }} />
                                )}
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                                    {partnerActions(it.response, it.myOffer?.status ?? null).includes('counter') && (
                                        <Button label={it.myOffer ? pr.edit : pr.own} variant="secondary" size="sm" onPress={() => openPrice(it)} />
                                    )}
                                    {it.response === 'pending' && (
                                        <Button label={pr.reject} variant="danger" size="sm" onPress={() => answer(it, 'reject')} />
                                    )}
                                    {partnerActions(it.response, it.myOffer?.status ?? null).includes('withdraw') && (
                                        <Button label={pr.withdraw} variant="danger" size="sm" onPress={() => answer(it, 'withdraw')} />
                                    )}
                                </View>
                            </View>
                        ))
                    )}
                </ScrollView>
            ) : (
                <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 100 }} showsVerticalScrollIndicator={false}>
                    {ordersLoading ? (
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
                                    <Text style={styles.orderServiceTitle}>{o.service_title}</Text>
                                    <View style={[
                                        styles.statusBadge,
                                        o.status === 'new' && styles.statusBadgeNew,
                                        o.status === 'contacted' && styles.statusBadgeApproved,
                                        o.status === 'completed' && styles.statusBadgeApproved,
                                    ]}>
                                        <Text style={styles.statusBadgeText}>
                                            {o.status === 'new' ? t.orderNew : o.status === 'contacted' ? t.orderContacted : o.status === 'completed' ? t.orderCompleted : t.orderSeen}
                                        </Text>
                                    </View>
                                </View>
                                <Text style={styles.orderCustomerLabel}>{t.orderCustomer}</Text>
                                <Text style={styles.orderCustomerName}>{o.customer_name}</Text>
                                <View style={styles.orderDetailRow}>
                                    <Feather name="phone" size={12} color={Brand.textMuted} style={styles.orderDetailIcon} />
                                    <Text style={styles.orderDetail}>{o.customer_phone}</Text>
                                </View>
                                <View style={styles.orderDetailRow}>
                                    <Feather name="calendar" size={12} color={Brand.textMuted} style={styles.orderDetailIcon} />
                                    <Text style={styles.orderDetail}>{o.event_date} · {o.guests_count} {t.orderGuests}</Text>
                                </View>
                                <Text style={styles.orderPrice}>{o.item_price} AZN</Text>
                                {!!o.promo_code && !!o.discount_percent && (
                                    <Text style={styles.orderPromoTag}>{t.orderPromo}: {o.promo_code} (−{o.discount_percent}%)</Text>
                                )}
                                {o.status === 'new' && (
                                    <Button label={t.orderMarkContacted} variant="primary" size="sm" fullWidth onPress={() => markOrderContacted(o.id)} style={{ marginTop: 10 }} />
                                )}
                            </View>
                        ))
                    )}
                </ScrollView>
            )}

            {activeTab === 'services' && (
                <Button
                    label={t.addNew}
                    variant="gold"
                    onPress={() => setEditing('new')}
                    style={[styles.fabAddBtn, Platform.OS === 'android' && { bottom: insets.bottom + 20 }]}
                />
            )}

            <Modal visible={!!offerTarget} transparent animationType="fade" onRequestClose={() => setOfferTarget(null)}>
                <View style={styles.modalOverlayCenter}>
                    <View style={styles.confirmBox}>
                        <Text style={styles.confirmTitle}>{pr.title}</Text>
                        {offerTarget && (
                            <Text style={styles.confirmMsg}>{catEmoji(offerTarget.category)} {catLabel(offerTarget.category, lang)} · {pr.max}: {offerTarget.max_price} AZN</Text>
                        )}
                        <TextInput style={styles.partnerInput} keyboardType="number-pad" placeholder={pr.price} placeholderTextColor="#A0968E" value={offerPrice} onChangeText={(v) => setOfferPrice(v.replace(/[^0-9]/g, ''))} maxLength={7} />
                        <TextInput style={[styles.partnerInput, { minHeight: 64, textAlignVertical: 'top' }]} placeholder={pr.msg} placeholderTextColor="#A0968E" value={offerMsg} onChangeText={setOfferMsg} multiline maxLength={200} />
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                            <Button label={pr.cancel} variant="secondary" onPress={() => setOfferTarget(null)} style={{ flex: 1 }} />
                            <Button label={pr.send} variant="gold" loading={offerSaving} onPress={submitOffer} style={{ flex: 1 }} />
                        </View>
                    </View>
                </View>
            </Modal>

            <Modal visible={!!deleteTarget} transparent animationType="fade" onRequestClose={() => setDeleteTarget(null)}>
                <View style={styles.modalOverlayCenter}>
                    <View style={styles.confirmBox}>
                        <Text style={styles.confirmTitle}>{t.deleteConfirmTitle}</Text>
                        <Text style={styles.confirmMsg}>{t.deleteConfirmMsg}</Text>
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                            <Button label={t.deleteConfirmNo} variant="secondary" onPress={() => setDeleteTarget(null)} style={{ flex: 1 }} />
                            <Button label={t.deleteConfirmYes} variant="danger" onPress={handleDelete} style={{ flex: 1 }} />
                        </View>
                    </View>
                </View>
            </Modal>

            <Modal visible={showAccountSettings} transparent animationType="fade" onRequestClose={() => setShowAccountSettings(false)}>
                <View style={styles.modalOverlayCenter}>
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
                                style={[styles.partnerInput, { marginTop: 12 }]}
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
                                Alert.alert(t.deleteConfirmTitle, t.deleteAccountConfirmMsg, [
                                    { text: t.deleteConfirmNo, style: 'cancel' },
                                    { text: t.deleteConfirmYes, style: 'destructive', onPress: handleDeleteAccount },
                                ]);
                            }}
                            style={{ marginTop: 16 }}
                        />
                        <Button
                            label={t.cancel}
                            variant="ghost"
                            onPress={() => setShowAccountSettings(false)}
                            style={{ marginTop: 8 }}
                        />
                    </View>
                </View>
            </Modal>
        </View>
    );
}

export default function PartnerPortal({ lang, visible, onClose, target }: { lang: Language; visible: boolean; onClose: () => void; target?: PortalTarget | null }) {
    const auth = useAuth();
    const inCabinet = auth.status === 'authed' && auth.role === 'partner';
    // Session or role not known yet: neutral screen, no sign-in form, no cabinet.
    const checking = auth.status === 'initializing' || auth.status === 'error';
    // Android draws the modal edge-to-edge: keep the sign-in screens clear of
    // the status bar and the navigation bar (the dashboard handles its own).
    const insets = useSafeAreaInsets();
    const isAndroid = Platform.OS === 'android';
    const onAuthScreens = !inCabinet;

    return (
        <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
            <View style={{ flex: 1, backgroundColor: '#F7F3EE', paddingTop: isAndroid ? (onAuthScreens ? insets.top + 8 : 0) : 50, paddingBottom: isAndroid && onAuthScreens ? insets.bottom : 0 }}>
                {onAuthScreens && (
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
                    <Dashboard key={auth.userId} lang={lang} onClose={onClose} target={target} />
                ) : (
                    <AuthScreen lang={lang} onAuthed={() => { /* session listener updates state */ }} />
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
    authError: { color: '#A6372B', fontSize: 12.5, marginTop: 12, backgroundColor: '#FBEDEA', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, overflow: 'hidden' },
    authSwitchText: { fontSize: 13, color: '#8A7E75', fontWeight: '600', textAlign: 'center', letterSpacing: 0.3 },
    authSubtext: { fontSize: 13.5, color: '#7A6F66', marginBottom: 18, lineHeight: 20, textAlign: 'center' },
    authForgotText: { fontSize: 12.5, color: '#A8893E', fontWeight: '600' },
    partnerSuccessCheck: { fontSize: 40, color: '#D4AF37', fontWeight: '700', marginBottom: 10 },
    authModeSwitcher: { flexDirection: 'row', backgroundColor: '#ECE6DE', borderRadius: 999, padding: 4, marginBottom: 14 },
    authModeTab: { flex: 1, paddingVertical: 11, borderRadius: 999, alignItems: 'center' },
    authModeTabActive: { backgroundColor: '#1F1A17', shadowColor: '#1F1A17', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
    authModeTabText: { fontSize: 13, fontWeight: '600', color: '#8A7E75', letterSpacing: 0.4 },
    authModeTabTextActive: { color: '#E3C77A' },
    partnerLabel: { fontSize: 10.5, fontWeight: '600', color: '#8A7E75', textTransform: 'uppercase', letterSpacing: 1.4, marginBottom: 8, marginTop: 16 },
    requiredStar: { color: '#E53E3E', fontWeight: '800' },
    requiredHint: { fontSize: 12.5, color: '#B0392C', backgroundColor: '#F5DCD9', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, marginTop: 4, fontWeight: '600' },
    partnerInput: { backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E6DFD5', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, fontSize: 15, color: '#1F1A17' },
    partnerCatRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    partnerCatChip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#EFECE6' },
    partnerCatChipActive: { backgroundColor: '#2C2623', borderColor: '#2C2623' },
    partnerCatChipText: { fontSize: 12, color: '#6A625C', fontWeight: '600' },
    partnerCatChipTextActive: { color: '#D4AF37' },
    partnerTagChip: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 16, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#EFECE6' },
    partnerTagChipActive: { backgroundColor: '#D4AF37', borderColor: '#D4AF37' },
    partnerTagChipText: { fontSize: 11, color: '#6A625C', fontWeight: '600' },
    partnerTagChipTextActive: { color: '#2C2623' },
    partnerImageGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
    partnerImageGridItem: { width: '31%', aspectRatio: 4 / 5, borderRadius: 10, overflow: 'hidden', position: 'relative', backgroundColor: '#EFECE6' },
    partnerImageGridImg: { width: '100%', height: '100%' },
    partnerImageRemoveBtn: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(44,38,35,0.85)', justifyContent: 'center', alignItems: 'center' },
    partnerImageRemoveBtnText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
    partnerImageHint: { fontSize: 11, color: '#B0392C', marginTop: 6 },
    partnerImagePickBtn: { backgroundColor: '#FFF', borderWidth: 1.5, borderColor: '#D4AF37', borderStyle: 'dashed', borderRadius: 12, paddingVertical: 24, alignItems: 'center', justifyContent: 'center' },
    partnerImagePickBtnText: { fontSize: 13, fontWeight: '700', color: '#2C2623' },
    checkoutBtn: { backgroundColor: '#D4AF37', paddingVertical: 12, width: '100%', borderRadius: 8, alignItems: 'center' },
    checkoutBtnText: { color: '#2C2623', fontWeight: '700', fontSize: 13, letterSpacing: 1 },
    secondaryBtn: { backgroundColor: '#EFECE6', paddingVertical: 12, borderRadius: 8 },
    secondaryBtnText: { color: '#2C2623', fontWeight: '600', fontSize: 13 },
    dangerBtn: { backgroundColor: '#B0392C', paddingVertical: 12, borderRadius: 8 },
    dangerBtnText: { color: '#FFF', fontWeight: '700', fontSize: 13 },
    dashHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#EFECE6' },
    dashTitle: { fontSize: 18, fontWeight: '700', color: '#2C2623' },
    dashIconBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#EFECE6', justifyContent: 'center', alignItems: 'center' },
    dashIconBtnText: { fontSize: 14, color: '#2C2623' },
    rootCloseBtn: { position: 'absolute', top: Platform.OS === 'ios' ? 54 : 24, right: 16, zIndex: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: '#EFECE6', justifyContent: 'center', alignItems: 'center' },
    rootCloseBtnText: { fontSize: 16, color: '#8A7E75' },
    dashCard: { flexDirection: 'row', backgroundColor: '#FFF', borderRadius: 14, borderWidth: 1, borderColor: '#EFECE6', marginBottom: 14, overflow: 'hidden' },
    dashCardImg: { width: 90, height: 110 },
    dashCardTitle: { fontSize: 14, fontWeight: '700', color: '#2C2623', flex: 1, marginRight: 8 },
    dashCardPrice: { fontSize: 12, color: '#8A7E75', marginTop: 4 },
    promoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
    promoRowLabel: { flex: 1, fontSize: 12, fontWeight: '600', color: '#6A625C' },
    orderPromoTag: { fontSize: 12, fontWeight: '600', color: '#8A6D1F', marginTop: 4 },
    statusBadge: { backgroundColor: '#F0E4C0', paddingVertical: 3, paddingHorizontal: 8, borderRadius: 10 },
    statusBadgeApproved: { backgroundColor: '#DCEEDC' },
    statusBadgeRejected: { backgroundColor: '#F5DCD9' },
    statusBadgeNew: { backgroundColor: '#D4AF37' },
    dashTabRow: { flexDirection: 'row', paddingHorizontal: 12, paddingTop: 12, gap: 6 },
    dashTab: { flex: 1, paddingVertical: 8, paddingHorizontal: 5, borderRadius: 10, backgroundColor: '#EFECE6', alignItems: 'center', flexDirection: 'row', justifyContent: 'center' },
    badgeContainer: { backgroundColor: '#E53E3E', borderRadius: 10, minWidth: 18, height: 18, paddingHorizontal: 4, marginLeft: 4, justifyContent: 'center', alignItems: 'center' },
    badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: 'bold', textAlign: 'center' },
    dashTabActive: { backgroundColor: '#2C2623' },
    dashTabText: { fontSize: 11, fontWeight: '700', color: '#6A625C' },
    dashTabTextActive: { color: '#D4AF37' },
    orderCard: { backgroundColor: '#FFF', borderRadius: 14, borderWidth: 1, borderColor: '#EFECE6', padding: 14, marginBottom: 14 },
    orderServiceTitle: { fontSize: 14, fontWeight: '700', color: '#2C2623', flex: 1, marginRight: 8 },
    orderCustomerLabel: { fontSize: 10, color: '#A0968E', textTransform: 'uppercase', marginTop: 10 },
    orderCustomerName: { fontSize: 14, fontWeight: '700', color: '#2C2623', marginTop: 2 },
    orderDetail: { fontSize: 12, color: '#8A7E75' },
    orderDetailRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
    orderDetailIcon: { marginRight: 6 },
    orderPrice: { fontSize: 14, fontWeight: '700', color: '#D4AF37', marginTop: 8 },
    orderContactBtn: { backgroundColor: '#2C2623', paddingVertical: 8, borderRadius: 8, alignItems: 'center', marginTop: 10 },
    orderContactBtnText: { color: '#D4AF37', fontSize: 12, fontWeight: '700' },
    statusBadgeText: { fontSize: 10, fontWeight: '700', color: '#6A5A2A' },
    dashEditBtn: { backgroundColor: '#2C2623', paddingVertical: 6, paddingHorizontal: 14, borderRadius: 8 },
    dashEditBtnText: { color: '#D4AF37', fontSize: 11, fontWeight: '700' },
    dashDeleteBtn: { backgroundColor: '#F5DCD9', paddingVertical: 6, paddingHorizontal: 14, borderRadius: 8 },
    dashDeleteBtnText: { color: '#B0392C', fontSize: 11, fontWeight: '700' },
    emptyBox: { backgroundColor: '#FFF', padding: 30, borderRadius: 16, alignItems: 'center', borderWidth: 1, borderColor: '#EFECE6', marginTop: 20 },
    emptyTitle: { fontSize: 16, fontWeight: '700', color: '#2C2623', marginBottom: 6 },
    emptySub: { fontSize: 12, color: '#8A7E75', textAlign: 'center' },
    fabAddBtn: { position: 'absolute', bottom: 20, left: 16, right: 16, backgroundColor: '#D4AF37', paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
    fabAddBtnText: { color: '#2C2623', fontWeight: '700', fontSize: 13, letterSpacing: 0.5 },
    modalOverlayCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 },
    confirmBox: { width: '100%', maxWidth: 340, backgroundColor: '#FFF', borderRadius: 16, padding: 20 },
    confirmTitle: { fontSize: 16, fontWeight: '700', color: '#2C2623', marginBottom: 8 },
    confirmMsg: { fontSize: 13, color: '#6A625C', lineHeight: 18 },
}, key => SCALED_STYLES.test(key))));
