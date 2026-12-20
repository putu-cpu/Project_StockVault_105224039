import { describe, expect, it } from "vitest";
import { boleh, cakupanItem, IZIN, type Pengguna } from "@/lib/otorisasi";

describe("lib/otorisasi (deny-by-default & cakupanItem)", () => {
  const pengguna: Pengguna = { id: "user-1", peran: "PENGGUNA" };
  const admin: Pengguna = { id: "admin-1", peran: "ADMIN" };

  it("menolak semua izin bila pengguna null atau undefined", () => {
    for (const izin of Object.keys(IZIN) as Array<keyof typeof IZIN>) {
      expect(boleh(null, izin)).toBe(false);
      expect(boleh(undefined, izin)).toBe(false);
    }
  });

  it("menolak seluruh izin item dan admin bagi PENGGUNA biasa", () => {
    expect(boleh(pengguna, "item:buat")).toBe(false);
    expect(boleh(pengguna, "item:ubah")).toBe(false);
    expect(boleh(pengguna, "item:hapus")).toBe(false);
    expect(boleh(pengguna, "item:kelola-semua")).toBe(false);
    expect(boleh(pengguna, "transaksi:lihat-riwayat")).toBe(false);
    expect(boleh(pengguna, "pengguna:lihat")).toBe(false);
    expect(boleh(pengguna, "pengguna:ubah-peran")).toBe(false);
  });

  it("mengizinkan ADMIN untuk seluruh izin dalam matriks IZIN", () => {
    for (const izin of Object.keys(IZIN) as Array<keyof typeof IZIN>) {
      expect(boleh(admin, izin)).toBe(true);
    }
  });

  it("cakupanItem mengembalikan {} untuk ADMIN dan { pemilikId } untuk PENGGUNA", () => {
    expect(cakupanItem(admin)).toEqual({});
    expect(cakupanItem(pengguna)).toEqual({ pemilikId: "user-1" });
  });
});
