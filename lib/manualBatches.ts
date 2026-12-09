import type { ExtractedSpecs } from './specExtraction';
import type { SpecValues } from './specs';

// Manual pages go to the server as JPEGs, and Vercel refuses any request over
// 4.5 MB before it reaches the app. So the import sends the pages in batches
// under a byte budget, read at the same time, and the specs found in each are
// merged. The schedule stays in one request, since a table split across two
// reads couldn't be put back together.

/** Page images per request, leaving room under Vercel's 4.5 MB for the form's other fields. */
export const MANUAL_BATCH_BYTES = 3.8 * 1024 * 1024;

/** One half of a manual read: what Claude found, or why it couldn't read it. */
export type ManualPart<T> = { data: T } | { error: string };

/** Which pages (indexes into each list) go in one request. */
export type ManualBatch = { schedule: number[]; specs: number[] };

/**
 * Splits the pages, given their sizes in bytes, into requests of at most
 * `budget` bytes each. The schedule's pages all go in the first request; the
 * spec pages fill it up and then follow in as many more as they need, in order.
 */
export function batchManualPages(
  scheduleSizes: number[],
  specSizes: number[],
  budget = MANUAL_BATCH_BYTES
): ManualBatch[] | { error: string } {
  const sum = (sizes: number[]) => sizes.reduce((total, size) => total + size, 0);
  if (sum(scheduleSizes) > budget) {
    return { error: 'The schedule pages are too large to read in one go. Pick only the pages with the schedule table.' };
  }
  if (specSizes.some((size) => size > budget)) return { error: 'One of the spec pages is too large to send.' };

  const batches: ManualBatch[] = [];
  let current: ManualBatch = { schedule: scheduleSizes.map((_, index) => index), specs: [] };
  let used = sum(scheduleSizes);
  specSizes.forEach((size, index) => {
    if (used + size > budget) {
      batches.push(current);
      current = { schedule: [], specs: [] };
      used = 0;
    }
    current.specs.push(index);
    used += size;
  });
  if (current.schedule.length > 0 || current.specs.length > 0) batches.push(current);
  return batches;
}

/**
 * Puts the specs read from each batch back together, in page order: where two
 * batches found the same spec, the earlier pages win. A batch that couldn't be
 * read is mentioned in the notes; if none could, the first error is returned.
 */
export function mergeSpecParts(parts: ManualPart<ExtractedSpecs>[]): ManualPart<ExtractedSpecs> | null {
  if (parts.length === 0) return null;
  const read = parts.filter((part): part is { data: ExtractedSpecs } => 'data' in part);
  const failed = parts.filter((part): part is { error: string } => 'error' in part);
  if (read.length === 0) return failed[0];
  if (parts.length === 1) return read[0];

  const specs: SpecValues = {};
  for (const { data } of read) {
    for (const [key, value] of Object.entries(data.specs) as [keyof SpecValues, SpecValues[keyof SpecValues]][]) {
      if (value && !(key in specs)) specs[key] = value;
    }
  }
  const notes = [
    ...read.map(({ data }) => data.notes).filter(Boolean),
    ...(failed.length > 0 ? [`Some pages couldn’t be read: ${failed[0].error}`] : []),
  ].join(' ');
  return { data: { found_specs: read.some(({ data }) => data.found_specs), specs, notes } };
}
