/**
 * Pure, unit-testable streaming event accumulator for @google/genai Interactions API
 * (`ai.interactions.create({ stream: true })`).
 *
 * Handles:
 * - `step.start` (function_call metadata, text steps, search results)
 * - `step.delta` (`text`, `arguments_delta` chunked JSON strings or objects, `annotations` / `url_citation`)
 * - `step.stop` (step finalization + safe JSON argument parsing)
 * - `interaction.completed` (merges any final `interaction.steps` without duplicates)
 */

export interface StreamParsedAction {
  type: string;
  params: Record<string, unknown>;
}

export interface StreamParsedSource {
  title: string;
  url: string;
}

interface PendingFunctionCall {
  index: number;
  id: string;
  name: string;
  initialArgs: Record<string, unknown>;
  argsBuffer: string;
  parsedArgs?: Record<string, unknown>;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function safeParseArguments(
  rawBuffer: string,
  fallback: Record<string, unknown>
): Record<string, unknown> {
  const trimmed = rawBuffer.trim();
  if (!trimmed) return { ...fallback };
  try {
    const parsed = JSON.parse(trimmed);
    if (isPlainRecord(parsed)) {
      return { ...fallback, ...parsed };
    }
  } catch {
    // Attempt light recovery if trailing whitespace/junk or wrapped quotes occurred
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const sliced = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
        if (isPlainRecord(sliced)) {
          return { ...fallback, ...sliced };
        }
      } catch {
        // Fall back safely
      }
    }
  }
  return { ...fallback };
}

export function createStreamInteractionAccumulator() {
  let fullText = '';
  const pendingCalls = new Map<number, PendingFunctionCall>();
  const orderedCallIndices: number[] = [];
  const completedFallbackActions: Array<{
    id?: string;
    type: string;
    params: Record<string, unknown>;
  }> = [];
  const sources: StreamParsedSource[] = [];
  const seenSourceUrls = new Set<string>();

  const addSource = (url: unknown, title?: unknown) => {
    if (typeof url !== 'string' || !url.trim()) return;
    const cleanUrl = url.trim();
    if (seenSourceUrls.has(cleanUrl)) return;
    seenSourceUrls.add(cleanUrl);
    let resolvedTitle =
      typeof title === 'string' && title.trim() ? title.trim() : '';
    if (!resolvedTitle) {
      try {
        resolvedTitle = new URL(cleanUrl).hostname;
      } catch {
        resolvedTitle = cleanUrl;
      }
    }
    sources.push({ title: resolvedTitle, url: cleanUrl });
  };

  const collectAnnotations = (annotations: unknown) => {
    if (!Array.isArray(annotations)) return;
    for (const ann of annotations) {
      if (!isPlainRecord(ann)) continue;
      if (ann.type === 'url_citation' || typeof ann.url === 'string') {
        addSource(ann.url, ann.title ?? ann.source);
      }
    }
  };

  const registerOrUpdateCall = (
    index: number,
    stepObj: Record<string, unknown>
  ) => {
    const name = typeof stepObj.name === 'string' ? stepObj.name.trim() : '';
    const id = typeof stepObj.id === 'string' ? stepObj.id : `call_idx_${index}`;
    let entry = pendingCalls.get(index);
    if (!entry) {
      entry = {
        index,
        id,
        name,
        initialArgs: {},
        argsBuffer: '',
      };
      pendingCalls.set(index, entry);
      orderedCallIndices.push(index);
    } else {
      if (name && !entry.name) entry.name = name;
      if (id && entry.id.startsWith('call_idx_')) entry.id = id;
    }

    if (isPlainRecord(stepObj.arguments)) {
      entry.initialArgs = { ...entry.initialArgs, ...stepObj.arguments };
    } else if (typeof stepObj.arguments === 'string' && stepObj.arguments) {
      entry.argsBuffer += stepObj.arguments;
    }
  };

  const inspectSearchResultStep = (stepObj: Record<string, unknown>) => {
    const result = stepObj.result;
    if (Array.isArray(result)) {
      for (const item of result) {
        if (isPlainRecord(item)) {
          addSource(item.url ?? item.uri, item.title);
        }
      }
    }
  };

  const processEvent = (event: unknown): { textDelta: string } => {
    if (!isPlainRecord(event)) return { textDelta: '' };
    const eventType =
      typeof event.event_type === 'string' ? event.event_type : '';
    const idx = typeof event.index === 'number' ? event.index : -1;
    let textDelta = '';

    // 1. step.start / content.start
    if (eventType === 'step.start' || eventType === 'content.start') {
      const stepObj = isPlainRecord(event.step)
        ? event.step
        : isPlainRecord(event.content)
          ? event.content
          : null;
      if (stepObj) {
        if (stepObj.type === 'function_call') {
          registerOrUpdateCall(idx >= 0 ? idx : orderedCallIndices.length, stepObj);
        } else if (stepObj.type === 'text' && typeof stepObj.text === 'string' && stepObj.text) {
          textDelta += stepObj.text;
          fullText += stepObj.text;
        } else if (stepObj.type === 'google_search_result') {
          inspectSearchResultStep(stepObj);
        }
        collectAnnotations(stepObj.annotations);
      }
    }

    // 2. step.delta / content.delta
    if (eventType === 'step.delta' || eventType === 'content.delta') {
      const delta = isPlainRecord(event.delta) ? event.delta : null;
      if (delta) {
        if (delta.type === 'text' && typeof delta.text === 'string' && delta.text) {
          textDelta += delta.text;
          fullText += delta.text;
        } else if (delta.type === 'arguments_delta') {
          const targetIdx =
            idx >= 0
              ? idx
              : orderedCallIndices.length > 0
                ? orderedCallIndices[orderedCallIndices.length - 1]
                : 0;
          let entry = pendingCalls.get(targetIdx);
          if (!entry) {
            entry = {
              index: targetIdx,
              id: `call_idx_${targetIdx}`,
              name: '',
              initialArgs: {},
              argsBuffer: '',
            };
            pendingCalls.set(targetIdx, entry);
            orderedCallIndices.push(targetIdx);
          }
          if (typeof delta.arguments === 'string') {
            entry.argsBuffer += delta.arguments;
          } else if (isPlainRecord(delta.arguments)) {
            entry.initialArgs = { ...entry.initialArgs, ...delta.arguments };
          }
        } else if (delta.type === 'function_call') {
          registerOrUpdateCall(idx >= 0 ? idx : orderedCallIndices.length, delta);
        } else if (delta.type === 'google_search_result') {
          inspectSearchResultStep(delta);
        }
        collectAnnotations(delta.annotations);
      }
    }

    // 3. step.stop / content.stop
    if (eventType === 'step.stop' || eventType === 'content.stop') {
      const stepObj = isPlainRecord(event.step)
        ? event.step
        : isPlainRecord(event.content)
          ? event.content
          : null;
      if (stepObj) {
        if (stepObj.type === 'function_call') {
          registerOrUpdateCall(idx >= 0 ? idx : orderedCallIndices.length, stepObj);
        } else if (stepObj.type === 'google_search_result') {
          inspectSearchResultStep(stepObj);
        }
        collectAnnotations(stepObj.annotations);
      }
      if (idx >= 0) {
        const entry = pendingCalls.get(idx);
        if (entry) {
          entry.parsedArgs = safeParseArguments(entry.argsBuffer, entry.initialArgs);
        }
      }
    }

    // 4. interaction.completed / interaction.complete (merge any final steps cleanly)
    if (
      eventType === 'interaction.completed' ||
      eventType === 'interaction.complete'
    ) {
      const interaction = isPlainRecord(event.interaction)
        ? event.interaction
        : null;
      const steps = Array.isArray(interaction?.steps)
        ? interaction.steps
        : Array.isArray(interaction?.outputs)
          ? interaction.outputs
          : [];
      for (const rawStep of steps) {
        if (!isPlainRecord(rawStep)) continue;
        if (rawStep.type === 'function_call' && typeof rawStep.name === 'string') {
          const params = isPlainRecord(rawStep.arguments)
            ? { ...rawStep.arguments }
            : typeof rawStep.arguments === 'string'
              ? safeParseArguments(rawStep.arguments, {})
              : {};
          completedFallbackActions.push({
            id: typeof rawStep.id === 'string' ? rawStep.id : undefined,
            type: rawStep.name,
            params,
          });
        } else if (rawStep.type === 'text') {
          collectAnnotations(rawStep.annotations);
          if (!fullText && typeof rawStep.text === 'string' && rawStep.text) {
            textDelta += rawStep.text;
            fullText += rawStep.text;
          }
        } else if (rawStep.type === 'google_search_result') {
          inspectSearchResultStep(rawStep);
        }
      }
    }

    return { textDelta };
  };

  const getActions = (): StreamParsedAction[] => {
    const result: StreamParsedAction[] = [];
    const seenIds = new Set<string>();
    const seenSignatures = new Set<string>();

    for (const idx of orderedCallIndices) {
      const entry = pendingCalls.get(idx);
      if (!entry || !entry.name) continue;
      const params =
        entry.parsedArgs ?? safeParseArguments(entry.argsBuffer, entry.initialArgs);
      result.push({ type: entry.name, params });
      if (entry.id && !entry.id.startsWith('call_idx_')) {
        seenIds.add(entry.id);
      }
      seenSignatures.add(`${entry.name}:${JSON.stringify(params)}`);
    }

    for (const fb of completedFallbackActions) {
      if (fb.id && seenIds.has(fb.id)) continue;
      const sig = `${fb.type}:${JSON.stringify(fb.params)}`;
      if (seenSignatures.has(sig)) continue;
      seenSignatures.add(sig);
      if (fb.id) seenIds.add(fb.id);
      result.push({ type: fb.type, params: fb.params });
    }

    return result;
  };

  return {
    processEvent,
    getText: () => fullText,
    getActions,
    getSources: () => [...sources],
  };
}
