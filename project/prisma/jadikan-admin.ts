import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

async function main() {
  const email = process.argv[2]?.trim();
  if (!email) {
    console.error("Penggunaan: npx tsx prisma/jadikan-admin.ts <email>");
    process.exitCode = 1;
    return;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL belum diatur di .env");
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const updated = await prisma.user.update({
      where: { email },
      data: { role: "ADMIN" },
      select: { id: true, email: true, name: true, role: true },
    });
    console.log(
      `Peran pengguna diperbarui: ${updated.email} (${updated.name}) -> ${updated.role}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("Gagal menjadikan admin:", error);
  process.exit(1);
});
