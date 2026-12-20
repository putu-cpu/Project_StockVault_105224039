import { headers } from "next/headers";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { TombolKeluar } from "./TombolKeluar";

export async function SiteHeader() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  return (
    <header className="relative z-40 border-b border-[#e5e8e1] bg-[#fbfcf9]">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="text-sm font-semibold tracking-tight text-[#242923] hover:text-[#225c47]"
          >
            StokVault
          </Link>
          <nav className="flex items-center gap-3 text-xs font-medium text-[#72786f]">
            <Link href="/katalog" className="hover:text-[#242923]">
              Katalog
            </Link>
            {session?.user ? (
              <Link href="/dasbor" className="hover:text-[#242923]">
                Dasbor
              </Link>
            ) : null}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {session?.user ? (
            <>
              <span className="hidden text-xs text-[#72786f] sm:inline">
                <strong className="font-semibold text-[#242923]">{session.user.name}</strong>{" "}
                <span className="rounded bg-[#e9f1eb] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#225c47]">
                  {session.user.role}
                </span>
              </span>
              <TombolKeluar />
            </>
          ) : (
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Link
                href="/masuk"
                className="rounded-md border border-[#d6dbd1] bg-white px-3 py-1.5 text-[#242923] hover:bg-stone-100"
              >
                Masuk
              </Link>
              <Link
                href="/daftar"
                className="rounded-md bg-[#225c47] px-3 py-1.5 text-white hover:bg-[#174634]"
              >
                Daftar
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
