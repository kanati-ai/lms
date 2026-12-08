/**
 * Links that open the person's own Claude app at its "Add custom connector" box with this site's name and connection
 * address already filled in (docs/features/admin-assistant.md, section 2). The link holds only the site's name and its
 * public connection address: nothing secret, and nothing about the person.
 */

/**
 * Where Claude's box for adding a custom connector opens, from Claude's documentation for connector builders
 * (https://claude.com/docs/connectors/building/directory-vs-custom.md, checked 1 December 2026): `personal` adds it
 * for the person on an individual plan; `organisation` is where an owner of a Team or Enterprise plan adds it for
 * everyone in the organisation. Each is followed by `connectorName` and `connectorUrl`, URL-encoded.
 */
export const CLAUDE_ADD_CONNECTOR = {
  personal: "https://claude.ai/customize/connectors?modal=add-custom-connector",
  organisation: "https://claude.ai/admin-settings/connectors?modal=add-custom-connector",
} as const;

/** Claude's own help article on adding a custom connector by hand. */
export const CLAUDE_CONNECTOR_HELP =
  "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp";

/** The link that opens Claude's "Add custom connector" box with this site filled in. */
export function addToClaudeLink(
  siteName: string,
  address: string,
  who: keyof typeof CLAUDE_ADD_CONNECTOR = "personal",
): string {
  // A connector's name is short in Claude's list; a site with no name of its own is named by its address.
  const name = siteName.trim().slice(0, 100) || new URL(address).host;
  return `${CLAUDE_ADD_CONNECTOR[who]}&connectorName=${encodeURIComponent(name)}&connectorUrl=${encodeURIComponent(address)}`;
}
