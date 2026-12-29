import metadata from "../../metadata/raylib.json" with { type: "json" };
import raw from "../../vendor/raylib-6.2-api.raw.json" with { type: "text" };
import normalized from "../../vendor/raylib-6.2.normalized.json" with {
  type: "json",
};
import { normalizeApiDocument } from "../../scripts/lib/api-core.ts";

describe("raylib API normalization", () => {
  test("validates the complete raylib 6.2 inventory", () => {
    const parsed = JSON.parse(raw);
    const api = normalizeApiDocument(parsed, metadata, metadata.api.sha256);

    expect(api.inventory).toMatchObject({
      functions: 619,
      structs: 35,
      aliases: 6,
      callbacks: 6,
    });
  });

  test("separates pointer aliases from the type they point to", () => {
    const { aliases } = normalizeApiDocument(
      JSON.parse(raw),
      metadata,
      metadata.api.sha256,
    );

    expect(aliases.find(({ name }) => name === "ModelAnimPose")).toMatchObject({
      type: "Transform",
      pointerDepth: 1,
    });
    expect(aliases.find(({ name }) => name === "Texture2D")).toMatchObject({
      type: "Texture",
      pointerDepth: 0,
    });
  });

  test("normalization is deterministic and matches the vendored IR", () => {
    const parsed = JSON.parse(raw);
    const first = normalizeApiDocument(parsed, metadata, metadata.api.sha256);
    const second = normalizeApiDocument(parsed, metadata, metadata.api.sha256);

    expect(first).toEqual(second);
    expect(first).toEqual(normalized);
  });
});
