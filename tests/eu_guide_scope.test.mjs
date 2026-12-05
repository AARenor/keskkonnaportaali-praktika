import assert from "node:assert/strict";
import test from "node:test";
import { officialServiceCatalogueDocuments } from "../server/search_catalogue.mjs";
import { guidanceEvidenceAppliesToQuery } from "../server/source_applicability.mjs";

const guide = officialServiceCatalogueDocuments().find(
	({ id }) => id === "eu-forest-guide-page-24",
);

test("the approved EU guide can explain forest concepts but cannot decide a parcel choice", () => {
	assert.ok(guide);
	for (const query of [
		"Mida üldiselt arvestada puuliigi valimisel?",
		"Miks võib mulla niiskus minu metsas puuliigi kasvu mõjutada?",
	])
		assert.equal(guidanceEvidenceAppliesToQuery(guide, query), true, query);

	for (const query of [
		"Milline puuliik sobib kõige paremini minu kinnistu metsastamiseks?",
		"Kas minu kinnistu metsastamiseks sobib kõige paremini kuusk?",
		"Kas Eesti seadus lubab mul oma kinnistul metsa istutada?",
		"Kui palju hektareid metsastati Eestis 2026. aastal?",
	])
		assert.equal(guidanceEvidenceAppliesToQuery(guide, query), false, query);
});
