/** Tipos de curso que a instituição escolhe ao cadastrar. */
export const PROGRAM_KINDS = [
  { value: "pos_graduacao", label: "Pós-graduação" },
  { value: "mba", label: "MBA" },
  { value: "curso_livre", label: "Curso livre" },
  { value: "extensao", label: "Extensão" },
  { value: "workshop", label: "Workshop" },
  { value: "outro", label: "Outro" },
] as const;

export type ProgramKind = (typeof PROGRAM_KINDS)[number]["value"];
export const KIND_VALUES = PROGRAM_KINDS.map((k) => k.value) as [ProgramKind, ...ProgramKind[]];
export const kindLabel = (v: string) => PROGRAM_KINDS.find((k) => k.value === v)?.label ?? "Curso";
