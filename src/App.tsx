"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Menu } from "lucide-react";
import { hotelPartners } from "./data/mockData";
import { Sidebar, type SidebarWorkspace } from "./components/Sidebar";
import { HotelDashboardPage } from "./views/HotelDashboardPage";
import { LoginPage } from "./views/LoginPage";
import { SellerDashboardPage } from "./views/SellerDashboardPage";
import {
  confirmHotelArrivalAction,
  confirmInvoicePaymentAction,
  createHotelOrder,
  deleteTransactionAction,
  lockDeliveryAction,
  requestTerminationAction,
  reviewTerminationAction,
  updateDeliveryStatusAction,
  updateStockOpnameAction,
} from "./actions/transactions";
import { logoutAction } from "./actions/auth";
import type {
  DeliveryStatus,
  Item,
  PaymentMethod,
  SellerSummary,
  Transaction,
  TransactionItem,
  User,
} from "./types";

interface AppProps {
  initialUser: User | null;
  initialTransactions: Transaction[];
  initialSellerSummary?: SellerSummary;
  initialCatalog: Item[];
  catalogTable: ReactNode;
}

export default function App({
  initialUser,
  initialTransactions,
  initialSellerSummary,
  initialCatalog,
  catalogTable,
}: AppProps) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<SidebarWorkspace>("overview");
  const [transactions, setTransactions] = useState<Transaction[]>(initialTransactions);
  const [masterCatalog, setMasterCatalog] = useState<Item[]>(initialCatalog);
  const [user, setUser] = useState<User | null>(initialUser);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [workspaceMountKey, setWorkspaceMountKey] = useState(0);
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    setUser(initialUser);
  }, [initialUser]);

  useEffect(() => {
    setTransactions(initialTransactions);
  }, [initialTransactions]);

  useEffect(() => {
    setMasterCatalog(initialCatalog);
  }, [initialCatalog]);

  const hotel = user?.hotelId
    ? hotelPartners.find((entry) => entry.id === user.hotelId)
    : undefined;
  const visibleTransactions =
    user?.role === "BUYER" && user.hotelId
      ? transactions.filter((entry) => entry.hotelId === user.hotelId)
      : transactions;
  const pendingOrders = visibleTransactions.filter(
    (entry) => entry.status === "PENDING",
  ).length;

  function upsertLocalTransaction(updated: Transaction) {
    setTransactions((current) => {
      const exists = current.some((entry) => entry.id === updated.id);
      if (!exists) return [updated, ...current];
      return current.map((entry) => (entry.id === updated.id ? updated : entry));
    });
  }

  async function createOrder(items: TransactionItem[], durationMonths = 1) {
    if (!user || user.role !== "BUYER" || !user.hotelId) {
      throw new Error("Only an authenticated hotel account can submit an order.");
    }
    if (![1, 2, 6, 12].includes(durationMonths) || items.length === 0) {
      throw new Error("Select at least one product and a valid contract duration.");
    }

    const result = await createHotelOrder({
      contractDurationMonths: durationMonths as 1 | 2 | 6 | 12,
      items: items.map((line) => ({
        productId: line.item.id,
        quantity: line.quantitySent,
      })),
    });

    if (!result.success || !result.transaction) {
      throw new Error(result.message ?? "Could not submit order to PostgreSQL.");
    }

    upsertLocalTransaction(result.transaction);
    router.refresh();
  }

  async function lockHotelDelivery(
    transactionId: string,
    receivedQuantities: Record<string, number>,
  ) {
    const transaction = transactions.find((entry) => entry.id === transactionId);
    if (
      user?.role !== "BUYER" ||
      !user.hotelId ||
      transaction?.hotelId !== user.hotelId ||
      transaction.status !== "PENDING" ||
      transaction.deliveryStatus !== "ARRIVED"
    ) {
      throw new Error("This hotel account cannot lock the selected transaction.");
    }
    for (const line of transaction.items) {
      const quantityReceived = receivedQuantities[line.item.id];
      if (
        !Number.isInteger(quantityReceived) ||
        quantityReceived < 0 ||
        quantityReceived > line.quantitySent
      ) {
        throw new Error("Received quantity is outside the allowed range.");
      }
    }

    const signatureResult = await lockDeliveryAction({
      transactionId,
      receivedQuantities,
    });
    if (!signatureResult.success || !signatureResult.signature) {
      throw new Error(
        signatureResult.message ?? "Could not authenticate the transaction.",
      );
    }

    if (signatureResult.transaction) {
      upsertLocalTransaction(signatureResult.transaction);
    }
    router.refresh();
  }

  async function updateDeliveryStatus(
    transactionId: string,
    deliveryStatus: DeliveryStatus,
  ) {
    if (
      user?.role !== "SELLER" ||
      (deliveryStatus !== "PREPARING" && deliveryStatus !== "IN_TRANSIT")
    ) {
      return;
    }

    const result = await updateDeliveryStatusAction({
      transactionId,
      deliveryStatus,
    });
    if (!result.success) {
      console.error(result.message);
      return;
    }

    if (result.transaction) {
      upsertLocalTransaction(result.transaction);
    }
    router.refresh();
  }

  async function confirmHotelArrival(transactionId: string) {
    if (user?.role !== "BUYER" || !user.hotelId) return;

    const result = await confirmHotelArrivalAction({ transactionId });
    if (!result.success) {
      console.error(result.message);
      return;
    }

    if (result.transaction) {
      upsertLocalTransaction(result.transaction);
    }
    router.refresh();
  }

  async function updateStock(
    transactionId: string,
    itemId: string,
    remainingStock: number,
  ) {
    if (user?.role !== "BUYER" || !user.hotelId) return;

    const result = await updateStockOpnameAction({
      transactionId,
      itemId,
      remainingStock,
    });
    if (!result.success) {
      console.error(result.message);
      return;
    }

    if (result.transaction) {
      upsertLocalTransaction(result.transaction);
    }
    router.refresh();
  }

  async function confirmPayment(
    transactionId: string,
    invoiceMonth: number,
    method: PaymentMethod,
    receiptName?: string,
  ) {
    if (user?.role !== "BUYER" || !user.hotelId) return;

    const result = await confirmInvoicePaymentAction({
      transactionId,
      invoiceMonth,
      method,
      receiptName,
    });
    if (!result.success) {
      console.error(result.message);
      return;
    }

    if (result.transaction) {
      upsertLocalTransaction(result.transaction);
    }
    router.refresh();
  }

  async function terminatePartnership(transactionId: string) {
    if (user?.role !== "BUYER" || !user.hotelId) return;

    const result = await requestTerminationAction({ transactionId });
    if (!result.success) {
      console.error(result.message);
      return;
    }

    if (result.transaction) {
      upsertLocalTransaction(result.transaction);
    }
    router.refresh();
  }

  async function reviewTerminationRequest(
    transactionId: string,
    approved: boolean,
  ) {
    if (user?.role !== "SELLER") return;

    const result = await reviewTerminationAction({ transactionId, approved });
    if (!result.success) {
      console.error(result.message);
      return;
    }

    if (result.transaction) {
      upsertLocalTransaction(result.transaction);
    }
    router.refresh();
  }

  async function deleteTerminatedRecord(transactionId: string) {
    const transaction = transactions.find((entry) => entry.id === transactionId);
    if (
      transaction?.status !== "TERMINATED" ||
      !user ||
      (user.role === "BUYER" && transaction.hotelId !== user.hotelId)
    ) {
      return;
    }

    const result = await deleteTransactionAction({ transactionId });
    if (!result.success) {
      console.error(result.message);
      return;
    }

    setTransactions((current) =>
      current.filter((entry) => entry.id !== transactionId),
    );
    router.refresh();
  }

  function navigate(nextWorkspace: SidebarWorkspace) {
    setWorkspace(nextWorkspace);
    setWorkspaceMountKey((current) => current + 1);
    setMobileMenuOpen(false);
  }

  async function signOut() {
    try {
      await logoutAction();
    } catch (error) {
      console.error("Could not clear the StokVault server session.", error);
      setLogoutError(
        "Your local workspace was closed, but the server session could not be cleared. Please reload before signing in again.",
      );
    } finally {
      setTransactions([]);
      setMasterCatalog(initialCatalog);
      setUser(null);
      setWorkspace("overview");
      setMobileMenuOpen(false);
      router.refresh();
    }
  }

  if (!user) {
    return (
      <LoginPage
        statusMessage={logoutError}
        onLogin={(nextUser) => {
          setLogoutError("");
          setUser(nextUser);
          router.refresh();
        }}
      />
    );
  }

  return (
    <div className="app-frame">
      <Sidebar
        user={user}
        workspace={workspace}
        pendingCount={pendingOrders}
        mobileOpen={mobileMenuOpen}
        onNavigate={navigate}
        onSignOut={signOut}
      />

      {mobileMenuOpen && (
        <button
          type="button"
          className="mobile-scrim"
          aria-label="Close navigation"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <main className="main-area">
        <header className="topbar">
          <button
            className="icon-button mobile-menu-button"
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation"
          >
            <Menu aria-hidden="true" size={20} />
          </button>
          <div className="breadcrumbs">
            <span>{user.role === "SELLER" ? "StokVault" : hotel?.name}</span>
            <span aria-hidden="true">/</span>
            <strong>
              {user.role === "SELLER"
                ? workspace === "catalog"
                  ? "Master catalog"
                  : workspace === "deliveries"
                    ? "Delivery tracker"
                    : workspace === "locked-stock"
                      ? "Locked Stock"
                      : hotelPartners.find((entry) => entry.id === workspace)
                          ?.name ?? "Overview"
                : "Hotel workspace"}
            </strong>
          </div>
          <div className="topbar-actions">
            <span className="live-indicator">
              <span /> SYSTEM LIVE
            </span>
            <span className="topbar-divider" />
            <span className="topbar-date" suppressHydrationWarning>
              {new Intl.DateTimeFormat("en-GB", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              }).format(new Date())}
            </span>
          </div>
        </header>

        <div className="content-wrap">
          {user.role === "SELLER" ? (
            <SellerDashboardPage
              key={workspaceMountKey}
              transactions={visibleTransactions}
              summary={initialSellerSummary}
              catalogTable={catalogTable}
              workspace={workspace}
              onNavigate={navigate}
              onUpdateDeliveryStatus={updateDeliveryStatus}
              onReviewTermination={reviewTerminationRequest}
              onDeleteRecord={deleteTerminatedRecord}
            />
          ) : (
            <HotelDashboardPage
              key={workspaceMountKey}
              hotelName={hotel?.name ?? "Hotel"}
              hotelLocation={hotel?.location ?? ""}
              transactions={visibleTransactions}
              catalog={masterCatalog}
              onRefreshCatalog={setMasterCatalog}
              onCreateOrder={createOrder}
              onConfirmArrival={confirmHotelArrival}
              onLockDelivery={lockHotelDelivery}
              onUpdateStock={updateStock}
              onConfirmPayment={confirmPayment}
              onTerminate={terminatePartnership}
              onDeleteRecord={deleteTerminatedRecord}
            />
          )}
          <footer className="app-footer">
            <span>
              STOKVAULT <span className="footer-dot">·</span> CV. ALAM ZEMPOL
            </span>
            <span>Secure consignment ledger</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
