import { Suspense } from "react";
import { connection } from "next/server";
import App from "../App";
import { ProductCatalogTable } from "../components/ProductCatalogTable";
import { daftarProductPublik } from "@/lib/layanan/product";
import { getSessionUser } from "../lib/session";
import {
  getHotelTransactions,
  getSupplierDashboardData,
} from "../lib/transactions";
import type { SellerSummary, Transaction } from "../types";

async function DashboardLoader() {
  await connection();
  const [user, catalogData] = await Promise.all([
    getSessionUser(),
    daftarProductPublik(),
  ]);

  let initialTransactions: Transaction[] = [];
  let initialSellerSummary: SellerSummary | undefined;

  if (user?.role === "SELLER") {
    const supplierData = await getSupplierDashboardData();
    initialTransactions = supplierData.transactions;
    initialSellerSummary = supplierData.summary;
  } else if (user?.role === "BUYER" && user.hotelId) {
    initialTransactions = await getHotelTransactions(user.hotelId);
  }

  return (
    <App
      initialUser={user ?? null}
      initialTransactions={initialTransactions}
      initialSellerSummary={initialSellerSummary}
      initialCatalog={catalogData.items}
      catalogTable={
        <ProductCatalogTable
          products={catalogData.items}
          diambilPada={catalogData.diambilPada}
          canManage={user?.role === "SELLER"}
        />
      }
    />
  );
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f3f4ef] text-stone-600 text-sm">
          Loading StokVault ledger...
        </div>
      }
    >
      <DashboardLoader />
    </Suspense>
  );
}
