import { useState } from "react";
import { View } from "react-native";
import type { FormDefinition, FormSheetConflict, FormSheetReceipt } from "../../../../../packages/native-parity/operations/management-contract";
import { validFormSheetUrl } from "../../../../../packages/native-parity/operations/form-sheets";
import { useProtectedInteraction } from "../../../routing/protected-interaction";
import { Action, Confirm, Copy, Feedback, styles, useAction, useManagement } from "./ui";

export function FormSheets({ form }: { form: FormDefinition }) {
  const { locale, openExternal } = useManagement();
  const { canInteract } = useProtectedInteraction();
  const action = useAction();
  const [result, setResult] = useState<Extract<FormSheetReceipt, { kind: "saved" }> | null>(null);
  const [confirmation, setConfirmation] = useState<Extract<FormSheetReceipt, { kind: "confirm" }> | null>(null);
  const conflictLabels: Record<FormSheetConflict, string> = {
    block_modified: locale === "en" ? "Previously exported cells have been edited." : "Isi yang pernah diekspor telah disunting.",
    manual_rows: locale === "en" ? "Extra rows were added." : "Ada baris tambahan.",
    manual_columns: locale === "en" ? "Extra columns were added." : "Ada kolom tambahan.",
  };
  const url = validFormSheetUrl(result?.url ?? form.spreadsheetUrl);

  function run(confirmedRevision?: string) {
    if (!canInteract() || action.busy || !form.totalResponses) return;
    void action.run({ type: "form.export", id: form.id, ...(confirmedRevision ? { confirmedRevision } : {}) }, receipt => {
      const sheet = receipt.formSheet;
      if (sheet?.kind === "saved") { setResult(sheet); setConfirmation(null); }
      if (sheet?.kind === "confirm") setConfirmation(sheet);
    }, receipt => receipt.formSheet?.kind === "saved" ? receipt.formSheet.created ? (locale === "en" ? "Spreadsheet created." : "Spreadsheet dibuat.") : (locale === "en" ? "Spreadsheet updated." : "Spreadsheet diperbarui.") : "");
  }

  return <>
    <View style={styles.row}>
      {url && openExternal ? <Action onPress={() => { if (canInteract()) void openExternal(url); }}>{locale === "en" ? "Open Google Sheets" : "Buka Google Sheets"}</Action> : null}
      <Action onPress={() => run()} disabled={!form.totalResponses} busy={action.busy} testID="admin-form-export-sheet">
        {url ? (locale === "en" ? "Update spreadsheet" : "Perbarui spreadsheet") : (locale === "en" ? "Export to Google Sheets" : "Ekspor ke Google Sheets")}
      </Action>
    </View>
    <Feedback {...action} />
    {result?.sharingIncomplete ? <Copy muted>{locale === "en" ? "Spreadsheet saved. Some admins still need editor access." : "Spreadsheet tersimpan. Akses editor belum dibagikan ke semua admin."}</Copy> : null}
    <Confirm value={confirmation ? {
      title: locale === "en" ? "Overwrite spreadsheet changes?" : "Timpa perubahan spreadsheet?", label: locale === "en" ? "Overwrite and export" : "Timpa dan ekspor",
      description: confirmation.conflicts.map(code => conflictLabels[code]).join(" "),
      run: () => run(confirmation.revision),
    } : null} onClose={() => setConfirmation(null)} />
  </>;
}
