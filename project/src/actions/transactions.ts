"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { isAuthorized } from "../lib/access-control";
import { getSessionUser } from "../lib/session";
import {
  mapDbTransactionToUi,
  resolveDbUser,
  transactionInclude,
} from "../lib/transactions";
import type { Transaction } from "../types";
import { signDeliveryPayload } from "../utils/digital-signature";

const contractDurationSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(6),
  z.literal(12),
]);

const createHotelOrderSchema = z.object({
  contractDurationMonths: contractDurationSchema.default(1),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1, "ID produk tidak boleh kosong."),
        quantity: z
          .number()
          .int("Kuantitas harus bilangan bulat.")
          .min(1, "Kuantitas minimal 1.")
          .max(10_000, "Kuantitas melebihi batas maksimal."),
      }),
    )
    .min(1, "Pilih minimal satu produk untuk dipesan."),
});

const updateDeliveryStatusSchema = z.object({
  transactionId: z.string().trim().min(1, "ID transaksi tidak boleh kosong."),
  deliveryStatus: z.enum(["PREPARING", "IN_TRANSIT"]),
});

const transactionIdOnlySchema = z.object({
  transactionId: z.string().trim().min(1, "ID transaksi tidak boleh kosong."),
});

const lockDeliverySchema = z.object({
  transactionId: z.string().min(1, "ID transaksi tidak boleh kosong"),
  receivedQuantities: z.record(
    z.string(),
    z
      .number()
      .int("Kuantitas harus bilangan bulat")
      .min(0, "Kuantitas tidak boleh negatif"),
  ),
});

const updateStockOpnameSchema = z.object({
  transactionId: z.string().trim().min(1, "ID transaksi tidak boleh kosong."),
  itemId: z.string().trim().min(1, "ID produk tidak boleh kosong."),
  remainingStock: z
    .number()
    .int("Sisa stok harus bilangan bulat.")
    .min(0, "Sisa stok tidak boleh negatif."),
});

const confirmPaymentSchema = z.object({
  transactionId: z.string().trim().min(1, "ID transaksi tidak boleh kosong."),
  invoiceMonth: z.number().int().min(1).max(12),
  method: z.enum(["BCA_VA", "MANDIRI_VA", "QRIS", "BANK_TRANSFER"]),
  receiptName: z.string().trim().max(255).optional(),
});

const reviewTerminationSchema = z.object({
  transactionId: z.string().trim().min(1, "ID transaksi tidak boleh kosong."),
  approved: z.boolean(),
});

export type CreateHotelOrderInput = z.infer<typeof createHotelOrderSchema>;
export type LockDeliveryInput = z.infer<typeof lockDeliverySchema>;

export interface TransactionActionResult {
  success: boolean;
  message: string;
  signature?: string;
  transaction?: Transaction;
  fieldErrors?: Record<string, string[]>;
}

const LOCKED_IMMUTABLE_ERROR =
  "Transaksi berstatus LOCKED bersifat permanen dan tidak dapat diubah atau dihapus.";

function revalidateWorkspaceRoutes(hotelSlug?: string | null) {
  revalidatePath("/");
  revalidatePath("/hotel");
  if (hotelSlug) {
    revalidatePath(`/hotel/${hotelSlug}`);
  }
}

function isRecordLocked(status: string): boolean {
  return status === "LOCKED" || status === "ACTIVE";
}

async function findActiveTransaction(transactionKey: string) {
  return prisma.transaction.findFirst({
    where: {
      deletedAt: null,
      OR: [{ id: transactionKey }, { reference: transactionKey }],
    },
    include: transactionInclude,
  });
}

/**
 * Server Action: createHotelOrder
 * Persists a new hotel order request to PostgreSQL with Zod validation and cache revalidation.
 */
export async function createHotelOrder(
  input: CreateHotelOrderInput,
): Promise<TransactionActionResult> {
  const user = await getSessionUser();
  if (!user || user.role !== "BUYER" || !user.hotelId) {
    return {
      success: false,
      message: "Hanya akun hotel terautentikasi yang dapat membuat pesanan.",
    };
  }

  const validation = createHotelOrderSchema.safeParse(input);
  if (!validation.success) {
    return {
      success: false,
      message: "Validasi pesanan gagal: periksa produk dan kuantitas yang dipilih.",
      fieldErrors: validation.error.flatten().fieldErrors,
    };
  }

  const { contractDurationMonths, items } = validation.data;
  const uniqueIds = new Set(items.map((line) => line.productId));
  if (uniqueIds.size !== items.length) {
    return {
      success: false,
      message: "Daftar pesanan tidak boleh memiliki produk duplikat.",
    };
  }

  const [supplier, hotel] = await Promise.all([
    prisma.supplier.findUnique({
      where: { slug: "alam-zempol" },
      select: { id: true },
    }),
    prisma.hotel.findFirst({
      where: {
        OR: [{ slug: user.hotelId }, { id: user.hotelId }],
        isActive: true,
      },
      select: { id: true, slug: true },
    }),
  ]);

  if (!supplier || !hotel) {
    return {
      success: false,
      message: "Data pemasok atau mitra hotel tidak ditemukan di basis data.",
    };
  }

  const products = await prisma.product.findMany({
    where: {
      id: { in: items.map((line) => line.productId) },
      supplierId: supplier.id,
      isActive: true,
    },
    select: {
      id: true,
      sku: true,
      name: true,
      category: true,
      size: true,
      unitPrice: true,
    },
  });

  if (products.length !== items.length) {
    return {
      success: false,
      message: "Sebagian produk tidak tersedia di katalog aktif CV. Alam Zempol.",
    };
  }

  const productMap = new Map(products.map((product) => [product.id, product]));
  const dbUser = await resolveDbUser(user, { hotelId: hotel.id });

  const now = new Date();
  const dateKey = now.toISOString().slice(2, 7).replace("-", "");
  const referencePrefix = `LF-${dateKey}-`;

  const created = await prisma.$transaction(async (tx) => {
    const existingCount = await tx.transaction.count({
      where: { reference: { startsWith: referencePrefix } },
    });

    let sequence = existingCount + 1;
    let reference = `${referencePrefix}${String(sequence).padStart(3, "0")}`;
    while (
      await tx.transaction.findUnique({
        where: { reference },
        select: { id: true },
      })
    ) {
      sequence += 1;
      reference = `${referencePrefix}${String(sequence).padStart(3, "0")}`;
    }

    const invoicesData = Array.from(
      { length: contractDurationMonths },
      (_, index) => {
        const dueDate = new Date(now);
        dueDate.setDate(1);
        dueDate.setMonth(dueDate.getMonth() + index);
        return {
          period: index + 1,
          dueDate,
          status: "UNPAID",
        };
      },
    );

    return tx.transaction.create({
      data: {
        reference,
        supplierId: supplier.id,
        hotelId: hotel.id,
        createdById: dbUser.id,
        contractDurationMonths,
        status: "PENDING",
        deliveryStatus: "PREPARING",
        items: {
          create: items.map((line) => {
            const product = productMap.get(line.productId)!;
            return {
              productId: product.id,
              skuSnapshot: product.sku,
              nameSnapshot: product.name,
              categorySnapshot: product.category,
              sizeSnapshot: product.size,
              unitPriceSnapshot: product.unitPrice,
              quantitySent: line.quantity,
            };
          }),
        },
        invoices: {
          create: invoicesData,
        },
      },
      include: transactionInclude,
    });
  });

  revalidateWorkspaceRoutes(hotel.slug);

  return {
    success: true,
    message: "Pesanan hotel berhasil disimpan ke PostgreSQL.",
    transaction: mapDbTransactionToUi(created),
  };
}

/**
 * Server Action: updateDeliveryStatusAction
 * Updates deliveryStatus (PREPARING -> IN_TRANSIT) for a PENDING transaction.
 */
export async function updateDeliveryStatusAction(input: {
  transactionId: string;
  deliveryStatus: "PREPARING" | "IN_TRANSIT";
}): Promise<TransactionActionResult> {
  const user = await getSessionUser();
  if (!user || user.role !== "SELLER") {
    return {
      success: false,
      message: "Hanya pemasok (CV. Alam Zempol) yang dapat memperbarui status pengiriman.",
    };
  }

  const validation = updateDeliveryStatusSchema.safeParse(input);
  if (!validation.success) {
    return {
      success: false,
      message: "Data pembaruan pengiriman tidak valid.",
      fieldErrors: validation.error.flatten().fieldErrors,
    };
  }

  const existing = await findActiveTransaction(validation.data.transactionId);
  if (!existing) {
    return { success: false, message: "Transaksi tidak ditemukan." };
  }

  if (isRecordLocked(existing.status) || existing.status !== "PENDING") {
    return { success: false, message: LOCKED_IMMUTABLE_ERROR };
  }

  if (
    existing.deliveryStatus !== "PREPARING" ||
    validation.data.deliveryStatus !== "IN_TRANSIT"
  ) {
    return {
      success: false,
      message: "Perubahan status pengiriman tidak diizinkan dari status saat ini.",
    };
  }

  const updated = await prisma.transaction.update({
    where: { id: existing.id },
    data: { deliveryStatus: validation.data.deliveryStatus },
    include: transactionInclude,
  });

  revalidateWorkspaceRoutes(existing.hotel.slug);

  return {
    success: true,
    message: "Status pengiriman berhasil diperbarui.",
    transaction: mapDbTransactionToUi(updated),
  };
}

/**
 * Server Action: confirmHotelArrivalAction
 * Marks an IN_TRANSIT order as ARRIVED when confirmed by the owning hotel.
 */
export async function confirmHotelArrivalAction(input: {
  transactionId: string;
}): Promise<TransactionActionResult> {
  const user = await getSessionUser();
  if (!user || user.role !== "BUYER" || !user.hotelId) {
    return {
      success: false,
      message: "Hanya staf hotel terautentikasi yang dapat mengonfirmasi kedatangan.",
    };
  }

  const validation = transactionIdOnlySchema.safeParse(input);
  if (!validation.success) {
    return {
      success: false,
      message: "ID transaksi tidak valid.",
      fieldErrors: validation.error.flatten().fieldErrors,
    };
  }

  const existing = await findActiveTransaction(validation.data.transactionId);
  if (!existing) {
    return { success: false, message: "Transaksi tidak ditemukan." };
  }

  if (existing.hotel.slug !== user.hotelId) {
    return {
      success: false,
      message: "Anda tidak memiliki akses ke transaksi mitra hotel lain.",
    };
  }

  if (isRecordLocked(existing.status) || existing.status !== "PENDING") {
    return { success: false, message: LOCKED_IMMUTABLE_ERROR };
  }

  if (existing.deliveryStatus !== "IN_TRANSIT") {
    return {
      success: false,
      message: "Kedatangan hanya dapat dikonfirmasi saat pengiriman berstatus IN_TRANSIT.",
    };
  }

  const updated = await prisma.transaction.update({
    where: { id: existing.id },
    data: { deliveryStatus: "ARRIVED" },
    include: transactionInclude,
  });

  revalidateWorkspaceRoutes(existing.hotel.slug);

  return {
    success: true,
    message: "Kedatangan barang berhasil dikonfirmasi.",
    transaction: mapDbTransactionToUi(updated),
  };
}

/**
 * Server Action: lockDeliveryAction
 * Verifies received quantities, signs with asymmetric Ed25519 digital signature,
 * and permanently sets status = LOCKED in PostgreSQL.
 */
export async function lockDeliveryAction(
  input: LockDeliveryInput,
): Promise<TransactionActionResult> {
  const user = await getSessionUser();
  if (!user) {
    return {
      success: false,
      message: "Tidak terautentikasi: Sesi telah kedaluwarsa atau belum masuk.",
    };
  }

  const validation = lockDeliverySchema.safeParse(input);
  if (!validation.success) {
    return {
      success: false,
      message: "Validasi bentuk gagal: Data masukan tidak sesuai skema.",
      fieldErrors: validation.error.flatten().fieldErrors,
    };
  }

  const { transactionId, receivedQuantities } = validation.data;

  if (!isAuthorized(user, "delivery:lock")) {
    return {
      success: false,
      message:
        "Pelanggaran Otorisasi (RBAC): Hanya staf hotel yang berhak mengunci data pengiriman.",
    };
  }

  const existing = await findActiveTransaction(transactionId);
  if (!existing) {
    return {
      success: false,
      message: "Transaksi pengiriman tidak ditemukan di basis data.",
    };
  }

  if (existing.hotel.slug !== user.hotelId) {
    return {
      success: false,
      message: "Pelanggaran Otorisasi (IDOR): Transaksi milik mitra hotel lain.",
    };
  }

  if (isRecordLocked(existing.status) || existing.status !== "PENDING") {
    return {
      success: false,
      message: LOCKED_IMMUTABLE_ERROR,
    };
  }

  if (existing.deliveryStatus !== "ARRIVED") {
    return {
      success: false,
      message:
        "Validasi Semantik Gagal: Pengiriman harus berstatus ARRIVED sebelum dikunci.",
    };
  }

  const resolvedItemUpdates: { id: string; productId: string; quantityReceived: number }[] =
    [];
  for (const line of existing.items) {
    const qty = receivedQuantities[line.productId];
    if (
      typeof qty !== "number" ||
      !Number.isInteger(qty) ||
      qty < 0 ||
      qty > line.quantitySent
    ) {
      return {
        success: false,
        message: `Validasi Semantik Gagal: Jumlah diterima untuk ${line.nameSnapshot} harus antara 0 dan ${line.quantitySent}.`,
      };
    }
    resolvedItemUpdates.push({
      id: line.id,
      productId: line.productId,
      quantityReceived: qty,
    });
  }

  const timestamp = new Date().toISOString();
  const payloadSnapshot = {
    transactionId: existing.reference,
    hotelId: user.hotelId!,
    timestamp,
    totalItems: resolvedItemUpdates.reduce(
      (total, line) => total + line.quantityReceived,
      0,
    ),
    itemsJson: JSON.stringify(
      resolvedItemUpdates
        .map((line) => [line.productId, line.quantityReceived] as const)
        .sort(([left], [right]) => left.localeCompare(right)),
    ),
  };
  let signatureString: string;
  try {
    const signature = signDeliveryPayload(payloadSnapshot, {
      signerRole: "BUYER",
      signedAt: timestamp,
    });
    signatureString = JSON.stringify(signature);
  } catch {
    return {
      success: false,
      message:
        "Konfigurasi kunci tanda tangan digital Ed25519 belum tersedia atau tidak valid.",
    };
  }
  const dbUser = await resolveDbUser(user, { hotelId: existing.hotelId });

  const updated = await prisma.$transaction(async (tx) => {
    for (const itemUpdate of resolvedItemUpdates) {
      await tx.transactionItem.update({
        where: { id: itemUpdate.id },
        data: { quantityReceived: itemUpdate.quantityReceived },
      });
    }

    return tx.transaction.update({
      where: { id: existing.id },
      data: {
        status: "LOCKED",
        lockedAt: new Date(),
        lockedById: dbUser.id,
        hashSignature: signatureString,
      },
      include: transactionInclude,
    });
  });

  revalidateWorkspaceRoutes(existing.hotel.slug);

  return {
    success: true,
    message: "Data pengiriman berhasil diverifikasi dan dikunci permanen.",
    signature: signatureString,
    transaction: mapDbTransactionToUi(updated),
  };
}

/**
 * Server Action: updateStockOpnameAction
 * Records remaining stock opname for consignment billing without modifying locked delivery quantities.
 */
export async function updateStockOpnameAction(input: {
  transactionId: string;
  itemId: string;
  remainingStock: number;
}): Promise<TransactionActionResult> {
  const user = await getSessionUser();
  if (!user || user.role !== "BUYER" || !user.hotelId) {
    return {
      success: false,
      message: "Hanya staf hotel terautentikasi yang dapat mengisi stok opname.",
    };
  }

  const validation = updateStockOpnameSchema.safeParse(input);
  if (!validation.success) {
    return {
      success: false,
      message: "Data stok opname tidak valid.",
      fieldErrors: validation.error.flatten().fieldErrors,
    };
  }

  const existing = await findActiveTransaction(validation.data.transactionId);
  if (!existing) {
    return { success: false, message: "Transaksi tidak ditemukan." };
  }

  if (existing.hotel.slug !== user.hotelId) {
    return {
      success: false,
      message: "Anda tidak memiliki akses ke transaksi mitra hotel lain.",
    };
  }

  if (
    existing.status !== "LOCKED" &&
    existing.status !== "ACTIVE" &&
    existing.status !== "TERMINATION_REQUESTED" &&
    existing.status !== "TERMINATED"
  ) {
    return {
      success: false,
      message: "Stok opname hanya dapat diisi setelah pengiriman dikunci.",
    };
  }

  const allPaid =
    existing.invoices.length > 0 &&
    existing.invoices.every((invoice) => invoice.status === "PAID");
  if (allPaid) {
    return {
      success: false,
      message: "Semua tagihan sudah dibayar; stok opname tidak dapat diubah lagi.",
    };
  }

  const targetItem = existing.items.find(
    (line) =>
      line.productId === validation.data.itemId ||
      line.id === validation.data.itemId,
  );
  if (!targetItem) {
    return { success: false, message: "Item produk tidak ditemukan pada transaksi ini." };
  }

  const received = targetItem.quantityReceived ?? 0;
  if (validation.data.remainingStock > received) {
    return {
      success: false,
      message: `Sisa stok tidak boleh melebihi jumlah diterima (${received}).`,
    };
  }

  const dbUser = await resolveDbUser(user, { hotelId: existing.hotelId });
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    await tx.transactionItem.update({
      where: { id: targetItem.id },
      data: {
        remainingStock: validation.data.remainingStock,
        remainingStockCountedAt: now,
        countedById: dbUser.id,
      },
    });

    const refreshedItems = await tx.transactionItem.findMany({
      where: { transactionId: existing.id },
    });

    const opnameComplete = refreshedItems.every(
      (line) => line.remainingStockCountedAt !== null,
    );
    if (opnameComplete && existing.invoices.length > 0) {
      const totalAmount = refreshedItems.reduce(
        (sum, line) =>
          sum +
          ((line.quantityReceived ?? 0) - (line.remainingStock ?? 0)) *
            line.unitPriceSnapshot,
        0,
      );
      const consumedUnits = refreshedItems.reduce(
        (sum, line) =>
          sum + ((line.quantityReceived ?? 0) - (line.remainingStock ?? 0)),
        0,
      );

      for (let index = 0; index < existing.invoices.length; index += 1) {
        const invoice = existing.invoices[index];
        const splitAmount =
          Math.floor(totalAmount / existing.invoices.length) +
          (index < totalAmount % existing.invoices.length ? 1 : 0);
        const splitConsumed =
          Math.floor(consumedUnits / existing.invoices.length) +
          (index < consumedUnits % existing.invoices.length ? 1 : 0);

        await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            totalAmount: splitAmount,
            consumedUnits: splitConsumed,
          },
        });
      }
    }

    return tx.transaction.findUniqueOrThrow({
      where: { id: existing.id },
      include: transactionInclude,
    });
  });

  revalidateWorkspaceRoutes(existing.hotel.slug);

  return {
    success: true,
    message: "Sisa stok berhasil disimpan.",
    transaction: mapDbTransactionToUi(updated),
  };
}

/**
 * Server Action: confirmInvoicePaymentAction
 * Records a monthly invoice payment in PostgreSQL.
 */
export async function confirmInvoicePaymentAction(input: {
  transactionId: string;
  invoiceMonth: number;
  method: "BCA_VA" | "MANDIRI_VA" | "QRIS" | "BANK_TRANSFER";
  receiptName?: string;
}): Promise<TransactionActionResult> {
  const user = await getSessionUser();
  if (!user || user.role !== "BUYER" || !user.hotelId) {
    return {
      success: false,
      message: "Hanya staf hotel terautentikasi yang dapat mengonfirmasi pembayaran.",
    };
  }

  const validation = confirmPaymentSchema.safeParse(input);
  if (!validation.success) {
    return {
      success: false,
      message: "Data pembayaran tidak valid.",
      fieldErrors: validation.error.flatten().fieldErrors,
    };
  }

  const existing = await findActiveTransaction(validation.data.transactionId);
  if (!existing) {
    return { success: false, message: "Transaksi tidak ditemukan." };
  }

  if (existing.hotel.slug !== user.hotelId) {
    return {
      success: false,
      message: "Anda tidak memiliki akses ke transaksi mitra hotel lain.",
    };
  }

  if (
    existing.status !== "LOCKED" &&
    existing.status !== "ACTIVE" &&
    existing.status !== "TERMINATION_REQUESTED" &&
    existing.status !== "TERMINATED"
  ) {
    return {
      success: false,
      message: "Pembayaran hanya dapat dilakukan setelah transaksi dikunci.",
    };
  }

  const opnameComplete = existing.items.every(
    (line) =>
      line.remainingStockCountedAt !== null ||
      (existing.status === "ACTIVE" && line.remainingStock !== null),
  );
  if (!opnameComplete) {
    return {
      success: false,
      message: "Lengkapi stok opname seluruh produk terlebih dahulu.",
    };
  }

  const targetInvoice = existing.invoices.find(
    (invoice) =>
      invoice.period === validation.data.invoiceMonth &&
      invoice.status === "UNPAID",
  );
  if (!targetInvoice) {
    return {
      success: false,
      message: "Tagihan bulan yang dipilih tidak ditemukan atau sudah dibayar.",
    };
  }

  const dbUser = await resolveDbUser(user, { hotelId: existing.hotelId });
  const totalAmount = existing.items.reduce(
    (sum, line) =>
      sum +
      ((line.quantityReceived ?? 0) - (line.remainingStock ?? 0)) *
        line.unitPriceSnapshot,
    0,
  );
  const splitAmount =
    Math.floor(totalAmount / existing.invoices.length) +
    (validation.data.invoiceMonth - 1 < totalAmount % existing.invoices.length
      ? 1
      : 0);

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    await tx.invoice.update({
      where: { id: targetInvoice.id },
      data: {
        status: "PAID",
        paidAt: now,
        totalAmount: splitAmount,
      },
    });

    await tx.payment.create({
      data: {
        invoiceId: targetInvoice.id,
        processedById: dbUser.id,
        method: validation.data.method,
        status: "PAID",
        amount: splitAmount,
        receiptName: validation.data.receiptName ?? null,
        processedAt: now,
      },
    });

    return tx.transaction.findUniqueOrThrow({
      where: { id: existing.id },
      include: transactionInclude,
    });
  });

  revalidateWorkspaceRoutes(existing.hotel.slug);

  return {
    success: true,
    message: "Pembayaran tagihan bulanan berhasil dicatat.",
    transaction: mapDbTransactionToUi(updated),
  };
}

/**
 * Server Action: requestTerminationAction
 */
export async function requestTerminationAction(input: {
  transactionId: string;
}): Promise<TransactionActionResult> {
  const user = await getSessionUser();
  if (!user || user.role !== "BUYER" || !user.hotelId) {
    return {
      success: false,
      message: "Hanya staf hotel terautentikasi yang dapat mengajukan terminasi.",
    };
  }

  const validation = transactionIdOnlySchema.safeParse(input);
  if (!validation.success) {
    return { success: false, message: "ID transaksi tidak valid." };
  }

  const existing = await findActiveTransaction(validation.data.transactionId);
  if (!existing) {
    return { success: false, message: "Transaksi tidak ditemukan." };
  }

  if (existing.hotel.slug !== user.hotelId) {
    return {
      success: false,
      message: "Anda tidak memiliki akses ke transaksi mitra hotel lain.",
    };
  }

  if (existing.status !== "LOCKED" && existing.status !== "ACTIVE") {
    return {
      success: false,
      message: "Terminasi hanya dapat diajukan untuk kontrak berstatus LOCKED.",
    };
  }

  const updated = await prisma.transaction.update({
    where: { id: existing.id },
    data: {
      status: "TERMINATION_REQUESTED",
      terminationRequestedAt: new Date(),
    },
    include: transactionInclude,
  });

  revalidateWorkspaceRoutes(existing.hotel.slug);

  return {
    success: true,
    message: "Permintaan terminasi kontrak telah dikirim ke CV. Alam Zempol.",
    transaction: mapDbTransactionToUi(updated),
  };
}

/**
 * Server Action: reviewTerminationAction
 */
export async function reviewTerminationAction(input: {
  transactionId: string;
  approved: boolean;
}): Promise<TransactionActionResult> {
  const user = await getSessionUser();
  if (!user || user.role !== "SELLER") {
    return {
      success: false,
      message: "Hanya pemasok yang dapat meninjau permintaan terminasi.",
    };
  }

  const validation = reviewTerminationSchema.safeParse(input);
  if (!validation.success) {
    return { success: false, message: "Data peninjauan terminasi tidak valid." };
  }

  const existing = await findActiveTransaction(validation.data.transactionId);
  if (!existing) {
    return { success: false, message: "Transaksi tidak ditemukan." };
  }

  if (existing.status !== "TERMINATION_REQUESTED") {
    return {
      success: false,
      message: "Hanya transaksi berstatus TERMINATION_REQUESTED yang dapat ditinjau.",
    };
  }

  const dbUser = await resolveDbUser(user, { supplierId: existing.supplierId });

  const updated = await prisma.transaction.update({
    where: { id: existing.id },
    data: {
      status: validation.data.approved ? "TERMINATED" : "LOCKED",
      terminatedAt: validation.data.approved ? new Date() : null,
      terminationReviewedById: dbUser.id,
    },
    include: transactionInclude,
  });

  revalidateWorkspaceRoutes(existing.hotel.slug);

  return {
    success: true,
    message: validation.data.approved
      ? "Terminasi kontrak disetujui."
      : "Permintaan terminasi ditolak; kontrak tetap LOCKED.",
    transaction: mapDbTransactionToUi(updated),
  };
}

/**
 * Server Action: deleteTransactionAction
 * Strictly blocks deleting LOCKED (or non-TERMINATED) records in PostgreSQL.
 */
export async function deleteTransactionAction(input: {
  transactionId: string;
}): Promise<TransactionActionResult> {
  const user = await getSessionUser();
  if (!user) {
    return {
      success: false,
      message: "Tidak terautentikasi: Sesi telah kedaluwarsa atau belum masuk.",
    };
  }

  const validation = transactionIdOnlySchema.safeParse(input);
  if (!validation.success) {
    return { success: false, message: "ID transaksi tidak valid." };
  }

  const existing = await findActiveTransaction(validation.data.transactionId);
  if (!existing) {
    return { success: false, message: "Transaksi tidak ditemukan." };
  }

  if (user.role === "BUYER" && existing.hotel.slug !== user.hotelId) {
    return {
      success: false,
      message: "Anda tidak memiliki akses untuk menghapus transaksi mitra hotel lain.",
    };
  }

  if (isRecordLocked(existing.status)) {
    return {
      success: false,
      message: LOCKED_IMMUTABLE_ERROR,
    };
  }

  if (existing.status !== "TERMINATED") {
    return {
      success: false,
      message: "Hanya catatan kontrak berstatus TERMINATED yang dapat dihapus.",
    };
  }

  await prisma.transaction.update({
    where: { id: existing.id },
    data: { deletedAt: new Date() },
  });

  revalidateWorkspaceRoutes(existing.hotel.slug);

  return {
    success: true,
    message: "Catatan transaksi yang telah diterminasi berhasil dihapus.",
  };
}
