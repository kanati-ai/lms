import { screens } from "virtual:kanati-addons/screens";
import { createContext, type ReactNode, useContext, useId, useMemo } from "react";
import type { Block, CourseLook } from "~/config/course-model";
import { AddonBoundary } from "./addon-parts";

/**
 * An add-on's parts of a course (docs/features/add-ons.md, the `course.block` and `course.look` places): the kinds
 * of block add-ons add, drawn in the course builder and the course view, and their parts of the Look stage. Which
 * are available comes from the server, for the add-ons switched on and able to run; the screens come with the
 * site's build. A block whose add-on is not available is shown as a plain note, and nothing else on the page
 * depends on it.
 */

/** A kind of block, or a part of the Look stage, that an add-on switched on adds. */
export type AddonCoursePart = { addon: string; key: string; label: string; name: string };
export type AddonCourseParts = { blocks: AddonCoursePart[]; looks: AddonCoursePart[] };

const NONE: AddonCourseParts = { blocks: [], looks: [] };
const Parts = createContext<AddonCourseParts>(NONE);

/** Set by the frame around every signed-in page, from what the site has switched on. */
export function AddonCourseProvider({ parts, children }: { parts?: AddonCourseParts; children: ReactNode }) {
  return <Parts.Provider value={parts ?? NONE}>{children}</Parts.Provider>;
}
export const useAddonCourseParts = () => useContext(Parts);

/** The screens of one kind of block, when its add-on is available and drew them. */
function blockScreens(parts: AddonCourseParts, addon: string, key: string) {
  if (!parts.blocks.some((p) => p.addon === addon && p.key === key)) return undefined;
  const all = screens[addon]?.Blocks;
  return all && Object.hasOwn(all, key) ? all[key] : undefined;
}

/** Whether a kind of block from an add-on can be drawn now: for the ready-to-publish check in the builder. */
export function useAddonBlockCheck() {
  const parts = useAddonCourseParts();
  return useMemo(() => (addon: string, key: string) => Boolean(blockScreens(parts, addon, key)), [parts]);
}

/** The data a new block of this kind starts with. */
export function blankAddonBlock(part: AddonCoursePart): Record<string, unknown> {
  const blank = screens[part.addon]?.Blocks?.[part.key]?.blank;
  return blank && typeof blank === "object" ? JSON.parse(JSON.stringify(blank)) : {};
}

type AddonBlock = Extract<Block, { type: "addon" }>;

/** The plain note in place of a block whose add-on is not available. */
export function AddonBlockMissing({ block, builder = false }: { block: AddonBlock; builder?: boolean }) {
  return (
    <p
      className="k-note cv-addon-missing"
      role="note"
      data-addon-block-missing={`${block.addon}:${block.key}`}
    >
      {builder
        ? `This block, "${block.label}", comes from ${block.name}, which is not available on this site. Learners see a note that it is not available.`
        : `This part of the page ("${block.label}") is not available at the moment.`}
    </p>
  );
}

/** A block from an add-on as learners see it. */
export function AddonBlockView({ block }: { block: AddonBlock }) {
  const parts = useAddonCourseParts();
  const s = blockScreens(parts, block.addon, block.key);
  if (!s?.View) return <AddonBlockMissing block={block} />;
  const View = s.View;
  return (
    <div className="cv-addon" data-addon-block={`${block.addon}:${block.key}`}>
      <AddonBoundary name={block.name}>
        <View data={block.data} />
      </AddonBoundary>
    </div>
  );
}

/** A block from an add-on in the course builder: its own editing form, or the note when it is not available. */
export function AddonBlockEdit({
  block,
  disabled,
  onChange,
}: {
  block: AddonBlock;
  disabled: boolean;
  onChange: (data: Record<string, unknown>) => void;
}) {
  const parts = useAddonCourseParts();
  const idPrefix = `ab-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const s = blockScreens(parts, block.addon, block.key);
  if (!s?.Edit) return <AddonBlockMissing block={block} builder />;
  const Edit = s.Edit;
  return (
    <div className="b-addonblk" data-addon-block-edit={`${block.addon}:${block.key}`}>
      <AddonBoundary name={block.name}>
        <Edit
          data={block.data}
          disabled={disabled}
          idPrefix={idPrefix}
          onChange={(d) => onChange(clean(d))}
        />
      </AddonBoundary>
    </div>
  );
}

/** An add-on's part of the Look stage: its own form, kept with the course. */
export function AddonLookEdit({
  part,
  look,
  disabled,
  onChange,
}: {
  part: AddonCoursePart;
  look: CourseLook | undefined;
  disabled: boolean;
  onChange: (data: Record<string, unknown>) => void;
}) {
  const idPrefix = `al-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const all = screens[part.addon]?.Looks;
  const Edit = all && Object.hasOwn(all, part.key) ? all[part.key]?.Edit : undefined;
  if (!Edit)
    return (
      <p className="k-note k-note-bad" role="alert" data-addon-problem="">
        {part.name} has no screen for this part.
      </p>
    );
  return (
    <div data-addon-look={`${part.addon}:${part.key}`}>
      <AddonBoundary name={part.name}>
        <Edit
          data={look?.data ?? {}}
          disabled={disabled}
          idPrefix={idPrefix}
          onChange={(d) => onChange(clean(d))}
        />
      </AddonBoundary>
    </div>
  );
}

/** What an add-on hands back, as plain data: anything that cannot be written as JSON becomes an empty object. */
function clean(data: unknown): Record<string, unknown> {
  try {
    const v = JSON.parse(JSON.stringify(data ?? {}));
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}
