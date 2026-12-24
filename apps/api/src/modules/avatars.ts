// Default avatars are a pure function of the seed (user_id): static Doodles
// SVG, no motion, no interaction, no database read. Load the renderer only for
// this public route so ordinary API requests do not pay for the avatar catalog.
// The package's generated catalog is large enough to exceed workerd's inline
// module-cache message limit when it is imported from the application graph.
export async function renderDefaultAvatarSvg(seed: string): Promise<string> {
  const { renderAvatarSvg } = await import("@winkfold/avatars/core");
  return renderAvatarSvg({
    name: seed.toLowerCase(),
    variant: "doodles",
    shape: "circle",
    size: 64,
    motion: "off",
    interactive: false,
  });
}
