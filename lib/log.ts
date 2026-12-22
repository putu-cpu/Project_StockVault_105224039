import "server-only";

export type DetailKejadian = {
  userId?: string;
  itemId?: string | number;
  rute?: string;
  [kunci: string]: unknown;
};

export function catatKejadian(
  kejadian: string,
  detail: DetailKejadian = {},
): void {
  const entri = {
    waktu: new Date().toISOString(),
    kejadian,
    ...detail,
  };
  console.warn(JSON.stringify(entri));
}
