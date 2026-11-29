import { brandbookPdfConnector } from "./brandbook-pdf";
import { brandbookWebConnector } from "./brandbook-web";
import { canvaConnector } from "./canva";
import { figmaConnector } from "./figma";
import { notionConnector } from "./notion";
import { slackConnector } from "./slack";
import type { Connector } from "./types";

export type * from "./types";

/**
 * Connector registry. One import + one array entry per connector, e.g.
 *   import { websiteConnector } from "./website";
 */
export const connectors: Connector[] = [
  figmaConnector,
  canvaConnector,
  notionConnector,
  brandbookWebConnector,
  brandbookPdfConnector,
  slackConnector,
];

export function getConnector(id: string): Connector | undefined {
  return connectors.find((c) => c.id === id);
}
