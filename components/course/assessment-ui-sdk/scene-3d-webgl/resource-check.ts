import type { Object3D } from "three";

/** Validate new GPU resources without polling on camera draws that reuse them. */
export function createWebGLResourceCheck(context: Pick<WebGL2RenderingContext, "getError" | "NO_ERROR">) {
  let pending = true;
  function clearErrors() {
    const error = context.getError();
    if (error !== context.NO_ERROR) {
      // WebGL keeps one flag per error type. Bound the drain in case a lost or
      // mocked context keeps reporting errors.
      for (let remaining = 8; remaining > 0 && context.getError() !== context.NO_ERROR; remaining--) {}
    }
    return error;
  }
  return {
    invalidate() { pending = true; },
    trackFirstRender(object: Object3D) {
      object.traverse(child => {
        if (!("geometry" in child)) return;
        const original = child.onBeforeRender;
        child.onBeforeRender = function (...args) {
          // Culled objects can allocate their buffers or material on a later
          // camera draw. Check that draw, then remove this one-time callback.
          pending = true;
          this.onBeforeRender = original;
          original.apply(this, args);
        };
      });
    },
    clearErrors,
    assertReady() {
      if (!pending) return;
      const error = clearErrors();
      if (error !== context.NO_ERROR) {
        throw new Error(`WebGL resource upload failed (${error})`);
      }
      pending = false;
    },
  };
}
