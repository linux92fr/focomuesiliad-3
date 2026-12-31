import test from "node:test";
import assert from "node:assert/strict";
import {
  ADMIN_ROLES,
  AVATAR_IMAGE_MIME_EXTENSIONS,
  CONTACT_MESSAGE_ROLES,
  EDITORIAL_ROLES,
  getDefaultAdminSubPath,
  hasAnyAllowedRole,
  normalizeUserRoles,
  resolveAdminRoles,
  validateRasterImageFile,
} from "../../src/lib/security/roles.ts";

test("Lot 2 — unauthenticated / empty roles are fail-closed", () => {
  assert.deepEqual(normalizeUserRoles(null), []);
  assert.deepEqual(normalizeUserRoles(undefined), []);
  assert.deepEqual(normalizeUserRoles([]), []);
  assert.deepEqual(resolveAdminRoles([]), []);
  assert.equal(getDefaultAdminSubPath([]), null);
  assert.equal(getDefaultAdminSubPath(null), null);
  assert.equal(hasAnyAllowedRole([], ["admin"]), false);
  assert.equal(hasAnyAllowedRole(undefined, ADMIN_ROLES), false);
});

test("Lot 2 — legacy 'moderator' and unknown roles are rejected cleanly", () => {
  assert.deepEqual(normalizeUserRoles(["moderator", "superuser", "", 42]), []);
  assert.deepEqual(resolveAdminRoles(["moderator"]), []);
  assert.equal(hasAnyAllowedRole(normalizeUserRoles(["moderator"]), EDITORIAL_ROLES), false);
  assert.equal(hasAnyAllowedRole(normalizeUserRoles(["moderator"]), ADMIN_ROLES), false);
});

test("Lot 2 — standard adherent and non-admin portal roles receive zero admin console access", () => {
  for (const role of ["public", "adherent", "visio", "utilisateur_ia", "gestionnaire_formation"] as const) {
    const normalized = normalizeUserRoles([role]);
    assert.deepEqual(normalized, [role]);
    const adminRoles = resolveAdminRoles(normalized);
    assert.deepEqual(adminRoles, [], `Role ${role} must not grant admin console access`);
    assert.equal(getDefaultAdminSubPath(adminRoles), null);
    assert.equal(hasAnyAllowedRole(adminRoles, CONTACT_MESSAGE_ROLES), false);
  }
});

test("Lot 2 — every admin role lands on an authorized route without redirect loop", () => {
  assert.equal(getDefaultAdminSubPath(["admin"]), "");
  assert.equal(getDefaultAdminSubPath(["redacteur"]), "/actualites");
  assert.equal(getDefaultAdminSubPath(["representant"]), "/actualites");
  assert.equal(getDefaultAdminSubPath(["gestionnaire_documents"]), "/documents");
  assert.equal(getDefaultAdminSubPath(["secretaire"]), "/reclamations");
  assert.equal(getDefaultAdminSubPath(["tresorier"]), "/permanences");
});

test("Lot 2 — multi-role users resolve deterministically and keep all assigned roles", () => {
  const mixed = normalizeUserRoles(["adherent", "gestionnaire_documents", "redacteur", "moderator"]);
  assert.deepEqual(mixed, ["adherent", "redacteur", "gestionnaire_documents"]);

  const adminRoles = resolveAdminRoles(mixed);
  assert.deepEqual(adminRoles, ["redacteur", "gestionnaire_documents"]);
  assert.equal(hasAnyAllowedRole(adminRoles, ["gestionnaire_documents"]), true);
  assert.equal(hasAnyAllowedRole(adminRoles, EDITORIAL_ROLES), true);
  assert.equal(hasAnyAllowedRole(adminRoles, ["admin"]), false);

  const adminAndRedacteur = resolveAdminRoles(["redacteur", "admin"]);
  assert.equal(adminAndRedacteur[0], "admin");
  assert.equal(getDefaultAdminSubPath(adminAndRedacteur), "");
});

test("Lot 2 — gestionnaire_documents cannot read contact_messages bell", () => {
  assert.equal(hasAnyAllowedRole(["gestionnaire_documents"], CONTACT_MESSAGE_ROLES), false);
  assert.equal(hasAnyAllowedRole(["secretaire"], CONTACT_MESSAGE_ROLES), true);
  assert.equal(hasAnyAllowedRole(["admin"], CONTACT_MESSAGE_ROLES), true);
});

test("Lot 2 — raster image validation blocks SVG, HTML, empty and oversized files", () => {
  const svgResult = validateRasterImageFile({ type: "image/svg+xml", size: 1024 });
  assert.equal(svgResult.ok, false);

  const htmlResult = validateRasterImageFile({ type: "text/html", size: 1024 });
  assert.equal(htmlResult.ok, false);

  const emptyResult = validateRasterImageFile({ type: "image/png", size: 0 });
  assert.equal(emptyResult.ok, false);

  const hugeAvatar = validateRasterImageFile(
    { type: "image/png", size: 3 * 1024 * 1024 },
    { allowedMimeMap: AVATAR_IMAGE_MIME_EXTENSIONS, maxBytes: 2 * 1024 * 1024 },
  );
  assert.equal(hugeAvatar.ok, false);

  const gifAvatar = validateRasterImageFile(
    { type: "image/gif", size: 1024 },
    { allowedMimeMap: AVATAR_IMAGE_MIME_EXTENSIONS, maxBytes: 2 * 1024 * 1024 },
  );
  assert.equal(gifAvatar.ok, false);

  const validJpg = validateRasterImageFile(
    { type: "image/jpeg", size: 500_000 },
    { allowedMimeMap: AVATAR_IMAGE_MIME_EXTENSIONS, maxBytes: 2 * 1024 * 1024 },
  );
  assert.equal(validJpg.ok, true);
  assert.equal(validJpg.extension, "jpg");

  const validGifArticle = validateRasterImageFile(
    { type: "image/gif", size: 500_000 },
    { maxBytes: 10 * 1024 * 1024 },
  );
  assert.equal(validGifArticle.ok, true);
  assert.equal(validGifArticle.extension, "gif");
});
