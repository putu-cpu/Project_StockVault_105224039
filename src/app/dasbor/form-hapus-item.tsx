"use client";

import { useActionState } from "react";
import { hapusItem, type ItemActionState } from "./actions";

const initialState: ItemActionState = {};

export function FormHapusItem({ id }: { id: string }) {
  const [state, formAction, isPending] = useActionState(hapusItem, initialState);

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      {state.error ? (
        <span role="alert" className="text-xs text-red-700">
          {state.error}
        </span>
      ) : null}
      <button
        type="submit"
        disabled={isPending}
        className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? "Menghapus..." : "Hapus"}
      </button>
    </form>
  );
}
