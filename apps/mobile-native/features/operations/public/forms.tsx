import { getDocumentAsync } from "expo-document-picker";
import { useEffect, useRef, useState } from "react";
import { View, type TextInputProps } from "react-native";
import { Checkbox } from "../../../components/Checkbox";
import { Input } from "../../../components/Input";
import { Action, Divider, Hero, Label, layout, type PublicFile, RowLink, usePublic } from "./ui";

const courseOptions = (locale: "id" | "en") => [
  { value: "tpb-kalkulus-1", label: locale === "en" ? "TPB Calculus I" : "TPB Kalkulus I" },
  { value: "tpb-fisika-1a", label: locale === "en" ? "TPB Basic Physics IA" : "TPB Fisika Dasar IA" },
  { value: "tpb-kimia-1a", label: locale === "en" ? "TPB Basic Chemistry IA" : "TPB Kimia Dasar IA" },
  { value: "if-struktur-data", label: locale === "en" ? "IF Data Structures" : "IF Struktur Data" },
];

type PlaygroundCopy = ReturnType<typeof usePublic>["copy"]["formsPlayground"];

const fieldDefinitions = (copy: PlaygroundCopy) => [
  { key: "fullName", label: copy.name, placeholder: copy.namePlaceholder },
  { key: "email", label: copy.email, placeholder: "username@email.com", keyboardType: "email-address", autoCapitalize: "none" },
  { key: "age", label: copy.age, placeholder: "18", keyboardType: "number-pad" },
  { key: "password", label: copy.password, placeholder: copy.passwordHint, autoCapitalize: "none" },
] satisfies Array<{ key: "fullName" | "email" | "age" | "password"; label: string; placeholder: string; keyboardType?: TextInputProps["keyboardType"]; autoCapitalize?: TextInputProps["autoCapitalize"] }>;

const emptyForm = { fullName: "", email: "", password: "", age: "", course: "", agreed: false, files: [] as PublicFile[] };
type FormValues = typeof emptyForm;
type Field = keyof FormValues;
type Errors = Partial<Record<Field, string>>;

const exampleErrors = (copy: PlaygroundCopy): Errors => ({
  fullName: copy.nameTooShort,
  email: copy.emailInvalid,
  password: copy.passwordTooShort,
  age: copy.ageInvalid,
  course: copy.courseRequired,
  files: copy.filesRequired,
  agreed: copy.termsRequired,
});

function validate(values: FormValues, copy: PlaygroundCopy): Errors {
  const examples = exampleErrors(copy);
  const errors: Errors = {};
  if (!values.fullName.trim()) errors.fullName = copy.nameRequired;
  else if (values.fullName.trim().length < 3) errors.fullName = examples.fullName;
  if (!values.email.trim()) errors.email = copy.emailRequired;
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = examples.email;
  if (!values.password) errors.password = copy.passwordRequired;
  else if (values.password.length < 8) errors.password = examples.password;
  const age = parseInt(values.age, 10);
  if (!values.age) errors.age = copy.ageRequired;
  else if (Number.isNaN(age) || age < 15 || age > 100) errors.age = examples.age;
  if (!values.course) errors.course = examples.course;
  if (values.files.length === 0) errors.files = examples.files;
  if (!values.agreed) errors.agreed = examples.agreed;
  return errors;
}

async function pickFormDocuments() {
  const result = await getDocumentAsync({
    type: ["application/pdf", "image/png"],
    copyToCacheDirectory: false,
    multiple: true,
  });
  if (result.canceled) return null;
  return result.assets.map(({ name, size }) => ({ name, size: size ?? Number.NaN }));
}

export function FormsPlayground() {
  const { colors, theme, locale, copy: messages, pickFiles = pickFormDocuments } = usePublic();
  const copy = messages.formsPlayground;
  const courses = courseOptions(locale);
  const terms = copy.terms.replace(/<\/?brand>/g, "");
  const [values, setValues] = useState<FormValues>(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showCourses, setShowCourses] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const submitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (submitTimer.current) clearTimeout(submitTimer.current); }, []);

  function change<K extends Field>(key: K, value: FormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  function reset() {
    setValues(emptyForm);
    setErrors({});
    setMessage(null);
    setShowPassword(false);
    setShowCourses(false);
  }

  function submit() {
    if (submitTimer.current) return;
    const result = validate(values, copy);
    setErrors(result);
    if (Object.keys(result).length) {
      setMessage({ kind: "error", text: copy.validationFailed });
      return;
    }
    setMessage(null);
    setBusy(true);
    submitTimer.current = setTimeout(() => {
      submitTimer.current = null;
      setBusy(false);
      reset();
      setMessage({ kind: "success", text: copy.success });
    }, 2000);
  }

  async function selectFiles() {
    if (picking) return;
    setPicking(true);
    try {
      const files = await pickFiles();
      if (!files?.length) return;
      const accepted = files.filter(({ name, size }) => /\.(pdf|png)$/i.test(name) && Number.isFinite(size) && size >= 0 && size <= 5 * 1024 * 1024);
      if (accepted.length) change("files", [...values.files, ...accepted]);
      if (accepted.length !== files.length) setErrors((current) => ({ ...current, files: locale === "id" ? "Pilih PDF atau PNG maksimal 5 MB." : "Choose PDF or PNG files up to 5 MB." }));
    } catch {
      setErrors((current) => ({ ...current, files: locale === "id" ? "Berkas belum bisa dipilih. Coba lagi." : "Could not select files. Try again." }));
    } finally {
      setPicking(false);
    }
  }

  return <View style={layout.stack} testID="public-forms-playground">
    <Hero compact centered title={copy.title} />
    <Divider />
    <Label tone="subheading">{copy.register}</Label>
    {fieldDefinitions(copy).map(({ key, label, placeholder, keyboardType, autoCapitalize }) => {
      const error = errors[key];
      return <View style={layout.item} key={key}>
        <Label style={{ fontWeight: "600" }}>{label}</Label>
        <View style={layout.inline}>
          <Input
            theme={theme} testID={`public-form-${key}`} accessibilityLabel={label} accessibilityHint={error}
            value={values[key]} onChangeText={(text) => change(key, text)} keyboardType={keyboardType}
            returnKeyType={keyboardType === "number-pad" ? "done" : undefined}
            autoCapitalize={autoCapitalize} placeholder={placeholder} disabled={busy} secureTextEntry={key === "password" && !showPassword}
            style={{ flex: 1, minHeight: 44, borderColor: error ? colors.destructive : colors.input }}
          />
          {key === "password" && <Action onPress={() => setShowPassword(!showPassword)} disabled={busy}>{showPassword ? (locale === "id" ? "Sembunyikan" : "Hide") : (locale === "id" ? "Tampilkan" : "Show")}</Action>}
        </View>
        {!!error && <Label tone="error" live="polite">{error}</Label>}
      </View>;
    })}
    <View style={layout.item}>
      <Label style={{ fontWeight: "600" }}>{copy.course}</Label>
      <Action onPress={() => setShowCourses(!showCourses)} disabled={busy}>{courses.find((item) => item.value === values.course)?.label ?? copy.coursePlaceholder}</Action>
      {showCourses && courses.map((option) => <RowLink key={option.value} active={values.course === option.value} role="button"
        onPress={() => { change("course", option.value); setShowCourses(false); }}>
        <Label>{option.label}</Label>
      </RowLink>)}
      {!!errors.course && <Label tone="error" live="polite">{errors.course}</Label>}
    </View>
    <View style={layout.item}>
      <Label style={{ fontWeight: "600" }}>{copy.assignment}</Label>
      <Label tone="meta">{locale === "id" ? "PDF atau PNG, maksimal 5 MB per berkas." : "PDF or PNG, up to 5 MB per file."}</Label>
      <Action id="public-form-choose-files" onPress={() => void selectFiles()} disabled={busy} loading={picking}>{locale === "id" ? "Pilih berkas" : "Choose files"}</Action>
      {values.files.map((file, index) => <View key={`${file.name}-${index}`} style={layout.between}>
        <Label>{file.name}</Label>
        <Action accessibilityLabel={locale === "id" ? `Hapus ${file.name}` : `Remove ${file.name}`} variant="ghost" disabled={busy}
          onPress={() => change("files", values.files.filter((_, i) => i !== index))}>{locale === "id" ? "Hapus" : "Remove"}</Action>
      </View>)}
      {!!errors.files && <Label tone="error" live="polite">{errors.files}</Label>}
    </View>
    <View style={layout.item}>
      <View style={layout.inline}>
        <Checkbox testID="public-form-agreement" checked={values.agreed} disabled={busy} theme={theme}
          accessibilityLabel={terms}
          onCheckedChange={(checked) => change("agreed", checked === true)} />
        <Label style={{ flex: 1 }}>{terms}</Label>
      </View>
      {!!errors.agreed && <Label tone="error" live="polite">{errors.agreed}</Label>}
    </View>
    {!!message && <Label tone={message.kind === "error" ? "error" : "link"} live={message.kind === "error" ? "assertive" : "polite"}>{message.text}</Label>}
    <View style={layout.row}>
      <Action onPress={submit} id="public-form-submit" loading={busy} disabled={picking} variant="default">{copy.submit}</Action>
      <Action onPress={reset} disabled={busy || picking}>{copy.reset}</Action>
      <Action onPress={() => { setErrors(exampleErrors(copy)); setMessage({ kind: "error", text: copy.mockErrors }); }} disabled={busy}>{copy.triggerErrors}</Action>
    </View>
  </View>;
}
