import type { BrandId, RawSource, RawSourceKind } from "@/domain";

export interface ConnectorInput {
  brand: BrandId;
  /** Website URL, profile URL, PDF path, Slack channel id... depending on the connector. */
  target: string;
  options?: Record<string, unknown>;
}

/** Progress lines a connector can emit while it works (shown in the onboarding live log). */
export type ConnectorLog = (message: string) => void;

/**
 * A connector fetches raw material and returns RawSources. It never interprets taste.
 * Add one file per connector under src/connectors/ and list it in src/connectors/index.ts.
 */
export interface Connector {
  id: string;
  kind: RawSourceKind;
  label: string;
  /** Tile-only connectors (Notion, Drive...) are listed in the UI but not runnable. */
  available: boolean;
  fetch(input: ConnectorInput, log?: ConnectorLog): Promise<RawSource[]>;
}
