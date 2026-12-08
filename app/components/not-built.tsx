/**
 * A page whose feature is planned but not built yet: says so, and what it will do, as a section of a detail page in
 * the next-gen look (docs/features/next-gen-look.md, "Detail pages").
 */
export function NotBuilt({ description, arrives }: { description: string; arrives: string }) {
  return (
    <section aria-label="Not built yet" className="k-dp-sec k-dp-soon">
      <p className="k-dp-sh k-dp-st">Not built yet</p>
      <p className="k-dp-p k-dp-ink">{description}</p>
      <p className="k-dp-p">{arrives}</p>
    </section>
  );
}
