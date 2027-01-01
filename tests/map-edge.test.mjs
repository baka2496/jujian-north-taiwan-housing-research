import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { EDGE_COLORS, edgeColor, landOf } from "../app/map-edge.ts";

const land = landOf(JSON.parse(await readFile(new URL("../public/data/map-blocks.json", import.meta.url), "utf8")));

test("the strip behind the Dynamic Island follows the colour at the top edge of the map", () => {
  const sea = [[25.45, 121.2], [25.45, 121.4], [25.45, 121.6]];
  const banqiao = [[25.01, 121.45], [25.011, 121.46], [25.012, 121.47]];
  assert.equal(edgeColor("google", sea, 10, land), EDGE_COLORS.google.sea);
  assert.equal(edgeColor("google", banqiao, 15, land), EDGE_COLORS.google.town);
  assert.equal(edgeColor("google", banqiao, 10, land), EDGE_COLORS.google.hills);
  assert.equal(edgeColor("leaflet", sea, 10, land), EDGE_COLORS.leaflet.sea);
  assert.equal(edgeColor("google", [sea[0], sea[1], banqiao[0]], 10, land), EDGE_COLORS.google.sea, "大部分是海就用海的顏色");
});
