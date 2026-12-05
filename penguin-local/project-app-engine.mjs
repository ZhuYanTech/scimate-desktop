// The single-file variant carries the Wasm interpreter inside both service and desktop builds.
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-singlefile-cjs-release-sync";
import { randomUUID } from "node:crypto";

let engine;
export async function loadEngine() {
  engine ??= newQuickJSWASMModuleFromVariant(variant.default ?? variant);
  return engine;
}

export function evaluateApp(engine, code, input, handler = "handle") {
  const context = engine.newContext();
  try {
    const deadline = performance.now() + 200;
    context.runtime.setInterruptHandler(() => performance.now() > deadline);
    context.runtime.setMemoryLimit(24 * 1024 * 1024);
    context.runtime.setMaxStackSize(256 * 1024);
    for (const [name, fn] of [
      ["randomUUID", () => context.newString(randomUUID())],
      [
        "isWebUrl",
        (value) =>
          /^https?:$/.test(URL.parse(context.getString(value))?.protocol)
            ? context.true
            : context.false,
      ],
    ]) {
      const binding = context.newFunction(name, fn);
      context.setProp(context.global, name, binding);
      binding.dispose();
    }
    const run = (source) => {
      const value = context.evalCode(source, "application.js", {
        type: "global",
      });
      if (value.error) {
        value.error.dispose();
        throw new Error("Application backend failed validation or execution.");
      }
      return value.value;
    };
    run(code).dispose();
    // Both the request and the reply cross the realm as data, never as host objects.
    const args = JSON.stringify(JSON.stringify(input));
    const value = run(
      input === undefined
        ? `typeof ${handler} === "function"`
        : `JSON.stringify(${handler}(JSON.parse(${args})))`,
    );
    try {
      if (input === undefined) {
        if (!context.eq(value, context.true))
          throw new Error("Missing application handler.");
        return;
      }
      return JSON.parse(context.getString(value));
    } finally {
      value.dispose();
    }
  } finally {
    context.dispose();
  }
}
