"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/sidebar";
import { Topbar } from "@/components/topbar";
import { SystemStatusProvider } from "@/components/system-status-provider";
import { ExtraFeaturesProvider } from "@/components/extra-features-provider";
import { ChannelsProvider } from "@/components/channels-provider";
import { PanelFrame } from "@/components/panel-frame";
import { CurrentUserProvider } from "@/components/current-user";

/** Giris sayfasi panel kabugu (kenar cubugu, saglayicilar) olmadan acilir; digerleri tam panel. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // Dar ekranda (lg alti) kenar cubugu cekmece olarak acilir; sayfa degisince kapanir.
  const [navOpen, setNavOpen] = React.useState(false);
  React.useEffect(() => setNavOpen(false), [pathname]);
  if (pathname === "/giris" || pathname?.startsWith("/giris/")) {
    return <main className="relative z-10 min-h-screen">{children}</main>;
  }
  return (
    <CurrentUserProvider>
      <SystemStatusProvider>
        <ExtraFeaturesProvider>
          <ChannelsProvider>
            <div className="relative z-10 flex min-h-screen">
              <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
              <div className="flex-1 min-w-0 flex flex-col">
                <Topbar onMenu={() => setNavOpen(true)} />
                <main id="content" className="flex-1 min-w-0 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
                  <PanelFrame>{children}</PanelFrame>
                </main>
              </div>
            </div>
          </ChannelsProvider>
        </ExtraFeaturesProvider>
      </SystemStatusProvider>
    </CurrentUserProvider>
  );
}
