/* global self, performance */
import { messagesFor, validateExtraction } from "./general-extraction.mjs";
let generator;
let busy = false;
self.onmessage = async ({ data }) => {
  if (
    busy ||
    data?.type !== "run" ||
    typeof data.text !== "string" ||
    data.text.length > 4000
  )
    return;
  busy = true;
  try {
    const started = performance.now();
    if (!generator) {
      self.postMessage({
        type: "stage",
        phase: "loading",
      });
      const runtimeUrl = "/model-runtime/transformers.js";
      const { pipeline, env } = await import(/* @vite-ignore */ runtimeUrl);
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = "/models/";
      env.useBrowserCache = data.offlinePrepared !== true;
      env.backends.onnx.wasm.wasmPaths = "/model-runtime/";
      env.backends.onnx.wasm.numThreads = 1;
      generator = await pipeline("text-generation", "qwen", {
        device: "wasm",
        dtype: "q4",
        local_files_only: true,
        progress_callback: (p) => {
          if (
            p.status === "progress" &&
            typeof p.loaded === "number" &&
            typeof p.total === "number"
          )
            self.postMessage({
              type: "progress",
              loaded: p.loaded,
              total: p.total,
            });
        },
      });
    }
    const loaded = performance.now();
    const messages = messagesFor(data.text);
    const tokens = generator.tokenizer.apply_chat_template(messages, {
      tokenize: true,
      add_generation_prompt: true,
    });
    const tokenCount = tokens.size;
    if (
      !Number.isSafeInteger(tokenCount) ||
      tokenCount < 1 ||
      tokenCount > 2048
    )
      throw new Error("CONTEXT_LIMIT");
    self.postMessage({ type: "stage", phase: "extracting" });
    const output = await generator(messages, {
      max_new_tokens: 512,
      do_sample: false,
      return_full_text: false,
    });
    const raw = output[0].generated_text;
    const text = typeof raw === "string" ? raw : raw.at(-1).content;
    const extraction = validateExtraction(text, data.text);
    if (!extraction.accepted.some(f => f.key === "name")) {
      // Small models sometimes confuse a person's name with an occupation.
      // A bounded second pass supplies a candidate only when grounded in the source.
      const nameOutput = await generator([
        {role:"system",content:'Extract the person name only. Copy it exactly. Return JSON {"name":"..."}, or {} if absent or ambiguous.'},
        {role:"user",content:"Jordan Blake works at Pine Systems. Phone: 555-0182."},
        {role:"assistant",content:'{"name":"Jordan Blake"}'},
        {role:"user",content:data.text}
      ], {max_new_tokens:64,do_sample:false,return_full_text:false});
      const nameRaw = nameOutput[0].generated_text;
      const nameText = typeof nameRaw === "string" ? nameRaw : nameRaw.at(-1).content;
      const candidate = validateExtraction(nameText,data.text).accepted.find(f=>f.key === "name");
      if(candidate) {
        extraction.accepted = extraction.accepted.filter(f=>!(f.key === "custom:occupation" && f.value === candidate.value));
        extraction.accepted.push(candidate);
      }
    }
    self.postMessage({
      type: "result",
      backend: "wasm / CPU / single thread",
      loadMs: loaded - started,
      inferenceMs: performance.now() - loaded,
      ...extraction,
    });
  } catch (error) {
    self.postMessage({
      type: "error",
      detail: String(error.message).slice(0, 400),
      code: ["CONTEXT_LIMIT"].includes(error.message)
        ? error.message
        : "MODEL_FAILED",
    });
  } finally {
    busy = false;
  }
};
