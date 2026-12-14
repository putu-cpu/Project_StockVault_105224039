import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { SiteHeader } from "@/src/components/SiteHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: "StokVault | Verifiable stock ledger",
  description:
    "StokVault verifiable stock ledger and automated invoicing for CV. Alam Zempol hospitality partners.",
  icons: {
    icon: "/favicon.ico",
  },
};

export const viewport: Viewport = {
  themeColor: "#f3f4ef",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <Suspense
          fallback={
            <header className="h-14 border-b border-[#e5e8e1] bg-[#fbfcf9]" />
          }
        >
          <SiteHeader />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
