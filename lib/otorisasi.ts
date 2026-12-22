export type Peran = "PENGGUNA" | "ADMIN";

export type Pengguna = {
  id: string;
  peran: Peran;
};

export const IZIN = {
  "item:buat": ["ADMIN"],
  "item:ubah": ["ADMIN"],
  "item:hapus": ["ADMIN"],
  "item:kelola-semua": ["ADMIN"],
  "transaksi:lihat-riwayat": ["ADMIN"],
  "pengguna:lihat": ["ADMIN"],
  "pengguna:ubah-peran": ["ADMIN"],
} as const satisfies Record<string, readonly Peran[]>;

export type Izin = keyof typeof IZIN;

export function boleh(
  p: Pengguna | null | undefined,
  izin: Izin,
): boolean {
  if (!p) {
    return false;
  }

  const peranDiizinkan: readonly Peran[] = IZIN[izin] ?? [];
  return peranDiizinkan.includes(p.peran);
}

export function cakupanItem(p: Pengguna): { pemilikId?: string } {
  if (boleh(p, "item:kelola-semua")) {
    return {};
  }
  return { pemilikId: p.id };
}
