import { describe, expect, mock, test } from "bun:test";
import { BufferGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, type WebGLRenderer } from "three";
import { createWebGLResourceCheck } from "@/components/course/assessment-ui-sdk/scene-3d-webgl/resource-check";

function draw(mesh: Mesh<BufferGeometry, MeshBasicMaterial>) {
  mesh.onBeforeRender({} as WebGLRenderer, new Scene(), new PerspectiveCamera(), mesh.geometry, mesh.material, new Group());
}

describe("production WebGL resource validation", () => {
  test("validates initial and changed resources without querying each camera frame", () => {
    const getError = mock(() => 0);
    const check = createWebGLResourceCheck({ getError, NO_ERROR: 0 });
    check.assertReady();
    for (let frame = 0; frame < 60; frame++) check.assertReady();
    expect(getError).toHaveBeenCalledTimes(1);

    check.invalidate();
    check.assertReady();
    expect(getError).toHaveBeenCalledTimes(2);
  });

  test("rejects a failed allocation or upload and clears errors before retry", () => {
    const errors = [0x0502, 0x0505, 0];
    const getError = mock(() => errors.shift() ?? 0);
    const check = createWebGLResourceCheck({ getError, NO_ERROR: 0 });
    expect(() => check.assertReady()).toThrow("WebGL resource upload failed (1282)");
    expect(errors).toHaveLength(0);

    // Retry validates again, even though the failed check consumed the error flags.
    check.assertReady();
    expect(getError).toHaveBeenCalledTimes(4);
    check.assertReady();
    expect(getError).toHaveBeenCalledTimes(4);
  });

  test("checks a later first draw even when the object shares already-uploaded geometry", () => {
    let nextError = 0;
    const getError = mock(() => {
      const error = nextError;
      nextError = 0;
      return error;
    });
    const check = createWebGLResourceCheck({ getError, NO_ERROR: 0 });
    const visible = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
    const culled = new Mesh(visible.geometry, new MeshBasicMaterial({ transparent: true }));
    const group = new Group().add(visible, culled);
    check.trackFirstRender(group);
    draw(visible);
    check.assertReady();
    expect(getError).toHaveBeenCalledTimes(1);

    for (let frame = 0; frame < 60; frame++) {
      draw(visible);
      check.assertReady();
    }
    expect(getError).toHaveBeenCalledTimes(1);

    // A camera move reveals the second object's first draw. Its own buffer or
    // material work can fail even though the shared geometry already rendered.
    nextError = 0x0502;
    draw(culled);
    expect(() => check.assertReady()).toThrow("WebGL resource upload failed (1282)");
    expect(getError).toHaveBeenCalledTimes(3);
    visible.geometry.dispose();
    visible.material.dispose();
    culled.material.dispose();
  });

  test("preserves the original render callback and removes tracking after the first draw", () => {
    const getError = mock(() => 0);
    const check = createWebGLResourceCheck({ getError, NO_ERROR: 0 });
    const mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
    const received: { object: Mesh; args: Parameters<Mesh["onBeforeRender"]> }[] = [];
    const original = function (this: Mesh, ...args: Parameters<Mesh["onBeforeRender"]>) {
      received.push({ object: this, args });
    };
    mesh.onBeforeRender = original;
    check.trackFirstRender(mesh);
    const args: Parameters<Mesh["onBeforeRender"]> = [
      {} as WebGLRenderer, new Scene(), new PerspectiveCamera(), mesh.geometry, mesh.material, new Group(),
    ];
    mesh.onBeforeRender(...args);
    check.assertReady();
    expect(mesh.onBeforeRender).toBe(original);
    expect(received).toEqual([{ object: mesh, args }]);

    mesh.onBeforeRender(...args);
    check.assertReady();
    expect(received).toHaveLength(2);
    expect(getError).toHaveBeenCalledTimes(1);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  test("bounds error draining when a failed context keeps reporting errors", () => {
    const getError = mock(() => 0x0505);
    const check = createWebGLResourceCheck({ getError, NO_ERROR: 0 });
    expect(() => check.assertReady()).toThrow("WebGL resource upload failed (1285)");
    expect(getError).toHaveBeenCalledTimes(9);
  });

  test("clears errors from a thrown render or setup before a fresh renderer retries", () => {
    const errors = [0x0502, 0x0505, 0];
    const getError = mock(() => errors.shift() ?? 0);
    const failed = createWebGLResourceCheck({ getError, NO_ERROR: 0 });
    failed.clearErrors();
    expect(errors).toHaveLength(0);

    const retry = createWebGLResourceCheck({ getError, NO_ERROR: 0 });
    expect(() => retry.assertReady()).not.toThrow();
    expect(getError).toHaveBeenCalledTimes(4);
  });
});
