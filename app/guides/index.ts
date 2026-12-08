import { type Guide, guideSchema } from "~/config/guides";
import { adminGuides } from "./administrators";
import { authorGuides } from "./authors";
import { learnerGuides } from "./learners";
import { staffGuides } from "./staff";

/**
 * Every guide, checked against the format when the site starts (docs/features/training-and-guides.md). The how-tos
 * are carried out in this order on the sample academy (tests-screens/guides.spec.ts): the administrators' last,
 * since publishing the terms of use asks everyone to accept them before carrying on.
 */
export const guides: Guide[] = [...learnerGuides, ...authorGuides, ...staffGuides, ...adminGuides].map((g) =>
  guideSchema.parse(g),
);

export const guideById = (id: string) => guides.find((g) => g.id === id);
