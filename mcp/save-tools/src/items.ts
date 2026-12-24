import { fullId, type GameData } from "./game-data.ts";
import { Refusal } from "./refusal.ts";
import { compound, Int32, isCompound, numberOf, text, type CompoundTag } from "./world/nbt.ts";
import { parseValue, valueText } from "./world/snbt.ts";

/** What an edit says a slot is to hold. */
export interface ItemEdit {
  /** The item, or null to empty the slot; left out, the item there stays. */
  item?: string | null | undefined;
  count?: number | undefined;
  /** The item's components as commands write them, or null for none. */
  components?: string | null | undefined;
}

/** A stack as an answer shows it, its components as commands write them. */
export function readItem(stack: CompoundTag | undefined): unknown {
  if (stack === undefined || text(stack.id) === undefined) {
    return null;
  }
  const count = numberOf(stack.count) ?? 1;
  return stack.components === undefined ? { item: stack.id, count } : { item: stack.id, count, components: valueText(stack.components) };
}

/** The stack an edit makes of what is there, or undefined for an empty slot. */
export function changedStack(there: CompoundTag | undefined, edit: ItemEdit, data: GameData): CompoundTag | undefined {
  if (edit.item === undefined && edit.count === undefined && edit.components === undefined) {
    throw new Refusal("say what is to change: item, count or components");
  }
  if (edit.item === null) {
    if (edit.count !== undefined || edit.components !== undefined) {
      throw new Refusal("an empty slot has no count and no components");
    }
    return undefined;
  }
  if (edit.item === undefined && there === undefined) {
    throw new Refusal("the slot is empty, so say which item it is to hold");
  }
  const stack: CompoundTag = edit.item === undefined ? { ...there } : { id: fullId(edit.item), count: new Int32(1) };
  if (edit.count !== undefined) {
    stack.count = new Int32(edit.count);
  }
  if (edit.components === null) {
    delete stack.components;
  } else if (edit.components !== undefined) {
    stack.components = readComponents(edit.components, data);
  }
  const id = text(stack.id)!;
  const most = numberOf(compound(stack.components)["minecraft:max_stack_size"]) ?? data.mostInSlot(id);
  const count = numberOf(stack.count) ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > most) {
    throw new Refusal(`a slot holds 1 to ${most} of ${id}, not ${count}`);
  }
  return stack;
}

function readComponents(value: string, data: GameData): CompoundTag {
  const tag = parseValue(value);
  if (!isCompound(tag)) {
    throw new Refusal("components are written as {name:value}, such as {enchantments:{sharpness:5}}");
  }
  return Object.fromEntries(Object.entries(tag).map(([key, component]) => {
    const isRemoval = key.startsWith("!");
    const name = fullId(isRemoval ? key.slice(1) : key);
    if (!data.components.includes(name)) {
      throw new Refusal(`Minecraft ${data.version} has no component ${name}`);
    }
    return [isRemoval ? `!${name}` : name, component];
  }));
}
