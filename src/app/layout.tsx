import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Nav } from "@/components/Nav";
import { QuickAdd } from "@/components/QuickAdd";
import { SwRegister } from "@/components/SwRegister";
import { ToastProvider } from "@/components/Toast";
import { currentUser, otherUsers } from "@/lib/session";

export const metadata: Metadata = {
  title: "Memento",
  description: "Capture, Today, Idea Vault",
  appleWebApp: { capable: true, title: "Memento", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f3ee" },
    { media: "(prefers-color-scheme: dark)", color: "#151412" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  const others = user ? (await otherUsers(user.id)).map((u) => ({ id: u.id, name: u.name })) : [];
  return (
    <html lang="en">
      <body>
        <ToastProvider>
          <SwRegister />
          {children}
          {user && (
            <>
              <QuickAdd others={others} />
              <Nav />
            </>
          )}
        </ToastProvider>
      </body>
    </html>
  );
}
