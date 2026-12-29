import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

export type Language = "en" | "fa";

type TranslationKey = keyof typeof translations.en;

type I18nValue = {
  lang: Language;
  dir: "ltr" | "rtl";
  locale: string;
  setLang: (lang: Language) => void;
  t: (key: TranslationKey) => string;
};

const STORAGE_KEY = "videowall.lang";

const translations = {
  en: {
    "app.title": "Video Wall Manager",
    "common.loading": "Loading...",
    "common.save": "Save",
    "common.cancel": "Cancel",
    "common.delete": "Delete",
    "common.manage": "Manage",
    "common.name": "Name",
    "common.remove": "Remove",
    "common.drag": "Drag",
    "common.search": "Search...",
    "common.noPreview": "No preview",
    "common.loadingPreview": "Loading preview...",
    "common.duration": "Duration",

    "nav.dashboard": "Dashboard",
    "nav.devices": "Devices",
    "nav.videos": "Video Vault",
    "nav.activity": "Activity",
    "nav.settings": "Settings",
    "nav.admin": "Admin",
    "nav.logout": "Log out",

    "login.title": "Video Wall Manager",
    "login.subtitle": "Sign in to manage your devices and content.",
    "login.username": "Username",
    "login.password": "Password",
    "login.signIn": "Sign In",
    "login.signingIn": "Signing in...",

    "dashboard.title": "Dashboard",
    "dashboard.devicesOnline": "Devices Online",
    "dashboard.totalDevices": "Total devices",
    "dashboard.videosStored": "Videos Stored",
    "dashboard.storageUsage": "Storage Usage",
    "dashboard.quota": "quota",

    "devices.title": "Devices",
    "devices.newDeviceName": "New device name",
    "devices.addDevice": "Add Device",
    "devices.createdOnce": "Device created (secret shown once)",
    "devices.id": "ID",
    "devices.secret": "Secret",
    "devices.online": "Online",
    "devices.offline": "Offline",
    "devices.lastSeen": "Last seen",
    "devices.never": "never",
    "devices.deviceLimit": "Device limit",
    "devices.limitReached": "Device limit reached.",

    "videos.title": "Video Vault",
    "videos.allowedFormats": "Allowed formats",
    "videos.uploadVideo": "Upload Video",
    "videos.uploading": "Uploading...",
    "videos.uploadProgress": "Upload progress",
    "videos.uploadSpeed": "Speed",
    "videos.uploadFailed": "Upload failed",
    "videos.deleteConfirm": "Delete this video?",

    "settings.title": "Settings",
    "settings.defaultVideosRoot": "Default Videos Root",
    "settings.fallbackFolder": "Fallback Folder",
    "settings.audioEnabled": "Audio Enabled",
    "settings.orientation": "Orientation",
    "settings.portrait": "Portrait",
    "settings.landscape": "Landscape",
    "settings.save": "Save Settings",

    "activity.title": "Activity",

    "admin.title": "Admin",
    "admin.noAccess": "Admin access required.",
    "admin.users": "Users",
    "admin.createUser": "Create User",
    "admin.editUser": "Edit User",
    "admin.tenantId": "Tenant ID",
    "admin.quotaBytes": "Quota (bytes)",
    "admin.deviceLimit": "Device limit",
    "admin.isAdmin": "Admin user",
    "admin.addUser": "Add User",
    "admin.saveUser": "Save Changes",
    "admin.resetPassword": "Reset Password",
    "admin.newPassword": "New password",
    "admin.deleteUser": "Delete User",
    "admin.devices": "Devices",
    "admin.deleteAllDevices": "Delete All Devices",
    "admin.noDevices": "No devices for this user.",

    "device.status": "Status",
    "device.deviceId": "Device ID",
    "device.lastSync": "Last sync",
    "device.hostname": "Hostname",
    "device.appVersion": "App version",
    "device.diskFree": "Disk free",
    "device.activeRule": "Active rule",
    "device.na": "n/a",
    "device.schedule": "Schedule",
    "device.videoVault": "Video Vault",
    "device.scheduleHelp": "Drag to reorder priority",
    "device.previewActive": "Preview Active",
    "device.saveSchedule": "Save Schedule",
    "device.advanced": "Advanced",
    "device.timelineEditor": "Timeline Editor",
    "device.activeLabel": "Active",
    "device.normalSchedule": "Normal Schedule",
    "device.addRule": "Add Rule",
    "device.events": "Events (higher priority)",
    "device.addEvent": "Add Event",
    "device.recentActivity": "Recent Activity",

    "device.timelineHelp":
      "Drag videos from the bottom strip onto a block. Drop on empty timeline to create a new block at that time.",
    "device.chooseVideos": "Choose Videos",
    "device.deleteBlock": "Delete Block",
    "device.scheduleBlocks": "Schedule Blocks",
    "device.wrapsMidnight": "This rule wraps midnight; edit in Advanced mode.",
    "device.start": "Start",
    "device.end": "End",
    "device.enabled": "Enabled",
    "device.videos": "Videos",
    "device.dragVideosHere": "Drag videos here.",
    "device.dragVideoStripHelp": "Drag onto a block, or drop on empty timeline to create a block.",
    "device.available": "available",
    "device.noVideosSelected": "No videos selected. Click “Choose Videos”.",
    "device.fallbackVideos": "Fallback videos",
    "device.fallbackVideosHelp": "Play these when no schedule matches or playback fails.",
    "device.noFallbackVideos": "No fallback videos selected.",
    "device.selected": "selected",
    "device.fallback": "Fallback",

    "device.selectVideosForDevice": "Select videos for this device",
    "device.selectFiltered": "Select Filtered",
    "device.clearFiltered": "Clear Filtered",
    "device.showSelectedOnly": "Show selected only",

    "device.preview": "Preview",
    "device.playPreview": "Play Preview",
    "device.stopPreview": "Stop",
    "device.previewEmpty": "No videos in this block.",
    "device.previewLoadingVideo": "Loading video...",
    "device.previewFailed": "Preview failed",
    "device.showEventsTimeline": "Show events timeline",
  },
  fa: {
    "app.title": "مدیریت ویدئو وال",
    "common.loading": "در حال بارگذاری...",
    "common.save": "ذخیره",
    "common.cancel": "انصراف",
    "common.delete": "حذف",
    "common.manage": "مدیریت",
    "common.name": "نام",
    "common.remove": "حذف",
    "common.drag": "جابجایی",
    "common.search": "جستجو...",
    "common.noPreview": "پیش‌نمایش ندارد",
    "common.loadingPreview": "در حال بارگذاری پیش‌نمایش...",
    "common.duration": "مدت‌زمان",

    "nav.dashboard": "داشبورد",
    "nav.devices": "دستگاه‌ها",
    "nav.videos": "آرشیو ویدئو",
    "nav.activity": "فعالیت‌ها",
    "nav.settings": "تنظیمات",
    "nav.admin": "ادمین",
    "nav.logout": "خروج",

    "login.title": "مدیریت ویدئو وال",
    "login.subtitle": "برای مدیریت دستگاه‌ها و محتوای خود وارد شوید.",
    "login.username": "نام کاربری",
    "login.password": "رمز عبور",
    "login.signIn": "ورود",
    "login.signingIn": "در حال ورود...",

    "dashboard.title": "داشبورد",
    "dashboard.devicesOnline": "دستگاه‌های آنلاین",
    "dashboard.totalDevices": "تعداد کل دستگاه‌ها",
    "dashboard.videosStored": "ویدئوهای ذخیره‌شده",
    "dashboard.storageUsage": "مصرف حافظه",
    "dashboard.quota": "سهمیه",

    "devices.title": "دستگاه‌ها",
    "devices.newDeviceName": "نام دستگاه جدید",
    "devices.addDevice": "افزودن دستگاه",
    "devices.createdOnce": "دستگاه ایجاد شد (کلید فقط یک‌بار نمایش داده می‌شود)",
    "devices.id": "شناسه",
    "devices.secret": "کلید",
    "devices.online": "آنلاین",
    "devices.offline": "آفلاین",
    "devices.lastSeen": "آخرین بازدید",
    "devices.never": "هرگز",
    "devices.deviceLimit": "سقف دستگاه‌ها",
    "devices.limitReached": "سقف دستگاه‌ها پر شده است.",

    "videos.title": "آرشیو ویدئو",
    "videos.allowedFormats": "فرمت‌های مجاز",
    "videos.uploadVideo": "آپلود ویدئو",
    "videos.uploading": "در حال آپلود...",
    "videos.uploadProgress": "پیشرفت آپلود",
    "videos.uploadSpeed": "سرعت",
    "videos.uploadFailed": "آپلود ناموفق بود",
    "videos.deleteConfirm": "این ویدئو حذف شود؟",

    "settings.title": "تنظیمات",
    "settings.defaultVideosRoot": "مسیر پیش‌فرض ویدئوها",
    "settings.fallbackFolder": "پوشهٔ جایگزین",
    "settings.audioEnabled": "صدا فعال",
    "settings.orientation": "جهت",
    "settings.portrait": "عمودی",
    "settings.landscape": "افقی",
    "settings.save": "ذخیره تنظیمات",

    "activity.title": "فعالیت‌ها",

    "admin.title": "ادمین",
    "admin.noAccess": "دسترسی ادمین نیاز است.",
    "admin.users": "کاربران",
    "admin.createUser": "ساخت کاربر",
    "admin.editUser": "ویرایش کاربر",
    "admin.tenantId": "شناسه تنانت",
    "admin.quotaBytes": "سهمیه (بایت)",
    "admin.deviceLimit": "سقف دستگاه",
    "admin.isAdmin": "کاربر ادمین",
    "admin.addUser": "افزودن کاربر",
    "admin.saveUser": "ذخیره تغییرات",
    "admin.resetPassword": "تغییر رمز",
    "admin.newPassword": "رمز جدید",
    "admin.deleteUser": "حذف کاربر",
    "admin.devices": "دستگاه‌ها",
    "admin.deleteAllDevices": "حذف همه دستگاه‌ها",
    "admin.noDevices": "برای این کاربر دستگاهی ثبت نشده است.",

    "device.status": "وضعیت",
    "device.deviceId": "شناسه دستگاه",
    "device.lastSync": "آخرین همگام‌سازی",
    "device.hostname": "نام میزبان",
    "device.appVersion": "نسخه برنامه",
    "device.diskFree": "فضای خالی",
    "device.activeRule": "قانون فعال",
    "device.na": "نامشخص",
    "device.schedule": "زمان‌بندی",
    "device.videoVault": "آرشیو ویدئو",
    "device.scheduleHelp": "برای تغییر اولویت، بکشید و جابه‌جا کنید",
    "device.previewActive": "پیش‌نمایش فعال",
    "device.saveSchedule": "ذخیره زمان‌بندی",
    "device.advanced": "پیشرفته",
    "device.timelineEditor": "ویرایشگر تایم‌لاین",
    "device.activeLabel": "فعال",
    "device.normalSchedule": "زمان‌بندی معمولی",
    "device.addRule": "افزودن قانون",
    "device.events": "رویدادها (اولویت بالاتر)",
    "device.addEvent": "افزودن رویداد",
    "device.recentActivity": "فعالیت‌های اخیر",

    "device.timelineHelp":
      "ویدئوها را از نوار پایین روی یک بلوک بکشید. اگر روی تایم‌لاین خالی رها کنید، یک بلوک جدید در همان زمان ساخته می‌شود.",
    "device.chooseVideos": "انتخاب ویدئوها",
    "device.deleteBlock": "حذف بلوک",
    "device.scheduleBlocks": "بلوک‌های زمان‌بندی",
    "device.wrapsMidnight": "این قانون از نیمه‌شب عبور می‌کند؛ در حالت پیشرفته ویرایش کنید.",
    "device.start": "شروع",
    "device.end": "پایان",
    "device.enabled": "فعال",
    "device.videos": "ویدئوها",
    "device.dragVideosHere": "ویدئوها را اینجا بکشید.",
    "device.dragVideoStripHelp": "روی یک بلوک بکشید یا روی تایم‌لاین خالی رها کنید تا بلوک ساخته شود.",
    "device.available": "موجود",
    "device.noVideosSelected": "هیچ ویدئویی انتخاب نشده. روی «انتخاب ویدئوها» کلیک کنید.",
    "device.fallbackVideos": "ویدئوهای جایگزین",
    "device.fallbackVideosHelp": "وقتی زمان‌بندی یافت نشد یا پخش خطا داشت این‌ها پخش می‌شوند.",
    "device.noFallbackVideos": "ویدئویی برای جایگزین انتخاب نشده است.",
    "device.selected": "انتخاب‌شده",
    "device.fallback": "جایگزین",

    "device.selectVideosForDevice": "انتخاب ویدئوها برای این دستگاه",
    "device.selectFiltered": "انتخاب نتایج",
    "device.clearFiltered": "پاک‌کردن نتایج",
    "device.showSelectedOnly": "فقط انتخاب‌شده‌ها",

    "device.preview": "پیش‌نمایش",
    "device.playPreview": "پخش پیش‌نمایش",
    "device.stopPreview": "توقف",
    "device.previewEmpty": "این بلوک ویدئویی ندارد.",
    "device.previewLoadingVideo": "در حال بارگذاری ویدئو...",
    "device.previewFailed": "پیش‌نمایش ناموفق بود",
    "device.showEventsTimeline": "نمایش تایم‌لاین رویدادها",
  },
} as const;

const I18nContext = createContext<I18nValue | null>(null);

function resolveDefaultLanguage(): Language {
  const saved = localStorage.getItem(STORAGE_KEY) as Language | null;
  if (saved === "en" || saved === "fa") {
    return saved;
  }
  const browser = navigator.language?.toLowerCase() ?? "en";
  return browser.startsWith("fa") ? "fa" : "en";
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => resolveDefaultLanguage());

  const value = useMemo<I18nValue>(() => {
    const dir = lang === "fa" ? "rtl" : "ltr";
    const locale = lang === "fa" ? "fa-IR" : "en-US";
    const t = (key: TranslationKey) => translations[lang][key] ?? translations.en[key] ?? key;
    return {
      lang,
      dir,
      locale,
      setLang: (next) => {
        setLangState(next);
        localStorage.setItem(STORAGE_KEY, next);
      },
      t,
    };
  }, [lang]);

  useEffect(() => {
    document.documentElement.lang = value.lang;
    document.documentElement.dir = value.dir;
  }, [value.lang, value.dir]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return ctx;
}
