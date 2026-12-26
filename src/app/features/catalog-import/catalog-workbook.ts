import type {
  CatalogImportItem,
  CatalogImportJob,
} from "./catalog-import-api.service";

export type CatalogWorkbookRow = [
  asin: string | null,
  title: string | null,
  mainImageUrl: string | null,
  additionalImageUrls: string | null,
  worksheet: string,
  excelRow: number,
  status: string,
  errorCode: string | null,
  details: string | null,
  amount?: number | null,
  currency?: string | null,
  priceStatus?: string | null,
  priceSource?: string | null,
  checkedAtUtc?: string | null,
  offerType?: string | null,
];

function httpsImageUrl(link?: string | null): string | null {
  if (!link) return null;
  try {
    const url = new URL(link);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function primaryImageUrl(item: CatalogImportItem): string | null {
  return (
    httpsImageUrl(item.product?.mainImageUrl) ??
    item.product?.images
      ?.map((image) => httpsImageUrl(image.link))
      .find(Boolean) ??
    null
  );
}

export function workbookRow(item: CatalogImportItem): CatalogWorkbookRow {
  const image = primaryImageUrl(item);
  const additional = new Set(
    item.product?.images?.map((value) => httpsImageUrl(value.link)),
  );
  additional.delete(null);
  additional.delete(image);
  const row: CatalogWorkbookRow = [
    item.asin ?? null,
    item.product?.title ?? null,
    image,
    [...additional].join("\n") || null,
    item.worksheet,
    item.rowNumber,
    item.status,
    item.errorCode ?? null,
    item.error ?? null,
  ];
  const price = item.product?.livePrice;
  row.push(
    price?.status === "Available" ? (price.amount ?? null) : null,
    price?.currency ?? null,
    price?.status ?? null,
    price?.sourceUrl ?? null,
    price?.checkedAtUtc ?? null,
    price?.offerType ?? null,
  );
  return row;
}

export async function createCatalogWorkbook(
  rows: CatalogWorkbookRow[],
  job: CatalogImportJob,
  accountName: string,
  marketplace: string,
): Promise<Blob> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const header = (labels: string[]) =>
    labels.map((value) => ({
      value,
      fontWeight: "bold" as const,
      color: "#F5F8FC",
      backgroundColor: "#234965",
    }));

  return writeXlsxFile([
    {
      sheet: "ASIN results",
      stickyRowsCount: 1,
      columns: [16, 60, 48, 48, 26, 13, 16, 26, 60, 18, 14, 24, 50, 30, 20].map(
        (width) => ({ width }),
      ),
      data: [
        header([
          "ASIN",
          "Title",
          "Main image URL",
          "Additional image URLs",
          "Worksheet",
          "Excel row",
          "Status",
          "Error code",
          "Details",
          "Storefront price",
          "Currency",
          "Price status",
          "Price source URL",
          "Price checked at (UTC)",
          "Offer type",
        ]),
        ...rows,
      ],
    },
    {
      sheet: "Import details",
      columns: [{ width: 24 }, { width: 62 }],
      data: [
        header(["Field", "Value"]),
        ["Vendor account", accountName],
        ["Marketplace", marketplace],
        [
          "Amazon environment",
          job.isSandbox ? "Sandbox (test data)" : "Production",
        ],
        ["Submitted at (UTC)", job.createdAtUtc],
        ["Import status", job.status],
        ["Job reference", job.jobId],
        [
          "Storefront prices checked",
          job.includeLivePrice ? "During import" : "When results were read",
        ],
      ],
    },
  ]).toBlob();
}
