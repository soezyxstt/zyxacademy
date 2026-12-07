import { describe, expect, test } from "bun:test";

// The SearchBar module graph loads server env modules through transitive
// UI imports. Mirror the placeholder env used by CI so importing the pure
// helpers does not require a real database. No database is used here.
process.env.SKIP_ENV_VALIDATION ??= "1";
process.env.DATABASE_URL ??=
  "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";

const { SPACE_HYSTERESIS_PX, measureAvailableHorizontalSpace, resolveHasAmpleSpace } =
  await import("@/components/ui/search-bar");

interface MockStyle {
  display?: string;
  flexDirection?: string;
  position?: string;
  paddingLeft?: string;
  paddingRight?: string;
  borderLeftWidth?: string;
  borderRightWidth?: string;
  columnGap?: string;
  maxWidth?: string;
  flexGrow?: string;
  marginLeft?: string;
  marginRight?: string;
}

interface MockElement {
  clientWidth: number;
  parentElement: MockElement | null;
  children: MockElement[];
  width: number;
  style: MockStyle;
  getBoundingClientRect: () => { width: number };
}

function createMockElement(
  options: { clientWidth?: number; width?: number; style?: MockStyle } = {}
): MockElement {
  const element: MockElement = {
    clientWidth: options.clientWidth ?? 0,
    parentElement: null,
    children: [],
    width: options.width ?? options.clientWidth ?? 0,
    style: options.style ?? {},
    getBoundingClientRect: () => ({ width: 0 }),
  };
  element.getBoundingClientRect = () => ({ width: element.width });
  return element;
}

function attach(parent: MockElement, ...children: MockElement[]): MockElement {
  parent.children = children;
  for (const child of children) {
    child.parentElement = parent;
  }
  return parent;
}

function measure(element: MockElement) {
  return measureAvailableHorizontalSpace(element as unknown as HTMLElement, (node) => {
    return (node as unknown as MockElement).style;
  });
}

function flexRowStyle(extra: MockStyle = {}): MockStyle {
  return { display: "flex", flexDirection: "row", ...extra };
}

describe("resolveHasAmpleSpace hysteresis", () => {
  test("exports a 16px hysteresis band", () => {
    expect(SPACE_HYSTERESIS_PX).toBe(16);
  });

  test("undecided state expands at or above the threshold", () => {
    expect(
      resolveHasAmpleSpace({
        availableWidth: 200,
        threshold: 200,
        previousHasAmpleSpace: null,
      })
    ).toBe(true);
    expect(
      resolveHasAmpleSpace({
        availableWidth: 199,
        threshold: 200,
        previousHasAmpleSpace: null,
      })
    ).toBe(false);
    expect(
      resolveHasAmpleSpace({ availableWidth: 0, threshold: 200, previousHasAmpleSpace: null })
    ).toBe(false);
  });

  test("collapsible state needs the full threshold to expand", () => {
    expect(resolveHasAmpleSpace(220, 200, false)).toBe(true);
    expect(resolveHasAmpleSpace(200, 200, false)).toBe(true);
    expect(resolveHasAmpleSpace(199, 200, false)).toBe(false);
    expect(resolveHasAmpleSpace(184, 200, false)).toBe(false);
    expect(resolveHasAmpleSpace(100, 200, false)).toBe(false);
  });

  test("always-expanded state holds through the hysteresis band", () => {
    expect(resolveHasAmpleSpace(220, 200, true)).toBe(true);
    expect(resolveHasAmpleSpace(200, 200, true)).toBe(true);
    expect(resolveHasAmpleSpace(199, 200, true)).toBe(true);
    expect(resolveHasAmpleSpace(184, 200, true)).toBe(true);
    expect(resolveHasAmpleSpace(183, 200, true)).toBe(false);
    expect(resolveHasAmpleSpace(0, 200, true)).toBe(false);
  });

  test("supports a custom hysteresis value in object and positional forms", () => {
    expect(
      resolveHasAmpleSpace({
        availableWidth: 190,
        threshold: 200,
        previousHasAmpleSpace: true,
        hysteresisPx: 32,
      })
    ).toBe(true);
    expect(
      resolveHasAmpleSpace({
        availableWidth: 167,
        threshold: 200,
        previousHasAmpleSpace: true,
        hysteresisPx: 32,
      })
    ).toBe(false);
    expect(resolveHasAmpleSpace(190, 200, true, 32)).toBe(true);
    expect(resolveHasAmpleSpace(199, 200, false, 32)).toBe(false);
    expect(resolveHasAmpleSpace(200, 200, null, 32)).toBe(true);
  });

  test("respects a custom threshold", () => {
    expect(resolveHasAmpleSpace(120, 120, null)).toBe(true);
    expect(resolveHasAmpleSpace(119, 120, null)).toBe(false);
    expect(resolveHasAmpleSpace(104, 120, true)).toBe(true);
    expect(resolveHasAmpleSpace(103, 120, true)).toBe(false);
  });
});

describe("measureAvailableHorizontalSpace", () => {
  test("full width flex toolbar ignores resolved auto margins on siblings", () => {
    const search = createMockElement({ width: 36 });
    const filterButton = createMockElement({ width: 40 });
    const actionsButton = createMockElement({
      width: 80,
      style: { marginLeft: "940px" },
    });
    const hiddenSibling = createMockElement({
      width: 999,
      style: { display: "none" },
    });
    const absoluteSibling = createMockElement({
      width: 500,
      style: { position: "absolute" },
    });
    const toolbar = attach(
      createMockElement({
        clientWidth: 1200,
        style: flexRowStyle({ columnGap: "8px", maxWidth: "none" }),
      }),
      search,
      filterButton,
      actionsButton,
      hiddenSibling,
      absoluteSibling
    );

    const measured = measure(search);

    expect(measured.reservedBySiblings).toBe(40 + 80 + 8 * 2);
    expect(measured.availableWidth).toBe(1200 - 136);
    expect(measured.layoutRoot).toBe(toolbar as unknown as HTMLElement);
    expect(resolveHasAmpleSpace(measured.availableWidth, 200, null)).toBe(true);
  });

  test("narrow mobile toolbar keeps the search collapsible", () => {
    const search = createMockElement({ width: 36 });
    const toolbar = attach(
      createMockElement({
        clientWidth: 320,
        style: flexRowStyle({ columnGap: "8px" }),
      }),
      search,
      createMockElement({ width: 40 }),
      createMockElement({ width: 48 }),
      createMockElement({ width: 40 })
    );

    const measured = measure(search);

    expect(measured.reservedBySiblings).toBe(128 + 8 * 3);
    expect(measured.availableWidth).toBe(320 - 152);
    expect(measured.layoutRoot).toBe(toolbar as unknown as HTMLElement);
    expect(resolveHasAmpleSpace(measured.availableWidth, 200, null)).toBe(false);
  });

  test("narrow TOC header reserves the flex title sibling", () => {
    const search = createMockElement({ width: 36 });
    const title = createMockElement({ width: 220, style: { flexGrow: "1" } });
    const closeButton = createMockElement({ width: 36 });
    const header = attach(
      createMockElement({
        clientWidth: 300,
        style: flexRowStyle({ columnGap: "8px" }),
      }),
      title,
      search,
      closeButton
    );
    attach(createMockElement({ clientWidth: 300, style: { display: "block" } }), header);

    const measured = measure(search);

    expect(measured.reservedBySiblings).toBe(220 + 36 + 8 * 2);
    expect(measured.availableWidth).toBe(300 - 272);
    expect(measured.layoutRoot).toBe(header as unknown as HTMLElement);
    expect(resolveHasAmpleSpace(measured.availableWidth, 200, null)).toBe(false);
  });

  test("block container returns its content width", () => {
    const search = createMockElement({ width: 36 });
    const container = attach(
      createMockElement({
        clientWidth: 500,
        style: { display: "block", paddingLeft: "16px", paddingRight: "16px" },
      }),
      search
    );

    const measured = measure(search);

    expect(measured.reservedBySiblings).toBe(0);
    expect(measured.availableWidth).toBe(468);
    expect(measured.layoutRoot).toBe(container as unknown as HTMLElement);
  });

  test("column flex container is treated as a block container", () => {
    const search = createMockElement({ width: 36 });
    const container = attach(
      createMockElement({
        clientWidth: 400,
        style: { display: "flex", flexDirection: "column" },
      }),
      search
    );

    const measured = measure(search);

    expect(measured.availableWidth).toBe(400);
    expect(measured.reservedBySiblings).toBe(0);
    expect(measured.layoutRoot).toBe(container as unknown as HTMLElement);
  });

  test("shrink wrapped PageHeader flex chain walks up to the full width header", () => {
    const search = createMockElement({ width: 36 });
    const viewToggle = createMockElement({ width: 72 });
    const innerWrap = attach(
      createMockElement({
        clientWidth: 112,
        style: flexRowStyle({
          columnGap: "6px",
          flexGrow: "0",
          paddingLeft: "2px",
          paddingRight: "2px",
          borderLeftWidth: "1px",
          borderRightWidth: "1px",
        }),
      }),
      search,
      viewToggle
    );
    const deleteActions = createMockElement({ width: 120 });
    const headerActions = attach(
      createMockElement({
        clientWidth: 240,
        style: flexRowStyle({
          columnGap: "8px",
          flexGrow: "0",
          paddingLeft: "4px",
          paddingRight: "4px",
        }),
      }),
      innerWrap,
      deleteActions
    );
    const actionsWrap = attach(
      createMockElement({
        clientWidth: 360,
        style: flexRowStyle({ columnGap: "6px", flexGrow: "0" }),
      }),
      headerActions
    );
    const heading = createMockElement({ width: 999, style: { position: "absolute" } });
    const header = attach(
      createMockElement({
        clientWidth: 1536,
        style: flexRowStyle({ columnGap: "8px" }),
      }),
      heading,
      actionsWrap
    );

    const measured = measure(search);

    // Inner level: 72 + 6 gap, plus its own 4px padding and 2px border.
    // Media toolbar level: 120 + 8 gap, plus its own 8px padding.
    // PageHeader levels add no further reserved width.
    expect(measured.reservedBySiblings).toBe(78 + 6 + 128 + 8);
    expect(measured.availableWidth).toBe(1536 - 220);
    expect(measured.layoutRoot).toBe(header as unknown as HTMLElement);
    expect(measured.walkPath).toEqual([
      innerWrap as unknown as HTMLElement,
      headerActions as unknown as HTMLElement,
      actionsWrap as unknown as HTMLElement,
      header as unknown as HTMLElement,
    ]);
    expect(resolveHasAmpleSpace(measured.availableWidth, 200, null)).toBe(true);
  });

  test("explicit max width caps the available space inside a wide parent", () => {
    const search = createMockElement({ width: 36 });
    const container = attach(
      createMockElement({
        clientWidth: 1200,
        style: flexRowStyle({
          columnGap: "8px",
          maxWidth: "384px",
          paddingLeft: "8px",
          paddingRight: "8px",
        }),
      }),
      search,
      createMockElement({ width: 40 })
    );

    const measured = measure(search);

    expect(measured.reservedBySiblings).toBe(48);
    expect(measured.availableWidth).toBe(368 - 48);
    expect(measured.layoutRoot).toBe(container as unknown as HTMLElement);
  });

  test("nested max width cap snapshots reservations at its own level", () => {
    const search = createMockElement({ width: 36 });
    const innerWrap = attach(
      createMockElement({
        clientWidth: 320,
        style: flexRowStyle({ columnGap: "8px", maxWidth: "320px", flexGrow: "0" }),
      }),
      search,
      createMockElement({ width: 40 })
    );
    const header = attach(
      createMockElement({
        clientWidth: 1200,
        style: flexRowStyle({ columnGap: "8px" }),
      }),
      innerWrap,
      createMockElement({ width: 200 })
    );

    const measured = measure(search);

    expect(measured.reservedBySiblings).toBe(48 + 208);
    expect(measured.availableWidth).toBe(272);
    expect(measured.layoutRoot).toBe(header as unknown as HTMLElement);
    expect(measured.walkPath).toEqual([
      innerWrap as unknown as HTMLElement,
      header as unknown as HTMLElement,
    ]);
  });

  test("percentage max width does not cap the available space", () => {
    const search = createMockElement({ width: 36 });
    const container = attach(
      createMockElement({
        clientWidth: 600,
        style: flexRowStyle({ maxWidth: "50%" }),
      }),
      search,
      createMockElement({ width: 40 })
    );

    const measured = measure(search);

    expect(measured.availableWidth).toBe(560);
    expect(measured.layoutRoot).toBe(container as unknown as HTMLElement);
  });

  test("element without a parent reports its own width and no layout root", () => {
    const search = createMockElement({ clientWidth: 250, width: 36 });

    const measured = measure(search);

    expect(measured.availableWidth).toBe(250);
    expect(measured.reservedBySiblings).toBe(0);
    expect(measured.layoutRoot).toBeNull();
  });

  test("zero width parent clamps available space at zero", () => {
    const search = createMockElement({ width: 36 });
    attach(
      createMockElement({ clientWidth: 40, style: flexRowStyle({ columnGap: "8px" }) }),
      search,
      createMockElement({ width: 80 })
    );

    const measured = measure(search);

    expect(measured.availableWidth).toBe(0);
    expect(resolveHasAmpleSpace(measured.availableWidth, 200, true)).toBe(false);
  });
});
