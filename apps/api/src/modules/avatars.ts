import { renderAvatarSvg } from "@winkfold/avatars/core";

// Default avatars are a pure function of the seed (user_id): static Doodles
// SVG, no motion, no interaction, no database read. Cached immutably because
// the same seed always renders the same bytes for a given package version.
export function renderDefaultAvatarSvg(seed: string): string {
  return renderAvatarSvg({
    name: seed.toLowerCase(),
    variant: "doodles",
    shape: "circle",
    size: 64,
    motion: "off",
    interactive: false,
  });
}
