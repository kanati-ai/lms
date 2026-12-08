import type { ReactNode } from "react";
import { PlainPage } from "~/components/plain-page";
import { loadSettings } from "~/config/store.server";
import { servicesContext } from "~/server/services";
import accessibilityText from "../../docs/accessibility-statement.md?raw";
import aiText from "../../docs/ai-policy.md?raw";
import type { Route } from "./+types/statement";

/**
 * The accessibility statement (/accessibility) and how the site uses AI (/ai), readable without signing in
 * (docs/features/learner-completion.md). The text is the approved document in docs/, with the site's own
 * name and contact address filled in, so the documentation and the site never disagree.
 */

export const handle = { bareLayout: true };

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.title ?? "Statement"} | ${loaderData?.siteName ?? "Kanati LMS"}` }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const s = await loadSettings(services.db, services.siteName);
  const which = new URL(request.url).pathname.startsWith("/ai") ? "ai" : "accessibility";
  const contact = s.help.contactEmail || s.site.supportEmail;
  const site = s.site.name;
  const text = (which === "ai" ? aiText : accessibilityText)
    .replace(/\[organisation's contact email\]/g, contact || "the site's administrator")
    .replace(/\[Organisation\]/g, site)
    .replace(/\[organisation\]/g, site);
  const lines = text.split("\n");
  const title = (lines[0] ?? "").replace(/^# /, "");
  // The line under the title says when the document was approved and where each site shows it: it is for the
  // documentation, not the page.
  const body = lines.slice(1).filter((l) => !/^Approved\b/.test(l));
  return { title, siteName: site, body };
}

/** Links in plain text become links. */
function withLinks(text: string): ReactNode[] {
  return text.split(/(https:\/\/[^\s;,]+[^\s;,.])/g).map((part, i) =>
    /^https:\/\//.test(part) ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed sentence
      <a key={i} href={part} className="break-all">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

export default function Statement({ loaderData: d }: Route.ComponentProps) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length)
      blocks.push(
        <ul key={`ul-${blocks.length}`} className="list-disc space-y-1 pl-5">
          {list.map((l) => (
            <li key={l}>{withLinks(l)}</li>
          ))}
        </ul>,
      );
    list = [];
  };
  for (const line of d.body) {
    if (line.startsWith("- ")) {
      list.push(line.slice(2));
      continue;
    }
    flush();
    if (line.startsWith("## ")) blocks.push(<h2 key={`h-${blocks.length}`}>{line.slice(3)}</h2>);
    else if (line.trim()) blocks.push(<p key={`p-${blocks.length}`}>{withLinks(line)}</p>);
  }
  flush();
  return (
    <PlainPage siteName={d.siteName} title={d.title}>
      <div className="k-so k-prose">{blocks}</div>
    </PlainPage>
  );
}
