import {
  reindexDocument,
  type ReindexDocumentDependencies,
  type ReindexHttpResult,
} from "../../../src/lib/pv/reindex-document.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function response(status: number, body: Record<string, unknown> = {}): ReindexHttpResult {
  return { ok: status >= 200 && status < 300, status, body };
}

function dependencies(overrides: Partial<ReindexDocumentDependencies<Uint8Array>> = {}) {
  const events: string[] = [];
  const deps = {
    filename: "2026/pv-test.pdf",
    token: "123e4567-e89b-42d3-a456-426614174000",
    acquireLock: () => {
      events.push("acquire");
      return Promise.resolve(response(200));
    },
    download: () => {
      events.push("download");
      return Promise.resolve(new Uint8Array([1, 2, 3]));
    },
    extractText: () => {
      events.push("extract");
      return Promise.resolve({ text: "Texte de test suffisamment long.", usedOcr: false });
    },
    renewLock: () => {
      events.push("renew");
      return Promise.resolve(response(200));
    },
    index: () => {
      events.push("index");
      return Promise.resolve(response(200, { chunks_indexed: 2 }));
    },
    releaseLock: () => {
      events.push("release");
      return Promise.resolve();
    },
    ...overrides,
  };
  return { deps, events };
}

Deno.test("acquires the lock before download and renews it before indexing", async () => {
  const { deps, events } = dependencies();
  const result = await reindexDocument(deps);
  assert(
    events.join(",") === "acquire,download,extract,renew,index,release",
    `Unexpected order: ${events.join(",")}`,
  );
  assert(result.chunksIndexed === 2, "Expected two indexed chunks");
});

Deno.test("does not download or release when acquisition is definitively refused", async () => {
  const { deps, events } = dependencies({
    acquireLock: () => {
      events.push("acquire");
      return Promise.resolve(response(409, { error: "Verrou déjà détenu" }));
    },
  });
  let rejected = false;
  try {
    await reindexDocument(deps);
  } catch {
    rejected = true;
  }
  assert(rejected, "Expected lock refusal");
  assert(events.join(",") === "acquire", `Unexpected events: ${events.join(",")}`);
});

Deno.test("attempts release with the same token after an uncertain acquisition transport failure", async () => {
  const { deps, events } = dependencies({
    acquireLock: () => {
      events.push("acquire");
      return Promise.reject(new Error("network lost"));
    },
    releaseLock: (_filename: string, token: string) => {
      events.push(`release:${token}`);
      return Promise.resolve();
    },
  });
  let rejected = false;
  try {
    await reindexDocument(deps);
  } catch {
    rejected = true;
  }
  assert(rejected, "Expected transport failure");
  assert(events.length === 2 && events[0] === "acquire", "Expected release after uncertain acquire");
  assert(events[1] === `release:${deps.token}`, "Release must use the acquisition token");
});

Deno.test("releases the acquired lock after download or extraction failure", async () => {
  for (const stage of ["download", "extract"]) {
    const { deps, events } = dependencies({
      download: () => {
        events.push("download");
        if (stage === "download") return Promise.reject(new Error("download failed"));
        return Promise.resolve(new Uint8Array([1]));
      },
      extractText: () => {
        events.push("extract");
        return Promise.reject(new Error("OCR failed"));
      },
    });
    try {
      await reindexDocument(deps);
    } catch {
      // Expected.
    }
    assert(events.at(-1) === "release", `Expected release after ${stage} failure`);
    assert(!events.includes("index"), `Index must not run after ${stage} failure`);
  }
});

Deno.test("attempts token-scoped release when lease renewal is refused", async () => {
  const { deps, events } = dependencies({
    renewLock: () => {
      events.push("renew");
      return Promise.resolve(response(409, { error: "Verrou perdu" }));
    },
    releaseLock: (_filename: string, token: string) => {
      events.push(`release:${token}`);
      return Promise.resolve();
    },
  });
  try {
    await reindexDocument(deps);
  } catch {
    // Expected.
  }
  assert(!events.includes("index"), "Index must not run without a renewed lock");
  assert(events.at(-1) === `release:${deps.token}`, "Release must use the original token");
});

Deno.test("attempts token-scoped release after a renewal server error", async () => {
  const { deps, events } = dependencies({
    renewLock: () => {
      events.push("renew");
      return Promise.resolve(response(500, { error: "Temporary database error" }));
    },
    releaseLock: (_filename: string, token: string) => {
      events.push(`release:${token}`);
      return Promise.resolve();
    },
  });
  try {
    await reindexDocument(deps);
  } catch {
    // Expected.
  }
  assert(!events.includes("index"), "Index must not run after renewal failure");
  assert(events.at(-1) === `release:${deps.token}`, "Release must use the original token");
});

Deno.test("keeps the lock after a server error during indexing", async () => {
  const { deps, events } = dependencies({
    index: () => {
      events.push("index");
      return Promise.resolve(response(500, { error: "RPC outcome unknown" }));
    },
  });
  let unknown = false;
  try {
    await reindexDocument(deps);
  } catch (error) {
    unknown = error instanceof Error && "outcomeUnknown" in error &&
      error.outcomeUnknown === true;
  }
  assert(unknown, "Expected uncertain indexing outcome");
  assert(!events.includes("release"), "Lock must be retained for uncertain indexing");
});

Deno.test("releases after a definitive validation 4xx from the index endpoint", async () => {
  const { deps, events } = dependencies({
    index: () => {
      events.push("index");
      return Promise.resolve(response(413, { error: "Document too large" }));
    },
  });
  try {
    await reindexDocument(deps);
  } catch {
    // Expected.
  }
  assert(events.at(-1) === "release", "A pre-RPC validation refusal should release the lock");
});

Deno.test("keeps the lock when a successful response has an invalid body", async () => {
  const { deps, events } = dependencies({
    index: () => {
      events.push("index");
      return Promise.resolve(response(200, { success: true }));
    },
  });
  let unknown = false;
  try {
    await reindexDocument(deps);
  } catch (error) {
    unknown = error instanceof Error && "outcomeUnknown" in error &&
      error.outcomeUnknown === true;
  }
  assert(unknown, "Expected invalid success response to be uncertain");
  assert(!events.includes("release"), "Lock must be retained for invalid success response");
});
