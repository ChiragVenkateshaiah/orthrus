import { appendFileSync } from "node:fs";

// Loaded into a child process with --preload. It replaces fetch, so that nothing leaves the
// machine. FAKE_MODE picks the reply.
const real = globalThis.fetch;
// An error from nowhere, as a fault in a library would raise it.
if (process.env.FAKE_THROW) {
  setTimeout(() => {
    throw new Error("INJECTED-ERROR");
  }, Number(process.env.FAKE_THROW));
}
const mode = process.env.FAKE_MODE ?? "ok";
const line = (event: { type: string }) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
const text = line({ type: "response.output_text.delta", delta: "Hello" } as never);
const done = line({
  type: "response.completed",
  response: { usage: { input_tokens: 3, output_tokens: 2 } },
} as never);

const fake = async (input: string | URL | Request, init?: RequestInit) => {
  // Requests to the background service stay on this machine. This is called at once, so that the
  // client's hiding of the proxy variables still applies.
  if (String(input).startsWith("http://127.0.0.1:")) return real(input, init);
  // One line for each model request, for a test to read.
  if (process.env.FAKE_RECORD) appendFileSync(process.env.FAKE_RECORD, `${init?.body}\n`);
  const headers = { "content-type": "text/event-stream" };
  if (mode === "loopback" || mode === "loopback-control" || mode === "loopback-no-tls") {
    // The real fetch, sent to a local server. The controls drop one of the adapter's guards:
    // `verbose: false` or `tls`.
    const options = { ...init } as RequestInit & { verbose?: unknown; tls?: unknown };
    if (mode === "loopback-control") delete options.verbose;
    if (mode === "loopback-no-tls") delete options.tls;
    return real(process.env.FAKE_URL!, options);
  }
  if (mode === "401") {
    const auth = new Headers(init?.headers).get("authorization");
    return new Response(JSON.stringify({ error: { message: `bad ${auth}` } }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  }
  if (mode === "controls") {
    // Escape sequences, some split across chunks, and one of each other kind of control.
    const parts = ["a\x1b", "[31mb\x1b]0;title", "\x07c\r\n\td\x00\x08\x0b\x1f\x7f\x80\x9b2J", "é"];
    const deltas = parts.map((delta) => line({ type: "response.output_text.delta", delta } as never));
    return new Response(deltas.join("") + done, { headers });
  }
  if (mode === "hang") {
    // Keeps the event loop alive, as an open socket would.
    const alive = setInterval(() => {}, 1000);
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(text));
          init?.signal?.addEventListener("abort", () => {
            clearInterval(alive);
            controller.error(new DOMException("aborted", "AbortError"));
          });
        },
      }),
      { headers },
    );
  }
  const auth = new Headers(init?.headers).get("authorization");
  // Report which key was sent without printing it.
  console.error(`sent-env-file-key=${auth === "Bearer dummy-from-file"}`);
  console.error(`sent-shell-key=${auth === "Bearer dummy-from-shell"}`);
  return new Response(text + done, { headers });
};
globalThis.fetch = fake as typeof fetch;
