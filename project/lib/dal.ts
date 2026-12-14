import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import type { Peran, Pengguna } from "@/lib/otorisasi";

export type SesiPengguna = Pengguna & {
  name: string;
  email: string;
  roleAsli: string;
  supplierId: string | null;
  hotelId: string | null;
};

export const ambilSesi = cache(async (): Promise<SesiPengguna | null> => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    return null;
  }

  const roleAsli = session.user.role ?? "BUYER";
  const peran: Peran = roleAsli === "ADMIN" ? "ADMIN" : "PENGGUNA";

  return {
    id: session.user.id,
    peran,
    name: session.user.name,
    email: session.user.email,
    roleAsli,
    supplierId: session.user.supplierId ?? null,
    hotelId: session.user.hotelId ?? null,
  };
});

export async function sesiWajib(): Promise<SesiPengguna> {
  const sesi = await ambilSesi();
  if (!sesi) {
    redirect("/masuk");
  }
  return sesi;
}
