"use client";

import { useFormStatus } from "react-dom";
import { keluar } from "@/src/app/(auth)/actions";

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-md border border-[#d6dbd1] bg-white px-3 py-1.5 text-xs font-semibold text-[#242923] transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "Keluar..." : "Keluar"}
    </button>
  );
}

export function TombolKeluar() {
  return (
    <form action={keluar}>
      <SubmitButton />
    </form>
  );
}
