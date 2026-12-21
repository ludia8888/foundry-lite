import type { AipLogicBranch, AipLogicParameters } from "@foundry-lite/sdk";
import {
  validName,
  type Block,
  type Draft,
  type Expr,
  type Field,
} from "./values";

// Rename only the binding itself and its reads. Property identifiers, function
// argument names, constants and static instructions belong to different scopes.
const token =
  /(\{\{\s*)([A-Za-z][A-Za-z0-9_]{0,63})(?=(?:\.[A-Za-z][A-Za-z0-9_]{0,63})?\s*\}\})/g;

export function references(before: string, after: string) {
  const rename = (name: string) => (name === before ? after : name);
  const interpolate = (s: string) =>
    s.replace(token, (_, open: string, key: string) => open + rename(key));
  function expression(e: Expr): Expr {
    if ("literal" in e) return e;
    if ("template" in e) return { template: interpolate(e.template) };
    return { ...e, ref: rename(e.ref) };
  }
  function named(args?: AipLogicParameters) {
    if (!args) return args;
    return Object.fromEntries(
      Object.entries(args).map(([key, expr]) => [key, expression(expr)]),
    );
  }
  function branch(b: AipLogicBranch): AipLogicBranch {
    const steps = b.blocks;
    return {
      ...b,
      blocks: steps?.map(block),
      value: b.value && expression(b.value),
    };
  }
  function block(b: Block): Block {
    switch (b.kind) {
      case "variable":
        return { ...b, value: expression(b.value) };
      case "property":
        return { ...b, source: rename(b.source) };
      case "llm":
        return { ...b, prompt: interpolate(b.prompt) };
      case "logic":
      case "function":
        return { ...b, arguments: named(b.arguments) };
      case "action":
        return {
          ...b,
          target: rename(b.target),
          parameters: named(b.parameters),
        };
      case "transform":
        return { ...b, args: b.args.map(expression) };
      case "condition":
        return {
          ...b,
          left: expression(b.left),
          right: b.right && expression(b.right),
          yes: branch(b.yes),
          no: branch(b.no),
        };
      case "loop":
        return { ...b, source: expression(b.source), body: branch(b.body) };
    }
  }
  return { block, expression, branch };
}

export function replaceStep(blocks: Block[], index: number, changed: Block) {
  const { name } = blocks[index];
  const rename =
    name !== changed.name && validName(name)
      ? references(name, changed.name)
      : null;
  return blocks.map((b, i) =>
    i === index ? changed : rename && i > index ? rename.block(b) : b,
  );
}

export function changedBinding(
  before: { name: string }[],
  after: { name: string }[],
) {
  if (before.length !== after.length) return;
  const changed = before.flatMap((f, i) =>
    f.name !== after[i].name ? [i] : [],
  );
  if (changed.length !== 1) return;
  const from = before[changed[0]].name,
    to = after[changed[0]].name;
  if (!validName(from) || !validName(to) || before.some((f) => f.name === to))
    return;
  return { from, to };
}

export function relabel<T>(raw: Record<string, T>, from: string, to: string) {
  const copy = { ...raw };
  if (Object.hasOwn(raw, from)) {
    copy[to] = raw[from];
    delete copy[from];
  }
  return copy;
}

export function withInputs(d: Draft, inputs: Field[]): Partial<Draft> {
  const moved = changedBinding(d.inputs, inputs);
  if (!moved) return { inputs };
  const { from, to } = moved;
  return {
    inputs,
    blocks: d.blocks.map(references(from, to).block),
    tests: d.tests?.map((t) => ({ ...t, inputs: relabel(t.inputs, from, to) })),
  };
}

export function reservedNames(d: Draft) {
  const names = new Set(d.inputs.map((i) => i.name));
  function visit(steps?: Block[]) {
    for (const b of steps ?? []) {
      names.add(b.name);
      if (b.kind === "condition") {
        visit(b.yes.blocks);
        visit(b.no.blocks);
      }
      if (b.kind === "loop") {
        names.add(b.element);
        names.add(b.index);
        visit(b.body.blocks);
      }
    }
  }
  visit(d.blocks);
  return names;
}
