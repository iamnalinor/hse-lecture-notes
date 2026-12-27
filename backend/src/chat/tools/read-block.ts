import type { LlmTool } from "../../types";
import type { ToolArgs, ToolExecutionContext, ToolResult } from "./types";

import { type BlockRefRow, findBlockIdByAnchor, readBlockWithRefs } from "../../course-repo";
import { isNonEmpty } from "../../text";
import { textArg } from "./args";
import { readableLabel as defaultLabel, isPlaceholderTitle, ownTitle } from "./block-label";
import { classifyChronology } from "./chronology";

export const READ_BLOCK_TOOL: LlmTool = {
  type: "function",
  name: "read_block",
  description:
    "Прочитать полный текст конкретного блока конспекта по его ID, включая доказательство (если include_proof=true) и исходящие/входящие ссылки на другие блоки.",
  parameters: {
    type: "object",
    properties: {
      id: {
        type: "string",
        description:
          "ID блока: id вида block:…, если он указан у блока, иначе ref — ссылка вида /курс/документ#метка (в том числе из refs банка задач). У блоков без своей метки ref общий на раздел, различает их только id.",
      },
      include_proof: {
        type: "boolean",
        description: "Включить ли доказательство/решение блока (по умолчанию true).",
      },
    },
    required: ["id"],
    additionalProperties: false,
  },
};

/** A referenced block by its address, kind and own title; the hashed id only when it is not indexed. */
function refEntry(r: BlockRefRow) {
  const kind = r.block_kind ?? "";
  const ref =
    isNonEmpty(r.course) && isNonEmpty(r.doc_id) && isNonEmpty(r.anchor_id)
      ? `/${r.course}/${r.doc_id}#${r.anchor_id}`
      : r.id;
  return {
    ...idIfShared(r),
    ref,
    block_kind: kind,
    ...(r.title !== null && ownTitle({ block_kind: kind, doc_id: r.doc_id ?? "", title: r.title })),
  };
}

/** An id that is not already `block:...` may be an anchor label or a `/course/doc#anchor` link. */
async function resolveBlockId(ctx: ToolExecutionContext, id: string): Promise<string> {
  if (id.startsWith("block:")) {
    return id;
  }
  // eslint-disable-next-line security/detect-unsafe-regex -- the groups are separated by literal characters, so matching is linear
  const source = /^\/((?:extra\/)?[^/#]+)(?:\/([^/#]+))?#(.+)$/u.exec(id);
  const course = source?.[1] ?? ctx.currentCourse;
  const doc = source?.[2] ?? null;
  const resolved = await findBlockIdByAnchor(
    ctx.db,
    course,
    source?.[3] ?? id,
    doc,
    ctx.currentDocId,
  );
  return resolved ?? id;
}

function fitBlockPayload(
  base: Record<string, unknown>,
  statement: string,
  proof: string | undefined,
  budget: number,
  hint: string,
): string {
  const full = JSON.stringify({
    ...base,
    statement_tex: statement,
    ...(isNonEmpty(proof) && { proof_tex: proof }),
  });
  if (full.length <= budget) {
    return full;
  }

  const serialize = (statementTex: string, proofTex: string | undefined) =>
    JSON.stringify({
      ...base,
      statement_tex: statementTex,
      ...(isNonEmpty(proofTex) && { proof_tex: proofTex }),
      truncated: true,
      how_to_read: hint,
    });

  if (serialize("", undefined).length > budget) {
    const identity = {
      course: base.course,
      doc_id: base.doc_id,
      anchor_id: base.anchor_id,
      truncated: true,
    };
    const minimal = JSON.stringify(identity);
    return fitText(
      (s) => {
        const output = JSON.stringify({ ...identity, statement_tex: s });
        return s !== "" || output.length <= budget ? output : minimal;
      },
      statement,
      budget,
    );
  }

  if (isNonEmpty(proof)) {
    const withoutProof = serialize(statement, undefined);
    if (withoutProof.length < budget) {
      return fitText((p) => serialize(statement, isNonEmpty(p) ? p : undefined), proof, budget);
    }
  }
  return fitText((s) => serialize(s, undefined), statement, budget);
}

export async function runReadBlock(ctx: ToolExecutionContext, args: ToolArgs): Promise<ToolResult> {
  const requestedId = textArg(args, "id").trim();
  if (!isNonEmpty(requestedId)) {
    return {
      output: JSON.stringify({ error: "Missing block id" }),
      step: { kind: "read", target: "", state: "error" },
    };
  }
  const shouldIncludeProof = args.include_proof !== false;

  const id = await resolveBlockId(ctx, requestedId);
  ctx.signal?.throwIfAborted();
  const { block, outgoing, incoming, incomingTotal } = await readBlockWithRefs(ctx.db, id);

  if (block === undefined) {
    return {
      output: JSON.stringify({ error: `Block not found: ${id}` }),
      step: { kind: "read", target: id, state: "error" },
    };
  }

  const base = {
    anchor_id: block.anchor_id,
    course: block.course,
    doc_kind: block.doc_kind,
    doc_id: block.doc_id,
    block_kind: block.block_kind,
    section_id: block.section_id,
    ...ownTitle(block),
    chronology: classifyChronology(ctx, block.course, block.doc_id, block.doc_order),
    outgoing_refs: outgoing.map((ref) => refEntry(ref)),
    incoming_refs: incoming.map((ref) => refEntry(ref)),
    incoming_total: incomingTotal,
  };
  const proof = shouldIncludeProof && isNonEmpty(block.proof_tex) ? block.proof_tex : undefined;
  const hint =
    block.block_kind === "legal_section" && isNonEmpty(block.section_id)
      ? `Раздел не поместился целиком. Читай пункты раздела через read_document с course="${block.course}", doc_id="${block.doc_id}", section_id="${block.section_id}" или конкретный пункт через read_block.`
      : "Блок не поместился в лимит ответа и был сокращен.";

  return {
    output: fitBlockPayload(base, block.statement_tex, proof, ctx.maxToolOutputChars, hint),
    step: { kind: "read", target: readableLabel(block), state: "done" },
  };
}

/**
The unique id, for a block whose `ref` may lead to another one: a block without a label of its own has the
anchor of its section, and so do the prose of the section and its further parts.
*/
export const idIfShared = (b: {
  readonly anchor_id: null | string;
  readonly id: string;
  readonly section_id: null | string;
}): { id?: string } =>
  !isNonEmpty(b.anchor_id) || b.anchor_id === b.section_id ? { id: b.id } : {};

/**
Tools size their JSON to `ToolExecutionContext.maxToolOutputChars`: a result cut by the runner would
not be valid JSON, and the step would report hits the model never saw.
*/

/** The longest prefix of `items` whose JSON fits; with none left, `render([], …)` even if it is too long. */
export function fitItems<T>(
  items: readonly T[],
  budget: number,
  render: (kept: readonly T[], omitted: number) => object,
): { kept: readonly T[]; output: string } {
  for (let count = items.length; ; count--) {
    const kept = items.slice(0, count);
    const output = JSON.stringify(render(kept, items.length - count));
    if (count === 0 || output.length <= budget) {
      return { kept, output };
    }
  }
}

/** The JSON with the longest prefix of `text` that fits, marked with an ellipsis; without text if none does. */
export function fitText(makeJson: (value: string) => string, text: string, budget: number): string {
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${text.slice(0, mid).trimEnd()}…`;
    if (makeJson(candidate).length <= budget) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return makeJson(lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : "");
}

export function readableLabel(block: Parameters<typeof defaultLabel>[0]): string {
  if (isPlaceholderTitle(block)) {
    if (block.block_kind === "equation") {
      return "Формула";
    }
    if (block.block_kind === "figure") {
      return "Рисунок";
    }
  }
  return defaultLabel(block);
}
