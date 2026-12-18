import { transkribusRequest } from './services/transkribus.js';

/**
 * Plain text of a page, read from its current transcript.
 *
 * `GET /collections/{collId}/{id}/{page}/text` returns PAGE XML as JSON: elements and
 * attributes become properties, and regions are grouped by type, so their order on the
 * page has to be rebuilt. The order follows
 * https://docs.transkribus.org/documents/page-xml § Read the text in order.
 */

type PageElement = Record<string, unknown>;

/** Child elements under `name`. The contract shows arrays; a lone object counts as one element. */
function elements(parent: PageElement, name: string): PageElement[] {
  const value = parent[name];
  return (Array.isArray(value) ? value : [value]).filter(
    (item): item is PageElement => item !== null && typeof item === 'object'
  );
}

/** The index in `custom="readingOrder {index:2;}"`. Without one the element sorts last. */
function readingIndex(element: PageElement): number {
  const match = /readingOrder\s*\{[^}]*\bindex\s*:\s*(\d+)/.exec(String(element.custom ?? ''));
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function ownText(element: PageElement): string {
  return String(elements(element, 'TextEquiv')[0]?.Unicode ?? '');
}

/** Lines of a region, a table cell or the page itself, then those of the regions inside it. */
function textLines(container: PageElement, regionOrder: Map<unknown, number>): string[] {
  const lines = elements(container, 'TextLine')
    .sort((a, b) => readingIndex(a) - readingIndex(b))
    .map(ownText);
  const cells = elements(container, 'TableCell').sort(
    (a, b) => Number(a.row) - Number(b.row) || Number(a.col) - Number(b.col)
  );
  const position = (region: PageElement) => regionOrder.get(region.id) ?? readingIndex(region);
  const regions = Object.keys(container)
    .filter((name) => name.endsWith('Region'))
    .flatMap((name) => elements(container, name))
    .sort((a, b) => position(a) - position(b));

  // A region's own text can lag behind its lines, so it counts only when there are none.
  if (lines.length + cells.length + regions.length === 0) return [ownText(container)];
  return [...lines, ...[...cells, ...regions].flatMap((child) => textLines(child, regionOrder))];
}

/** The text of a PAGE transcript in its JSON form, one line of the page per line. */
export function pageJsonToText(transcript: unknown): string {
  const page = (transcript as { Page?: unknown } | null)?.Page;
  if (page === null || typeof page !== 'object') {
    // An unknown shape must not read as a page without text.
    throw new Error('Unexpected transcript format: the response has no Page element');
  }
  const regionOrder = new Map(
    elements(page as PageElement, 'ReadingOrder')
      .flatMap((order) => elements(order, 'OrderedGroup'))
      .flatMap((group) => elements(group, 'RegionRefIndexed'))
      .map((ref) => [ref.regionRef, Number(ref.index)] as const)
  );
  return textLines(page as PageElement, regionOrder).filter((line) => line !== '').join('\n');
}

export async function fetchPagePlaintext(collId: number, id: number, page: number): Promise<string> {
  return pageJsonToText(await transkribusRequest('GET', `/collections/${collId}/${id}/${page}/text`));
}
