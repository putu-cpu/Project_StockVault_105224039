"use server";

import { isAPIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";

export type AuthActionState = {
  error?: string;
};

const SkemaDaftar = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama lengkap wajib diisi.")
    .max(100, "Nama lengkap maksimal 100 karakter."),
  email: z.string().trim().email("Format email tidak valid."),
  password: z
    .string()
    .min(8, "Kata sandi minimal 8 karakter.")
    .max(128, "Kata sandi maksimal 128 karakter."),
});

const SkemaMasuk = SkemaDaftar.pick({
  email: true,
  password: true,
});

const PESAN_MASUK_NETRAL = "Email atau kata sandi salah.";

export async function daftar(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = SkemaDaftar.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return {
      error: firstIssue ?? "Data pendaftaran tidak valid.",
    };
  }

  try {
    await auth.api.signUpEmail({
      body: {
        name: parsed.data.name,
        email: parsed.data.email,
        password: parsed.data.password,
      },
      headers: await headers(),
    });
  } catch (error) {
    if (isAPIError(error)) {
      return {
        error: error.message || "Pendaftaran gagal. Periksa kembali data Anda.",
      };
    }
    throw error;
  }

  redirect("/dasbor");
}

export async function masuk(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = SkemaMasuk.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      error: PESAN_MASUK_NETRAL,
    };
  }

  try {
    await auth.api.signInEmail({
      body: {
        email: parsed.data.email,
        password: parsed.data.password,
      },
      headers: await headers(),
    });
  } catch (error) {
    if (isAPIError(error)) {
      return {
        error: PESAN_MASUK_NETRAL,
      };
    }
    throw error;
  }

  redirect("/dasbor");
}

export async function keluar(): Promise<void> {
  await auth.api.signOut({
    headers: await headers(),
  });
  redirect("/masuk");
}
