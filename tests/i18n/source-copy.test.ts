import { expect, test } from "bun:test";
import { routeCandidate } from "../../scripts/check-i18n-coverage.ts";
import { countCopy, regressions, scanCopy, scanShell } from "../../scripts/check-i18n-source.ts";

const path = "app/(student)/courses/(index)/page.tsx";
const copy = (code: string, filename = path) => scanCopy(filename, code).map(({ sink, text }) => [sink, text]);

test("finds fixed select labels, submit text, and accessible names at their presentation site", () => {
  expect(copy(`
    const options = [{ value: "open_draft", label: "Buka draf" }];
    return <><Combobox options={options} placeholder="Pilih status" />
      <SelectItem value="approved">Sudah diperiksa</SelectItem>
      <Button aria-label="Buka menu">Hapus</Button>
      <input type="submit" value="Kirim" />
      <Input accessibilityHint="Pilih jawaban dengan teliti" />
    </>;
  `)).toEqual([
    ["select:option", "Buka draf"],
    ["select:placeholder", "Pilih status"],
    ["select:option", "Sudah diperiksa"],
    ["accessibility:aria-label", "Buka menu"],
    ["button:child", "Hapus"],
    ["button:value", "Kirim"],
    ["accessibility:accessibilityHint", "Pilih jawaban dengan teliti"],
  ]);
});

test("follows a const, JSX fallback, and template without interpreting authored or wire fields", () => {
  expect(copy(`
    const record = { title: "Literatur sumber", slug: "matematika-aljabar" };
    const retry = isSignedIn ? "Try again" : "Masuk kembali";
    return <><PageHeader title={record.title} description={article.summary} />
      <Select value="published" id="form-status" name="operation" />
      <a href="/drafts/new" data-testid="edit-draft">{article.title ?? "Tanpa judul"}</a>
      <Button>{retry}</Button>
      <Status label={\`Memuat \${count} soal\`} />
      <pre>print("Contoh kode")</pre>
    </>;
  `)).toEqual([
    ["button:child", "Try again"],
    ["button:child", "Masuk kembali"],
    ["jsx:child", "Tanpa judul"],
    ["jsx:label", "Memuat {…} soal"],
  ]);
});

test("keeps local bindings and state values confined to their display scope", () => {
  expect(copy(`
    const label = "Outer copy";
    function Example({ label }) {
      const [error, setError] = useState("");
      const [status, setStatus] = useState("waiting");
      setError("Gagal menyimpan");
      setStatus("ready");
      return <><Button>{label}</Button><div>{error}</div><Select value={status} /></>;
    }
    function Other() { return <Button>{label}</Button>; }
  `)).toEqual([
    ["button:child", "Outer copy"],
    ["feedback:state", "Gagal menyimpan"],
  ]);
});

test("flags validation and feedback while preserving codes and Zod enum values", () => {
  expect(copy(`
    import { z as schema } from "zod";
    const payload = schema.object({
      mode: schema.enum(["enabled", "disabled"]),
      title: schema.string({ error: "Judul harus berupa teks" }).min(2, "Judul terlalu pendek"),
      email: schema.string().email({ message: "Email tidak valid" }),
    }).superRefine((value, context) => context.addIssue({ code: "custom", message: "Format salah" }));
    form.setError("title", { type: "server", message: "Judul sudah dipakai" });
    field.setCustomValidity("Pilih satu opsi");
    toast.error("Action failed", { description: "Try again later" });
    Alert.alert("Hapus pilihan?", undefined, [{ text: "Lanjutkan", style: "destructive" }]);
  `)).toEqual([
    ["validation:schema-message", "Judul harus berupa teks"],
    ["validation:schema-message", "Judul terlalu pendek"],
    ["validation:schema-message", "Email tidak valid"],
    ["validation:schema-message", "Format salah"],
    ["validation:custom", "Judul sudah dipakai"],
    ["validation:custom", "Pilih satu opsi"],
    ["feedback:toast", "Action failed"],
    ["feedback:toast", "Try again later"],
    ["feedback:alert", "Hapus pilihan?"],
    ["feedback:alert", "Lanjutkan"],
  ]);
});

test("accepts locale-specific presentation and flags a literal fallback", () => {
  expect(copy(`
    const isId = locale === "id";
    const label = isId ? "Kirim" : "Send";
    const isEnglish = session.locale.startsWith("en");
    return <><Button aria-label={label}>{t("send")}</Button>
      <Choices label={t("status")} options={[["draft", t("draft")], ["published", "Sudah terbit"]]} />
      <Button title={labels["edit"] ?? "Edit record"}>SAVE</Button>
      <SelectItem value="id">Bahasa Indonesia</SelectItem>
      <ToggleGroupItem value="en">English</ToggleGroupItem>
      <TabsTrigger value="english">English</TabsTrigger>
      <Text>{isEnglish ? "Share link" : "Bagikan tautan"}</Text>
      <Text>{nativeFormatLocale(session?.locale ?? "id") === "en-GB" ? "Contact support" : "Hubungi dukungan"}</Text>
      <Text>{english(session.locale) ? "Reader" : "Pembaca"}</Text>
      <span>· Zyx Academy</span>
    </>;
  `)).toEqual([
    ["select:option", "Sudah terbit"],
    ["button:title", "Edit record"],
    ["button:child", "SAVE"],
  ]);
});

test("resolves fixed mapped option labels without reading option values or imported records", () => {
  expect(copy(`
    const fixed = [{ id: "completed", label: "Selesai" }, { id: "opened", label: t("open") }];
    return <>{fixed.map(({ id, label: display }) => <SelectItem key={id} value={id}>{display}</SelectItem>)}
      {[{ id: "draft", text: "Draf tersimpan" }].map(option => <option value={option.id}>{option.text}</option>)}
      {records.map(option => <SelectItem value={option.id}>{option.label}</SelectItem>)}</>;
  `)).toEqual([
    ["select:option", "Selesai"],
    ["select:option", "Draf tersimpan"],
  ]);
});

test("reports ambiguous server prose without treating message codes or historical records as copy", () => {
  const filename = "app/api/student/schedule/route.ts";
  const findings = scanCopy(filename, `
    import { z } from "zod";
    const schema = z.string().min(1, "Isi nama jadwal");
    NextResponse.json({ error: "NOT_SIGNED_IN", code: "Invalid session", status: "access_denied" });
    NextResponse.json({ error: "Pengguna tidak bisa menyimpan jadwal." });
    NextResponse.json({ id: "id-123", title: "Catatan tutor" });
    logger.error("Jadwal tidak ada.");
  `);
  expect(findings.map(({ sink, text }) => [sink, text])).toEqual([
    ["review:schema-message", "Isi nama jadwal"],
    ["review:api-prose", "Pengguna tidak bisa menyimpan jadwal."],
  ]);
  expect(regressions(findings, {})).toEqual([]);
  expect(copy('Response.json({ error: "invalid_client", detail: "Existing protocol prose" })', "app/api/mcp/oauth/route.ts")).toEqual([]);
});

test("finds server-rendered metadata and system delivery payloads", () => {
  expect(copy(`
    export const metadata = { title: "Judul halaman", openGraph: { description: "Informasi halaman" } };
    export async function generateMetadata() {
      return { title: course.title, description: "Jenis kelas yang tersedia" };
    }
    sendPushToUser(user.id, { title: "Jadwal baru", body: announcement.body, data: { type: "schedule_created" } });
    resend.emails.send({ subject: "Konfirmasi", html: message.html });
  `)).toEqual([
    ["metadata", "Judul halaman"],
    ["metadata", "Informasi halaman"],
    ["metadata", "Jenis kelas yang tersedia"],
    ["delivery:copy", "Jadwal baru"],
    ["delivery:copy", "Konfirmasi"],
  ]);
});

test("distinguishes recovery-shell default HTML from new copy assigned in JavaScript", () => {
  const findings = scanShell("apps/mobile/www/index.html", `
    <button aria-label="Buka dokumen">Buka</button>
    <script>
      button.textContent = "Open document";
      header.setAttribute("aria-label", currentLang === "id" ? "Navigasi" : "Navigation");
    </script>
  `);
  expect(findings.map(({ sink, text }) => [sink, text])).toEqual([
    ["dom:text", "Open document"],
    ["review:platform-markup", "Buka dokumen"],
    ["review:platform-markup", "Buka"],
  ]);
  expect(regressions(findings, {})).toHaveLength(1);
});

test("gates added occurrences while tolerating line shifts and a stale baseline", () => {
  const initial = scanCopy(path, '<Button>Hapus</Button>');
  const duplicate = scanCopy(path, '\n\n<><Button>Hapus</Button><Button>Hapus</Button></>;');
  const moved = scanCopy("components/shared-button.tsx", '<Button>Hapus</Button>');
  const baseline = countCopy(initial);
  expect(regressions(scanCopy(path, '\n\n<Button>Hapus</Button>;'), baseline)).toEqual([]);
  expect(regressions(duplicate, baseline)).toHaveLength(1);
  expect(regressions(moved, baseline)).toHaveLength(1);
  expect(regressions([], baseline)).toEqual([]);
});

test("counts actual Next route modules and skips private folders and test fixtures", () => {
  expect(routeCandidate("app/(student)/courses/[id]/(index)/page.tsx")).toEqual({
    path: "app/(student)/courses/[id]/(index)/page.tsx",
    url: "/courses/[id]",
    area: "student-web",
    kind: "page",
  });
  expect(routeCandidate("app/api/native/student/learning/route.ts")?.area).toBe("server-api");
  expect(routeCandidate("app/layout.tsx")?.url).toBe("/");
  expect(routeCandidate("app/(admin)/lists/_components/page.tsx")).toBeUndefined();
  expect(routeCandidate("app/visual-fixtures/page.tsx")).toBeUndefined();
});
