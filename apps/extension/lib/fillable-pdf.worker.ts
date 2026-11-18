import { processFillablePdf } from "./fillable-pdf-core";
import type { PdfRequest } from "./fillable-pdf-types";
// pdf-lib may warn with raw malformed tokens. Suppress dependency logging only
// in this disposable parser worker; never log source bytes or selected values.
console.warn =
  console.log =
  console.info =
  console.error =
  console.debug =
    () => {};
self.onmessage = async (event: MessageEvent<PdfRequest>) => {
  try {
    const result = await processFillablePdf(event.data);
    self.postMessage({ ok: true, result });
  } catch (error) {
    self.postMessage({
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Unsupported PDF. No copy was exported.",
    });
  }
};
