import { assertEquals } from "jsr:@std/assert@1";
import {
  type DeleteUserDeps,
  handleDeleteUser,
  isAuthUserNotFoundError,
} from "./handler.ts";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const TARGET_ID = "22222222-2222-4222-8222-222222222222";
const RES_TOKEN = "33333333-3333-4333-8333-333333333333";

function makeDeps(overrides: Partial<DeleteUserDeps> = {}): DeleteUserDeps {
  return {
    allowedOrigins: ["http://127.0.0.1:3000"],
    getCaller: () => Promise.resolve({ id: ADMIN_ID }),
    getUserRoles: (id) =>
      Promise.resolve(id === ADMIN_ID ? ["admin"] : ["adherent"]),
    countOtherAdmins: () => Promise.resolve(1),
    hasBlockingReferences: () => Promise.resolve(null),
    listStorageFolderPage: () => Promise.resolve({ entries: [] }),
    removeBucketPaths: () => Promise.resolve({}),
    reserveUserDeletion: () =>
      Promise.resolve({ ok: true, reservationToken: RES_TOKEN }),
    markAuthCallStarted: () => Promise.resolve({ ok: true }),
    markOutcomeUnknown: () => Promise.resolve(),
    finalizeUserDeletion: () => Promise.resolve({ ok: true }),
    releaseUserDeletion: () => Promise.resolve(),
    reconcileUserDeletion: () =>
      Promise.resolve({ ok: true, outcome: "released" }),
    deleteAuthUser: () => Promise.resolve({ status: "deleted" }),
    checkAuthUserExists: () => Promise.resolve(true),
    ...overrides,
  };
}

function makeReq(body: unknown, token = "valid-jwt"): Request {
  return new Request("https://example.supabase.co/functions/v1/delete-user", {
    method: "POST",
    headers: {
      Origin: "http://127.0.0.1:3000",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

Deno.test("delete-user: rejects non-admin caller", async () => {
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({ getUserRoles: () => Promise.resolve(["adherent"]) }),
  );
  assertEquals(res.status, 403);
});

Deno.test("delete-user: rejects self-deletion", async () => {
  const res = await handleDeleteUser(
    makeReq({ userId: ADMIN_ID }),
    makeDeps(),
  );
  assertEquals(res.status, 400);
});

Deno.test("delete-user: protects last admin via atomic reservation rejection", async () => {
  let deleteCalled = false;
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({
      getUserRoles: () => Promise.resolve(["admin"]),
      countOtherAdmins: () => Promise.resolve(1),
      reserveUserDeletion: () =>
        Promise.resolve({
          ok: false,
          status: 409,
          error: "Impossible de supprimer le dernier administrateur.",
        }),
      deleteAuthUser: () => {
        deleteCalled = true;
        return Promise.resolve({ status: "deleted" });
      },
    }),
  );
  assertEquals(res.status, 409);
  assertEquals(deleteCalled, false);
});

Deno.test("delete-user: rejects invalid userId", async () => {
  const res = await handleDeleteUser(
    makeReq({ userId: "not-a-uuid" }),
    makeDeps(),
  );
  assertEquals(res.status, 400);
});

Deno.test("delete-user: blocks popups/flash_banners/newsletter_sends before reservation & Storage", async () => {
  let storageListed = false;
  let reserved = false;
  for (
    const reason of [
      "Ce compte est référencé par l'historique des newsletters et ne peut pas être supprimé.",
      "Ce compte est référencé par des popups et ne peut pas être supprimé.",
      "Ce compte est référencé par des bannières flash et ne peut pas être supprimé.",
    ]
  ) {
    const res = await handleDeleteUser(
      makeReq({ userId: TARGET_ID }),
      makeDeps({
        hasBlockingReferences: () => Promise.resolve(reason),
        reserveUserDeletion: () => {
          reserved = true;
          return Promise.resolve({ ok: true, reservationToken: RES_TOKEN });
        },
        listStorageFolderPage: () => {
          storageListed = true;
          return Promise.resolve({ entries: [] });
        },
      }),
    );
    assertEquals(res.status, 409);
  }
  assertEquals(reserved, false);
  assertEquals(storageListed, false);
});

Deno.test("delete-user: releases reservation and aborts before deleteUser if Storage fails", async () => {
  let deleteCalled = false;
  let released = false;
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({
      listStorageFolderPage: (bucket) =>
        Promise.resolve(
          bucket === "avatars"
            ? { entries: [{ name: "avatar.png", id: "file-1" }] }
            : { entries: [] },
        ),
      removeBucketPaths: () => Promise.resolve({ error: "storage error" }),
      releaseUserDeletion: () => {
        released = true;
        return Promise.resolve();
      },
      deleteAuthUser: () => {
        deleteCalled = true;
        return Promise.resolve({ status: "deleted" });
      },
    }),
  );
  assertEquals(res.status, 502);
  assertEquals(released, true);
  assertEquals(deleteCalled, false);
});

Deno.test("delete-user: recursively lists nested reclamations and paginates >1000 objects", async () => {
  const removed: Array<{ bucket: string; paths: string[] }> = [];
  let finalized = false;
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({
      listStorageFolderPage: (bucket, folder, offset) => {
        if (bucket === "reclamations" && folder === TARGET_ID) {
          return Promise.resolve({
            entries: [{ name: "rec-123", id: null }],
          });
        }
        if (bucket === "reclamations" && folder === `${TARGET_ID}/rec-123`) {
          return Promise.resolve({
            entries: [{ name: "piece.pdf", id: "f-rec" }],
          });
        }
        if (bucket === "user-documents" && folder === TARGET_ID) {
          if (offset === 0) {
            return Promise.resolve({
              entries: Array.from({ length: 1000 }, (_, i) => ({
                name: `doc-${i}.pdf`,
                id: `id-${i}`,
              })),
            });
          }
          return Promise.resolve({
            entries: [{ name: "doc-1000.pdf", id: "id-1000" }],
          });
        }
        return Promise.resolve({ entries: [] });
      },
      removeBucketPaths: (bucket, paths) => {
        removed.push({ bucket, paths });
        return Promise.resolve({});
      },
      finalizeUserDeletion: () => {
        finalized = true;
        return Promise.resolve({ ok: true });
      },
    }),
  );
  assertEquals(res.status, 200);
  assertEquals(finalized, true);
  const userDocsRemoved = removed
    .filter((r) => r.bucket === "user-documents")
    .reduce((acc, r) => acc + r.paths.length, 0);
  assertEquals(userDocsRemoved, 1001);
  const recRemoved = removed.find((r) => r.bucket === "reclamations");
  assertEquals(recRemoved?.paths, [`${TARGET_ID}/rec-123/piece.pdf`]);
});

Deno.test("delete-user (1): transitions reserved -> auth_call_started -> completed", async () => {
  const events: string[] = [];
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({
      reserveUserDeletion: () => {
        events.push("reserve");
        return Promise.resolve({ ok: true, reservationToken: RES_TOKEN });
      },
      markAuthCallStarted: (_id, tok) => {
        events.push(`auth_started:${tok}`);
        return Promise.resolve({ ok: true });
      },
      deleteAuthUser: () => {
        events.push("deleteAuth");
        return Promise.resolve({ status: "deleted" });
      },
      finalizeUserDeletion: (_id, tok) => {
        events.push(`finalize:${tok}`);
        return Promise.resolve({ ok: true });
      },
    }),
  );
  assertEquals(res.status, 200);
  assertEquals(events, [
    "reserve",
    `auth_started:${RES_TOKEN}`,
    "deleteAuth",
    `finalize:${RES_TOKEN}`,
  ]);
});

Deno.test("delete-user (2 & 4): Auth failed -> releases reservation, keeps roles, allows retry", async () => {
  let finalized = false;
  let released = false;
  let authAttempts = 0;

  const deps = makeDeps({
    releaseUserDeletion: () => {
      released = true;
      return Promise.resolve();
    },
    finalizeUserDeletion: () => {
      finalized = true;
      return Promise.resolve({ ok: true });
    },
    deleteAuthUser: () => {
      authAttempts++;
      if (authAttempts === 1) {
        return Promise.resolve({ status: "failed", error: "GoTrue 500" });
      }
      return Promise.resolve({ status: "deleted" });
    },
  });

  const first = await handleDeleteUser(makeReq({ userId: TARGET_ID }), deps);
  assertEquals(first.status, 500);
  assertEquals(released, true);
  assertEquals(finalized, false);

  const retry = await handleDeleteUser(makeReq({ userId: TARGET_ID }), deps);
  assertEquals(retry.status, 200);
  assertEquals(finalized, true);
});

Deno.test("delete-user (3): Auth timeout with unknown outcome -> marks outcome_unknown and NEVER releases", async () => {
  let finalized = false;
  let released = false;
  let markedUnknown = false;
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({
      deleteAuthUser: () =>
        Promise.resolve({ status: "timeout_unknown", error: "ETIMEDOUT" }),
      checkAuthUserExists: () => Promise.resolve(null),
      markOutcomeUnknown: () => {
        markedUnknown = true;
        return Promise.resolve();
      },
      finalizeUserDeletion: () => {
        finalized = true;
        return Promise.resolve({ ok: true });
      },
      releaseUserDeletion: () => {
        released = true;
        return Promise.resolve();
      },
    }),
  );
  assertEquals(res.status, 504);
  assertEquals(markedUnknown, true);
  assertEquals(finalized, false);
  assertEquals(released, false);
});

Deno.test("delete-user (3b): Auth timeout followed by probe showing user still exists -> marks outcome_unknown and NEVER releases", async () => {
  let finalized = false;
  let released = false;
  let markedUnknown = false;
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({
      deleteAuthUser: () =>
        Promise.resolve({ status: "timeout_unknown", error: "ETIMEDOUT" }),
      checkAuthUserExists: () => Promise.resolve(true),
      markOutcomeUnknown: () => {
        markedUnknown = true;
        return Promise.resolve();
      },
      finalizeUserDeletion: () => {
        finalized = true;
        return Promise.resolve({ ok: true });
      },
      releaseUserDeletion: () => {
        released = true;
        return Promise.resolve();
      },
    }),
  );
  assertEquals(res.status, 504);
  assertEquals(markedUnknown, true);
  assertEquals(finalized, false);
  assertEquals(released, false);
});

Deno.test("delete-user (4 & 5): reconcile outcome_unknown when Auth deleted -> completes without deleting again", async () => {
  let deleteCalled = false;
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({
      reserveUserDeletion: () =>
        Promise.resolve({
          ok: false,
          reconcileRequired: true,
          status: 409,
          error: "RECONCILE_REQUIRED:outcome_unknown",
        }),
      checkAuthUserExists: () => Promise.resolve(false),
      reconcileUserDeletion: (_c, _t, exists) =>
        Promise.resolve({
          ok: true,
          outcome: exists ? "outcome_unknown" : "completed",
        }),
      deleteAuthUser: () => {
        deleteCalled = true;
        return Promise.resolve({ status: "deleted" });
      },
    }),
  );
  assertEquals(res.status, 200);
  assertEquals(deleteCalled, false);
});

Deno.test("delete-user (4): reconcile outcome_unknown when Auth still exists -> keeps outcome_unknown (409) and never starts concurrent deletion", async () => {
  let reserveCalls = 0;
  let deleteCalled = false;
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({
      reserveUserDeletion: () => {
        reserveCalls++;
        return Promise.resolve({
          ok: false,
          reconcileRequired: true,
          status: 409,
          error: "RECONCILE_REQUIRED:outcome_unknown",
        });
      },
      checkAuthUserExists: () => Promise.resolve(true),
      reconcileUserDeletion: (_c, _t, exists) =>
        Promise.resolve({
          ok: true,
          outcome: exists ? "outcome_unknown" : "completed",
        }),
      deleteAuthUser: () => {
        deleteCalled = true;
        return Promise.resolve({ status: "deleted" });
      },
    }),
  );
  assertEquals(res.status, 409);
  assertEquals(reserveCalls, 1);
  assertEquals(deleteCalled, false);
});

Deno.test("delete-user: aborts before deleteAuthUser if markAuthCallStarted fails (expired/replaced token)", async () => {
  let deleteCalled = false;
  const res = await handleDeleteUser(
    makeReq({ userId: TARGET_ID }),
    makeDeps({
      markAuthCallStarted: () =>
        Promise.resolve({
          ok: false,
          error: "Réservation de suppression invalide ou expirée.",
        }),
      deleteAuthUser: () => {
        deleteCalled = true;
        return Promise.resolve({ status: "deleted" });
      },
    }),
  );
  assertEquals(res.status, 409);
  assertEquals(deleteCalled, false);
});

Deno.test("delete-user: isAuthUserNotFoundError only matches explicit user_not_found, not generic 404/500", () => {
  assertEquals(isAuthUserNotFoundError({ code: "user_not_found" }), true);
  assertEquals(
    isAuthUserNotFoundError({ status: 404, message: "User not found" }),
    true,
  );
  assertEquals(
    isAuthUserNotFoundError({ status: 404, message: "Route not found" }),
    false,
  );
  assertEquals(
    isAuthUserNotFoundError({ status: 500, message: "Internal error" }),
    false,
  );
});
