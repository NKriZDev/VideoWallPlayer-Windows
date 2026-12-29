import React from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../auth";
import { useI18n } from "../i18n";

export function Layout({ children }: { children: React.ReactNode }) {
  const { logout, isAdmin } = useAuth();
  const { t, lang, setLang, dir } = useI18n();

  const navItems = [
    { label: t("nav.dashboard"), to: "/dashboard" },
    { label: t("nav.devices"), to: "/devices" },
    { label: t("nav.videos"), to: "/videos" },
    { label: t("nav.activity"), to: "/activity" },
    { label: t("nav.settings"), to: "/settings" },
  ];
  if (isAdmin) {
    navItems.push({ label: t("nav.admin"), to: "/admin" });
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className={`flex ${dir === "rtl" ? "flex-row-reverse" : ""}`}>
        <aside
          className={`min-h-screen w-64 ${dir === "rtl" ? "border-l" : "border-r"} border-slate-800 bg-slate-950 px-6 py-8`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="text-lg font-semibold">{t("app.title")}</div>
            <button
              className="rounded-md border border-slate-800 px-2 py-1 text-xs text-slate-300 hover:bg-slate-900"
              onClick={() => setLang(lang === "en" ? "fa" : "en")}
              aria-label="Toggle language"
            >
              {lang === "en" ? "FA" : "EN"}
            </button>
          </div>
          <nav className="mt-10 flex flex-col gap-2 text-sm">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `rounded-md px-3 py-2 ${isActive ? "bg-slate-800 text-white" : "text-slate-300 hover:bg-slate-900"}`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <button
            className="mt-10 text-xs text-slate-400 hover:text-slate-200"
            onClick={logout}
          >
            {t("nav.logout")}
          </button>
        </aside>
        <main className="flex-1 px-10 py-8">{children}</main>
      </div>
    </div>
  );
}
