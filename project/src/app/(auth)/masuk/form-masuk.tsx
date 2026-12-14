"use client";

import Link from "next/link";
import { useActionState } from "react";
import { masuk, type AuthActionState } from "../actions";

const initialState: AuthActionState = {};

export function FormMasuk() {
  const [state, formAction, isPending] = useActionState(masuk, initialState);

  return (
    <form action={formAction} className="space-y-4">
      {state.error ? (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          {state.error}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="masuk-email" className="block text-sm font-medium text-[#242923]">
          Email
        </label>
        <input
          id="masuk-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="nama@contoh.test"
          className="w-full rounded-md border border-[#d6dbd1] bg-white px-3 py-2 text-sm text-[#242923] placeholder:text-stone-400"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="masuk-password" className="block text-sm font-medium text-[#242923]">
          Kata Sandi
        </label>
        <input
          id="masuk-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          minLength={8}
          maxLength={128}
          placeholder="Minimal 8 karakter"
          className="w-full rounded-md border border-[#d6dbd1] bg-white px-3 py-2 text-sm text-[#242923] placeholder:text-stone-400"
        />
      </div>

      <button
        type="submit"
        disabled={isPending}
        className="w-full rounded-md bg-[#225c47] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#174634] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? "Memproses..." : "Masuk"}
      </button>

      <p className="text-center text-xs text-[#72786f]">
        Belum punya akun?{" "}
        <Link href="/daftar" className="font-semibold text-[#225c47] hover:underline">
          Daftar di sini
        </Link>
      </p>
    </form>
  );
}
