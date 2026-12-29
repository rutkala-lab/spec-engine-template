// Short forms for writing the catalogue.

import type { ChartStyle, ChartTypeDef, ChartVariant, PickerGroup, TypeId } from "../library";

type V = Omit<ChartVariant, "id" | "type"> & { key: string };

export const T = (id: TypeId, pl: string, en: string, group: PickerGroup, core: boolean, vs: V[]): ChartTypeDef => ({
  id,
  pl,
  en,
  group,
  core,
  variants: vs.map(({ key, ...v }) => ({ ...v, id: `${id}.${key}`, type: id })),
});

export const S: ChartStyle[] = ["standard"];

export const B: ChartStyle[] = ["business"];

export const SC: ChartStyle[] = ["scientific"];

export const E: ChartStyle[] = ["editorial"];
