import { expect, test } from "bun:test";
import { enqueueTask, prepareTask } from "./cloud-tasks";
import { wakeOutbox, withQueueWakeups } from "./outbox";
import { resolveQueueProvider } from "./provider";

test("worker environment, PDF queue, delay and stable retry identity", () => {
  const event = { name: "source.pdf.page.requested", data: { pageNumber: 1 }, id: "page-one", delaySeconds: 15 };
  const { task, parent } = prepareTask(event, "staging", 0);
  expect(parent.endsWith("/zyx-staging-pdf")).toBe(true);
  expect(task.scheduleTime).toBe("1970-01-01T00:00:15.000Z");
  expect(task.name).toBe(prepareTask(event, "staging", 500).task.name);
  expect(task.name).not.toBe(prepareTask(event, "production").task.name);
  expect(task.httpRequest.url.startsWith(task.httpRequest.oidcToken.audience + "/internal/tasks/")).toBe(true);
});

test("mastery coalesces only the same student and target in one bucket", () => {
  const event = { name: "mastery/recompute.requested", data: { studentId: "student", courseId: "course" } };
  const { task } = prepareTask(event, "staging", 0);
  expect(task.name).toBe(prepareTask(event, "staging", 29_999).task.name);
  expect(task.name).not.toBe(prepareTask(event, "staging", 30_000).task.name);
  expect(task.name).not.toBe(prepareTask({ ...event, data: { ...event.data, courseId: "other" } }, "staging", 0).task.name);
});

test("logical verification and final PDF generation use separate existing queues", () => {
  const base = { name: "product.verification.requested", id: "attempt", data: {} };
  for (const environment of ["staging", "production"] as const) {
    const logic = prepareTask({ ...base, data: { purpose: "logic" } }, environment);
    const pdf = prepareTask({ ...base, data: { purpose: "pdf" } }, environment);
    expect(logic.parent.endsWith(`/zyx-${environment}-default`)).toBe(true);
    expect(pdf.parent.endsWith(`/zyx-${environment}-pdf`)).toBe(true);
    expect(pdf.task.name).not.toBe(logic.task.name);
    expect(prepareTask(base, environment).parent).toBe(logic.parent);
  }
});

test("test process exits before loading credentials even with Cloud Tasks selected", async () => {
  const before = process.env.QUEUE_PROVIDER;
  try {
    process.env.QUEUE_PROVIDER = "cloud-tasks";
    expect(await enqueueTask({ name: "test.event", data: {}, id: "offline" })).toBe("offline");
  } finally {
    if (before === undefined) delete process.env.QUEUE_PROVIDER;
    else process.env.QUEUE_PROVIDER = before;
  }
});

test("resolveQueueProvider defaults unset values to cloud-tasks while preserving explicit and unknown values", () => {
  expect(resolveQueueProvider(undefined)).toBe("cloud-tasks");
  expect(resolveQueueProvider("")).toBe("cloud-tasks");
  expect(resolveQueueProvider("inngest")).toBe("inngest");
  expect(resolveQueueProvider("cloud-tasks")).toBe("cloud-tasks");
  expect(resolveQueueProvider("noop")).toBe("noop");
  expect(resolveQueueProvider("memory")).toBe("memory");
  expect(resolveQueueProvider("invalid")).toBe("invalid");
});

test("outbox wakeups follow resolved provider for cloud-tasks, legacy inngest and noop modes", async () => {
  const before = process.env.QUEUE_PROVIDER;
  try {
    process.env.QUEUE_PROVIDER = "cloud-tasks";
    expect(() => wakeOutbox("discussion/notifications.continue")).toThrow("QUEUE_WAKEUP_OUTSIDE_TRANSACTION");
    await expect(withQueueWakeups(async () => {
      wakeOutbox("discussion/notifications.continue");
      return "ok";
    })).resolves.toBe("ok");

    process.env.QUEUE_PROVIDER = "inngest";
    expect(() => wakeOutbox("discussion/notifications.continue")).not.toThrow();

    process.env.QUEUE_PROVIDER = "noop";
    expect(() => wakeOutbox("discussion/notifications.continue")).not.toThrow();
  } finally {
    if (before === undefined) delete process.env.QUEUE_PROVIDER;
    else process.env.QUEUE_PROVIDER = before;
  }
});
