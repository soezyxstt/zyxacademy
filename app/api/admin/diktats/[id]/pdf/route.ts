import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { recordOfflineChange } from "@/lib/offline/server-events";
import { diktatMateri, imporBundle, itemImporBundle, mataKuliah } from "@/db/schema";
import { auth } from "@/lib/auth";
import { hasPeran } from "@/lib/auth/authorization";
import { storage } from "@/lib/storage";
import { joinKey, slugifySegment } from "@/lib/storage/keys";
import { compileCanonicalDiktatHtml, renderProductDiktatPdf } from "@/lib/bundle/product-diktat-pdf";
import { productVersionId } from "@/lib/bundle/product-identity";

export const runtime = "nodejs";

async function hasCanonicalBundlePdf(
  connection: Pick<typeof db, "select">,
  id: string,
  version: number,
) {
  const suffix = productVersionId("", version);
  if (suffix && !id.endsWith(suffix)) return false;
  const productId = suffix ? id.slice(0, -suffix.length) : id;
  const [owner] = await connection.select({ id: itemImporBundle.id })
    .from(itemImporBundle)
    .innerJoin(imporBundle, eq(imporBundle.id, itemImporBundle.imporBundleId))
    .where(and(
      eq(itemImporBundle.entityType, "diktat"),
      eq(itemImporBundle.entityId, productId),
      eq(itemImporBundle.entityVersion, version),
      eq(imporBundle.bundleType, "product"),
      inArray(imporBundle.version, [4, 5]),
      inArray(itemImporBundle.status, ["draft", "published", "withdrawn"]),
    )).limit(1);
  return Boolean(owner);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user || !(await hasPeran(session.user.id, "admin"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;

  const [row] = await db
    .select({
      id: diktatMateri.id,
      title: diktatMateri.title,
      fileKey: diktatMateri.fileKey,
    })
    .from(diktatMateri)
    .where(eq(diktatMateri.id, id))
    .limit(1);

  if (!row) {
    return NextResponse.json({ error: "DIKTAT_NOT_FOUND" }, { status: 404 });
  }

  if (!row.fileKey || typeof storage.download !== "function") {
    return NextResponse.json({ error: "DIKTAT_PDF_NOT_READY" }, { status: 404 });
  }

  try {
    const bytes = await storage.download(row.fileKey);
    const disposition = new URL(request.url).searchParams.get("download") === "1" ? "attachment" : "inline";
    const filename = `${slugifySegment(row.title)}.pdf`;

    return new Response(bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    console.error("[Admin Diktat PDF GET] Download failed:", err);
    return NextResponse.json({ error: "DIKTAT_PDF_DOWNLOAD_FAILED" }, { status: 502 });
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user || !(await hasPeran(session.user.id, "admin"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;

  const [row] = await db
    .select({
      id: diktatMateri.id,
      title: diktatMateri.title,
      contentMarkdown: diktatMateri.contentMarkdown,
      version: diktatMateri.version,
      generationHash: diktatMateri.generationHash,
      mataKuliahId: diktatMateri.mataKuliahId,
      courseCode: mataKuliah.code,
    })
    .from(diktatMateri)
    .leftJoin(mataKuliah, eq(diktatMateri.mataKuliahId, mataKuliah.id))
    .where(eq(diktatMateri.id, id))
    .limit(1);

  if (!row) {
    return NextResponse.json({ error: "DIKTAT_NOT_FOUND" }, { status: 404 });
  }

  try {
    if (await hasCanonicalBundlePdf(db, row.id, row.version)) {
      return NextResponse.json({ error: "DIKTAT_BUNDLE_PDF_REQUIRED" }, { status: 409 });
    }

    const html = compileCanonicalDiktatHtml(row.title, row.contentMarkdown);
    const pdfBytes = await renderProductDiktatPdf(html);
    const courseFolder = slugifySegment(row.courseCode || row.mataKuliahId || "course");
    const filename = `${slugifySegment(row.title)}.pdf`;
    const objectKey = joinKey("courses", courseFolder, "materials", `${slugifySegment(row.id)}-${randomUUID()}.pdf`);

    await storage.upload(pdfBytes, filename, "application/pdf", {
      key: objectKey,
      metadata: {
        diktatId: row.id,
        renderedBy: session.user.id,
        renderedAt: new Date().toISOString(),
      },
    });

    const conflict = await db.transaction(async tx => {
      const [current] = await tx.select({
        version: diktatMateri.version,
        generationHash: diktatMateri.generationHash,
        courseId: diktatMateri.mataKuliahId,
        status: diktatMateri.status,
      }).from(diktatMateri).where(eq(diktatMateri.id, id)).for("update");
      if (!current || current.version !== row.version || current.generationHash !== row.generationHash) {
        return "DIKTAT_PDF_SOURCE_CHANGED";
      }
      if (await hasCanonicalBundlePdf(tx, id, current.version)) return "DIKTAT_BUNDLE_PDF_REQUIRED";

      await tx.update(diktatMateri)
        .set({ fileKey: objectKey, updatedAt: new Date() })
        .where(eq(diktatMateri.id, id));
      if (current.status === "published") {
        await recordOfflineChange(tx, { kind: "diktat", courseId: current.courseId, resourceId: id, action: "upsert" });
      }
      return null;
    });
    if (conflict) {
      await storage.delete(objectKey).catch(() => {});
      return NextResponse.json({ error: conflict }, { status: 409 });
    }

    return NextResponse.json({
      ok: true,
      fileKey: objectKey,
      pdfUrl: `/api/admin/diktats/${encodeURIComponent(id)}/pdf`,
    });
  } catch (err) {
    console.error("[Admin Diktat PDF POST] Render failed:", err);
    const message = err instanceof Error ? err.message : "RENDER_FAILED";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
