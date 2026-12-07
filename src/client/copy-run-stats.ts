import type { RunSummary } from '../shared/run-stats.ts';
import { runSummaryText } from './run-summary-text.ts';

export async function copyRunStats(summary: RunSummary) {
  const text = runSummaryText(summary);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // A secure context grants clipboard access. A selectable field also works during LAN play.
    window.prompt('Copy run stats', text);
    return false;
  }
}
