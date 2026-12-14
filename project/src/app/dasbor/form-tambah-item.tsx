"use client";

import { useActionState } from "react";
import { productCategories } from "@/lib/validations";
import { buatItem, type ItemActionState } from "./actions";

const initialState: ItemActionState = {};

export function FormTambahItem() {
  const [state, formAction, isPending] = useActionState(buatItem, initialState);

  return (
    <form action={formAction} className="mt-4 space-y-3">
      {state.error ? (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {state.error}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-5">
        <input
          name="name"
          type="text"
          required
          minLength={3}
          maxLength={120}
          placeholder="Nama produk"
          className="rounded-md border border-[#d6dbd1] px-3 py-2 text-sm sm:col-span-2"
        />
        <select
          name="category"
          defaultValue={productCategories[0]}
          className="rounded-md border border-[#d6dbd1] bg-white px-3 py-2 text-sm"
        >
          {productCategories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <input
          name="size"
          type="text"
          required
          maxLength={40}
          placeholder="Ukuran (100ml)"
          className="rounded-md border border-[#d6dbd1] px-3 py-2 text-sm"
        />
        <div className="flex gap-2">
          <input
            name="unitPrice"
            type="number"
            required
            min={1}
            placeholder="Harga"
            className="w-full rounded-md border border-[#d6dbd1] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={isPending}
            className="shrink-0 rounded-md bg-[#225c47] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#174634] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPending ? "Menyimpan..." : "Tambah"}
          </button>
        </div>
      </div>
    </form>
  );
}
